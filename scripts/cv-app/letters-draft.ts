// Drafts a letter from the student's record and latest intake answers, in one of three layers
// modelled on Rasmus's own letters, each building on the one before:
//   none  – "I don't know the student well": short, factual, says so plainly
//   some  – adds known-since, office-hours conversations, chosen experience (attested or as reported)
//   well  – adds the ranking (if chosen) and the strongest qualities paragraph and closing
// The wording lives in editable templates: one per layer plus shared phrases (quality sentences
// by course grade, further education, office hours). Defaults are below; Rasmus's own versions are
// kept in private/letters/templates/ and edited on the dashboard's Templates page.
// In a template, {name} fills in a value (see FILLS); a paragraph that ends up empty is dropped.
// No AI. Where the student's own words are needed, the draft quotes them inside [[ … ]] for
// Rasmus to rewrite; a PDF is not made while any [[ ]] remains. {program} stays in the draft and
// is replaced in each PDF by that destination ("the MA in Psychology at Carleton University").
import { purposes } from './letters-form.ts';

export type Tier = 'none' | 'some' | 'well';
export type Course = { code: string; title?: string; term?: string; grade?: string; class_average?: string };
export type Experience = { kind?: string; role?: string; organization?: string; dates?: string; description?: string };
export type Choices = {
  /** per experience item (by index in the latest intake): leave out, attest, or relay as reported */
  experience?: Record<string, 'omit' | 'attest' | 'reported'>;
  /** include the student's own text for these answers (in [[ ]] to rewrite) */
  include?: string[];
  ranking?: '' | 'top 1%' | 'top 5%' | 'top 10%' | 'top 25%';
};
export type Templates = { none: string; some: string; well: string; phrases: Record<string, string> };

// ---------- the default wording

export const DEFAULT_PHRASES: Record<string, string> = {
  quality_excellent: '{Poss} work in the {course_word} was of excellent quality, and I believe {subj} {is} well prepared for {for_what}.',
  quality_good: '{Poss} work in the {course_word} was of good quality, and I believe {subj} {has} the potential to do well in {for_what}.',
  quality_sound: '{Poss} work in the {course_word} was of sound quality, and I believe {for_what} would give {obj} the opportunity to develop {poss} abilities further.',
  further_education: 'I make a point of supporting students who choose to pursue further education, as that decision in itself shows a willingness to learn.',
  office_hours: 'Although I have not worked with {first} outside the classroom, {subj} {has} on occasion approached me during office hours to discuss topics from the {course_word}. These conversations showed genuine curiosity and a willingness to learn, and {poss} work has left me with a positive impression of {poss} abilities.',
  office_hours_worked_together: '{Subj} {has} also approached me during office hours to discuss topics from the {course_word}, which shows genuine curiosity and a willingness to learn.',
};

export const DEFAULT_TEMPLATES: Record<Tier, string> = {
  none: `I am writing in support of {full}’s application to {program}. I know {first} as a former student in my {course_word} at the University of Toronto Mississauga.

{grades} {gpa}

I have not had the opportunity to get to know {first} personally, and my assessment is therefore based on {poss} academic performance in my {course_word}. {quality}

{further_education} I am pleased to support {poss} application and would be happy to answer any questions or provide further information if needed.`,

  some: `It is my pleasure to write this letter in support of {full}’s application to {program}.

I have known {first}{since}, {known_how} at UTM. {grades} {gpa} {tests} {quality}

{worked_together}

{office_hours}

{experience}

{quotes}

When I weigh a student’s potential for {for_what}, I look for open-mindedness, curiosity, and attention to detail. On the evidence of {poss} work in my {course_word}, I believe {first} has these qualities.

{further_education} Altogether, I have a positive impression of {first}’s academic abilities and am pleased to support {poss} application to {program}.

Should you require further information, please do not hesitate to contact me.`,

  well: `It is with great pleasure that I write this letter in support of {full}’s application to {program}.

{ranking}

I have known {first}{since}, {known_how} at UTM. {grades} {gpa} {tests} {quality}

{worked_together}

{office_hours}

{experience}

{quotes}

When I weigh a student’s potential for {for_what}, I look for open-mindedness, curiosity, attention to detail, and, most importantly, a willingness to work hard to achieve one’s ambitions. I can say without hesitation that {first} possesses all of these qualities.

{further_education} Altogether, I find no reason why I should hesitate to recommend {first}’s application to {program}, and it is with sincere gratification that I give {obj} my warmest recommendation.

Should you require further information, please do not hesitate to contact me.`,
};

/** the fill-ins a template can use, with what each becomes (shown on the Templates page) */
export const FILLS: { name: string; means: string }[] = [
  { name: 'full', means: 'full name, e.g. “Sam (Samantha) Example”' },
  { name: 'first', means: 'first (or preferred) name' },
  { name: 'program', means: 'the destination, filled in each PDF: “the MA in Psychology at Carleton University”' },
  { name: 'subj / Subj', means: 'she, he, they (capitalised: She …)' },
  { name: 'obj', means: 'her, him, them' },
  { name: 'poss / Poss', means: 'her, his, their (capitalised: Her …)' },
  { name: 'has / is', means: 'has or have, is or are, to agree with the pronoun' },
  { name: 'course_word', means: '“course” or “courses”' },
  { name: 'for_what', means: 'what they apply for: “graduate study”, “law school” …' },
  { name: 'since', means: '“ since Fall 2023” (from the earliest course term), or nothing' },
  { name: 'known_how', means: '“primarily through her enrollment in two of my courses” or “both in my classes and outside the classroom”' },
  { name: 'grades', means: 'the courses with you, terms, grades and class averages' },
  { name: 'gpa', means: '“She reports a cumulative GPA of …” (if given)' },
  { name: 'tests', means: 'admission test results (if given)' },
  { name: 'quality', means: 'the quality sentence for their grade in your course(s): excellent 90%+, good 80%+, sound below' },
  { name: 'further_education', means: 'the further-education sentence' },
  { name: 'office_hours', means: 'the office-hours sentence (the version for students you have worked with, if so)' },
  { name: 'worked_together', means: 'a paragraph on your work together (only if you have worked together)' },
  { name: 'experience', means: 'experience you attest to or relay as reported (as chosen when drafting)' },
  { name: 'quotes', means: 'their own answers you chose to quote, in [[ ]] to rewrite' },
  { name: 'ranking', means: 'the ranking paragraph (only if you choose a ranking)' },
];

// ---------- helpers

type Pron = { subj: string; obj: string; poss: string; plural: boolean };
const PRONOUNS: Record<string, Pron> = {
  'she/her': { subj: 'she', obj: 'her', poss: 'her', plural: false },
  'he/him': { subj: 'he', obj: 'him', poss: 'his', plural: false },
  'they/them': { subj: 'they', obj: 'them', poss: 'their', plural: true },
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (xs: string[]) => (xs.length < 3 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')}, and ${xs.at(-1)}`);
const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];

/** the percentage in a grade like "A- (84%)" or "84", if any */
export const percentOf = (grade?: string) => {
  const m = String(grade ?? '').match(/(\d{2,3}(?:\.\d+)?)\s*%?/);
  const n = m ? Number(m[1]) : NaN;
  return n >= 0 && n <= 100 ? n : undefined;
};
/** a grade as a percentage; a bare UofT letter grade counts by its band (A+ 90, A 85, A- 80, B+ 77 …) */
const LETTER: Record<string, number> = { 'A+': 90, A: 85, 'A-': 80, 'B+': 77, B: 73, 'B-': 70, 'C+': 67, C: 63, 'C-': 60, 'D+': 57, D: 53, 'D-': 50, F: 0 };
const gradeValue = (g?: string) => percentOf(g) ?? LETTER[String(g ?? '').trim().match(/^[A-DF][+-]?/i)?.[0].toUpperCase() ?? ''];

/** replace {name} fill-ins; unknown names are left as they are (so they show up in the draft) */
const fill = (text: string, values: Record<string, string>) => text.replace(/\{([A-Za-z_]+)\}/g, (m, k) => (k in values ? values[k] : m));

// ---------- the draft

export function makeDraft(opts: {
  tier: Tier;
  student: { first: string; last: string; preferred?: string; pronouns?: string; courses?: Course[] };
  answers: Record<string, any>;
  purposes: string[];
  choices?: Choices;
  settings: { student_count?: string };
  courseTitles: Record<string, string>;
  templates?: Partial<Templates>;
}) {
  const { tier, student, answers: a, choices = {} } = opts;
  const templates = { ...DEFAULT_TEMPLATES, ...opts.templates, phrases: { ...DEFAULT_PHRASES, ...opts.templates?.phrases } } as Templates;
  const p = PRONOUNS[student.pronouns ?? ''] ?? PRONOUNS['they/them'];
  const first = student.preferred || student.first;
  const full = student.preferred && student.preferred !== student.first ? `${student.preferred} (${student.first}) ${student.last}` : `${student.first} ${student.last}`;
  const purpose = purposes.find((x) => x.id === opts.purposes[0]) ?? purposes.find((x) => x.id === 'graduate-school')!;
  const forWhat = purpose.id === 'graduate-school' ? 'graduate study' : purpose.phrase;
  const worked = a.worked_with_me === 'yes';

  // courses, with titles from teaching.yaml
  const courses = (student.courses ?? []).filter((c) => c.code).map((c) => ({ ...c, code: c.code.toUpperCase().replace(/H5$/, ''), title: c.title || opts.courseTitles[c.code.toUpperCase().replace(/H5$/, '')] }));
  const named = (c: Course) => (c.title ? `${c.title} (${c.code})` : c.code);
  const terms = courses.map((c) => c.term).filter(Boolean) as string[];
  const since = terms.length ? [...terms].sort((x, y) => termKey(x) - termKey(y))[0] : '';
  const courseWord = courses.length > 1 ? 'courses' : 'course';

  // quality: the average grade in Rasmus's course(s): excellent 90+, good 80+, sound below
  const values = courses.map((c) => gradeValue(c.grade)).filter((n): n is number => n !== undefined);
  const avg = values.length ? values.reduce((s, n) => s + n, 0) / values.length : undefined;
  const qualityKey = avg === undefined ? '' : avg >= 90 ? 'quality_excellent' : avg >= 80 ? 'quality_good' : 'quality_sound';

  const courseSentence = (c: Course) => {
    const g = !c.grade ? '' : /^[A-F]/i.test(c.grade) ? `, earning ${/^[AF]/i.test(c.grade) ? 'an' : 'a'} ${c.grade}` : `, earning a grade of ${c.grade}`;
    const above = c.grade && c.class_average ? `, above the class average of ${c.class_average}` : '';
    return `${named(c)}${c.term ? ` in ${c.term}` : ''}${g}${above}`;
  };
  // course phrases contain commas, so two of them are joined with ", and" too
  const courseList = () => (courses.length === 2 ? courses.map(courseSentence).join(', and ') : list(courses.map(courseSentence)));
  const counted = tier !== 'none' && !worked && courses.length > 1; // "two of my courses" was said just before
  const grades = !courses.length ? `[[Which of my courses did ${first} take, and with what results?]]`
    : courses.length === 1 || counted ? `${counted ? cap(p.subj) : first} completed ${courseList()}.`
    : `${first} completed ${words[courses.length] ?? courses.length} of my courses: ${courseList()}.`;
  const gpaNum = Number(a.gpa_cumulative) || 0;
  const gpa = !a.gpa_cumulative ? '' : `${cap(p.subj)} ${p.plural ? 'report' : 'reports'} a cumulative GPA of ${a.gpa_cumulative}${a.gpa_recent && Number(a.gpa_recent) > gpaNum ? `, with a most recent term GPA of ${a.gpa_recent}` : ''}.`;
  const tests = a.tests ? `${cap(p.subj)} ${p.plural ? 'report' : 'reports'} the following admission test results: ${a.tests}.` : '';
  const quote = (label: string, text?: string) => (text && String(text).trim() ? `[[${label}: “${String(text).trim().replace(/\s+/g, ' ')}”]]` : '');

  // experience: attested, relayed as reported, or free text (no role to name)
  const experienceItems: Experience[] = Array.isArray(a.experience) ? a.experience : [];
  const chosen = (how: 'attest' | 'reported') => experienceItems.map((x, i) => ({ x, how: choices.experience?.[i] ?? (tier === 'none' ? 'omit' : 'reported') })).filter((e) => e.how === how).map((e) => e.x);
  const article = (r?: string) => (!r || /^(a|an|the)\s/i.test(r) || /^[A-Z]/.test(r) ? r : `${/^[aeiou]/i.test(r) ? 'an' : 'a'} ${r}`);
  const what = (x: Experience) => [article(x.role), x.organization && `${x.role ? 'with ' : ''}${x.organization}`].filter(Boolean).join(' ') + (x.dates ? ` (${x.dates})` : '');
  const exp: string[] = [];
  for (const x of chosen('attest')) exp.push(`I can attest to ${first}’s work as ${what(x) || '[[role]]'}. ${quote('Their description', x.description)}`.trim());
  const reportedAll = chosen('reported');
  for (const x of reportedAll.filter((x) => !x.role && !x.organization)) exp.push(`Beyond the classroom, ${first} has told me about ${quote('their activities', x.description) || '[[their activities]]'}. Although I cannot personally assess ${p.poss} performance in these activities, they appear relevant to ${p.poss} goals.`);
  const reported = reportedAll.filter((x) => x.role || x.organization);
  if (reported.length) {
    const items = reported.map((x) => `${x.kind === 'award' ? 'receiving ' : x.kind === 'volunteer' ? 'volunteering as ' : 'serving as '}${what(x) || '[[item]]'}`);
    exp.push(`Beyond the classroom, ${first} has told me about ${list(items)}. ${reported.map((x) => quote('Their description', x.description)).filter(Boolean).join(' ')} Although I cannot personally assess ${p.poss} performance in ${reported.length > 1 ? 'these roles' : 'this role'}, ${reported.length > 1 ? 'these experiences appear' : 'this experience appears'} relevant to ${p.poss} goals.`.replace(/\s+/g, ' '));
  }
  const include = new Set(choices.include ?? []);
  const quotes = [
    include.has('goals') && quote('Their goals', a.goals), include.has('challenges') && quote('Challenges they describe', a.challenges),
    include.has('qualities') && quote('Qualities they ask you to emphasize', a.qualities), include.has('emphasis') && quote('What matters most to them', a.emphasis),
    include.has('why') && quote('Why this program', a.why),
  ].filter(Boolean).join('\n\n');

  // the small words first, so the phrases can use them too
  const base: Record<string, string> = {
    full, first, program: '{program}', for_what: forWhat, course_word: courseWord,
    subj: p.subj, Subj: cap(p.subj), obj: p.obj, poss: p.poss, Poss: cap(p.poss),
    has: p.plural ? 'have' : 'has', is: p.plural ? 'are' : 'is',
  };
  const phrase = (key: string) => (key ? fill(templates.phrases[key] ?? '', base) : '');
  const values2: Record<string, string> = {
    ...base,
    since: since ? ` since ${since}` : '',
    known_how: worked ? 'both in my classes and outside the classroom' : `primarily through ${p.poss} enrollment in ${courses.length > 1 ? `${words[courses.length] ?? courses.length} of my courses` : 'my course'}`,
    grades, gpa, tests,
    quality: phrase(qualityKey),
    further_education: phrase('further_education'),
    office_hours: phrase(worked ? 'office_hours_worked_together' : 'office_hours'),
    worked_together: worked ? `I have also worked with ${first} outside the classroom. ${quote('Describe the work together', a.worked_with_me_details) || '[[Describe the work together.]]'}` : '',
    experience: exp.join('\n\n'),
    quotes,
    ranking: tier === 'well' && choices.ranking ? `Throughout my time at the University of Toronto Mississauga (UTM), I have taught and supervised approximately ${opts.settings.student_count || '3,000'} students. I can report that, from an academic and professional point of view, ${first} is among the ${choices.ranking} of these students.` : '',
  };
  return fill(templates[tier], values2)
    .split(/\n\s*\n/).map((para) => para.replace(/[ \t]+/g, ' ').replace(/ ([.,;:])/g, '$1').trim()).filter(Boolean)
    .join('\n\n');
}

/** sort key for terms like "Fall 2023", "Winter 2024", "Summer 2021" */
function termKey(t: string) {
  const y = Number(t.match(/\d{4}/)?.[0] ?? 0);
  const season = /winter|spring/i.test(t) ? 0 : /summer/i.test(t) ? 1 : 2;
  return y * 3 + season;
}

/** "the MA in Psychology at Carleton University", or a general phrase from the purposes */
export function programPhrase(dest: { institution?: string; program?: string } | undefined, purposeIds: string[]) {
  if (dest?.institution && dest.program) return `the ${dest.program.replace(/^the\s+/i, '')} at ${dest.institution}`;
  if (dest?.institution) return `${dest.institution}`;
  const general: Record<string, string> = { 'graduate-school': 'graduate programs', 'law-school': 'law school', 'medical-school': 'medical school', 'professional-program': 'professional programs', scholarship: 'this award', job: 'this position', 'research-position': 'this research position', exchange: 'this exchange program', other: 'your program' };
  return general[purposeIds[0]] ?? 'your program';
}
