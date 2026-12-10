// Courses: the courses Rasmus teaches, by code, with a page per term linking to the syllabus,
// assignments, tests, student list, grades, slides and evaluations. The files stay in OneDrive:
// this module lists file names and asks macOS to open a file or folder. It never copies, moves or
// changes a course file, and reads only one kind: the "Final Grades" workbook, for the class
// averages (no student's name or mark leaves this module). private/courses.yaml (git-ignored) holds
// the list of courses and terms, each term's grading scheme, links chosen by hand, and notes; codes
// and titles come from data/teaching.yaml.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFileSync, writeFileSync, existsSync, statSync, readdirSync, realpathSync } from 'node:fs';
import { join, resolve, relative, sep } from 'node:path';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { execFile } from 'node:child_process';
import { parse, parseDocument } from 'yaml';
import { readSheet } from './xlsx.ts';

const CONFIG = join(process.cwd(), 'private', 'courses.yaml');
const TEACHING = join(process.cwd(), 'data', 'teaching.yaml');

/** one line of the grading scheme. `column` is its column (marks out of 100) in the grade workbook;
    `average` is a fixed class average, for past terms without such a workbook */
type SchemeItem = { item: string; weight: number; when?: string; column?: string; average?: number };
type Term = { id: string; label: string; folder: string; links?: Record<string, string[]>; notes?: string; scheme?: SchemeItem[]; result?: { average: number; students: number } };
type Course = { id: string; course: string; folder: string; terms: Term[] };
type Item = { path: string; name: string; kind: 'file' | 'folder' | 'missing'; online?: boolean; count?: number };

const fail = (status: number, message: string) => Object.assign(new Error(message), { status });

/** The rows on a term's page. `match` finds files and folders by name; with `files`, a matching
    folder is replaced by the files in it (one click to the syllabus, not to its folder). */
const ROWS: { id: string; label: string; match: RegExp; not?: RegExp; files?: boolean }[] = [
  { id: 'syllabus', label: 'Syllabus', match: /syllabus/i, files: true },
  { id: 'assignments', label: 'Assignments', match: /assignment/i, not: /how to grade/i },
  { id: 'tests', label: 'Tests', match: /^(tests?|quiz(zes)?|exams?|mid-?terms?)\b/i },
  { id: 'students', label: 'Student list', match: /^students$|roster|class ?list|student ?list|attendance/i, files: true },
  { id: 'grades', label: 'Grades', match: /(^|[^a-z])grades([^a-z]|$)/i, files: true },
  { id: 'slides', label: 'Lecture slides', match: /^(lecture slides|lectures|slides)$/i },
  { id: 'evaluations', label: 'Course evaluations', match: /course[ _]eval/i, files: true },
];

// ---------- the list of courses

function config(): { root: string; courses: Course[] } {
  if (!existsSync(CONFIG)) throw fail(500, 'The list of courses (private/courses.yaml) was not found.');
  const c = parse(readFileSync(CONFIG, 'utf8')) ?? {};
  return { root: String(c.root ?? '').replace(/^~(?=\/)/, homedir()), courses: c.courses ?? [] };
}

function find(courseId: string, termId: string) {
  const { root, courses } = config();
  const ci = courses.findIndex((c) => c.id === courseId);
  const ti = ci < 0 ? -1 : courses[ci].terms.findIndex((t) => t.id === termId);
  if (ti < 0) throw fail(404, 'No such course or term.');
  return { course: courses[ci], term: courses[ci].terms[ti], dir: join(root, courses[ci].folder), at: ['courses', ci, 'terms', ti] as (string | number)[] };
}

/** changes one field of a term; an undefined value removes it. Comments in the file are kept. */
function setTerm(at: (string | number)[], key: string[], value: unknown) {
  const doc = parseDocument(readFileSync(CONFIG, 'utf8'));
  if (value === undefined) doc.deleteIn([...at, ...key]);
  else doc.setIn([...at, ...key], key.length === 1 ? value : doc.createNode(value));
  writeFileSync(CONFIG, doc.toString({ lineWidth: 0 }));
}

function overview() {
  const teaching: any[] = parse(readFileSync(TEACHING, 'utf8')) ?? [];
  return config().courses.map((c) => {
    const t = teaching.find((x) => x.id === c.course);
    return { id: c.id, code: t?.code ?? c.id.toUpperCase(), title: t?.title ?? c.folder, terms: c.terms.map(({ id, label }) => ({ id, label })) };
  }).sort((a, b) => a.code.localeCompare(b.code) || a.title.localeCompare(b.title));
}

// ---------- files (paths are relative to the course's folder)

/** the full path, refused when it leads outside the course's folder */
function inside(dir: string, path: string) {
  const full = resolve(dir, path);
  const within = (base: string, p: string) => p === base || p.startsWith(base + sep);
  if (!within(resolve(dir), full) || (existsSync(full) && !within(realpathSync(dir), realpathSync(full)))) throw fail(400, 'That file is outside the course’s folder.');
  return full;
}

const visible = (name: string) => !name.startsWith('.') && !name.startsWith('~$') && name !== 'Icon\r';

function names(full: string) {
  try { return readdirSync(full).filter(visible).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })); }
  catch (e: any) {
    if (e.code === 'ENOENT') throw fail(404, `The folder was not found: ${full}. It may have been moved or renamed.`);
    if (e.code === 'EPERM' || e.code === 'EACCES') throw fail(403, 'macOS did not let the dashboard read the OneDrive folder. Allow it under System Settings › Privacy & Security › Files and Folders.');
    throw e;
  }
}

function item(dir: string, path: string): Item {
  const full = inside(dir, path);
  const name = path.split('/').pop() ?? path;
  const st = statSync(full, { throwIfNoEntry: false });
  if (!st) return { path, name, kind: 'missing' };
  if (st.isDirectory()) return { path, name, kind: 'folder', count: names(full).length };
  return { path, name, kind: 'file', online: st.size > 0 && st.blocks === 0 }; // in OneDrive, not downloaded
}

const list = (dir: string, path: string) => names(inside(dir, path)).map((n) => item(dir, path ? `${path}/${n}` : n));

/** the links found by name in the term's folder */
function suggest(dir: string, top: Item[], row: (typeof ROWS)[number]): Item[] {
  return top.filter((x) => row.match.test(x.name) && !row.not?.test(x.name)).flatMap((x) => {
    if (x.kind !== 'folder' || !row.files) return [x];
    const all = list(dir, x.path);
    const named = all.filter((y) => row.match.test(y.name));
    return named.length ? named : all;
  });
}

async function termPage(courseId: string, termId: string) {
  const { term, dir } = find(courseId, termId);
  const top = list(dir, term.folder);
  const rows = ROWS.map((r) => {
    const chosen = term.links?.[r.id];
    return { id: r.id, label: r.label, chosen: !!chosen, items: chosen ? chosen.map((p) => item(dir, p)) : suggest(dir, top, r) };
  });
  return { folder: term.folder, notes: term.notes ?? '', rows, overview: await gradeOverview(dir, term, rows.find((r) => r.id === 'grades')!.items) };
}

// ---------- the overview: grading scheme and class averages

/** the University of Toronto's scale: lowest percentage, letter grade, grade point value */
const SCALE: [number, string, number][] = [[90, 'A+', 4], [85, 'A', 4], [80, 'A−', 3.7], [77, 'B+', 3.3], [73, 'B', 3], [70, 'B−', 2.7], [67, 'C+', 2.3], [63, 'C', 2], [60, 'C−', 1.7], [57, 'D+', 1.3], [53, 'D', 1], [50, 'D−', 0.7], [0, 'F', 0]];

/** class averages from the "Final grades" sheet: a header row, then one row per student up to the first empty row */
function averages(file: Uint8Array, scheme: SchemeItem[]) {
  const sheet = readSheet(file, 'Final grades');
  if (!sheet?.length) throw new Error('it has no sheet called “Final grades”');
  const end = sheet.findIndex((r, i) => i > 0 && !r[0]);
  const students = sheet.slice(1, end < 0 ? undefined : end);
  if (!students.length) throw new Error('it lists no students');
  const mean = (header: string) => {
    const c = sheet[0].indexOf(header);
    if (c < 0) throw new Error(`the column “${header}” is missing`);
    const marks = students.map((r) => r[c]);
    if (!marks.every((m) => typeof m === 'number' && Number.isFinite(m))) throw new Error(`the column “${header}” has a cell that is not a number`);
    return (marks as number[]).reduce((a, b) => a + b, 0) / marks.length;
  };
  const note = sheet[0].indexOf('Note');
  return {
    average: mean('Final grade'), students: students.length,
    provisional: students.filter((r) => /^provisional/i.test(String(r[note] ?? ''))).length,
    items: scheme.map((s) => (s.column ? mean(s.column) : undefined)),
  };
}

async function gradeOverview(dir: string, term: Term, grades: Item[]) {
  if (!term.scheme?.length) return null;
  const out = {
    scheme: term.scheme.map(({ item: name, weight, when, average }) => ({ item: name, weight, when, average })),
    result: null as null | { average: number; letter: string; gpa: number; students: number; provisional: number; draft: boolean }, problem: '',
  };
  const add = (r: { average: number; students: number }, provisional = 0, draft = false) => {
    const [, letter, gpa] = SCALE.find(([from]) => Math.round(r.average) >= from)!;
    out.result = { average: r.average, letter, gpa, students: r.students, provisional, draft };
  };
  if (term.result) { add(term.result); return out; }
  // the newest "Final Grades ….xlsx" among the term's grade files, so a renamed or newer version is picked up
  const book = grades.filter((x) => x.kind === 'file' && /final.?grades.*\.xlsx$/i.test(x.name))
    .sort((a, b) => statSync(inside(dir, b.path)).mtimeMs - statSync(inside(dir, a.path)).mtimeMs)[0];
  if (!book) return out;
  try {
    const a = averages(await readFile(inside(dir, book.path)), term.scheme);
    add(a, a.provisional, /draft/i.test(book.name));
    out.scheme.forEach((s, i) => { s.average = a.items[i]; });
  } catch (e: any) { out.problem = `The averages could not be read from ${book.name}: ${e.message}.`; }
  return out;
}

// ---------- requests: /api/courses, /api/courses/<course>/<term>[/browse|open|links|notes]

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};
async function readBody(req: IncomingMessage): Promise<any> {
  // JSON only: another website open in the browser cannot send this type here
  if (!req.headers['content-type']?.startsWith('application/json')) throw fail(415, 'Expected JSON.');
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw fail(400, 'Bad JSON'); }
}

export async function handle(req: IncomingMessage, res: ServerResponse, parts: string[]) {
  try {
    const [, , courseId, termId, what] = parts;
    if (!courseId && req.method === 'GET') return json(res, 200, { courses: overview() });
    if (courseId && termId) {
      const { dir, at } = find(courseId, termId);
      if (!what && req.method === 'GET') return json(res, 200, await termPage(courseId, termId));
      if (what === 'browse' && req.method === 'GET') {
        const path = relative(resolve(dir), inside(dir, new URL(req.url ?? '', 'http://localhost').searchParams.get('path') ?? ''));
        return json(res, 200, { path, items: list(dir, path) });
      }
      const b = await readBody(req);
      if (what === 'open' && req.method === 'POST') {
        const full = inside(dir, String(b.path ?? ''));
        if (!existsSync(full)) throw fail(404, 'The file was not found. It may have been moved or renamed.');
        await new Promise<void>((ok, no) => execFile('open', [full], (err) => (err ? no(fail(500, 'macOS could not open the file.')) : ok())));
        return json(res, 200, { ok: true });
      }
      if (what === 'links' && req.method === 'PUT') {
        if (!ROWS.some((r) => r.id === b.row)) throw fail(400, 'No such row.');
        if (b.paths !== null && !Array.isArray(b.paths)) throw fail(400, 'No links given.');
        const paths = b.paths?.map((p: unknown) => { inside(dir, String(p)); return String(p); });
        setTerm(at, ['links', b.row], paths); // null: back to the links found by name
        return json(res, 200, { ok: true });
      }
      if (what === 'notes' && req.method === 'PUT') {
        setTerm(at, ['notes'], String(b.text ?? '').trim() || undefined);
        return json(res, 200, { ok: true });
      }
    }
    return json(res, 404, { error: 'Not found' });
  } catch (e: any) {
    return json(res, e.status ?? 500, { error: e.message });
  }
}
