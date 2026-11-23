// The letter-request questionnaire: one definition, used by the dashboard's manual entry and,
// later, by the students' online intake form. Answers are stored as given (see letters.ts).

export const purposes = [
  { id: 'graduate-school', label: 'Graduate school (MA, MSc, PhD)', phrase: 'graduate studies' },
  { id: 'law-school', label: 'Law school (JD)', phrase: 'law school' },
  { id: 'medical-school', label: 'Medical or health professional school', phrase: 'professional health studies' },
  { id: 'professional-program', label: 'Other professional program (e.g. MSW, MEd, teacher’s college)', phrase: 'professional studies' },
  { id: 'scholarship', label: 'Scholarship, award or grant', phrase: 'this award' },
  { id: 'job', label: 'Job or internship', phrase: 'this position' },
  { id: 'research-position', label: 'Research position or summer research program', phrase: 'research' },
  { id: 'exchange', label: 'Exchange or study abroad', phrase: 'study abroad' },
  { id: 'other', label: 'Other', phrase: 'this opportunity' },
] as const;
export type PurposeId = (typeof purposes)[number]['id'];

export const experienceKinds = [
  { id: 'research', label: 'Research' },
  { id: 'work', label: 'Work' },
  { id: 'volunteer', label: 'Volunteering' },
  { id: 'leadership', label: 'Leadership or student organization' },
  { id: 'award', label: 'Award or distinction' },
  { id: 'other', label: 'Other' },
] as const;

export const pronounOptions = ['she/her', 'he/him', 'they/them', 'other'] as const;

/** One question. `group` fields hold a list of rows with the listed sub-fields. */
export type Question = {
  name: string;
  label: string;
  help?: string;
  type: 'text' | 'email' | 'number' | 'textarea' | 'select' | 'yesno' | 'group' | 'checkbox' | 'file';
  options?: readonly { id: string; label: string }[] | readonly string[];
  required?: boolean;
  fields?: Question[];
  /** only shown when another answer has this value */
  when?: { name: string; is: string };
  section: string;
};

export const questions: Question[] = [
  { section: 'About you', name: 'first', label: 'First name (legal)', type: 'text', required: true },
  { section: 'About you', name: 'last', label: 'Last name', type: 'text', required: true },
  { section: 'About you', name: 'preferred', label: 'Preferred first name, if different', type: 'text' },
  { section: 'About you', name: 'pronouns', label: 'Pronouns', type: 'select', options: pronounOptions, required: true },
  { section: 'About you', name: 'pronouns_other', label: 'Your pronouns', type: 'text', when: { name: 'pronouns', is: 'other' } },
  { section: 'About you', name: 'email', label: 'UofT email', type: 'email', required: true },
  { section: 'About you', name: 'student_number', label: 'Student number', type: 'text', help: 'So I can find your earlier requests and your grades in my courses.' },

  { section: 'What the letter is for', name: 'applications', label: 'Programs, scholarships or positions', type: 'group', required: true,
    help: 'One row per application. I write one letter and address a copy to each.',
    fields: [
      { section: '', name: 'type', label: 'Type', type: 'select', options: purposes.map((p) => ({ id: p.id, label: p.label })), required: true },
      { section: '', name: 'institution', label: 'University or organization', type: 'text', required: true },
      { section: '', name: 'program', label: 'Program, award or position', type: 'text' },
      { section: '', name: 'deadline', label: 'Deadline', type: 'text', help: 'YYYY-MM-DD' },
    ] },
  { section: 'What the letter is for', name: 'cycle', label: 'Application cycle', type: 'text', help: 'For example “Fall 2027 admission”.' },
  { section: 'What the letter is for', name: 'previous', label: 'Have I written a letter for you before?', type: 'yesno' },
  { section: 'What the letter is for', name: 'changes', label: 'What has changed since then?', type: 'textarea', when: { name: 'previous', is: 'yes' },
    help: 'New grades, positions, results, publications, or a change of plans.' },

  { section: 'Your record', name: 'courses', label: 'My courses you have taken', type: 'group', required: true,
    fields: [
      { section: '', name: 'code', label: 'Course code', type: 'text', required: true, help: 'e.g. FSC220' },
      { section: '', name: 'term', label: 'Term', type: 'text', help: 'e.g. Fall 2024' },
      { section: '', name: 'grade', label: 'Final grade', type: 'text', help: 'e.g. A- (84%)' },
    ] },
  { section: 'Your record', name: 'gpa_cumulative', label: 'Cumulative GPA', type: 'number' },
  { section: 'Your record', name: 'gpa_recent', label: 'Most recent term GPA', type: 'number' },
  { section: 'Your record', name: 'tests', label: 'Admission test scores, if relevant', type: 'text', help: 'e.g. LSAT 165 (86th percentile), MCAT, GRE.' },

  { section: 'Experience', name: 'worked_with_me', label: 'Have you worked with me outside the classroom?', type: 'yesno', help: 'Research, teaching assistance, a student organization I sponsored, mentoring.' },
  { section: 'Experience', name: 'worked_with_me_details', label: 'Please describe', type: 'textarea', when: { name: 'worked_with_me', is: 'yes' } },
  { section: 'Experience', name: 'experience', label: 'Research, work, volunteering, leadership and awards', type: 'group',
    help: 'One row per item. Two sentences of description is plenty.',
    fields: [
      { section: '', name: 'kind', label: 'Kind', type: 'select', options: experienceKinds },
      { section: '', name: 'role', label: 'Role or title', type: 'text' },
      { section: '', name: 'organization', label: 'Organization', type: 'text' },
      { section: '', name: 'dates', label: 'Dates', type: 'text', help: 'e.g. 2024–present' },
      { section: '', name: 'description', label: 'Description', type: 'textarea' },
    ] },

  { section: 'Your goals', name: 'goals', label: 'Your intended career path or professional goals', type: 'textarea', help: 'You may adapt text from your personal statement.' },
  { section: 'Your goals', name: 'why', label: 'Why these programs or positions?', type: 'textarea' },
  { section: 'Your goals', name: 'qualities', label: 'Skills, strengths or qualities you would like me to emphasize', type: 'textarea', help: 'With examples, e.g. critical thinking, research skills, teamwork, leadership.' },
  { section: 'Your goals', name: 'challenges', label: 'Challenges or obstacles you have overcome (optional)', type: 'textarea' },
  { section: 'Your goals', name: 'emphasis', label: 'What matters most to you in this letter?', type: 'textarea',
    help: 'Is there one thing you most want the committee to understand about you? Tell me here, in your own words.' },
  { section: 'Your goals', name: 'other', label: 'Anything else I should know?', type: 'textarea' },

  { section: 'Files', name: 'files', label: 'CV, transcript, personal statement (optional)', type: 'file' },
];

/** short, file-safe name for folders and PDFs: ASCII letters, digits, - and _ only */
export const safeName = (s: string) =>
  String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[’'`]/g, '').replace(/&/g, 'and')
    .replace(/[^A-Za-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
