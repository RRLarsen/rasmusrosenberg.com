// One-off import of past letters of recommendation into the Letters module.
//   node scripts/letters/import-letters.ts [--since 2024-11-22] [--write]
// Reads private/letters/import/ (Word and PDF files, named "Surname, Destination"), groups the
// files by student and application round, and creates student records with imported letters:
// the letter text (for reuse in repeat letters), the destinations (from the file names), the
// date (the file's modification date), and a copy of each file in the student's folder.
// Without --write it only prints what it would do. Students that already exist are skipped.
import { readdirSync, statSync, copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { safeName } from '../cv-app/letters-form.ts';
import { writeStudent, allStudents, type Student, type Letter } from '../cv-app/letters.ts';

const args = process.argv.slice(2);
const since = args[args.indexOf('--since') + 1] && args.includes('--since') ? args[args.indexOf('--since') + 1] : '2024-11-22';
const write = args.includes('--write');
const SRC = join(process.cwd(), 'private', 'letters', 'import');
const STUDENTS = join(process.cwd(), 'private', 'letters', 'students');

// ---------- files

const day = (d: Date) => d.toLocaleDateString('en-CA');
const files = readdirSync(SRC).filter((f) => /\.(docx|pdf)$/i.test(f)).map((f) => ({ name: f, path: join(SRC, f), date: day(statSync(join(SRC, f)).mtime) }))
  .filter((f) => f.date >= since);

// one entry per letter (Word and PDF versions of the same name together)
const byBase = new Map<string, { base: string; docx?: string; pdf?: string; date: string }>();
const keyOf = (base: string) => base.toLowerCase().replace(/\b20\d\d\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
for (const f of files) {
  const base = f.name.replace(/\.(docx|pdf)$/i, '');
  const k = `${keyOf(base)}|${f.date.slice(0, 7)}`;
  const e = byBase.get(k) ?? { base, date: f.date };
  if (/\.docx$/i.test(f.name)) e.docx = f.path; else e.pdf = f.path;
  if (f.date > e.date) e.date = f.date;
  byBase.set(k, e);
}

// ---------- text

function docxText(p: string) { return execFileSync('textutil', ['-convert', 'txt', '-stdout', p], { encoding: 'utf8' }); }
const pdfOnly = [...byBase.values()].filter((e) => e.pdf);
const pdfTexts = new Map<string, string>();
if (pdfOnly.length) {
  const swift = join(tmpdir(), `pdftext-${process.pid}.swift`);
  writeFileSync(swift, 'import PDFKit\nfor p in CommandLine.arguments.dropFirst() { print("\\u{1}" + p); print(PDFDocument(url: URL(fileURLWithPath: p))?.string ?? "") }\n');
  const out = execFileSync('swift', [swift, ...pdfOnly.map((e) => e.pdf!)], { encoding: 'utf8', maxBuffer: 64e6 });
  for (const chunk of out.split('\u0001').slice(1)) { const nl = chunk.indexOf('\n'); pdfTexts.set(chunk.slice(0, nl), chunk.slice(nl + 1)); }
}
/** does the letter's opening name this surname? (a Word file may hold another student's letter) */
const aboutStudent = (t: string, surname: string) => new RegExp(`\\b${surname.replace(/[^A-Za-z -]/g, '')}\\b`, 'i').test((t.match(/(?:in support of|recommendation for)[^\n]{0,120}/)?.[0] ?? t.slice(0, 1500)));
/** the Word text, unless that file does not mention the student (an overwritten copy); then the PDF */
const textOf = (e: { base: string; docx?: string; pdf?: string }, surname: string) => {
  const pdf = e.pdf ? pdfTexts.get(e.pdf) ?? '' : '';
  if (!e.docx) return pdf;
  const docx = docxText(e.docx);
  if (pdf && !aboutStudent(docx, surname)) { console.log(`note: ${basename(e.docx)} does not mention ${surname}; using the PDF`); return pdf; }
  return docx;
};

/** the letter's body: from the salutation or RE line to the closing, with the letterhead removed */
function body(t: string) {
  const lines = t.replace(/\r/g, '').split('\n');
  let start = lines.findIndex((l) => /^(to whom|dear )/i.test(l.trim()));
  if (start < 0) start = lines.findIndex((l) => /^RE:/i.test(l.trim()));
  let end = lines.findIndex((l, i) => i > start && /^(sincerely|best regards|kind regards|yours (truly|sincerely))/i.test(l.trim()));
  if (end < 0) end = lines.length;
  const para = lines.slice(start + 1, end).map((l) => l.trim());
  // PDFs break lines inside paragraphs: rejoin lines unless a line ends a sentence and the next starts a new one
  const out: string[] = [];
  for (const l of para) {
    if (!l) { if (out.length && out.at(-1) !== '') out.push(''); continue; }
    if (/^\d{1,2}\s*$/.test(l)) continue; // page numbers
    if (/^[•\u2022-]\s*/.test(l)) { out.push(`- ${l.replace(/^[••-]\s*/, '')}`); continue; }
    if (out.length && out.at(-1) !== '' && !/[.:!?”"]$/.test(out.at(-1)!)) out[out.length - 1] += ` ${l}`;
    else out.push(l);
  }
  return out.join('\n\n').replace(/\n\n\n+/g, '\n\n').replace(/^- /gm, '- ').trim();
}

// ---------- names, destinations, purposes

const ABBR: Record<string, string> = { UofT: 'University of Toronto', UTSC: 'University of Toronto Scarborough', TMU: 'Toronto Metropolitan University', SFU: 'Simon Fraser University', UBC: 'University of British Columbia', UVic: 'University of Victoria', OLAS: 'Ontario law schools (OLSAS)', OLSAS: 'Ontario law schools (OLSAS)', 'O Tech': 'Ontario Tech University', 'Ontario Tech': 'Ontario Tech University', SiUK: 'SI-UK', McGill: 'McGill University', McMaster: 'McMaster University', Brock: 'Brock University', Carleton: 'Carleton University', Dalhousie: 'Dalhousie University', Trent: 'Trent University', NSERC: 'NSERC', SSHRC: 'SSHRC', CGRS: 'SSHRC CGS-R' };

/** surname guess from the file name: the part before the first comma, underscore or space */
const surnameOf = (base: string) => base.split(/[,_]| (?=[A-Z]{2,}|UofT|King|Grad|letter|Ontario|SOntario|Carleton|Saint|McMaster|McGill|TMU|UBC|UVic|UTSC|Trent|Brock|Dalhousie|Hamad|Reference|OLAS|OLSAS|SFU|Med|Rotman|CGRS)/)[0].trim();

/** "RE: Letter of Recommendation for Ms. Yitong (Tristy) Liu" → first, last, preferred */
function nameFromText(t: string, surname: string) {
  const sur = surname.toLowerCase();
  const lines = [
    t.match(/(?:in support of|recommendation for)\s+([^\n]{3,80})/)?.[1].replace(/[’']s\b.*$/, '').replace(/,.*$/, '').replace(/\s+(who|and|in|as)\b.*$/, ''),
    t.match(/^\s*RE:[^\n]*/im)?.[0].replace(/^\s*RE:\s*/i, '').replace(/^(reference letter|letter of recommendation|letter of reference)\s*(for|,|of)?\s*/i, ''),
  ].filter(Boolean) as string[];
  for (let line of lines) {
    line = line.replace(/^(?:Ms|Mr|Mx|Dr)\.?\s+/, '').replace(/[.,;]+$/, '').trim();
    // "DeborahYahaya-Joe": a missing space before the surname
    const i = line.toLowerCase().indexOf(sur);
    if (i > 0 && line[i - 1] !== ' ') line = `${line.slice(0, i)} ${line.slice(i)}`;
    const words = line.split(/\s+/);
    if (words.length < 2 || words.length > 6 || !words.every((w) => /^[A-Z“"(]|^(da|de|van|von|der|le)$/.test(w))) continue;
    const at = line.toLowerCase().lastIndexOf(sur);
    let first: string, last: string;
    if (at > 0) { first = line.slice(0, at).trim(); last = line.slice(at).trim(); }
    else if (at === 0) { first = words[0]; last = words.slice(1).join(' '); } // the file is named by first name
    else { first = words.slice(0, -1).join(' '); last = words.at(-1)!; }
    const nick = first.match(/[“"(]([^”")]+)[”")]/)?.[1];
    const plainFirst = first.replace(/\s*[“"(][^”")]+[”")]\s*/, ' ').replace(/\s+/g, ' ').trim();
    return { first: plainFirst, last, preferred: nick };
  }
  return null;
}

function destinationOf(base: string, surname: string) {
  let rest = base.slice(base.indexOf(surname) + surname.length).replace(/^[\s,_]+/, '');
  rest = rest.replace(/\b(Letter of Recommendation|Letter|letter|Template)\b/g, '').replace(/\b20\d\d\b/g, '').replace(/[_,]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!rest || /^(Grad Application|Generic)$/i.test(rest)) return { institution: '', program: rest };
  const known = Object.keys(ABBR).sort((a, b) => b.length - a.length).find((k) => new RegExp(`^S?${k}\\b`).test(rest));
  if (known) return { institution: ABBR[known], program: rest.replace(new RegExp(`^S?${known}\\b`), '').trim() };
  return { institution: rest, program: '' };
}

function purposeOf(t: string, base: string) {
  const b = body(t);
  const x = `${base}\n${t.match(/^\s*RE:[^\n]*/im)?.[0] ?? ''}\n${b.split(/\n\n/).slice(0, 2).join('\n')}`;
  if (/scholarship|SSHRC|NSERC|\bOGS\b|\bCGS|CGRS|Fox Scholar|award/i.test(x)) return 'scholarship';
  if (/\bJD\b|law school|OLSAS|OLAS|law program|legal education/i.test(x)) return 'law-school';
  if (/reference check|employment|law firm|summer student|position at/i.test(x) && !/program/i.test(x)) return 'job';
  if (/\bMSW\b|\bMEd\b|social work|teacher/i.test(x)) return 'professional-program';
  if (/Pathways|PREP|research program/i.test(x)) return 'research-position';
  return 'graduate-school';
}

const pronounsOf = (t: string) => {
  const c = (re: RegExp) => (t.match(re) ?? []).length;
  const she = c(/\b(she|her|hers)\b/gi), he = c(/\b(he|him|his)\b/gi), they = c(/\b(they|them|their)\b/gi);
  return she >= he && she >= they && she > 1 ? 'she/her' : he >= they && he > 1 ? 'he/him' : they > 2 ? 'they/them' : '';
};
const tierOf = (words: number) => (words < 250 ? 'none' : words < 560 ? 'some' : 'well');

// ---------- build records

type Item = { base: string; date: string; docx?: string; pdf?: string; text: string; surname: string; dest: { institution: string; program: string } };
const items: Item[] = [...byBase.values()].map((e) => {
  const surname = surnameOf(e.base);
  return { ...e, text: textOf(e, surname), surname, dest: destinationOf(e.base, surname) };
});

const groups = new Map<string, Item[]>();
for (const it of items) {
  const k = it.surname.toLowerCase();
  groups.set(k, [...(groups.get(k) ?? []), it]);
}

const existing = new Set(allStudents().map((s) => s.last.toLowerCase()));
const planned: { s: Student; its: Item[] }[] = [];
for (const [, its] of groups) {
  its.sort((a, b) => a.date.localeCompare(b.date));
  const withName = its.map((i) => nameFromText(i.text, i.surname)).find(Boolean);
  const first = withName?.first ?? '';
  const last = withName?.last ?? its[0].surname;
  const preferred = withName?.preferred;
  if (existing.has(last.toLowerCase())) { console.log(`skip ${last}: already in Letters`); continue; }
  const id = [safeName(last), safeName(first)].filter(Boolean).join('_') || safeName(its[0].surname);
  // application rounds: files within 150 days of the round's first file
  const rounds: Item[][] = [];
  for (const it of its) { const r = rounds.at(-1); if (r && (Date.parse(it.date) - Date.parse(r[0].date)) / 864e5 < 150) r.push(it); else rounds.push([it]); }
  const allText = its.map((i) => i.text).join('\n');
  const letters: Letter[] = rounds.map((r) => {
    const longest = r.reduce((a, b) => (body(b.text).length > body(a.text).length ? b : a));
    const text = body(longest.text);
    const purposes = [...new Set(r.map((i) => purposeOf(i.text, i.base)))];
    return {
      id: `${r[0].date}-imported`, created: r[0].date, purposes, tier: tierOf(text.split(/\s+/).length) as any, status: 'final', imported: true, text,
      destinations: r.filter((i, n) => r.findIndex((j) => j.dest.institution === i.dest.institution && j.dest.program === i.dest.program) === n || !i.dest.institution).map((i) => ({ institution: i.dest.institution || undefined, program: i.dest.program || undefined, submitted: i.date, pdf: `imported/${safeName(i.base)}${extname(i.pdf ?? i.docx!)}` })),
      files: r.map((i) => `imported/${safeName(i.base)}${extname(i.pdf ?? i.docx!)}`),
      note: 'Imported from your earlier letters. Destinations come from the file names, the dates from the files, and every copy is assumed sent on that date.',
    };
  });
  const codes = [...new Set(allText.match(/\bFSC\s?\d{3}\b|\bPHL\s?\d{3}\b/g) ?? [])].map((c) => c.replace(/\s/, ''));
  const s: Student = { id, first, last, preferred, pronouns: pronounsOf(allText), familiarity: letters.at(-1)!.tier, courses: codes.map((code) => ({ code })), notes: '', intakes: [], letters };
  planned.push({ s, its });
  console.log(`${id.padEnd(28)} ${first ? '' : '(first name not found) '}${letters.length} letter(s): ${letters.map((l) => `${l.created} [${l.tier}, ${l.purposes.join('/')}] → ${l.destinations.map((d) => [d.institution, d.program].filter(Boolean).join(' ') || '(general)').join('; ')}`).join(' | ')}`);
}

console.log(`\n${planned.length} students, ${planned.reduce((n, p) => n + p.s.letters.length, 0)} letters, ${items.length} files since ${since}.`);
if (!write) { console.log('Dry run: nothing written. Add --write to import.'); process.exit(0); }

for (const { s, its } of planned) {
  writeStudent(s);
  const dir = join(STUDENTS, s.id, 'imported');
  mkdirSync(dir, { recursive: true });
  for (const it of its) {
    const src = it.pdf ?? it.docx!;
    const dest = join(dir, `${safeName(it.base)}${extname(src)}`);
    if (!existsSync(dest)) copyFileSync(src, dest);
  }
}
console.log(`Imported into ${STUDENTS}.`);
