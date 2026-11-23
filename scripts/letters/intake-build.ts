// Writes workers/letters-intake/src/config.json for the intake form: the questions (from
// scripts/cv-app/letters-form.ts), the course list (from data/teaching.yaml) and the contact email
// (from data/profile.yaml). Nothing private: the form is public. Run before deploying the Worker
// (`npm run deploy` in workers/letters-intake does it).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { questions, purposes } from '../cv-app/letters-form.ts';

const root = join(import.meta.dirname, '..', '..');
const teaching = parse(readFileSync(join(root, 'data', 'teaching.yaml'), 'utf8')) ?? [];
const profile = parse(readFileSync(join(root, 'data', 'profile.yaml'), 'utf8'));
const courses: { code: string; title: string }[] = [];
for (const c of teaching) {
  if (!c.code || courses.some((x) => x.code === c.code)) continue;
  courses.push({ code: c.code, title: String(c.title).replace(/\*/g, '') });
}
courses.sort((a, b) => a.code.localeCompare(b.code));
const config = { questions, purposes, courses, email: profile.email, name: profile.name };
writeFileSync(join(root, 'workers', 'letters-intake', 'src', 'config.json'), JSON.stringify(config, null, 2) + '\n');
console.log(`Intake form config: ${questions.length} questions, ${courses.length} courses.`);
