// The request form. Builds the questions from the page's config, then encrypts the answers and
// files in the browser before sending: a fresh AES-256-GCM key per submission, itself encrypted
// with Rasmus's public RSA-OAEP key. Only his laptop holds the private key.
(() => {
  const config = JSON.parse(document.getElementById('config').textContent);
  const app = document.getElementById('app');
  const MAX_FILES = 10 * 1024 * 1024;
  const answers = { applications: [{}], courses: [{}], experience: [] };
  let files = [];
  let uid = 0;

  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k === 'value') n.value = v;
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
  };
  const optionsOf = (q) => (q.options ?? []).map((o) => (typeof o === 'string' ? { id: o, label: o } : o));

  // ---------- one input
  function input(q, value, set, id) {
    const common = { id, name: q.name, 'aria-describedby': q.help ? `${id}-help` : undefined, required: q.required || undefined };
    if (q.type === 'textarea') return el('textarea', { ...common, rows: 4, value: value ?? '', oninput: (e) => set(e.target.value) });
    if (q.type === 'select' || q.type === 'yesno') {
      const opts = q.type === 'yesno' ? [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] : optionsOf(q);
      const s = el('select', { ...common, onchange: (e) => set(e.target.value) }, el('option', { value: '', text: 'Choose…' }), opts.map((o) => el('option', { value: o.id, text: o.label })));
      s.value = value ?? '';
      return s;
    }
    if (q.name === 'code') return el('input', { ...common, type: 'text', list: 'courses', autocomplete: 'off', value: value ?? '', placeholder: 'e.g. FSC220', oninput: (e) => set(e.target.value.split(/\s/)[0].toUpperCase()) });
    if (q.name === 'deadline') return el('input', { ...common, type: 'date', value: value ?? '', oninput: (e) => set(e.target.value) });
    const type = q.type === 'number' ? 'text' : q.type;
    return el('input', { ...common, type, inputmode: q.type === 'number' ? 'decimal' : undefined, value: value ?? '', autocomplete: { first: 'given-name', last: 'family-name', email: 'email' }[q.name], oninput: (e) => set(e.target.value) });
  }
  function field(q, value, set, wide) {
    const id = `f${++uid}`;
    return el('div', { class: `field${wide || q.type === 'textarea' ? ' wide' : ''}`, 'data-name': q.name },
      el('label', { for: id }, q.label, q.required ? el('span', { class: 'req', 'aria-hidden': 'true', text: ' *' }) : null),
      input(q, value, set, id),
      q.help ? el('small', { id: `${id}-help`, text: q.help }) : null);
  }

  // ---------- repeating groups (applications, courses, experience)
  function group(q) {
    const box = el('div', { class: 'group', role: 'group', 'aria-label': q.label });
    const rows = answers[q.name] ?? (answers[q.name] = []);
    const draw = () => {
      box.replaceChildren(...[
        el('div', { class: 'group-head' }, el('h3', {}, q.label, q.required ? el('span', { class: 'req', 'aria-hidden': 'true', text: ' *' }) : null), q.help ? el('p', { class: 'help', text: q.help }) : null),
        rows.map((row, i) => el('div', { class: 'row' },
          q.fields.map((f) => field(f, row[f.name], (v) => { row[f.name] = v; }, f.type === 'textarea')),
          el('button', { type: 'button', class: 'link remove', 'aria-label': `Remove ${q.label.toLowerCase()} ${i + 1}`, onclick: () => { rows.splice(i, 1); draw(); } }, 'Remove'))),
        el('button', { type: 'button', class: 'add', onclick: () => { rows.push({}); draw(); box.querySelectorAll('.row').item(rows.length - 1)?.querySelector('input,select,textarea')?.focus(); } }, rows.length ? 'Add another' : 'Add')].flat(Infinity));
    };
    draw();
    return box;
  }

  // ---------- conditional questions ("when")
  function applyConditions() {
    for (const q of config.questions) if (q.when) {
      const node = app.querySelector(`[data-name="${q.name}"]`);
      if (node) node.hidden = answers[q.when.name] !== q.when.is;
    }
  }

  // ---------- the form
  function build() {
    const sections = [...new Set(config.questions.map((q) => q.section))].filter((s) => s !== 'Files');
    const status = el('p', { class: 'status', role: 'alert', 'aria-live': 'assertive' });
    const fileInput = el('input', { id: 'files', type: 'file', multiple: true, accept: '.pdf,.doc,.docx,.rtf,.txt,.odt', onchange: (e) => {
      files = [...e.target.files];
      const total = files.reduce((n, f) => n + f.size, 0);
      fileNote.textContent = files.length ? `${files.length} file${files.length > 1 ? 's' : ''}, ${(total / 1048576).toFixed(1)} MB${total > MAX_FILES ? ': too large, please keep under 10 MB in total' : ''}` : '';
    } });
    const fileNote = el('small', { class: 'file-note' });
    const consent = el('input', { type: 'checkbox', id: 'consent', required: true });
    const send = el('button', { type: 'submit', class: 'send' }, 'Encrypt and send');
    const form = el('form', { novalidate: true },
      el('datalist', { id: 'courses' }, config.courses.map((c) => el('option', { value: `${c.code} ${c.title}` }))),
      sections.map((sec) => el('fieldset', {}, el('legend', { text: sec }),
        el('div', { class: 'grid' }, config.questions.filter((q) => q.section === sec).map((q) => q.type === 'group' ? group(q) :
          field(q, answers[q.name], (v) => { answers[q.name] = v; if (config.questions.some((x) => x.when?.name === q.name)) applyConditions(); }))))),
      el('fieldset', {}, el('legend', { text: 'Files' }),
        el('div', { class: 'field wide' }, el('label', { for: 'files', text: 'CV, transcript, personal statement (optional)' }), fileInput,
          el('small', { text: 'PDF or Word, up to 10 MB in total. A transcript helps me most; an unofficial one is fine.' }), fileNote)),
      el('fieldset', { class: 'privacy' }, el('legend', { text: 'Privacy and consent' }),
        el('p', {}, 'Your answers and files are ', el('strong', { text: 'encrypted in your browser' }), ' before they are sent. They are stored only in encrypted form until my computer collects them, and are then deleted from the server. Only I can read them, and I use them only to write your letters.'),
        el('p', {}, 'Please share only what you are comfortable sharing; what you submit is your responsibility. If you would rather not send something through this form, you can email it to me at ', el('a', { href: `mailto:${config.email}`, text: config.email }), ' instead, though I recommend the form: it keeps everything in one place.'),
        el('label', { class: 'check', for: 'consent' }, consent, el('span', { text: 'I agree that Prof. Larsen may use the information I provide here, including my grades, to write letters of recommendation and to share them with the programs, awards or employers I list.' })),
        el('div', { class: 'hp', 'aria-hidden': 'true' }, el('label', { for: 'website', text: 'Leave this empty' }), el('input', { id: 'website', name: 'website', type: 'text', tabindex: '-1', autocomplete: 'off' }))),
      el('div', { class: 'actions' }, send, status));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const problems = check(consent.checked);
      if (problems.length) { status.className = 'status error'; status.textContent = `Please complete: ${problems.join('; ')}.`; return; }
      if (files.reduce((n, f) => n + f.size, 0) > MAX_FILES) { status.className = 'status error'; status.textContent = 'The files are larger than 10 MB in total. Please leave some out or email them to me.'; return; }
      send.disabled = true;
      status.className = 'status';
      status.textContent = 'Encrypting…';
      try {
        const payload = await encrypt(cleaned());
        status.textContent = 'Sending…';
        const r = await fetch('/submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ v: 1, consent: true, website: form.querySelector('#website').value, ...payload }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.error || 'The form could not be sent. Please try again.');
        done(j.ref);
      } catch (err) {
        send.disabled = false;
        status.className = 'status error';
        status.textContent = err.message || 'Something went wrong. Please try again, or email me.';
      }
    });
    window.addEventListener('beforeunload', (e) => { if (!sent && Object.keys(answers).some((k) => String(answers[k] ?? '').trim() && !Array.isArray(answers[k]))) { e.preventDefault(); e.returnValue = ''; } });
    app.replaceChildren(form);
    applyConditions();
  }

  let sent = false;
  const has = (v) => String(v ?? '').trim() !== '';
  function cleaned() {
    const out = {};
    for (const [k, v] of Object.entries(answers)) {
      const q = config.questions.find((x) => x.name === k);
      if (q?.when && answers[q.when.name] !== q.when.is) continue;
      if (Array.isArray(v)) { const rows = v.filter((r) => Object.values(r).some(has)); if (rows.length) out[k] = rows; }
      else if (has(v)) out[k] = String(v).trim();
    }
    return out;
  }
  function check(consented) {
    const a = cleaned();
    const missing = [];
    for (const q of config.questions) {
      if (!q.required || (q.when && answers[q.when.name] !== q.when.is)) continue;
      if (q.type === 'group') {
        const rows = a[q.name] ?? [];
        if (!rows.length || rows.some((r) => q.fields.some((f) => f.required && !has(r[f.name])))) missing.push(q.label.toLowerCase());
      } else if (!has(a[q.name])) missing.push(q.label.replace(/ \(.*\)$/, '').toLowerCase());
    }
    if (has(a.email) && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a.email)) missing.push('a valid email address');
    if (!consented) missing.push('the consent box');
    return missing;
  }

  // ---------- encryption
  const b64 = (buf) => {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  async function encrypt(answersOut) {
    const fileData = await Promise.all(files.map(async (f) => ({ name: f.name, type: f.type, size: f.size, data: b64(await f.arrayBuffer()) })));
    const plain = new TextEncoder().encode(JSON.stringify({ answers: answersOut, files: fileData, submitted_at: new Date().toISOString() }));
    const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, plain);
    const rsa = await crypto.subtle.importKey('jwk', config.publicKey, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
    const key = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, rsa, await crypto.subtle.exportKey('raw', aes));
    return { key: b64(key), iv: b64(iv), data: b64(data) };
  }

  function done(ref) {
    sent = true;
    app.replaceChildren(el('section', { class: 'done', tabindex: '-1' },
      el('h2', { text: 'Thank you. Your request has arrived.' }),
      el('p', { text: 'It is stored encrypted until my computer collects it. I will be in touch if I need anything else. Please add me as a referee in each application system as usual; the invitations they send me tell me where each letter should go.' }),
      el('p', { class: 'ref', text: `Reference: ${ref}` }),
      el('p', {}, 'Something to add or correct later? Fill in the form again, or email me at ', el('a', { href: `mailto:${config.email}`, text: config.email }), '.')));
    app.querySelector('.done').focus();
    window.scrollTo({ top: 0 });
  }

  if (!window.crypto?.subtle) {
    app.replaceChildren(el('p', { class: 'notice' }, 'Your browser cannot encrypt the form. Please use an up-to-date browser, or email me at ', el('a', { href: `mailto:${config.email}`, text: config.email }), '.'));
    return;
  }
  build();
})();
