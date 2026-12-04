// Letters of Recommendation: overview with yearly counts (/letters), a page per student
// (#s/<id>: details, intakes received, letters with draft builder, text and destinations),
// and manual entry of a request (#new), using the same questions as the students' form.
import { drawWordmark } from '/wordmark.js';

const $ = (sel) => document.querySelector(sel);
const el = (tag, attrs = {}, ...children) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'text') n.textContent = v;
    else if (k === 'value') n.value = v;
    else if (k === 'checked') n.checked = !!v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c !== undefined && c !== null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
};
const api = async (path, opts = {}) => {
  const r = await fetch(`/api/letters${path}`, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j;
};
const setStatus = (text, kind = '') => { $('#status').textContent = text; $('#status').className = `status ${kind}`; };
const fail = (err) => setStatus(err.message ?? String(err), 'error');
const tierLabel = { none: 'Not at all', some: 'Somewhat', well: 'Well', '': 'Not set' };
const statusLabel = { draft: 'Draft', final: 'Final', withdrawn: 'Withdrawn / not used' };
const fmtDate = (iso) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' }) : '');

let config;
let dirty = false;
window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

function crumbs(...trail) {
  const parts = [el('a', { href: '/' }, 'Dashboard'), el('span', { class: 'sep', 'aria-hidden': 'true' }, '›')];
  if (!trail.length) parts.push(el('span', { class: 'brand', 'aria-current': 'page' }, 'Letters of Recommendation'));
  else {
    parts.push(el('a', { href: '/letters' }, 'Letters of Recommendation'));
    for (const t of trail) parts.push(el('span', { class: 'sep', 'aria-hidden': 'true' }, '›'), el('span', { class: 'brand', 'aria-current': 'page' }, t));
  }
  $('#crumbs').replaceChildren(...parts);
  document.title = trail.length ? `${trail.at(-1)}: Letters of Recommendation` : 'Letters of Recommendation';
}

// ---------- overview

async function overview() {
  crumbs();
  const o = await api('');
  const purposeLabel = Object.fromEntries(config.purposes.map((p) => [p.id, p.label.replace(/ \(.*\)$/, '')]));
  const search = el('input', { class: 'search', type: 'search', placeholder: 'Find a student…', 'aria-label': 'Find a student' });
  const rows = o.students.map((s) => {
    const tr = el('tr', { class: 'click', tabindex: '0', onclick: () => (location.hash = `s/${s.id}`), onkeydown: (e) => e.key === 'Enter' && (location.hash = `s/${s.id}`) },
      el('td', {}, el('strong', { text: `${s.last}, ${s.preferred || s.first}` }), s.newIntake ? el('span', { class: 'chip new', text: 'new request' }) : null),
      el('td', { text: tierLabel[s.familiarity ?? ''] }),
      el('td', { text: fmtDate(s.latest) }),
      el('td', { class: 'num', text: s.letters }),
      el('td', {}, s.status ? el('span', { class: `chip ${s.status}`, text: statusLabel[s.status] }) : '',
        s.pending ? el('span', { class: 'chip', text: `${s.pending} not marked submitted` }) : null,
        s.imported ? el('span', { class: 'chip', text: 'imported' }) : null));
    tr.dataset.q = `${s.first} ${s.last} ${s.preferred ?? ''}`.toLowerCase();
    return tr;
  });
  search.oninput = () => { const q = search.value.trim().toLowerCase(); for (const r of rows) r.hidden = q && !r.dataset.q.includes(q); };

  // the online request form: its link, when it was last checked, and Check now
  const intake = await api('/intake-status').catch(() => ({}));
  const intakeMeta = el('span', { class: 'help', text: !intake.configured ? 'The online form is not set up on this Mac.' : intake.error ? intake.error : `Form requests checked ${intake.checked_at ? new Date(intake.checked_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'never'}; the dashboard checks every hour.` });
  const checkBtn = el('button', { type: 'button', class: 'ghost', disabled: !intake.configured, onclick: async () => {
    checkBtn.disabled = true; setStatus('Collecting requests from the form…');
    try { const r = await api('/intake-check', { method: 'POST' }); setStatus(r.message, r.ok ? '' : 'error'); overview(); }
    catch (err) { fail(err); checkBtn.disabled = false; }
  } }, 'Check for requests');
  const copyBtn = el('button', { type: 'button', class: 'ghost', onclick: async () => { await navigator.clipboard.writeText(intake.url); setStatus(`Copied ${intake.url}`); } }, 'Copy form link');

  $('#main').replaceChildren(
    el('p', { class: 'lt-intro', text: 'Every student you write for, each request they send, and where each letter went. Everything here stays on this computer (private/letters/), never uploaded.' }),
    el('div', { class: 'lt-actions' }, el('a', { class: 'primary button', href: '#new' }, 'New request (enter by hand)'), el('a', { class: 'ghost button', href: '#templates' }, 'Templates'), checkBtn, intake.url ? copyBtn : null, search),
    el('p', { class: 'help', style: 'margin:-.6rem 0 1rem' }, intakeMeta),
    el('div', { class: 'cols' },
      el('section', { class: 'card' }, el('h2', { text: `Students (${o.students.length})` }),
        o.students.length ? el('table', { class: 'lt' }, el('thead', {}, el('tr', {}, el('th', { text: 'Student' }), el('th', { text: 'Familiarity' }), el('th', { text: 'Latest' }), el('th', { class: 'num', text: 'Letters' }), el('th', { text: 'Status' }))), el('tbody', {}, rows))
          : el('p', { class: 'help', text: 'No students yet.' })),
      el('section', { class: 'card stats' }, el('h2', { text: 'Letters per year' }),
        el('table', { class: 'lt' },
          el('thead', {}, el('tr', {}, el('th', { text: 'Year' }), el('th', { class: 'num', text: 'Letters' }), el('th', { class: 'num', text: 'Students' }), el('th', { class: 'num', text: 'Submitted' }), el('th', { class: 'num', text: 'Not used' }))),
          el('tbody', {}, o.years.map((y) => [
            el('tr', {}, el('td', { text: y.year }), el('td', { class: 'num', text: y.letters }), el('td', { class: 'num', text: y.students }), el('td', { class: 'num', text: y.sent }), el('td', { class: 'num', text: y.withdrawn })),
            el('tr', {}, el('td', { colspan: '5', class: 'purposes', text: Object.entries(y.byPurpose).map(([p, n]) => `${purposeLabel[p] ?? 'Unspecified'} ${n}`).join(' · ') })),
          ]))),
        el('p', { class: 'help', text: 'Letters are counted in the year they were started; “Submitted” counts copies marked as sent, by the date sent. Imported letters are counted as submitted on the date of their file.' }))));
  search.focus();
}

// ---------- manual entry (#new): the questionnaire

function questionInput(q, value, onChange) {
  const opts = (q.options ?? []).map((o) => (typeof o === 'string' ? { id: o, label: o } : o));
  if (q.type === 'textarea') return el('textarea', { name: q.name, value: value ?? '', oninput: onChange });
  if (q.type === 'select') return el('select', { name: q.name, onchange: onChange }, el('option', { value: '', text: '—' }), opts.map((o) => el('option', { value: o.id, text: o.label, selected: value === o.id })));
  if (q.type === 'yesno') return el('select', { name: q.name, onchange: onChange }, el('option', { value: '', text: '—' }), el('option', { value: 'yes', text: 'Yes', selected: value === 'yes' }), el('option', { value: 'no', text: 'No', selected: value === 'no' }));
  return el('input', { name: q.name, type: q.type === 'number' ? 'text' : q.type, inputmode: q.type === 'number' ? 'decimal' : undefined, value: value ?? '', oninput: onChange });
}

function manualForm() {
  crumbs('New request');
  const answers = { applications: [{}], courses: [{}], experience: [] };
  const form = el('form', { class: 'card' });
  let sourceFile = null; // the questionnaire file, saved in the student's folder after Create
  const readFile = (f) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
  const fileMsg = el('span', { class: 'help' });
  const fromFile = el('input', { type: 'file', accept: '.docx,.doc,.pdf,.rtf,.txt,.odt,.pages', 'aria-label': 'Questionnaire file', onchange: async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    fileMsg.textContent = 'Reading…';
    const data = await readFile(f);
    try {
      const r = await api('/parse-questionnaire', { method: 'POST', body: { name: f.name, data } });
      if (!r.ok) { fileMsg.textContent = r.error; return; }
      for (const [k, v] of Object.entries(r.answers)) answers[k] = v;
      sourceFile = { name: f.name, data };
      draw();
      fileMsg.textContent = r.found ? `Filled in ${r.found} answer${r.found > 1 ? 's' : ''} from ${f.name}. Check them (especially programs and courses), then Create. The file will be saved in the student’s folder.` : `No questionnaire headings found in ${f.name}. Fill in the form by hand; the file will still be saved with the student.`;
    } catch (err) { fileMsg.textContent = err.message; }
  } });
  const draw = () => {
    const sections = [...new Set(config.questions.map((q) => q.section))].filter((s) => s !== 'Files');
    form.replaceChildren(...[
      el('p', { class: 'lt-intro', text: 'For a request that came by email or in person. Fill in what you know, or start from a filled-in questionnaire file; everything can be changed later on the student’s page.' }),
      el('div', { class: 'drafter' }, el('label', { class: 'field' }, el('span', { text: 'Fill in from a questionnaire file (Word, PDF or text)' }), fromFile), fileMsg),
      sections.map((sec) => el('fieldset', { class: 'qs' }, el('legend', { text: sec }),
        el('div', { class: 'form-grid' }, config.questions.filter((q) => q.section === sec && (!q.when || answers[q.when.name] === q.when.is)).map((q) => {
          if (q.type === 'group') {
            const rows = answers[q.name] ?? (answers[q.name] = []);
            return el('div', { class: 'group' }, el('h3', { text: q.label }), q.help ? el('p', { class: 'help', text: q.help }) : null,
              rows.map((row, i) => el('div', { class: 'row' },
                q.fields.map((f) => el('label', { class: 'field' }, el('span', { text: f.label }), questionInput(f, row[f.name], (e) => { row[f.name] = e.target.value; }), f.help ? el('small', { text: f.help }) : null)),
                el('button', { type: 'button', class: 'ghost small', onclick: () => { rows.splice(i, 1); draw(); } }, 'Remove'))),
              el('button', { type: 'button', class: 'ghost small', onclick: () => { rows.push({}); draw(); } }, 'Add a row'));
          }
          return el('label', { class: `field${q.type === 'textarea' ? ' wide' : ''}` }, el('span', { text: q.label + (q.required ? ' *' : '') }),
            questionInput(q, answers[q.name], (e) => { answers[q.name] = e.target.value; if (config.questions.some((x) => x.when?.name === q.name)) draw(); }),
            q.help ? el('small', { text: q.help }) : null);
        })))),
      el('div', { class: 'lt-actions' }, el('button', { type: 'submit', class: 'primary' }, 'Create'), el('a', { class: 'ghost button', href: '#' }, 'Cancel'))].flat(Infinity));
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const clean = { ...answers };
    for (const k of ['applications', 'courses', 'experience']) clean[k] = (clean[k] ?? []).filter((r) => Object.values(r).some((v) => String(v ?? '').trim()));
    try {
      const r = await api('/intake', { method: 'POST', body: { answers: clean } });
      if (sourceFile) await api(`/student/${encodeURIComponent(r.id)}/upload`, { method: 'POST', body: sourceFile }).catch(() => setStatus('The student was added, but the questionnaire file could not be saved; add it on their page.', 'error'));
      setStatus(r.isNew ? 'Student added.' : 'Added to an existing student (matched by student number, email or name).');
      location.hash = `s/${r.id}`;
    } catch (err) { fail(err); }
  };
  draw();
  $('#main').replaceChildren(form);
}

// ---------- a student's page

async function studentPage(id) {
  const { student: s, files } = await api(`/student/${encodeURIComponent(id)}`);
  crumbs(`${s.preferred || s.first} ${s.last}`);
  dirty = false;
  const touch = () => { dirty = true; saveState.textContent = 'Unsaved changes'; };
  const saveState = el('span', { class: 'dirty' });
  const save = async () => {
    const r = await api(`/student/${encodeURIComponent(s.id)}`, { method: 'PUT', body: { student: s } });
    dirty = false; saveState.textContent = '';
    if (r.id !== s.id) { setStatus(`Saved; folder renamed to ${r.id}.`); location.hash = `s/${r.id}`; return false; }
    setStatus('Saved.');
    return true;
  };
  const bind = (obj, key) => (e) => { obj[key] = e.target.value; touch(); };
  const latest = s.intakes.at(-1);
  const previous = s.intakes.at(-2);

  // details
  const details = el('section', { class: 'card' }, el('h2', { text: 'Student' }),
    el('div', { class: 'form-grid' },
      [['first', 'First name'], ['last', 'Last name'], ['preferred', 'Preferred name'], ['email', 'Email'], ['student_number', 'Student number']].map(([k, label]) =>
        el('label', { class: 'field' }, el('span', { text: label }), el('input', { value: s[k] ?? '', oninput: bind(s, k) }))),
      el('label', { class: 'field' }, el('span', { text: 'Pronouns' }), el('select', { onchange: bind(s, 'pronouns') }, el('option', { value: '', text: '—' }),
        [...new Set([...config.pronouns.filter((p) => p !== 'other'), s.pronouns].filter(Boolean))].map((p) => el('option', { value: p, text: p, selected: s.pronouns === p })))),
      el('label', { class: 'field' }, el('span', { text: 'How well do you know them?' }), el('select', { onchange: (e) => { s.familiarity = e.target.value; touch(); } },
        Object.entries(tierLabel).map(([k, label]) => el('option', { value: k, text: label, selected: (s.familiarity ?? '') === k })))),
      el('label', { class: 'field wide' }, el('span', { text: 'Your notes (private)' }), el('textarea', { value: s.notes ?? '', oninput: bind(s, 'notes') }))),
    el('h3', { style: 'margin-top:1rem', text: 'Courses with you' }),
    el('p', { class: 'help', text: 'Used in drafts. Check grades against your own records; add the class average if you want it mentioned.' }),
    coursesTable(s, touch));

  // intakes
  const keyLabel = Object.fromEntries(config.questions.map((q) => [q.name, q.label]));
  const show = (v) => (Array.isArray(v) ? v.map((r) => Object.values(r).filter(Boolean).join(' · ')).join('\n') : String(v ?? ''));
  // tidy text as students typed it: no stray spaces, line breaks kept only between paragraphs or list lines
  const tidy = (t) => String(t ?? '').replace(/\r/g, '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const kindLabel = Object.fromEntries((config.experienceKinds ?? []).map((k) => [k.id, k.label]));
  const purposeName = Object.fromEntries(config.purposes.map((p) => [p.id, p.label.replace(/ \(.*\)$/, '')]));
  /** one answer for display: list answers (experience, programs, courses) as tidy entries */
  const answerNode = (k, v) => {
    if (!Array.isArray(v)) return tidy(v);
    return el('ul', { class: 'ans-items' }, v.map((r) => {
      if (k === 'experience') return el('li', {},
        el('div', { class: 'ans-head' }, el('strong', { text: [tidy(r.role), tidy(r.organization)].filter(Boolean).join(', ') || '(no title)' }),
          r.dates ? el('span', { class: 'ans-meta', text: tidy(r.dates) }) : null, r.kind ? el('span', { class: 'chip', text: kindLabel[r.kind] ?? r.kind }) : null),
        r.description ? el('div', { class: 'ans-desc', text: tidy(r.description) }) : null);
      if (k === 'applications') return el('li', {},
        el('div', { class: 'ans-head' }, el('strong', { text: tidy(r.institution) || '(no institution)' }), r.program ? el('span', { text: tidy(r.program) }) : null,
          r.type ? el('span', { class: 'chip', text: purposeName[r.type] ?? r.type }) : null, r.deadline ? el('span', { class: 'ans-meta', text: `deadline ${tidy(r.deadline)}` }) : null));
      if (k === 'courses') return el('li', {},
        el('div', { class: 'ans-head' }, el('strong', { text: tidy(r.code) }), r.term ? el('span', { text: tidy(r.term) }) : null, r.grade ? el('span', { class: 'ans-meta', text: tidy(r.grade) }) : null));
      return el('li', { text: Object.values(r).filter(Boolean).map(tidy).join(' · ') });
    }));
  };
  const changedKeys = latest && previous ? Object.keys({ ...latest.answers, ...previous.answers }).filter((k) => JSON.stringify(latest.answers[k] ?? '') !== JSON.stringify(previous.answers[k] ?? '')) : [];
  const fileInput = el('input', { type: 'file', multiple: true, onchange: async (e) => {
    for (const f of e.target.files) {
      const data = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
      try { await api(`/student/${encodeURIComponent(s.id)}/upload`, { method: 'POST', body: { name: f.name, data } }); } catch (err) { return fail(err); }
    }
    setStatus('Uploaded.'); route();
  } });
  const intakes = el('section', { class: 'card' }, el('h2', { text: `Requests received (${s.intakes.length})` }),
    !s.intakes.length ? el('p', { class: 'help', text: 'None: this student was imported or added without answers.' }) : null,
    [...s.intakes].reverse().map((it, i) => el('details', { class: 'intake', open: i === 0 },
      el('summary', {}, `${fmtDate(it.received)} · ${{ form: 'online form', manual: 'entered by hand', import: 'imported' }[it.source] ?? it.source}`,
        i === 0 && changedKeys.length ? el('span', { class: 'chip new', style: 'margin-left:.5rem', text: `changed: ${changedKeys.map((k) => keyLabel[k] ?? k).slice(0, 4).join(', ')}${changedKeys.length > 4 ? '…' : ''}` }) : null),
      el('dl', { class: 'answers' }, Object.entries(it.answers).filter(([, v]) => show(v).trim()).map(([k, v]) => [
        el('dt', { text: keyLabel[k] ?? k }), el('dd', { class: i === 0 && changedKeys.includes(k) ? 'changed' : '' }, answerNode(k, v))])))),
    el('h3', { style: 'margin-top:1rem', text: 'Files' }),
    files.length ? el('ul', { class: 'files' }, files.map((f) => el('li', {}, el('a', { href: `/letters-file/${encodeURIComponent(s.id)}/files/${encodeURIComponent(f)}`, target: '_blank', rel: 'noopener' }, f)))) : el('p', { class: 'help', text: 'No files yet.' }),
    el('label', { class: 'field' }, el('span', { text: 'Add files (CV, transcript, statement)' }), fileInput));

  const letters = [...s.letters].reverse().map((l) => letterCard(s, l, latest, touch, save));

  $('#main').replaceChildren(
    el('div', { class: 'lt-actions' },
      el('h1', { style: 'margin:0 auto 0 0', text: `${s.preferred || s.first} ${s.last}` }),
      el('button', { type: 'button', class: 'ghost', onclick: () => api(`/student/${encodeURIComponent(s.id)}/open`, { method: 'POST' }) }, 'Open folder'),
      el('button', { type: 'button', class: 'ghost', onclick: async () => { if (dirty && !(await save())) return; await api(`/student/${encodeURIComponent(s.id)}/letter`, { method: 'POST' }); route(); } }, 'New letter')),
    el('div', { class: 'stack' }, details, intakes),
    ...(letters.length ? letters : [el('p', { class: 'help', text: 'No letters yet.' })]),
    el('div', { class: 'savebar' }, saveState, el('button', { type: 'button', class: 'primary', onclick: () => save().catch(fail) }, 'Save')));
}

function coursesTable(s, touch) {
  s.courses ??= [];
  const body = el('tbody');
  const draw = () => body.replaceChildren(...s.courses.map((c, i) => el('tr', {},
    ['code', 'term', 'grade', 'class_average'].map((k) => el('td', {}, el('input', { value: c[k] ?? '', 'aria-label': k, oninput: (e) => { c[k] = e.target.value; touch(); } }))),
    el('td', {}, el('button', { type: 'button', class: 'ghost small', onclick: () => { s.courses.splice(i, 1); touch(); draw(); } }, 'Remove')))));
  draw();
  return el('div', {}, el('table', { class: 'lt' },
    el('thead', {}, el('tr', {}, el('th', { text: 'Course' }), el('th', { text: 'Term' }), el('th', { text: 'Grade' }), el('th', { text: 'Class average' }), el('th'))), body),
    el('button', { type: 'button', class: 'ghost small', style: 'margin-top:.4rem', onclick: () => { s.courses.push({}); touch(); draw(); } }, 'Add a course'));
}

function letterCard(s, l, latest, touch, save) {
  l.choices ??= {};
  l.choices.experience ??= {};
  l.choices.include ??= [];
  const answers = latest?.answers ?? {};
  const words = () => (l.text.trim() ? l.text.trim().split(/\s+/).length : 0);
  const open = () => (l.text.match(/\[\[/g) ?? []).length;
  const meta = el('div', { class: 'text-meta' });
  const drawMeta = () => meta.replaceChildren(
    el('span', { text: `${words()} words.${open() || !words() ? '' : ' Ready for PDFs.'}` }, open() ? el('span', { class: 'warn', text: ` ${open()} [[note${open() > 1 ? 's' : ''}]] to rewrite before PDFs can be made.` }) : null),
    el('span', { text: '{program} becomes each destination · *asterisks* for italics · lines starting “- ” make a list' }));
  const text = el('textarea', { class: 'letter-text', value: l.text, 'aria-label': 'Letter text', oninput: (e) => { l.text = e.target.value; touch(); drawMeta(); } });
  drawMeta();

  // the draft builder
  const tierRadios = el('div', { class: 'tiers' }, el('strong', { style: 'font-size:.88rem', text: 'Draft as:' }),
    ['none', 'some', 'well'].map((t) => el('label', {}, el('input', { type: 'radio', name: `tier-${l.id}`, value: t, checked: (l.tier || s.familiarity) === t, onchange: () => { l.tier = t; touch(); } }),
      { none: 'I don’t know them well (short, factual)', some: 'Somewhat', well: 'Well (full letter)' }[t])));
  const exp = Array.isArray(answers.experience) ? answers.experience : [];
  const expRows = exp.length ? el('div', { class: 'exp' }, exp.map((x, i) => [
    el('span', { text: [x.role, x.organization, x.dates].filter(Boolean).join(' · ') || '(item)' }),
    el('span', { class: 'opts' }, [['omit', 'Leave out'], ['attest', 'I can attest'], ['reported', 'As reported']].map(([v, label]) =>
      el('label', {}, el('input', { type: 'radio', name: `exp-${l.id}-${i}`, value: v, checked: (l.choices.experience[i] ?? 'reported') === v, onchange: () => { l.choices.experience[i] = v; touch(); } }), label))),
  ])) : null;
  const includeKeys = [['goals', 'Their goals'], ['why', 'Why this program'], ['qualities', 'Qualities to emphasize'], ['challenges', 'Challenges'], ['emphasis', 'What matters most to them']].filter(([k]) => String(answers[k] ?? '').trim());
  const incl = includeKeys.length ? el('div', { class: 'incl' }, el('span', { class: 'help', text: 'Quote for rewriting:' }), includeKeys.map(([k, label]) =>
    el('label', {}, el('input', { type: 'checkbox', checked: l.choices.include.includes(k), onchange: (e) => { l.choices.include = e.target.checked ? [...l.choices.include, k] : l.choices.include.filter((x) => x !== k); touch(); } }), label))) : null;
  const ranking = el('label', { class: 'incl' }, el('span', { class: 'help', text: 'Ranking (full letter only):' }),
    el('select', { onchange: (e) => { l.choices.ranking = e.target.value; touch(); } }, ['', 'top 1%', 'top 5%', 'top 10%', 'top 25%'].map((r) => el('option', { value: r, text: r || 'none', selected: (l.choices.ranking ?? '') === r }))));
  const drafter = el('details', { class: 'drafter', open: !l.text.trim() },
    el('summary', { style: 'cursor:pointer;font-size:.9rem' }, l.text.trim() ? 'Make a new draft' : 'Make a draft'),
    el('div', { style: 'margin-top:.6rem' }, tierRadios,
      !latest ? el('p', { class: 'help', text: 'No request answers on file: the draft uses the courses above and leaves notes where details are missing.' }) : null,
      expRows ? el('p', { class: 'help', style: 'margin:.4rem 0 0', text: 'Experience they reported:' }) : null, expRows, incl, ranking,
      el('div', { class: 'lt-actions', style: 'margin:.6rem 0 0' }, el('button', { type: 'button', class: 'primary small', onclick: async () => {
        const tier = l.tier || s.familiarity;
        if (!tier) return setStatus('Choose how well you know the student first.', 'error');
        if (l.text.trim() && !confirm('Replace the current text with a new draft?')) return;
        try {
          const r = await api(`/student/${encodeURIComponent(s.id)}/draft`, { method: 'POST', body: { letter: l.id, tier, choices: l.choices, student: { courses: s.courses, pronouns: s.pronouns, preferred: s.preferred, first: s.first, last: s.last } } });
          l.text = r.text; l.tier = tier; text.value = r.text; touch(); drawMeta(); drafter.open = false;
          setStatus('Draft made. Edit it, then Save.');
        } catch (err) { fail(err); }
      } }, 'Make draft'))));

  // destinations
  const destBody = el('tbody');
  const pdfLink = (f) => el('a', { href: `/letters-file/${encodeURIComponent(s.id)}/${encodeURIComponent(f)}`, target: '_blank', rel: 'noopener' }, 'PDF');
  const makePdf = async (dest, btn) => {
    if (open()) return setStatus('Rewrite the [[notes]] in the letter first.', 'error');
    btn.disabled = true;
    try {
      if (dirty && !(await save())) return;
      setStatus('Making the PDF…');
      const r = await api(`/student/${encodeURIComponent(s.id)}/pdf`, { method: 'POST', body: { letter: l.id, dest } });
      setStatus(`Saved ${r.file} in the student’s folder.`);
      window.open(`/letters-file/${encodeURIComponent(s.id)}/${encodeURIComponent(r.file)}`, '_blank');
      route();
    } catch (err) { fail(err); btn.disabled = false; }
  };
  const drawDest = () => destBody.replaceChildren(...l.destinations.map((d, i) => el('tr', {},
    ['institution', 'program', 'addressee'].map((k) => el('td', {}, el('input', { value: d[k] ?? '', 'aria-label': k, placeholder: k === 'addressee' ? 'To Whom It May Concern' : '', oninput: (e) => { d[k] = e.target.value; touch(); } }))),
    el('td', {}, el('input', { type: 'date', value: d.submitted ?? '', 'aria-label': 'Submitted on', oninput: (e) => { d.submitted = e.target.value; touch(); } })),
    el('td', {}, d.pdf ? pdfLink(d.pdf) : '', d.pdfs?.length > 1 ? el('span', { class: 'help', text: ` (${d.pdfs.length} versions)` }) : null),
    el('td', { style: 'white-space:nowrap' },
      el('button', { type: 'button', class: 'ghost small', onclick: (e) => makePdf(i, e.target) }, d.pdf ? 'New PDF' : 'Make PDF'), ' ',
      el('button', { type: 'button', class: 'ghost small', title: 'Remove this destination', onclick: () => { l.destinations.splice(i, 1); touch(); drawDest(); } }, '×')))));
  drawDest();

  const statusSel = el('select', { onchange: (e) => { l.status = e.target.value; touch(); } }, Object.entries(statusLabel).map(([k, v]) => el('option', { value: k, text: v, selected: l.status === k })));
  const purposeLabel = Object.fromEntries(config.purposes.map((p) => [p.id, p.label.replace(/ \(.*\)$/, '')]));
  return el('section', { class: `card letter ${l.status}` },
    el('div', { class: 'letter-head' },
      el('div', { class: 'left' }, el('h2', { style: 'margin:0', text: `Letter started ${fmtDate(l.created)}` }),
        l.purposes.map((p) => el('span', { class: 'chip', text: purposeLabel[p] ?? p })), l.imported ? el('span', { class: 'chip', text: 'imported' }) : null),
      el('div', { class: 'left' }, el('label', { class: 'help' }, 'Status ', statusSel),
        el('button', { type: 'button', class: 'danger small', onclick: async () => {
          if (!confirm('Delete this letter record? Its PDFs stay in the student’s folder.')) return;
          await api(`/student/${encodeURIComponent(s.id)}/letter/${encodeURIComponent(l.id)}`, { method: 'DELETE' }).catch(fail); route();
        } }, 'Delete'))),
    l.note ? el('p', { class: 'help', text: l.note }) : null,
    l.imported && l.files?.length ? el('p', { class: 'help' }, 'Original files: ', l.files.map((f, i) => [i ? ', ' : '', el('a', { href: `/letters-file/${encodeURIComponent(s.id)}/${encodeURIComponent(f)}`, target: '_blank', rel: 'noopener' }, f)])) : null,
    drafter, text, meta,
    el('h3', { text: 'Destinations' }),
    el('p', { class: 'help', text: 'One PDF per destination, named Last_First_Institution-Program_date.pdf; a second PDF the same day gets _v2. Add a destination when a school’s invitation arrives, and fill in the date once you have submitted it.' }),
    el('table', { class: 'lt' }, el('thead', {}, el('tr', {}, el('th', { text: 'Institution' }), el('th', { text: 'Program' }), el('th', { text: 'Addressee' }), el('th', { text: 'Submitted' }), el('th', { text: 'Latest PDF' }), el('th'))), destBody),
    el('div', { class: 'lt-actions', style: 'margin-top:.5rem' },
      el('button', { type: 'button', class: 'ghost small', onclick: () => { l.destinations.push({}); touch(); drawDest(); } }, 'Add a destination'),
      el('button', { type: 'button', class: 'ghost small', title: 'A copy without a specific destination (“To Whom It May Concern”)', onclick: (e) => makePdf('general', e.target) }, 'Make a general PDF'),
      (l.files ?? []).filter((f) => !l.imported).length ? el('span', { class: 'help' }, 'General: ', (l.files ?? []).map((f, i) => [i ? ', ' : '', pdfLink(f)])) : null));
}

// ---------- templates: one page per layer, plus the shared sentences

const TEMPLATE_TABS = [
  ['none', 'Not at all', 'Short and factual, for students you know only from a course.'],
  ['some', 'Somewhat', 'Builds on “Not at all”: known since, office hours, chosen experience.'],
  ['well', 'Well', 'Builds on “Somewhat”: the ranking (if chosen) and the strongest closing.'],
  ['phrases', 'Shared sentences', 'Sentences the layers share: quality by grade, further education, office hours.'],
];
const PHRASE_LABELS = {
  quality_excellent: 'Quality: average grade in your course(s) 90% and above',
  quality_good: 'Quality: 80–89%',
  quality_sound: 'Quality: below 80%',
  further_education: 'Further education (all layers)',
  office_hours: 'Office hours (Somewhat and Well; not worked together)',
  office_hours_worked_together: 'Office hours (Somewhat and Well; worked together)',
};

async function templatesPage(key) {
  const tab = TEMPLATE_TABS.find((t) => t[0] === key) ?? TEMPLATE_TABS[0];
  crumbs('Templates', tab[1]);
  const { templates, defaults, fills } = await api('/templates');
  dirty = false;
  const isCustom = key === 'phrases' ? templates.custom.some((c) => c.startsWith('phrase:')) : templates.custom.includes(key);
  const preview = el('div', { class: 'tpl-preview' });
  const showPreview = async (tier, override) => {
    try {
      const r = await api('/templates/preview', { method: 'POST', body: { tier, templates: override } });
      preview.replaceChildren(el('h3', { text: `Preview (${TEMPLATE_TABS.find((t) => t[0] === tier)[1]}), with a made-up student` }), ...r.text.split('\n\n').map((p) => el('p', { text: p })));
    } catch (err) { fail(err); }
  };
  let timer;
  const later = (fn) => { clearTimeout(timer); timer = setTimeout(fn, 400); };

  let editor, collect;
  if (key === 'phrases') {
    const inputs = {};
    editor = el('div', { class: 'tpl-phrases' }, Object.keys(defaults.phrases).map((k) => el('label', { class: 'field' },
      el('span', { text: PHRASE_LABELS[k] ?? k }),
      inputs[k] = el('textarea', { rows: 3, value: templates.phrases[k], oninput: () => { dirty = true; later(() => showPreview('some', { phrases: collect().phrases })); } }),
      templates.phrases[k] !== defaults.phrases[k] ? el('small', { text: 'Your own wording (differs from the default).' }) : null)));
    collect = () => ({ phrases: Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value])) });
  } else {
    const area = el('textarea', { class: 'letter-text tpl-text', value: templates[key], 'aria-label': `${tab[1]} template`, oninput: () => { dirty = true; later(() => showPreview(key, { [key]: area.value })); } });
    editor = area;
    collect = () => ({ text: area.value });
  }
  const save = el('button', { type: 'button', class: 'primary', onclick: async () => {
    try { await api(`/templates/${key}`, { method: 'PUT', body: collect() }); dirty = false; setStatus('Template saved. New drafts use it; existing letters are unchanged.'); templatesPage(key); }
    catch (err) { fail(err); }
  } }, 'Save');
  const reset = el('button', { type: 'button', class: 'ghost', disabled: !isCustom, onclick: async () => {
    if (!confirm('Go back to the default wording for this template?')) return;
    await api(`/templates/${key}`, { method: 'DELETE' }).catch(fail); dirty = false; setStatus('Back to the default wording.'); templatesPage(key);
  } }, 'Reset to default');

  $('#main').replaceChildren(
    el('nav', { class: 'tpl-tabs', 'aria-label': 'Templates' }, TEMPLATE_TABS.map(([k, label]) => el('a', { href: `#templates/${k}`, class: k === key ? 'current' : '', 'aria-current': k === key ? 'page' : null }, label))),
    el('p', { class: 'lt-intro', text: `${tab[2]} ${isCustom ? 'You have edited this template.' : 'This is the default wording.'} Changes apply to new drafts only.` }),
    el('div', { class: 'tpl-layout' },
      el('div', {}, editor, el('div', { class: 'lt-actions' }, save, reset), preview),
      el('aside', { class: 'card tpl-fills' }, el('h2', { text: 'Fill-ins' }),
        el('p', { class: 'help', text: 'Write {name} where a value should go. A paragraph that ends up empty is left out. Paragraphs are separated by a blank line.' }),
        el('dl', {}, fills.map((f) => [el('dt', {}, el('code', { text: f.name.split(' / ').map((n) => `{${n}}`).join(' ') })), el('dd', { text: f.means })])))));
  showPreview(key === 'phrases' ? 'some' : key);
}

// ---------- routing

async function route() {
  try {
    const h = decodeURIComponent(location.hash.slice(1));
    if (h === 'new') return manualForm();
    if (h === 'templates' || h.startsWith('templates/')) return await templatesPage(h.split('/')[1] || 'none');
    if (h.startsWith('s/')) return await studentPage(h.slice(2));
    return await overview();
  } catch (err) { fail(err); }
}
window.addEventListener('hashchange', () => {
  if (dirty && !confirm('Leave without saving your changes?')) return;
  dirty = false;
  route();
});

drawWordmark();
config = await api('/config');
route();
