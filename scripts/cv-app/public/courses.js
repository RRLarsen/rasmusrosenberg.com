// Courses: the courses by code, a page per course with its terms, and a page per term with links to
// its files. Files open in their usual app and folders in Finder; nothing is copied or changed.
import { drawWordmark } from '/wordmark.js';

const $ = (sel) => document.querySelector(sel);
const el = (tag, attrs = {}, ...children) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'text') n.textContent = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== undefined && c !== null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
};
const api = async (path, opts = {}) => {
  const r = await fetch(`/api/${path}`, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j;
};
const setStatus = (text, kind = '') => { $('#status').textContent = text; $('#status').className = `status ${kind}`; };

/** trail: [label, address] pairs; the last one is the current page */
function crumbs(trail) {
  const all = [['Dashboard', '/'], ['Courses', '/courses#'], ...trail];
  $('#crumbs').replaceChildren(...all.flatMap(([label, href], i) => [
    i ? el('span', { class: 'sep', 'aria-hidden': 'true' }, '›') : null,
    i === all.length - 1 ? el('span', { class: 'brand', 'aria-current': 'page' }, label) : el('a', { href }, label),
  ].filter(Boolean)));
  document.title = [...trail.map(([label]) => label).reverse(), 'Courses'].join(': ');
}

/** a small Finder face for the Open Course Folder button */
function finderIcon() {
  const span = el('span', { class: 'finder', 'aria-hidden': 'true' });
  span.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18"><defs><clipPath id="finder-clip"><rect x="1" y="1" width="22" height="22" rx="5"/></clipPath></defs>
    <g clip-path="url(#finder-clip)"><rect width="24" height="24" fill="#e9f3fb"/><path d="M0 0h13.5c-2 4-3 8-3 12.5h3c0 4 .3 8 1.2 11.5H0z" fill="#3d9be9"/></g>
    <g fill="none" stroke="#12324a" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 1c-2 4-3 7.5-3 11.5h3c0 4 .3 7.5 1.2 10.5"/><path d="M6.5 7.5v2M17.5 7.5v2"/><path d="M5 16c4 3.2 10 3.2 14 0"/></g></svg>`;
  return span;
}

const plural = (n) => `${n} item${n === 1 ? '' : 's'}`;
const tag = (x) => (x.kind === 'missing' ? el('span', { class: 'tag missing', text: 'Not found' })
  : x.kind === 'folder' ? el('span', { class: 'tag', text: `Folder, ${plural(x.count)}` })
    : x.online ? el('span', { class: 'tag', title: 'Not downloaded to this computer; opening it downloads it from OneDrive', text: 'Online only' }) : null);

/** two files with the same name in one row: say which folder each is in */
const twin = (row, x) => row.items.filter((y) => y.name === x.name).length > 1 && el('span', { class: 'tag', text: `in ${x.path.split('/').at(-2)}` });

async function openItem(base, x) {
  setStatus(`Opening ${x.name}…`);
  try { await api(`${base}/open`, { method: 'POST', body: { path: x.path } }); setStatus(''); }
  catch (err) { setStatus(err.message, 'error'); }
}

// ---------- the overview: class averages (left) and the grading scheme (right)

const round1 = (n) => n.toFixed(1);
function overview(o) {
  if (!o) return null;
  const { result, scheme } = o;
  const state = result && [`${result.students} students`, result.draft && 'draft grades', result.provisional && `${result.provisional} provisional`].filter(Boolean).join(', ');
  const left = el('section', { class: 'ov-grades', 'aria-labelledby': 'ov-avg' },
    el('h2', { id: 'ov-avg', text: 'Class average' }),
    result ? [
      el('p', { class: 'ov-hero' }, el('span', { class: 'ov-number', text: `${round1(result.average)}%` }),
        el('span', { class: 'ov-letter' }, el('strong', { text: result.letter }), el('span', { text: `GPA ${round1(result.gpa)}` }))),
      el('p', { class: 'ov-state', text: state }),
      el('ul', { class: 'ov-bars' }, scheme.filter((s) => s.average !== undefined).map((s) => {
        const fill = el('span', { class: 'fill' });
        fill.style.width = `${Math.min(100, Math.max(0, s.average))}%`;
        return el('li', { title: `${s.item}: class average ${round1(s.average)}%, worth ${s.weight}% of the final grade` },
          el('span', { class: 'name', text: s.item }), el('span', { class: 'track', 'aria-hidden': 'true' }, fill), el('span', { class: 'value', text: `${round1(s.average)}%` }));
      })),
      el('p', { class: 'ov-note', text: 'Missing work counts as zero.' }),
    ] : el('p', { class: o.problem ? 'load-error' : 'ov-state', role: o.problem ? 'alert' : undefined, text: o.problem || 'No final grades yet.' }));
  const right = el('section', { class: 'ov-scheme', 'aria-labelledby': 'ov-sch' },
    el('h2', { id: 'ov-sch', text: 'Grading scheme' }),
    el('table', {},
      el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Item' }), el('th', { scope: 'col', text: 'Date' }), el('th', { scope: 'col', class: 'num', text: 'Weight' }))),
      el('tbody', {}, scheme.map((s) => el('tr', {}, el('th', { scope: 'row', text: s.item }), el('td', { text: s.when ?? '' }), el('td', { class: 'num', text: `${s.weight}%` })))),
      el('tfoot', {}, el('tr', {}, el('th', { scope: 'row', colspan: 2, text: 'Total' }), el('td', { class: 'num', text: `${scheme.reduce((n, s) => n + s.weight, 0)}%` })))));
  return el('div', { class: 'overview' }, left, right);
}

// ---------- choosing a row's links by hand

function pick(base, folder, row) {
  const chosen = new Set(row.items.filter((x) => x.kind !== 'missing').map((x) => x.path));
  const where = el('p', { class: 'where' });
  const listing = el('ul');
  const count = el('span', { class: 'count-text', role: 'status' });
  const showCount = () => { count.textContent = `${chosen.size} selected`; };
  const save = async (paths) => {
    try {
      await api(`${base}/links`, { method: 'PUT', body: { row: row.id, paths } });
      dialog.close();
      await render();
      setStatus('Links saved.');
    } catch (err) { count.textContent = err.message; }
  };
  const show = async (path) => {
    try {
      const r = await api(`${base}/browse?path=${encodeURIComponent(path)}`);
      where.replaceChildren(...[r.path && el('button', { type: 'button', onclick: () => show(r.path.split('/').slice(0, -1).join('/')) }, '‹ Up'), r.path || 'All terms of this course'].filter(Boolean));
      listing.replaceChildren(...r.items.map((x) => {
        const box = el('input', { type: 'checkbox', checked: chosen.has(x.path), onchange: () => { if (box.checked) chosen.add(x.path); else chosen.delete(x.path); showCount(); } });
        return el('li', {}, el('label', {}, box, el('span', {}, x.name, tag(x))),
          x.kind === 'folder' && el('button', { type: 'button', 'aria-label': `Look inside ${x.name}`, onclick: () => show(x.path) }, 'Look inside'));
      }));
      listing.scrollTop = 0;
    } catch (err) { count.textContent = err.message; }
  };
  const dialog = el('dialog', { class: 'picker', 'aria-labelledby': 'pick-h', onclose: () => dialog.remove() },
    el('h2', { id: 'pick-h', text: `Links for ${row.label}` }), where, listing,
    el('div', { class: 'actions' }, count,
      row.chosen && el('button', { type: 'button', title: 'Find the links by file name again', onclick: () => save(null) }, 'Use automatic links'),
      el('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'),
      el('button', { type: 'button', class: 'primary', onclick: () => save([...chosen]) }, 'Save links')));
  document.body.append(dialog);
  dialog.showModal();
  showCount();
  show(folder);
}

// ---------- notes save themselves shortly after typing stops, and when leaving the page

let flushNotes = async () => {};
function notesBox(base, text) {
  let saved = text;
  let timer;
  const save = async () => {
    clearTimeout(timer);
    const now = area.value;
    if (now === saved) return;
    const before = saved;
    saved = now;
    try { await api(`${base}/notes`, { method: 'PUT', body: { text: now }, keepalive: true }); setStatus('Notes saved.'); }
    catch (err) { saved = before; setStatus(`Notes not saved: ${err.message}`, 'error'); }
  };
  const area = el('textarea', { class: 'term-notes', id: 'notes', placeholder: 'For example, what to change next time', oninput: () => { clearTimeout(timer); timer = setTimeout(save, 800); }, onchange: save });
  area.value = text;
  flushNotes = save;
  return [el('label', { class: 'notes-label', for: 'notes', text: 'Notes' }), area];
}
window.addEventListener('pagehide', () => { flushNotes(); });

// ---------- pages

let drawing = 0;
async function render() {
  const turn = ++drawing; // a slower, older page must not replace a newer one
  await flushNotes();
  const { courses } = await api('courses');
  const [courseId, termId] = location.hash.slice(1).split('/');
  const course = courses.find((c) => c.id === courseId);
  const term = course?.terms.find((t) => t.id === termId);
  const page = async () => {
    if (!course) return [el('div', { class: 'tool-cards' }, courses.map((c) => el('a', { class: 'tool-card course-card', href: `#${c.id}` }, el('h2', { text: c.code }), el('p', { text: c.title }))))];
    if (!term) return [el('h1', { class: 'course-h', text: course.title }), el('div', { class: 'tool-cards' }, course.terms.map((t) => el('a', { class: 'tool-card', href: `#${course.id}/${t.id}` }, el('p', { class: 'code', text: course.code }), el('h2', { text: t.label }))))];
    const base = `courses/${course.id}/${term.id}`;
    const t = await api(base);
    return [el('section', { class: 'tool-page' },
      el('h1', { text: `${course.code}, ${term.label}` }),
      el('p', { class: 'meta', text: course.title }),
      overview(t.overview),
      el('div', { class: 'actions' }, el('button', { type: 'button', class: 'primary open-folder', onclick: () => openItem(base, { path: t.folder, name: 'the course folder' }) }, finderIcon(), 'Open Course Folder')),
      el('div', { class: 'term-rows' }, t.rows.map((row) => el('section', { class: 'term-row' },
        el('h2', { text: row.label }),
        el('div', { class: 'links' }, row.items.length
          ? el('ul', {}, row.items.map((x) => el('li', {}, x.kind === 'missing' ? x.name : el('button', { type: 'button', class: 'file', onclick: () => openItem(base, x) }, x.name), twin(row, x), tag(x))))
          : el('p', { class: 'none', text: 'Not linked' })),
        el('button', { type: 'button', class: 'change', 'aria-label': `Change links for ${row.label}`, onclick: () => pick(base, t.folder, row) }, 'Change')))),
      notesBox(base, t.notes))];
  };
  crumbs([course && [course.code, `#${course.id}`], term && [term.label, '']].filter(Boolean));
  const content = await page().catch((err) => [el('p', { class: 'load-error', role: 'alert', text: err.message })]);
  if (turn === drawing) $('#main').replaceChildren(...content);
}
const start = () => render().catch((err) => setStatus(`Could not load: ${err.message}`, 'error'));

window.addEventListener('hashchange', () => { setStatus(''); start(); });
drawWordmark();
start();
