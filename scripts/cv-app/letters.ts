// Letters of recommendation: one folder per student under private/letters/students/<Last_First>/,
// holding student.yaml (the record: details, every intake received, each letter with its
// destinations), the letter PDFs, and files/ (uploads: CV, transcript …). Everything stays in
// private/ (git-ignored): never uploaded. PDFs are made with Typst (cv/letter.typ).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, renameSync, statSync, rmSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { parse, stringify } from 'yaml';
import { questions, purposes, experienceKinds, pronounOptions, safeName } from './letters-form.ts';
import { makeDraft, programPhrase, DEFAULT_TEMPLATES, DEFAULT_PHRASES, FILLS, type Tier, type Choices, type Templates } from './letters-draft.ts';

const ROOT = process.cwd();
export const LETTERS = join(ROOT, 'private', 'letters');
const STUDENTS = join(LETTERS, 'students');
const SETTINGS = join(LETTERS, 'settings.yaml');
const BUILD = join(LETTERS, '.build');

// ---------- settings (the letterhead and signature block)

const defaultSettings = {
  name: 'Rasmus Rosenberg Larsen, Ph.D.',
  title: 'Associate Professor',
  unit: 'Institute of Forensic Sciences and Department of Philosophy',
  address: ['Science Building, office 2010', '3359 Mississauga Road', 'Mississauga, ON L5L 1C6', 'Canada'],
  email: 'rosenberg.larsen@utoronto.ca',
  phone: '', // set in private/letters/settings.yaml (not in this public file)
  intake_url: 'https://letters.rasmusrosenberg.com',
  student_count: '3,000',
  logo: 'assets/ifs-logo.png',
  signature: 'assets/signature.png',
  layout: 'footer', // header | centered | sidebar | footer (see cv/letter.typ)
  line_spacing: 1.15, // as in Word
  paragraph_space: 0.6, // in lines
};
export type Settings = typeof defaultSettings;
export function settings(): Settings {
  if (!existsSync(SETTINGS)) {
    mkdirSync(LETTERS, { recursive: true });
    writeFileSync(SETTINGS, `# Letterhead and signature block for letters of recommendation. PRIVATE: never uploaded.\n${stringify(defaultSettings)}`);
  }
  return { ...defaultSettings, ...(parse(readFileSync(SETTINGS, 'utf8')) ?? {}) };
}

// ---------- records

export type Destination = { institution?: string; program?: string; type?: string; addressee?: string; deadline?: string; submitted?: string; pdf?: string; pdfs?: string[] };
export type Letter = {
  id: string; created: string; purposes: string[]; tier: Tier | ''; status: 'draft' | 'final' | 'withdrawn';
  text: string; choices?: Choices; destinations: Destination[]; imported?: boolean; files?: string[]; note?: string;
};
export type Intake = { received: string; source: 'form' | 'manual' | 'import'; answers: Record<string, any> };
export type Student = {
  id: string; first: string; last: string; preferred?: string; pronouns?: string; email?: string; student_number?: string;
  familiarity?: Tier | ''; courses?: { code: string; title?: string; term?: string; grade?: string; class_average?: string }[];
  notes?: string; intakes: Intake[]; letters: Letter[];
};

class LettersError extends Error { status = 400; }
const today = () => new Date().toLocaleDateString('en-CA');
const folderOf = (s: { first: string; last: string; preferred?: string }) => [safeName(s.last), safeName(s.first)].filter(Boolean).join('_') || 'Unnamed';
const dirOf = (id: string) => {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new LettersError('Bad student id');
  return join(STUDENTS, id);
};

export function readStudent(id: string): Student {
  const f = join(dirOf(id), 'student.yaml');
  if (!existsSync(f)) throw Object.assign(new LettersError('No such student'), { status: 404 });
  const s = parse(readFileSync(f, 'utf8')) ?? {};
  return { intakes: [], letters: [], courses: [], ...s, id };
}

export function writeStudent(s: Student) {
  mkdirSync(dirOf(s.id), { recursive: true });
  const { id, ...rest } = s;
  writeFileSync(join(dirOf(id), 'student.yaml'), `# Letters of recommendation: ${s.first} ${s.last}. PRIVATE: never uploaded.\n${stringify({ id, ...rest }, { lineWidth: 100 })}`);
}

export function allStudents(): Student[] {
  if (!existsSync(STUDENTS)) return [];
  return readdirSync(STUDENTS).filter((d) => existsSync(join(STUDENTS, d, 'student.yaml'))).map((d) => readStudent(d));
}

/** a new student folder named Last_First (with _2, _3 … if taken) */
function newId(first: string, last: string) {
  const base = folderOf({ first, last });
  let id = base, n = 2;
  while (existsSync(join(STUDENTS, id))) id = `${base}_${n++}`;
  return id;
}

/** an existing student with this student number, email, or name */
function findStudent(a: Record<string, any>) {
  const all = allStudents();
  const norm = (x: unknown) => String(x ?? '').trim().toLowerCase();
  return all.find((s) => a.student_number && norm(s.student_number) === norm(a.student_number))
    ?? all.find((s) => a.email && norm(s.email) === norm(a.email))
    ?? all.find((s) => norm(s.first) === norm(a.first) && norm(s.last) === norm(a.last));
}

const purposesOf = (a: Record<string, any>) => [...new Set((a.applications ?? []).map((x: any) => x.type).filter(Boolean))] as string[];
const destinationsOf = (a: Record<string, any>): Destination[] => (a.applications ?? []).filter((x: any) => x.institution)
  .map((x: any) => ({ institution: x.institution, program: x.program || undefined, type: x.type || undefined, deadline: x.deadline || undefined }));

/**
 * A new intake (from the form, or entered by hand): log it under the student (new or matched),
 * and attach it to a letter: the current draft if there is one, otherwise a new letter that starts
 * from the previous letter's text (repeat requests) or empty.
 */
export function receiveIntake(answers: Record<string, any>, source: Intake['source'], received = today()) {
  if (!answers.first || !answers.last) throw new LettersError('First and last name are required.');
  let s = findStudent(answers);
  const isNew = !s;
  if (!s) {
    s = { id: newId(answers.first, answers.last), first: answers.first.trim(), last: answers.last.trim(), intakes: [], letters: [], courses: [], familiarity: '' };
  }
  // details: the newest answers win, except what Rasmus has set himself
  for (const k of ['preferred', 'email', 'student_number'] as const) if (answers[k]) s[k] = String(answers[k]).trim();
  if (answers.pronouns) s.pronouns = answers.pronouns === 'other' ? answers.pronouns_other || 'they/them' : answers.pronouns;
  // courses: add those not yet in the record (Rasmus's own entries are kept)
  for (const c of answers.courses ?? []) {
    const code = String(c.code ?? '').toUpperCase().replace(/H5$/, '').trim();
    if (code && !s.courses!.some((x) => x.code === code && (!c.term || !x.term || x.term === c.term))) s.courses!.push({ code, term: c.term || undefined, grade: c.grade || undefined });
  }
  s.intakes.push({ received, source, answers });

  const draft = s.letters.find((l) => l.status === 'draft');
  const dests = destinationsOf(answers);
  if (draft) {
    for (const d of dests) if (!draft.destinations.some((x) => x.institution === d.institution && x.program === d.program)) draft.destinations.push(d);
    draft.purposes = [...new Set([...draft.purposes, ...purposesOf(answers)])];
  } else {
    const previous = [...s.letters].reverse().find((l) => l.status !== 'withdrawn' && l.text);
    s.letters.push({
      id: `${received}-${safeName(purposesOf(answers)[0] ?? 'letter')}`,
      created: received, purposes: purposesOf(answers), tier: s.familiarity || '', status: 'draft',
      text: previous ? previous.text : '', destinations: dests,
      note: previous ? `Started from the letter of ${previous.created}; update it with what has changed.` : undefined,
    });
  }
  writeStudent(s);
  return { id: s.id, isNew };
}

// ---------- templates: Rasmus's own wording per layer (private/letters/templates/), else the defaults

const TEMPLATES = join(LETTERS, 'templates');
const TIERS = ['none', 'some', 'well'] as const;
export function templates(): Templates & { custom: string[] } {
  const custom: string[] = [];
  const out: any = { ...DEFAULT_TEMPLATES, phrases: { ...DEFAULT_PHRASES } };
  for (const t of TIERS) {
    const f = join(TEMPLATES, `${t}.txt`);
    if (existsSync(f)) { out[t] = readFileSync(f, 'utf8').replace(/\s+$/, ''); custom.push(t); }
  }
  const pf = join(TEMPLATES, 'phrases.yaml');
  if (existsSync(pf)) {
    const own = parse(readFileSync(pf, 'utf8')) ?? {};
    for (const k of Object.keys(DEFAULT_PHRASES)) if (typeof own[k] === 'string' && own[k].trim()) { out.phrases[k] = own[k].trim(); if (!custom.includes(`phrase:${k}`)) custom.push(`phrase:${k}`); }
  }
  return { ...out, custom };
}
function saveTemplate(key: string, body: any) {
  mkdirSync(TEMPLATES, { recursive: true });
  if ((TIERS as readonly string[]).includes(key)) {
    const text = String(body.text ?? '').replace(/\r/g, '').trim();
    if (!text) throw new LettersError('The template is empty.');
    writeFileSync(join(TEMPLATES, `${key}.txt`), `${text}\n`);
  } else if (key === 'phrases') {
    const own: Record<string, string> = {};
    for (const k of Object.keys(DEFAULT_PHRASES)) {
      const v = String(body.phrases?.[k] ?? '').trim();
      if (v && v !== DEFAULT_PHRASES[k]) own[k] = v;
    }
    writeFileSync(join(TEMPLATES, 'phrases.yaml'), `# Rasmus's own wording for the shared sentences in letters (others use the defaults).\n${stringify(own, { lineWidth: 0 })}`);
  } else throw new LettersError('No such template');
}
function resetTemplate(key: string) {
  const f = join(TEMPLATES, key === 'phrases' ? 'phrases.yaml' : `${key}.txt`);
  if (existsSync(f)) rmSync(f);
}
/** a made-up student, for previewing templates */
const SAMPLE = {
  student: { first: 'Alex', last: 'Sample', pronouns: 'she/her', courses: [{ code: 'FSC220', term: 'Fall 2024', grade: 'A- (84%)', class_average: 'B+' }, { code: 'FSC350', term: 'Fall 2025', grade: 'A (88%)' }] },
  answers: { gpa_cumulative: '3.62', gpa_recent: '3.80', worked_with_me: 'no', experience: [{ kind: 'volunteer', role: 'peer mentor', organization: 'the UTM Forensic Science Society', dates: '2024–2025', description: 'Mentored first-year students.' }] },
};

// ---------- the course list, for titles in drafts

function courseTitles(): Record<string, string> {
  try {
    const t = parse(readFileSync(join(ROOT, 'data', 'teaching.yaml'), 'utf8')) ?? [];
    const out: Record<string, string> = {};
    for (const c of t) if (c.code && !out[c.code]) out[c.code] = String(c.title).split(':')[0].trim();
    return out;
  } catch { return {}; }
}

// ---------- PDFs

/** paragraphs → blocks for Typst: paragraphs of runs ({t, i: italic}); "- " lines become a list */
function blocks(text: string) {
  // keep grades like "A-" together (no line break at the hyphen); collapse stray spaces
  const runs = (s: string) => s.replace(/\b([A-D])-(?=[\s(,.;]|$)/g, '$1⁠-⁠').replace(/[ \t]{2,}/g, ' ').split(/(\*[^*\n]+\*)/).filter(Boolean).map((x) => (/^\*[^*]+\*$/.test(x) ? { t: x.slice(1, -1), i: true } : { t: x, i: false }));
  return text.trim().split(/\n\s*\n/).map((para) => {
    const lines = para.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.every((l) => /^[-•]\s+/.test(l))) return { list: lines.map((l) => runs(l.replace(/^[-•]\s+/, ''))) };
    return { p: runs(lines.join(' ')) };
  });
}

const longDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
const fullName = (s: Student) => (s.preferred && s.preferred !== s.first ? `${s.preferred} (${s.first}) ${s.last}` : `${s.first} ${s.last}`);

export async function makePdf(id: string, letterId: string, dest: number | 'general') {
  const s = readStudent(id);
  const l = s.letters.find((x) => x.id === letterId);
  if (!l) throw new LettersError('No such letter');
  if (!l.text.trim()) throw new LettersError('The letter has no text yet.');
  const open = l.text.match(/\[\[[\s\S]*?\]\]/);
  if (open) throw new LettersError(`Rewrite the bracketed notes first, e.g. ${open[0].slice(0, 70)}…`);
  const unknown = l.text.match(/\{(?!program\})[A-Za-z_]+\}/);
  if (unknown) throw new LettersError(`The letter still contains ${unknown[0]}: a template fill-in that has no value. Edit it out first.`);
  const d = dest === 'general' ? undefined : l.destinations[dest];
  if (dest !== 'general' && !d) throw new LettersError('No such destination');
  const st = settings();
  const date = today();
  const model = {
    settings: { ...st, logo: `/private/letters/${st.logo}`, signature: `/private/letters/${st.signature}` },
    date: longDate(date),
    re: `Letter of Recommendation for ${fullName(s)}`,
    salutation: d?.addressee ? `Dear ${d.addressee},` : 'To Whom It May Concern,',
    blocks: blocks(l.text.replace(/\{program\}/g, programPhrase(d, l.purposes))),
  };
  mkdirSync(BUILD, { recursive: true });
  writeFileSync(join(BUILD, 'letter.json'), JSON.stringify(model));
  const what = d ? [d.institution, d.program].filter(Boolean).map((x) => safeName(x!.replace(/^the\s+/i, ''))).join('-') : 'Letter';
  const base = `${folderOf(s)}_${what || 'Letter'}_${date}`;
  let file = `${base}.pdf`, n = 2;
  while (existsSync(join(dirOf(id), file))) file = `${base}_v${n++}.pdf`;
  await new Promise<void>((resolve, reject) => execFile('typst', ['compile', 'cv/letter.typ', join(dirOf(id), file),
    '--root', ROOT, '--font-path', 'cv/fonts', '--font-path', join(LETTERS, 'assets', 'fonts'),
    '--input', 'data=/private/letters/.build/letter.json'], { cwd: ROOT }, (err, _o, e) => (err ? reject(new LettersError(`Typst: ${(e || err.message).trim().slice(0, 400)}`)) : resolve())));
  rmSync(join(BUILD, 'letter.json'), { force: true });
  // record it (re-read: the record may have been saved meanwhile)
  const fresh = readStudent(id);
  const fl = fresh.letters.find((x) => x.id === letterId)!;
  if (d) { const fd = fl.destinations[dest as number]; fd.pdf = file; fd.pdfs = [...(fd.pdfs ?? []), file]; }
  else fl.files = [...(fl.files ?? []), file];
  if (fl.status === 'draft') fl.status = 'final';
  writeStudent(fresh);
  return { ok: true, file };
}

// ---------- overview and yearly counts

export function overview() {
  const students = allStudents();
  const years: Record<string, { letters: number; students: Set<string>; sent: number; withdrawn: number; byPurpose: Record<string, number>; byTier: Record<string, number> }> = {};
  const year = (y: string) => (years[y] ??= { letters: 0, students: new Set(), sent: 0, withdrawn: 0, byPurpose: {}, byTier: {} });
  for (const s of students) for (const l of s.letters) {
    const y = year(l.created.slice(0, 4));
    if (l.status === 'withdrawn') { y.withdrawn++; continue; }
    y.letters++; y.students.add(s.id);
    for (const p of l.purposes.length ? l.purposes : ['unspecified']) y.byPurpose[p] = (y.byPurpose[p] ?? 0) + 1;
    y.byTier[l.tier || 'unset'] = (y.byTier[l.tier || 'unset'] ?? 0) + 1;
    for (const d of l.destinations) if (d.submitted) year(d.submitted.slice(0, 4)).sent++;
  }
  const list = students.map((s) => {
    const last = s.letters.at(-1);
    const latest = [s.intakes.at(-1)?.received, ...s.letters.map((l) => l.created)].filter(Boolean).sort().at(-1) ?? '';
    const pending = s.letters.filter((l) => l.status !== 'withdrawn').flatMap((l) => l.destinations).filter((d) => !d.submitted).length;
    return { id: s.id, first: s.first, last: s.last, preferred: s.preferred, familiarity: s.familiarity, latest, letters: s.letters.length,
      drafts: s.letters.filter((l) => l.status === 'draft').length, pending, status: last?.status ?? '', imported: s.letters.every((l) => l.imported),
      newIntake: !!s.intakes.length && s.intakes.at(-1)!.received >= (last?.created ?? '') && last?.status === 'draft' };
  }).sort((a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first));
  return {
    students: list,
    years: Object.entries(years).sort(([a], [b]) => b.localeCompare(a)).map(([y, v]) => ({ year: y, letters: v.letters, students: v.students.size, sent: v.sent, withdrawn: v.withdrawn, byPurpose: v.byPurpose, byTier: v.byTier })),
    drafts: list.reduce((n, s) => n + s.drafts, 0),
  };
}

// ---------- HTTP

const json = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };
const readBody = (req: IncomingMessage) => new Promise<any>((resolve, reject) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => { try { const b = Buffer.concat(chunks).toString('utf8'); resolve(b ? JSON.parse(b) : {}); } catch { reject(new LettersError('Bad JSON')); } });
});
const fileTypes: Record<string, string> = { '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg' };

/** /letters-file/<student>/<file> (a PDF or upload in the student's folder) */
export function serveFile(res: ServerResponse, parts: string[]) {
  const [id, ...rest] = parts;
  const rel = rest.join('/');
  if (!rel || rel.includes('..')) return json(res, 400, { error: 'Bad path' });
  const f = join(dirOf(id), rel);
  if (!existsSync(f) || !statSync(f).isFile()) return json(res, 404, { error: 'Not found' });
  res.writeHead(200, { 'Content-Type': fileTypes[extname(f).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Disposition': `inline; filename="${basename(f)}"` });
  res.end(readFileSync(f));
}

/** /api/letters/… ; returns false if the path is not ours */
export async function handle(req: IncomingMessage, res: ServerResponse, parts: string[]) {
  try {
    const [, , what, id, sub, key] = parts; // api, letters, what, …
    if (!what && req.method === 'GET') return json(res, 200, overview());
    if (what === 'config' && req.method === 'GET') {
      return json(res, 200, { questions, purposes, experienceKinds, pronouns: pronounOptions, courses: courseTitles(), settings: settings() });
    }
    // requests from the online form: collect now / status
    if (what === 'intake-check' && req.method === 'POST') {
      const intake = await import('./letters-intake.ts');
      return json(res, 200, await intake.check());
    }
    if (what === 'intake-status' && req.method === 'GET') {
      const intake = await import('./letters-intake.ts');
      const st = intake.readState();
      return json(res, 200, { configured: intake.configured(), checked_at: st.checked_at, error: st.error, url: (settings() as any).intake_url || 'https://letters.rasmusrosenberg.com' });
    }
    // a filled-in questionnaire file → answers for the New request form (nothing is saved)
    if (what === 'parse-questionnaire' && req.method === 'POST') {
      const body = await readBody(req);
      const m = String(body.data ?? '').match(/^data:[^;]*;base64,(.*)$/);
      if (!m) throw new LettersError('No file.');
      const { textOf, parseQuestionnaire } = await import('./letters-parse.ts');
      try { return json(res, 200, { ok: true, ...parseQuestionnaire(textOf(String(body.name ?? ''), Buffer.from(m[1], 'base64'))) }); }
      catch (e: any) { return json(res, 200, { ok: false, error: e.message }); }
    }
    // the standard reply to students (private/letters/standard-reply.txt), for "Copy email";
    // a "Subject:" line at the top is left out, since a reply keeps the student's subject
    if (what === 'standard-reply' && req.method === 'GET') {
      const f = join(LETTERS, 'standard-reply.txt');
      if (!existsSync(f)) return json(res, 200, { ok: false, error: 'No standard reply yet: add private/letters/standard-reply.txt.' });
      const text = readFileSync(f, 'utf8').replace(/^\s*Subject:[^\n]*\n+/i, '').trim();
      return json(res, 200, { ok: true, text });
    }
    // templates: list (with defaults and fill-ins), save, reset, preview with a made-up student
    if (what === 'templates') {
      if (!id && req.method === 'GET') return json(res, 200, { templates: templates(), defaults: { ...DEFAULT_TEMPLATES, phrases: DEFAULT_PHRASES }, fills: FILLS });
      if (id === 'preview' && req.method === 'POST') {
        const body = await readBody(req);
        const own = templates();
        const t = { ...own, ...(body.templates ?? {}), phrases: { ...own.phrases, ...(body.templates?.phrases ?? {}) } };
        const text = makeDraft({ tier: body.tier, ...SAMPLE, purposes: ['graduate-school'], choices: { experience: { 0: 'reported' }, ranking: body.tier === 'well' ? 'top 10%' : '' }, settings: settings(), courseTitles: courseTitles(), templates: t });
        return json(res, 200, { ok: true, text: text.replace(/\{program\}/g, 'the MA in Psychology at Carleton University') });
      }
      if (id && req.method === 'PUT') { saveTemplate(id, await readBody(req)); return json(res, 200, { ok: true }); }
      if (id && req.method === 'DELETE') { resetTemplate(id); return json(res, 200, { ok: true }); }
    }
    if (what === 'intake' && req.method === 'POST') {
      const body = await readBody(req);
      return json(res, 200, { ok: true, ...receiveIntake(body.answers ?? {}, 'manual') });
    }
    if (what === 'student' && id) {
      if (!sub && req.method === 'GET') {
        const s = readStudent(id);
        (await import('./letters-intake.ts')).markSeen(id);
        const files = existsSync(join(dirOf(id), 'files')) ? readdirSync(join(dirOf(id), 'files')).filter((f) => !f.startsWith('.')) : [];
        return json(res, 200, { student: s, files });
      }
      if (!sub && req.method === 'PUT') {
        const body = await readBody(req);
        const s: Student = { ...readStudent(id), ...body.student, id };
        writeStudent(s);
        // keep the folder named Last_First
        const want = folderOf(s);
        if (want !== id && !existsSync(join(STUDENTS, want))) {
          renameSync(dirOf(id), join(STUDENTS, want));
          writeStudent({ ...s, id: want });
          return json(res, 200, { ok: true, id: want });
        }
        return json(res, 200, { ok: true, id });
      }
      if (sub === 'draft' && req.method === 'POST') {
        const body = await readBody(req);
        const s = readStudent(id);
        const answers = s.intakes.at(-1)?.answers ?? {};
        const l = s.letters.find((x) => x.id === body.letter);
        const text = makeDraft({ tier: body.tier, student: { ...s, ...(body.student ?? {}) }, answers, purposes: l?.purposes ?? [], choices: body.choices ?? {}, settings: settings(), courseTitles: courseTitles(), templates: templates() });
        return json(res, 200, { ok: true, text });
      }
      if (sub === 'pdf' && req.method === 'POST') {
        const body = await readBody(req);
        return json(res, 200, await makePdf(id, String(body.letter), body.dest === 'general' ? 'general' : Number(body.dest)));
      }
      if (sub === 'letter' && req.method === 'POST') {
        // a new, empty letter (e.g. a request that came by email)
        const s = readStudent(id);
        const created = today();
        let lid = `${created}-letter`, n = 2;
        while (s.letters.some((l) => l.id === lid)) lid = `${created}-letter-${n++}`;
        const previous = [...s.letters].reverse().find((l) => l.status !== 'withdrawn' && l.text);
        s.letters.push({ id: lid, created, purposes: [], tier: s.familiarity || '', status: 'draft', text: previous?.text ?? '', destinations: [] });
        writeStudent(s);
        return json(res, 200, { ok: true, letter: lid });
      }
      if (sub === 'letter' && key && req.method === 'DELETE') {
        const s = readStudent(id);
        s.letters = s.letters.filter((l) => l.id !== key);
        writeStudent(s);
        return json(res, 200, { ok: true });
      }
      if (sub === 'upload' && req.method === 'POST') {
        const body = await readBody(req);
        const m = String(body.data ?? '').match(/^data:[^;]*;base64,(.*)$/);
        const name = safeName(String(body.name ?? '').replace(/\.[^.]+$/, '')) + (extname(String(body.name ?? '')).toLowerCase().replace(/[^.a-z0-9]/g, '') || '');
        if (!m || !name) throw new LettersError('Nothing to upload.');
        mkdirSync(join(dirOf(id), 'files'), { recursive: true });
        writeFileSync(join(dirOf(id), 'files', name), Buffer.from(m[1], 'base64'));
        return json(res, 200, { ok: true, name });
      }
      if (sub === 'open' && req.method === 'POST') {
        spawn('open', [dirOf(id)], { stdio: 'ignore', detached: true }).unref();
        return json(res, 200, { ok: true });
      }
    }
    return json(res, 404, { error: 'Unknown request' });
  } catch (e: any) {
    return json(res, e.status ?? 500, { error: e.message ?? String(e) });
  }
}
