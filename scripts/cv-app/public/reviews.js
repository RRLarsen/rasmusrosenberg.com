// Journal Reviews: list (/reviews), new review (#new), guidelines (#guidelines), and a review
// (#r/<id>, or #r/<id>/<round> for an earlier round). The data lives in ~/Projects/reviews-journal;
// the AI council and drafting run in Claude Code (/referee). Here: upload, notes, triage, the two
// review boxes (plain text by default, formatted or edit on toggle), decision and submission.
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
    else if (k === 'html') n.innerHTML = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c !== undefined && c !== null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
};
const api = async (path, opts = {}) => {
  const r = await fetch(`/api/reviews${path}`, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j;
};
const setStatus = (text, kind = '') => { $('#status').textContent = text; $('#status').className = `status ${kind}`; };
const fail = (err) => setStatus(err.message ?? String(err), 'error');
const fmtDate = (iso) => (iso ? new Date(`${String(iso).slice(0, 10)}T12:00:00`).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' }) : '');
const decisionLabel = { undecided: 'Undecided', accept: 'Accept', 'minor-revision': 'Minor revision', 'major-revision': 'Major revision', reject: 'Reject' };
const readFile = (file) => new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve({ name: file.name, data: fr.result }); fr.onerror = reject; fr.readAsDataURL(file); });
const copy = async (text, what) => { try { await navigator.clipboard.writeText(text); setStatus(`Copied ${what}.`); } catch { setStatus('Your browser blocked copying.', 'error'); } };

let dirty = false;
let afterRoute = null; // a message to show once the next page has loaded
const markDirty = () => { dirty = true; };
window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

function crumbs(...trail) {
  const parts = [el('a', { href: '/' }, 'Dashboard'), el('span', { class: 'sep', 'aria-hidden': 'true' }, '›')];
  if (!trail.length) parts.push(el('span', { class: 'brand', 'aria-current': 'page' }, 'Journal Reviews'));
  else {
    parts.push(el('a', { href: '/reviews' }, 'Journal Reviews'));
    for (const t of trail) parts.push(el('span', { class: 'sep', 'aria-hidden': 'true' }, '›'), el('span', { class: 'brand', 'aria-current': 'page' }, t));
  }
  $('#crumbs').replaceChildren(...parts);
  document.title = trail.length ? `${trail.at(-1)}: Journal Reviews` : 'Journal Reviews';
}

// ---------- a small, escaping Markdown renderer (headings, paragraphs, lists, emphasis, code)

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function md(src) {
  const inline = (t) => esc(t).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*\w])\*([^*\n]+)\*/g, '$1<em>$2</em>').replace(/(^|[^_\w])_([^_\n]+)_/g, '$1<em>$2</em>');
  const out = [];
  let para = [];
  let list = null;
  const flush = () => {
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    if (list) out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`);
    para = []; list = null;
  };
  for (const line of String(src ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/\r\n?/g, '\n').split('\n')) {
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    const ul = line.match(/^\s*[-*] (.*)$/);
    const ol = line.match(/^\s*\d+\. (.*)$/);
    if (!line.trim()) { flush(); continue; }
    if (h) { flush(); out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); continue; }
    if (/^---+\s*$/.test(line)) { flush(); out.push('<hr>'); continue; }
    if (ul || ol) {
      const tag = ul ? 'ul' : 'ol';
      if (para.length || (list && list.tag !== tag)) flush();
      list ??= { tag, items: [] };
      list.items.push((ul ?? ol)[1]);
      continue;
    }
    if (list && /^\s{2,}/.test(line)) { list.items[list.items.length - 1] += ` ${line.trim()}`; continue; }
    if (list) flush();
    para.push(line);
  }
  flush();
  return out.join('');
}

// ---------- list

async function overview() {
  crumbs();
  const o = await api('');
  const open = o.reviews.filter((r) => !r.submitted).sort((a, b) => String(a.deadline ?? '9999').localeCompare(String(b.deadline ?? '9999')));
  const done = o.reviews.filter((r) => r.submitted).sort((a, b) => String(b.submitted_on).localeCompare(String(a.submitted_on)));
  const row = (r) => el('tr', { class: 'click', tabindex: '0', onclick: () => (location.hash = `r/${encodeURIComponent(r.id)}`), onkeydown: (e) => e.key === 'Enter' && (location.hash = `r/${encodeURIComponent(r.id)}`) },
    el('td', {}, el('strong', { text: r.id }), r.round > 1 ? el('span', { class: 'chip', text: `round ${r.round}` }) : null),
    el('td', { text: r.journal }),
    el('td', { text: r.title || '' }),
    el('td', { text: r.submitted ? `Submitted ${fmtDate(r.submitted_on)}` : r.stage }),
    el('td', {}, el('span', { class: `chip ${r.decision}`, text: decisionLabel[r.decision] })),
    el('td', {}, r.deadline ? el('span', { class: `chip ${!r.submitted && r.due_in !== null && r.due_in <= 7 ? 'due' : ''}`, text: fmtDate(r.deadline) }) : ''));
  const table = (rows) => el('table', { class: 'lt' }, el('thead', {}, el('tr', {}, ...['Manuscript', 'Journal', 'Title', 'Stage', 'Decision', 'Due'].map((h) => el('th', { text: h })))), el('tbody', {}, rows));
  $('#main').replaceChildren(
    el('p', { class: 'lt-intro', text: 'Manuscripts you review for journals. You read and decide; the council (run in Claude Code with /referee) points out critical problems only, never a recommendation. Everything stays on this computer, in ~/Projects/reviews-journal.' }),
    el('div', { class: 'lt-actions' }, el('a', { class: 'primary button', href: '#new' }, 'New review'), el('a', { class: 'ghost button', href: '#guidelines' }, 'My guidelines')),
    el('section', { class: 'card' }, el('h2', { text: `In progress (${open.length})` }), open.length ? table(open.map(row)) : el('p', { class: 'empty', text: 'Nothing in progress.' })),
    el('section', { class: 'card' }, el('h2', { text: `Submitted (${done.length})` }), done.length ? table(done.map(row)) : el('p', { class: 'empty', text: 'None yet. Your earlier reviews are in old-reviews/.' })),
  );
}

// ---------- new review

async function newReview() {
  crumbs('New review');
  const o = await api('');
  const journals = [...new Set(['International Journal of Forensic Mental Health', 'Philosophical Psychology', 'Psychology, Public Policy, and Law', 'Applied Ontology', 'Communications Psychology', 'Journal of Personality Assessment', 'Philosophy, Psychiatry, & Psychology', 'Aggression and Violent Behavior', ...o.reviews.map((r) => r.journal)])].sort();
  const f = (name, label, input, help) => el('label', { class: 'field' }, el('span', { text: label }), input, help ? el('small', { text: help }) : null);
  const files = el('input', { type: 'file', name: 'files', multiple: true, accept: '.pdf,.docx,.doc,.rtf,.txt,.md,.xlsx,.csv' });
  const journal = el('input', { name: 'journal', list: 'journals', required: true });
  const id = el('input', { name: 'id', required: true, placeholder: 'e.g. UFMH-2026-154' });
  const title = el('input', { name: 'title' });
  const deadline = el('input', { name: 'deadline', type: 'date' });
  const type = el('select', { name: 'paper_type' }, el('option', { value: '', text: 'Decide later' }), ...o.paper_types.map((t) => el('option', { value: t, text: t })));
  files.onchange = () => {
    const first = files.files[0];
    const m = first && first.name.match(/([A-Za-z]{2,}[-_ ]?(?:[A-Z]-)?\d{2,4}[-_]\d{3,6}(?:[-_.]R\d)?)/);
    if (m && !id.value) id.value = m[1].replace(/_/g, '-');
  };
  const err = el('p', { class: 'err' });
  const form = el('form', { class: 'card', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    if (!files.files.length) { err.textContent = 'Add the manuscript PDF.'; return; }
    setStatus('Reading the files on this computer…');
    try {
      const r = await api('/new', { method: 'POST', body: { journal: journal.value.trim(), id: id.value.trim(), title: title.value.trim(), deadline: deadline.value, paper_type: type.value, files: await Promise.all([...files.files].map(readFile)) } });
      const scanned = r.materials.filter((m) => m.scanned);
      afterRoute = [scanned.length ? `Created. ${scanned.map((m) => m.file).join(', ')} has no text layer (scanned?): run OCR before the council.` : `Created ${r.id}. Text extracted on this computer.`, scanned.length ? 'error' : ''];
      location.hash = `r/${encodeURIComponent(r.id)}`;
    } catch (ex) { err.textContent = ex.message; setStatus(''); }
  } },
  el('h2', { text: 'New review' }),
  el('p', { class: 'lt-intro', text: 'The first file is the manuscript; any others are kept as supplementary material. PDFs are read here, on this computer.' }),
  el('datalist', { id: 'journals' }, journals.map((j) => el('option', { value: j }))),
  el('div', { class: 'form-grid' },
    f('files', 'Manuscript (and supplements)', files),
    f('journal', 'Journal', journal),
    f('id', 'Manuscript ID', id, 'Filled in from the file name when it can be.'),
    f('deadline', 'Deadline', deadline),
    el('label', { class: 'field wide' }, el('span', { text: 'Title' }), title),
    f('type', 'Paper type', type, 'Decides which council members run.')),
  err,
  el('div', { class: 'row-actions' }, el('button', { type: 'submit', class: 'primary' }, 'Create review'), el('a', { class: 'ghost button', href: '#' }, 'Cancel')));
  $('#main').replaceChildren(form);
}

// ---------- guidelines

async function guidelines(edit = false) {
  crumbs('My guidelines');
  const g = await api('/guidelines');
  const body = edit
    ? el('textarea', { class: 'big notes', style: 'min-height: 60vh', value: g.text, oninput: markDirty })
    : el('div', { class: 'md', html: md(g.text) });
  $('#main').replaceChildren(el('section', { class: 'card' },
    el('div', { class: 'card-head' }, el('h2', { text: 'My reviewing guidelines' }),
      el('div', { class: 'lt-actions', style: 'margin:0' }, edit
        ? [el('button', { type: 'button', class: 'primary', onclick: async () => { try { await api('/guidelines', { method: 'PUT', body: { text: body.value } }); dirty = false; setStatus('Guidelines saved.'); guidelines(false); } catch (e) { fail(e); } } }, 'Save'),
          el('button', { type: 'button', class: 'ghost', onclick: () => { dirty = false; guidelines(false); } }, 'Cancel')]
        : el('button', { type: 'button', class: 'ghost', onclick: () => guidelines(true) }, 'Edit'))),
    el('p', { class: 'help', text: 'Saved as guidelines.md in ~/Projects/reviews-journal. The council and the drafter in Claude Code follow these rules.' }),
    body));
}

// ---------- a review

const command = (id, step) => `cd ~/Projects/reviews-journal && claude "/referee ${step} ${id}"`;

async function review(id, roundN) {
  const d = await api(`/r/${encodeURIComponent(id)}`);
  const r = d.review;
  const n = roundN || r.current_round;
  const rd = d.rounds.find((x) => x.n === n);
  const current = n === r.current_round;
  const ro = !current; // earlier rounds are read only
  crumbs(r.id);
  const reload = () => review(id, roundN);
  const save = async (path, body, msg, method = 'PUT') => { try { const j = await api(`/r/${encodeURIComponent(id)}${path}`, { method, body }); dirty = false; setStatus(msg); return j; } catch (e) { fail(e); throw e; } };
  const fileLink = (rel, label) => el('a', { href: `/reviews-file/${encodeURIComponent(r.id)}/${n}/${rel.split('/').map(encodeURIComponent).join('/')}`, target: '_blank', rel: 'noopener', text: label ?? rel });

  // header
  const head = el('div', { class: 'rv-head' },
    el('h1', { text: r.title || r.id }),
    el('div', { class: 'sub' }, el('span', { text: `${r.journal} · ${r.id}` }),
      r.deadline ? el('span', { class: `chip ${!rd.submitted && d.summary.due_in !== null && d.summary.due_in <= 7 ? 'due' : ''}`, text: `due ${fmtDate(r.deadline)}` }) : null,
      el('span', { class: `chip ${rd.decision}`, text: decisionLabel[rd.decision] }),
      el('span', { class: `chip ${rd.submitted ? 'submitted' : 'draft'}`, text: rd.submitted ? `Submitted ${fmtDate(rd.submitted_on)}` : 'Draft' })));
  const tabs = r.rounds.length > 1 ? el('nav', { class: 'tpl-tabs' }, r.rounds.map((x) => el('a', { href: `#r/${encodeURIComponent(r.id)}/${x.n}`, class: x.n === n ? 'current' : '', text: `Round ${x.n}${x.n === 1 ? '' : ' (revision)'}` }))) : null;

  // details
  const det = {
    deadline: el('input', { type: 'date', value: r.deadline ?? '', oninput: markDirty, disabled: ro }),
    paper_type: el('select', { oninput: markDirty, disabled: ro }, el('option', { value: '', text: 'Not set' }), ...['empirical', 'conceptual', 'review', 'qualitative', 'case-report', 'other'].map((t) => el('option', { value: t, text: t, selected: r.paper_type === t }))),
    title: el('input', { value: r.title ?? '', oninput: markDirty, disabled: ro }),
    conflicts_checked: el('input', { type: 'checkbox', checked: r.conflicts_checked, oninput: markDirty, disabled: ro }),
    expertise_gaps: el('input', { value: r.expertise_gaps ?? '', oninput: markDirty, disabled: ro, placeholder: 'e.g. Bayesian statistics' }),
  };
  const details = el('section', { class: 'card' }, el('h2', { text: 'Details' }),
    el('div', { class: 'form-grid' },
      el('label', { class: 'field wide' }, el('span', { text: 'Title' }), det.title),
      el('label', { class: 'field' }, el('span', { text: 'Deadline' }), det.deadline),
      el('label', { class: 'field' }, el('span', { text: 'Paper type' }), det.paper_type, el('small', { text: 'Decides which council members run.' })),
      el('label', { class: 'field' }, el('span', { text: 'Outside my expertise' }), det.expertise_gaps),
      el('label', { class: 'field', style: 'align-content:center' }, el('span', {}, det.conflicts_checked, ' No competing interests (checked)'))),
    ro ? null : el('div', { class: 'row-actions' }, el('button', { type: 'button', class: 'ghost', onclick: async () => {
      await save('/meta', { title: det.title.value, deadline: det.deadline.value, paper_type: det.paper_type.value, expertise_gaps: det.expertise_gaps.value, conflicts_checked: det.conflicts_checked.checked }, 'Details saved.'); reload();
    } }, 'Save details')));

  // materials
  const kind = el('select', {}, ['supplement', 'manuscript', 'response', 'other'].map((k) => el('option', { value: k, text: k })));
  const addFile = el('input', { type: 'file' });
  const materials = el('section', { class: 'card' }, el('h2', { text: 'Materials' }),
    el('ul', { class: 'materials' }, rd.materials.map((m) => el('li', {}, el('span', { class: 'chip', text: m.kind }), ' ', fileLink(`materials/${m.file}`, m.file),
      m.pages ? el('span', { class: 'help', text: ` · ${m.pages} pages` }) : null,
      m.text ? [' · ', fileLink(m.text, 'extracted text')] : null,
      m.scanned ? el('span', { class: 'err', text: ' · no text layer: needs OCR' }) : null))),
    ro ? null : el('div', { class: 'row-actions' }, addFile, kind, el('button', { type: 'button', class: 'ghost', onclick: async () => {
      if (!addFile.files[0]) return setStatus('Choose a file first.', 'error');
      setStatus('Adding…'); await save('/material', { file: await readFile(addFile.files[0]), kind: kind.value }, 'File added; text extracted on this computer.', 'POST'); reload();
    } }, 'Add file')));

  // my notes
  const notes = el('textarea', { class: 'big notes', value: rd.notes, oninput: markDirty, readonly: ro });
  const notesCard = el('section', { class: 'card' },
    el('h2', {}, 'My notes', el('span', { class: 'hint', text: 'Your own reading. The council never sees these.' })),
    notes,
    ro ? null : el('div', { class: 'row-actions' }, el('button', { type: 'button', class: 'primary', onclick: () => save('/notes', { text: notes.value }, 'Notes saved.') }, 'Save notes')));

  // council
  const cmdRow = (step, label) => el('div', { class: 'cmd' }, el('code', { text: command(r.id, step) }), el('button', { type: 'button', class: 'ghost small', onclick: () => copy(command(r.id, step), 'the Claude Code command') }, 'Copy'), el('span', { class: 'help', text: label }));
  const council = el('section', { class: 'card' },
    el('h2', {}, 'Council', el('span', { class: 'hint', text: 'Critical points only; no recommendation.' })),
    rd.report
      ? [el('div', { class: 'md', html: md(rd.report.split(/\n## Member reports/)[0]) }),
        rd.report.includes('\n## Member reports') ? el('details', { class: 'report' }, el('summary', { text: 'Show the members’ own reports' }), el('div', { class: 'md', html: md(`## Member reports${rd.report.split(/\n## Member reports/)[1]}`) })) : null]
      : [el('p', { class: 'empty', text: rd.council_prepared ? 'The council was started but has not reported yet.' : 'Not run yet. The council runs in Claude Code:' }),
        ro ? null : cmdRow('council', 'in Terminal, or type /referee council in a Claude Code session in reviews-journal.')]);

  // triage
  let points = (rd.triage ?? []).map((p) => ({ ...p }));
  const triageBody = el('tbody');
  const drawTriage = () => triageBody.replaceChildren(...points.map((p, i) => {
    const sel = el('select', { disabled: ro, onchange: () => { p.keep = sel.value === 'keep' ? true : sel.value === 'drop' ? false : null; markDirty(); drawTriage(); } },
      el('option', { value: '', text: '–', selected: p.keep == null }), el('option', { value: 'keep', text: 'Keep', selected: p.keep === true }), el('option', { value: 'drop', text: 'Drop', selected: p.keep === false }));
    const title = el('input', { value: p.title, disabled: ro || !/^R\d+$/.test(p.id), oninput: () => { p.title = title.value; markDirty(); } });
    const wording = el('textarea', { value: p.my_wording ?? '', readonly: ro, oninput: () => { p.my_wording = wording.value; markDirty(); } });
    return el('tr', { class: p.keep === true ? 'keep' : p.keep === false ? 'drop' : '' },
      el('td', { text: p.id }), el('td', {}, title, p.status ? el('span', { class: 'chip', text: p.status.replace('_', ' ') }) : null), el('td', {}, sel), el('td', {}, wording),
      ro || !/^R\d+$/.test(p.id) ? el('td') : el('td', {}, el('button', { type: 'button', class: 'ghost small', title: 'Remove this point', onclick: () => { points.splice(i, 1); markDirty(); drawTriage(); } }, '×')));
  }));
  drawTriage();
  const kept = () => points.filter((p) => p.keep === true).length;
  const triage = el('section', { class: 'card triage' },
    el('h2', {}, 'Triage', el('span', { class: 'hint', text: 'Keep only what is critical; usually three. Your own points are R1, R2 …' })),
    rd.triage === null && !points.length && !current ? el('p', { class: 'empty', text: 'No triage in this round.' }) :
      el('table', { class: 'lt' }, el('thead', {}, el('tr', {}, ...['', 'Point', 'Keep?', 'How I would put it', ''].map((h) => el('th', { text: h })))), triageBody),
    ro ? null : el('div', { class: 'row-actions' },
      el('button', { type: 'button', class: 'ghost', onclick: () => { const k = Math.max(0, ...points.filter((p) => /^R\d+$/.test(p.id)).map((p) => Number(p.id.slice(1)))) + 1; points.push({ id: `R${k}`, title: '', keep: true, my_wording: '' }); markDirty(); drawTriage(); } }, 'Add my own point'),
      el('button', { type: 'button', class: 'primary', onclick: async () => { await save('/triage', { points }, `Triage saved: ${kept()} point${kept() === 1 ? '' : 's'} kept.`); if (kept() > 6) setStatus(`${kept()} points kept: are they all critical?`, 'error'); } }, 'Save triage')));

  // the review: decision, submitted, two boxes
  const decision = el('select', { disabled: ro || rd.submitted }, Object.entries(decisionLabel).map(([k, v]) => el('option', { value: k, text: v, selected: rd.decision === k })));
  decision.onchange = async () => { await save('/decide', { decision: decision.value }, `Decision: ${decisionLabel[decision.value]}.${decision.value !== 'undecided' && rd.draft.editor.md?.includes('[DECISION') ? ' Update the decision sentences in the draft (or ask Claude Code to).' : ''}`, 'POST'); reload(); };
  const submitted = el('input', { type: 'checkbox', class: 'switch', checked: rd.submitted, disabled: ro, 'aria-label': 'Submitted' });
  const subErr = el('span', { class: 'err' });
  submitted.onchange = async () => {
    subErr.textContent = '';
    const j = await api(`/r/${encodeURIComponent(id)}/submit`, { method: 'POST', body: { on: submitted.checked } });
    if (!j.ok) { submitted.checked = !submitted.checked; subErr.textContent = j.error; return; }
    setStatus(submitted.checked ? 'Marked submitted.' : 'Back to draft.'); reload();
  };

  const box = (part, label) => {
    const src = rd.draft[part];
    let mode = 'text';
    const body = el('div', { class: 'box-body' });
    const btns = {};
    const show = (m) => {
      mode = m;
      for (const [k, b] of Object.entries(btns)) b.setAttribute('aria-pressed', String(k === m));
      if (m === 'text') body.replaceChildren(src.txt ? el('pre', { class: 'plain', text: src.txt }) : el('p', { class: 'empty', text: 'No draft yet.' }));
      if (m === 'formatted') body.replaceChildren(src.md ? el('div', { class: 'md', html: md(src.md) }) : el('p', { class: 'empty', text: 'No draft yet.' }));
      if (m === 'edit') {
        const ta = el('textarea', { class: 'big', value: src.md ?? (part === 'editor' ? 'To the Editor:\n\nI have decided to recommend [DECISION: undecided] of this manuscript.\n\nThank you again for the opportunity to review this submission.\n\nSincerely, Rasmus\n' : 'General comments to the author:\n\nThank you for the opportunity to review this manuscript, which I read with great interest.\n'), oninput: markDirty });
        body.replaceChildren(ta, el('p', { class: 'help', text: 'Markdown: ## for headings, *italics* for titles. The plain text version is made when you save.' }),
          el('div', { class: 'row-actions' }, el('button', { type: 'button', class: 'primary', onclick: async () => { const j = await save(`/draft/${part}`, { md: ta.value }, `${label} saved.`); reload(); if (j.open_placeholders?.length) setStatus(`Saved. Still open: ${j.open_placeholders.join('; ')}`); } }, 'Save'),
            el('button', { type: 'button', class: 'ghost', onclick: () => { dirty = false; show('text'); } }, 'Cancel')));
        ta.focus();
      }
    };
    const seg = el('div', { class: 'seg', role: 'group', 'aria-label': `${label} view` },
      btns.text = el('button', { type: 'button', onclick: () => show('text') }, 'Text'),
      btns.formatted = el('button', { type: 'button', onclick: () => show('formatted') }, 'Formatted'),
      ro || rd.submitted ? null : (btns.edit = el('button', { type: 'button', onclick: () => show('edit') }, 'Edit')));
    const b = el('div', { class: 'box' }, el('div', { class: 'box-head' }, el('h3', { text: label }),
      el('div', { class: 'lt-actions', style: 'margin:0' }, seg,
        el('button', { type: 'button', class: 'ghost small', disabled: !src.txt, onclick: () => copy(mode === 'formatted' ? src.md : src.txt, `the ${label.toLowerCase()} (${mode === 'formatted' ? 'Markdown' : 'plain text'})`) }, 'Copy'))), body);
    show('text');
    return b;
  };
  const finalFile = el('input', { type: 'file', accept: '.docx,.doc,.pdf,.rtf,.txt' });
  const reviewCard = el('section', { class: 'card' },
    el('h2', {}, 'Review', el('span', { class: 'hint', text: 'Stays a draft until you decide.' })),
    el('div', { class: 'decide' },
      el('label', {}, 'My decision', decision),
      el('label', {}, submitted, 'Submitted'), subErr),
    !rd.draft.authors.md && !rd.draft.editor.md && !ro ? cmdRow('draft', 'Claude Code drafts both parts from your notes and triage, in your style; or write them here with Edit.') : null,
    rd.open_placeholders.length ? el('div', { class: 'placeholders' }, el('strong', { text: 'Still open: ' }), rd.open_placeholders.join(' · ')) : null,
    el('div', { class: 'boxes', style: 'margin-top:0.75rem' }, box('editor', 'To the editor'), box('authors', 'Comments to the authors')),
    el('div', { class: 'row-actions' },
      el('span', { class: 'help', text: 'Final formatted version (e.g. Word):' }),
      rd.final.length ? rd.final.map((f) => fileLink(`final/${f}`, f)) : el('span', { class: 'help', text: 'none' }),
      ro ? null : [finalFile, el('button', { type: 'button', class: 'ghost', onclick: async () => {
        if (!finalFile.files[0]) return setStatus('Choose the file first.', 'error');
        await save('/final', { file: await readFile(finalFile.files[0]) }, 'Final version kept.', 'POST'); reload();
      } }, 'Upload final')]));

  // next round
  let nextRound = null;
  if (current && rd.submitted) {
    const ms = el('input', { type: 'file', accept: '.pdf,.docx,.doc' });
    const resp = el('input', { type: 'file', accept: '.pdf,.docx,.doc,.rtf,.txt' });
    nextRound = el('section', { class: 'card' }, el('h2', { text: 'Revised manuscript received?' }),
      el('p', { class: 'lt-intro', text: 'Start round ' + (n + 1) + ': the council will check, point by point, whether the authors addressed your review and whether their answers are sufficient.' }),
      el('div', { class: 'form-grid' }, el('label', { class: 'field' }, el('span', { text: 'Revised manuscript' }), ms), el('label', { class: 'field' }, el('span', { text: 'Authors’ response letter' }), resp)),
      el('div', { class: 'row-actions' }, el('button', { type: 'button', class: 'primary', onclick: async () => {
        if (!ms.files[0] || !resp.files[0]) return setStatus('Add both the revised manuscript and the response letter.', 'error');
        setStatus('Starting the revision round…');
        await save('/round', { manuscript: await readFile(ms.files[0]), response: await readFile(resp.files[0]) }, `Round ${n + 1} started.`, 'POST');
        afterRoute = [`Round ${n + 1} started.`]; if (location.hash === `#r/${encodeURIComponent(r.id)}`) reload(); else location.hash = `r/${encodeURIComponent(r.id)}`;
      } }, `Start round ${n + 1}`)));
  }

  $('#main').replaceChildren(head, tabs ?? '', ro ? el('p', { class: 'readonly-note', text: 'An earlier round: read only.' }) : '', details, materials, notesCard, council, triage, reviewCard, nextRound ?? '');
}

// ---------- routing

async function route() {
  if (dirty && !confirm('Leave without saving your changes?')) return;
  dirty = false;
  if (afterRoute) { setStatus(...afterRoute); afterRoute = null; } else setStatus('');
  const h = decodeURIComponent(location.hash.slice(1));
  try {
    if (h === 'new') return await newReview();
    if (h === 'guidelines') return await guidelines();
    const m = h.match(/^r\/([^/]+)(?:\/(\d+))?$/);
    if (m) return await review(m[1], m[2] ? Number(m[2]) : null);
    return await overview();
  } catch (e) { fail(e); }
}

drawWordmark();
window.addEventListener('hashchange', route);
route();
