// Reads a filled-in letter questionnaire (Word, PDF, RTF or text) into intake answers, for the
// dashboard's "Fill in from a questionnaire file". It understands the headings of Rasmus's own
// questionnaire (private/letters/questionnaire-letters.txt) and the online form's labels; the
// result only fills in the New request form, which he checks before saving. No AI: each heading
// is found in the text, and its answer is what follows it up to the next heading.
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname } from 'node:path';
import { tmpdir } from 'node:os';

/** the file's text: textutil for Word/RTF, PDFKit (via swift) for PDF */
export function textOf(name: string, data: Buffer) {
  const ext = extname(name).toLowerCase();
  if (ext === '.txt' || ext === '.md') return data.toString('utf8');
  const dir = mkdtempSync(join(tmpdir(), 'questionnaire-'));
  try {
    const file = join(dir, `q${ext}`);
    writeFileSync(file, data);
    if (ext === '.pdf') {
      const swift = join(dir, 'pdf.swift');
      writeFileSync(swift, 'import PDFKit\nprint(PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1]))?.string ?? "")\n');
      return execFileSync('swift', [swift, file], { encoding: 'utf8', maxBuffer: 32e6 });
    }
    if (['.docx', '.doc', '.rtf', '.odt', '.pages'].includes(ext)) return execFileSync('textutil', ['-convert', 'txt', '-stdout', file], { encoding: 'utf8', maxBuffer: 32e6 });
    throw new Error('Use a Word, PDF, RTF or text file.');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// headings, in any order; each maps to an answer (or a part of a course row)
const HEADINGS: [RegExp, string][] = [
  [/full name\s*:/i, 'full_name'],
  [/first name[^:\n]*:/i, 'first'],
  [/last name\s*:/i, 'last'],
  [/preferred (first )?name[^:\n]*:/i, 'preferred'],
  [/(preferred )?pronouns\s*:/i, 'pronouns'],
  [/(uoft |university )?e-?mail[^:\n]*:/i, 'email'],
  [/student (number|no\.?|id)\s*:/i, 'student_number'],
  [/graduate program\(s\)[^:\n]*:|programs?, scholarships or positions[^:\n]*:|applying to\s*:/i, 'applications'],
  [/overall gpa[^:\n]*:|cumulative gpa[^:\n]*:/i, 'gpa_cumulative'],
  [/most recent (term )?gpa[^:\n]*:/i, 'gpa_recent'],
  [/\b(lsat|mcat|gre|admission test)\b[^:\n]*:/i, 'tests'],
  [/which of my courses have you taken\??/i, '_courses'],
  [/course name\(s\) and code\(s\)\s*:|course code\s*:/i, 'course_code'],
  [/semester\s*\/\s*year\s*:|^\s*term\s*:/im, 'course_term'],
  [/final grade\(s\)\s*:|final grade\s*:/i, 'course_grade'],
  [/intended career path[^?\n]*\??/i, 'goals'],
  [/why did you choose this particular[^?\n]*\??|why these programs[^?\n]*\??/i, 'why'],
  [/what specific skills, strengths[^?\n]*\??|skills, strengths or qualities[^?\n]*\??/i, 'qualities'],
  [/have you worked with me outside[^?\n]*\??/i, 'worked_with_me'],
  [/are there any accomplishments or projects[^?\n]*\??/i, 'accomplishments'],
  [/particular challenges or obstacles[^?\n]*\??|challenges or obstacles you have overcome[^?\n]*\??/i, 'challenges'],
  [/what matters most to you[^?\n]*\??/i, 'emphasis'],
  [/is there anything else you would like me to know[^?\n]*\??|anything else i should know\??/i, 'other'],
];

/** drop the questionnaire's own instructions: "(Please provide …)" lines and "(Optional)" */
const clean = (s: string) => s.replace(/^\s*\((?:[^()]|\([^()]*\))*\)/, '').replace(/^\s*\((?:[^()]|\([^()]*\))*\)\s*$/gm, '').replace(/\n{3,}/g, '\n\n').trim();

/** short names students use for Canadian universities, matched at the start of a line */
const SHORT: [RegExp, string][] = [
  [/^(UofT|U of T|UTM|UTSC)\b/i, 'University of Toronto'], [/^(TMU|Toronto Metropolitan|Ryerson)\b/i, 'Toronto Metropolitan University'],
  [/^McGill\b/i, 'McGill University'], [/^Concordia\b/i, 'Concordia University'], [/^Guelph\b/i, 'University of Guelph'],
  [/^McMaster\b|^Mac\b/i, 'McMaster University'], [/^Queen[’']?s\b/i, 'Queen’s University'], [/^(Western|UWO)\b/i, 'Western University'],
  [/^York\b/i, 'York University'], [/^Carleton\b/i, 'Carleton University'], [/^(Ottawa|uOttawa)\b/i, 'University of Ottawa'],
  [/^Waterloo\b/i, 'University of Waterloo'], [/^(Laurier|WLU)\b/i, 'Wilfrid Laurier University'], [/^Brock\b/i, 'Brock University'],
  [/^Trent\b/i, 'Trent University'], [/^Laurentian\b/i, 'Laurentian University'], [/^Dalhousie\b/i, 'Dalhousie University'],
  [/^UBC\b/i, 'University of British Columbia'], [/^SFU\b/i, 'Simon Fraser University'], [/^UVic\b/i, 'University of Victoria'],
  [/^(Windsor)\b/i, 'University of Windsor'], [/^(Ontario Tech|UOIT)\b/i, 'Ontario Tech University'], [/^Lakehead\b/i, 'Lakehead University'],
];
const typeOf = (s: string) =>
  /\bJD\b|law/i.test(s) ? 'law-school' : /\bMD\b|medic|nursing|pharmac|dentist/i.test(s) ? 'medical-school'
    : /scholarship|award|grant|fellowship|SSHRC|NSERC|CGS|OGS/i.test(s) ? 'scholarship'
    : /\bMSW\b|\bMEd\b|social work|teacher|education/i.test(s) ? 'professional-program'
    : /\bjob\b|position|internship|employ/i.test(s) ? 'job' : 'graduate-school';

export function parseQuestionnaire(text: string) {
  const t = text.replace(/\r/g, '').replace(/ /g, ' ');
  // every heading occurrence, in document order
  const hits: { at: number; end: number; key: string }[] = [];
  for (const [re, key] of HEADINGS) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    for (const m of t.matchAll(g)) {
      // a question's opening words ("Do you have any …") belong to the heading, not the answer before
      const lineStart = t.lastIndexOf('\n', m.index! - 1) + 1;
      const before = t.slice(lineStart, m.index!);
      hits.push({ at: before.includes(':') ? m.index! : lineStart, end: m.index! + m[0].length, key });
    }
  }
  hits.sort((a, b) => a.at - b.at);
  // overlapping matches (e.g. "preferred pronouns" and "pronouns"): keep the first
  const marks = hits.filter((h, i) => !hits.slice(0, i).some((x) => h.at < x.end));
  const a: Record<string, any> = {};
  const courses: Record<string, string>[] = [];
  let found = 0;
  marks.forEach((h, i) => {
    const value = clean(t.slice(h.end, marks[i + 1]?.at ?? t.length));
    if (h.key.startsWith('course_')) {
      const part = h.key.slice(7);
      if (part === 'code' || !courses.length) courses.push({});
      if (value) courses.at(-1)![part] = value;
      return;
    }
    if (!value || h.key === '_courses') return;
    found++;
    a[h.key] = value;
  });

  const out: Record<string, any> = {};
  // names
  if (a.full_name) {
    const words = a.full_name.split(/\s+/);
    out.first = words.slice(0, -1).join(' ') || words[0];
    out.last = words.length > 1 ? words.at(-1) : '';
  }
  // short answers: the first line; long answers: everything
  for (const k of ['first', 'last', 'preferred', 'email', 'student_number', 'tests']) if (a[k]) out[k] = a[k].split('\n')[0].trim();
  for (const k of ['goals', 'why', 'qualities', 'challenges', 'emphasis', 'other']) if (a[k]) out[k] = a[k];
  if (a.pronouns) {
    const p = a.pronouns.toLowerCase();
    out.pronouns = /\bshe\b/.test(p) ? 'she/her' : /\bhe\b/.test(p) ? 'he/him' : /\bthey\b/.test(p) ? 'they/them' : 'other';
    if (out.pronouns === 'other') out.pronouns_other = a.pronouns;
  }
  for (const k of ['gpa_cumulative', 'gpa_recent']) { const n = String(a[k] ?? '').match(/\d\.\d{1,2}/)?.[0]; if (n) out[k] = n; }
  // programs: one per line (or separated by ";"), "Program, University" or "Program at University"
  if (a.applications) {
    // a PDF can lose its line breaks: a long single line is kept as one row to split by hand
    const lines = !a.applications.includes('\n') && a.applications.length > 90 ? [a.applications] : a.applications.split(/\n|;/);
    out.applications = lines.map((l: string) => l.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim()).filter((l: string) => l.length > 2).map((l: string) => {
      if (l.length > 90) return { type: typeOf(l), institution: l, program: '' };
      for (const [re, name] of SHORT) {
        const m = l.match(re);
        // "TMU Psychology Masters program" (but not "Toronto Metropolitan University …": handled below)
        if (m && !/^(?:[A-Z][\w’'.-]*\s+){0,3}(University|College)\b/.test(l)) return { type: typeOf(l), institution: name, program: l.slice(m[0].length).trim() };
      }
      const at = l.match(/^(.*?)\s+(?:at|@)\s+(.*)$/i);
      const comma = l.match(/^(.*?),\s*(.*)$/);
      // "Trent University Forensic Science Master's Program": the institution comes first
      const lead = l.match(/^((?:the )?(?:[A-Z][\w’'.-]*\s+){0,4}(?:University|College|Institute|Polytechnic)(?:\s+of(?:\s+(?!Master|Masters|Master’s|Master's|Doctor|MA\b|MSc\b|MSW\b|PhD\b)[A-Z][\w’'.-]*){1,3})?)\s+(.{2,})$/);
      const [program, institution] = at ? [at[1], at[2]] : lead && !comma ? [lead[2], lead[1]] : comma ? (/universit|college|school|institute/i.test(comma[2]) ? [comma[1], comma[2]] : [comma[2], comma[1]]) : ['', l];
      return { type: typeOf(l), institution: institution.trim(), program: program.trim() };
    });
  }
  // courses: the code is taken from "Introduction to Forensic Psychology (FSC220)" and the like
  const rows = courses.filter((c) => c.code || c.term || c.grade).map((c) => ({
    code: (c.code?.match(/\b[A-Z]{3}\s?\d{3}(?:H5)?\b/)?.[0] ?? c.code ?? '').replace(/\s/, '').replace(/H5$/, ''),
    term: c.term?.split('\n')[0].trim(), grade: c.grade?.split('\n')[0].trim(),
  })).filter((c) => c.code);
  if (rows.length) out.courses = rows;
  // worked with me: an answer starting "No" (or "N/A") means no
  if (a.worked_with_me) {
    if (/^(no\b|n\/a|none|not\b|never|i have not|i haven[’']?t|i did not|i didn[’']?t)/i.test(a.worked_with_me)) out.worked_with_me = 'no';
    else { out.worked_with_me = 'yes'; out.worked_with_me_details = a.worked_with_me.replace(/^yes[.,:;\s-]*/i, ''); }
  }
  // accomplishments are free text: one experience item to sort out in the draft
  if (a.accomplishments && !/^(n\/a|none|no)\.?$/i.test(a.accomplishments)) out.experience = [{ kind: 'other', description: a.accomplishments }];
  return { answers: out, found: found + rows.length };
}
