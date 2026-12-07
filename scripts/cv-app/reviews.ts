// Journal Reviews: manuscripts Rasmus reviews for journals. The data and the logic live in their own
// project, ~/Projects/reviews-journal (reviews/<Journal>/<ID>/, scripts/lib/reviews.mjs), which is
// also used from Claude Code (/referee). This module serves it to the dashboard (/reviews).
// Everything stays on this computer: manuscripts and reviews are confidential, never uploaded.
// The AI council and drafting run in Claude Code; here he uploads, writes notes, triages,
// edits the drafts, keeps final versions (the newest is shown), sees the closing check, sets the
// decision and marks the review submitted.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFileSync, writeFileSync, existsSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

export const HOME = process.env.REVIEWS_JOURNAL ?? join(homedir(), 'Projects', 'reviews-journal');
const LIB = join(HOME, 'scripts', 'lib', 'reviews.mjs');

// The library is imported again whenever one of its files changes, so changes made in the
// reviews project (e.g. from Claude Code) apply without restarting the dashboard.
let lib: any;
let libStamp = '';
export const available = () => existsSync(LIB);
async function R() {
  if (!available()) throw Object.assign(new Error(`The reviews project was not found at ${HOME}.`), { status: 500 });
  const stamp = ['reviews.mjs', 'text.mjs'].map((f) => { try { return statSync(join(HOME, 'scripts', 'lib', f)).mtimeMs; } catch { return 0; } }).join('-');
  if (!lib || stamp !== libStamp) {
    // text.mjs is imported by reviews.mjs; a fresh copy of reviews.mjs with a query string picks up its own changes
    lib = await import(`${pathToFileURL(LIB).href}?v=${stamp}`);
    libStamp = stamp;
  }
  return lib;
}

const json = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };
const readBody = (req: IncomingMessage) => new Promise<any>((resolve, reject) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => { try { const b = Buffer.concat(chunks).toString('utf8'); resolve(b ? JSON.parse(b) : {}); } catch { reject(new Error('Bad JSON')); } });
});

/** Save uploaded files ({ name, data: data URL }) to a temporary folder; the library copies them in. */
function staged(files: { name: string; data: string }[]) {
  const dir = mkdtempSync(join(tmpdir(), 'reviews-upload-'));
  const paths = files.filter(Boolean).map((f) => {
    const m = String(f.data ?? '').match(/^data:[^;]*;base64,(.*)$/);
    const name = basename(String(f.name ?? '')).replace(/[\/\\:*?"<>|]/g, '-');
    if (!m || !name) throw Object.assign(new Error('An uploaded file could not be read.'), { status: 400 });
    const p = join(dir, name);
    writeFileSync(p, Buffer.from(m[1], 'base64'));
    return p;
  });
  return { paths, done: () => rmSync(dir, { recursive: true, force: true }) };
}

const daysTo = (d?: string | null) => (d ? Math.ceil((Date.parse(`${d}T23:59:59`) - Date.now()) / 86400000) : null);

function summary(L: any, r: any) {
  const rd = L.round(r);
  const st = L.status(r);
  return {
    id: r.id, journal: r.journal, title: r.title, deadline: r.deadline, due_in: daysTo(r.deadline), created: r.created,
    round: rd.n, decision: rd.decision, submitted: rd.submitted, submitted_on: rd.submitted_on,
    stage: rd.submitted ? 'submitted' : st.draft === 'written' ? 'draft written' : st.triage === 'started' ? 'triage' : st.council === 'reported' ? 'council reported' : st.notes_written ? 'notes' : 'reading',
  };
}

export async function overview() {
  const L = await R();
  return L.listReviews().map((r: any) => summary(L, r));
}

/** For the dashboard's Notifications feed. */
export async function notices() {
  if (!available()) return [];
  const out: { level: 'info' | 'action' | 'error'; title: string; detail?: string; href?: string }[] = [];
  for (const s of await overview()) {
    if (s.submitted || s.due_in === null) continue;
    if (s.due_in <= 7) out.push({ level: 'action', title: `Review ${s.id} ${s.due_in < 0 ? `overdue by ${-s.due_in} day${s.due_in < -1 ? 's' : ''}` : s.due_in === 0 ? 'due today' : `due in ${s.due_in} day${s.due_in > 1 ? 's' : ''}`}`, detail: `${s.journal} · ${s.stage}`, href: `/reviews#r/${encodeURIComponent(s.id)}` });
  }
  return out;
}

const fileTypes: Record<string, string> = { '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.doc': 'application/msword', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.rtf': 'application/rtf' };

/** /reviews-file/<id>/<round>/<path inside the round folder> */
export async function serveFile(res: ServerResponse, parts: string[]) {
  try {
    const L = await R();
    const [id, n, ...rest] = parts;
    const rel = rest.join('/');
    if (!rel || rel.includes('..') || !/^\d+$/.test(n)) return json(res, 400, { error: 'Bad path' });
    const f = join(L.roundDir(L.find(id), Number(n)), rel);
    if (!existsSync(f) || !statSync(f).isFile()) return json(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': fileTypes[extname(f).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Disposition': `inline; filename="${basename(f)}"` });
    res.end(readFileSync(f));
  } catch (e: any) { json(res, e.status ?? 404, { error: e.message }); }
}

/** /api/reviews/… */
export async function handle(req: IncomingMessage, res: ServerResponse, parts: string[]) {
  try {
    const L = await R();
    const [, , what, id, sub, key] = parts; // api, reviews, what, …
    if (!what && req.method === 'GET') return json(res, 200, { reviews: await overview(), home: HOME, decisions: L.DECISIONS, paper_types: L.PAPER_TYPES });
    if (what === 'guidelines') {
      if (req.method === 'GET') return json(res, 200, { text: readFileSync(L.GUIDELINES, 'utf8') });
      if (req.method === 'PUT') { const b = await readBody(req); writeFileSync(L.GUIDELINES, String(b.text ?? '')); return json(res, 200, { ok: true }); }
    }
    if (what === 'new' && req.method === 'POST') {
      const b = await readBody(req);
      if (!b.files?.length) throw Object.assign(new Error('Add the manuscript PDF.'), { status: 400 });
      const up = staged(b.files);
      try {
        const { review, results } = await L.createReview({ journal: b.journal, id: b.id, title: b.title, deadline: b.deadline, paperType: b.paper_type, files: up.paths });
        return json(res, 200, { ok: true, id: review.id, materials: results });
      } finally { up.done(); }
    }
    if (what === 'r' && id) {
      const r = L.find(id);
      if (!sub && req.method === 'GET') {
        const rounds = r.rounds.map((x: any) => L.readRound(r, x.n));
        return json(res, 200, { review: { ...r }, summary: summary(L, r), rounds, home: HOME });
      }
      const b = req.method === 'GET' ? {} : await readBody(req);
      if (sub === 'meta' && req.method === 'PUT') { L.updateMeta(r, b); return json(res, 200, { ok: true }); }
      if (sub === 'notes' && req.method === 'PUT') { L.writeNotes(r, String(b.text ?? '')); return json(res, 200, { ok: true }); }
      if (sub === 'triage' && req.method === 'PUT') { L.writeTriage(r, b.points); return json(res, 200, { ok: true }); }
      if (sub === 'draft' && key && req.method === 'PUT') return json(res, 200, { ok: true, open_placeholders: L.writeDraft(r, key, String(b.md ?? '')) });
      if (sub === 'decide' && req.method === 'POST') { L.decide(r, b.decision); return json(res, 200, { ok: true }); }
      if (sub === 'submit' && req.method === 'POST') {
        try { L.setSubmitted(r, !!b.on, { force: !!b.force }); return json(res, 200, { ok: true }); }
        catch (e: any) { return json(res, 200, { ok: false, error: e.message }); }
      }
      if (sub === 'material' && req.method === 'POST') {
        const up = staged([b.file]);
        try { return json(res, 200, { ok: true, ...(await L.addMaterial(r, up.paths[0], b.kind || 'supplement')) }); } finally { up.done(); }
      }
      if (sub === 'final' && req.method === 'POST') {
        if (b.fromDraft) return json(res, 200, { ok: true, ...(await L.addVersion(r, null, { note: String(b.note ?? ''), source: 'tile', fromDraft: true })) });
        const up = staged([b.file]);
        try { return json(res, 200, { ok: true, ...(await L.addVersion(r, up.paths[0], { note: String(b.note ?? ''), source: 'tile' })) }); } finally { up.done(); }
      }
      if (sub === 'round' && req.method === 'POST') {
        const up = staged([b.manuscript, b.response, ...(b.others ?? [])].filter(Boolean));
        try {
          const [manuscript, response, ...others] = up.paths;
          return json(res, 200, { ok: true, materials: await L.newRound(r, { manuscript, response, others }) });
        } finally { up.done(); }
      }
    }
    return json(res, 404, { error: 'Not found' });
  } catch (e: any) {
    return json(res, e.status ?? 400, { error: e.message });
  }
}
