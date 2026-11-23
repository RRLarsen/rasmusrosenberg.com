// letters.rasmusrosenberg.com: the request form for letters of recommendation.
//   GET  /                      the form (answers and files are encrypted in the browser)
//   POST /submit                stores one encrypted submission (ciphertext only)
//   GET  /api/submissions       list waiting submissions        (dashboard only: Bearer token)
//   GET  /api/submissions/:id   one encrypted submission        (dashboard only)
//   DELETE /api/submissions/:id remove it once collected        (dashboard only)
// No logs, no analytics, no cookies. The Worker cannot read submissions: only the private key on
// Rasmus's laptop can.
import config from './config.json';
import publicKey from '../public-key.json';
import script from './form.client.js';
import style from './form.css';

interface Env { SUBMISSIONS: KVNamespace; FETCH_TOKEN: string }

const MAX_BYTES = 16 * 1024 * 1024; // encrypted answers plus up to ~10 MB of files
const PER_HOUR = 6; // submissions per address per hour

const security = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Strict-Transport-Security': 'max-age=31536000',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
const respond = (body: BodyInit | null, type: string, status = 200, extra: Record<string, string> = {}) =>
  new Response(body, { status, headers: { 'Content-Type': type, ...security, ...extra } });
const json = (data: unknown, status = 200) => respond(JSON.stringify(data), 'application/json; charset=utf-8', status, { 'Cache-Control': 'no-store' });

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
function page() {
  const data = JSON.stringify({ ...config, publicKey }).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Letter of recommendation request · ${esc(config.name)}</title>
<link rel="stylesheet" href="/form.css">
<script type="application/json" id="config">${data}</script>
<script src="/form.js" defer></script>
</head>
<body>
<header class="band">
  <div class="wrap">
    <p class="who">${esc(config.name)} · University of Toronto Mississauga</p>
    <h1>Letter of recommendation request</h1>
  </div>
</header>
<main class="wrap">
  <section class="intro">
    <p>Thank you for asking me to write for you. This form gives me what I need to write a letter that is accurate and useful. It takes about 15 minutes. Please submit it at least three weeks before your first deadline.</p>
    <p>Leave blank anything that does not apply. If you have asked me before, fill it in again: I keep your earlier answers, and new answers are added to your record.</p>
  </section>
  <noscript><p class="notice">This form needs JavaScript, because your answers are encrypted in your browser before they are sent. If you cannot use it, email me at <a href="mailto:${esc(config.email)}">${esc(config.email)}</a>.</p></noscript>
  <div id="app"></div>
</main>
<footer class="wrap foot"><p>No cookies, tracking or analytics. Questions: <a href="mailto:${esc(config.email)}">${esc(config.email)}</a></p></footer>
</body>
</html>`;
}

/** constant-time comparison of the dashboard's token */
async function authorized(req: Request, env: Env) {
  const got = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!env.FETCH_TOKEN || !got) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(got)), crypto.subtle.digest('SHA-256', enc.encode(env.FETCH_TOKEN))]);
  return crypto.subtle.timingSafeEqual(a, b);
}

async function rateLimited(req: Request, env: Env) {
  const ip = req.headers.get('CF-Connecting-IP') ?? 'local';
  const hour = new Date().toISOString().slice(0, 13);
  // only a hash of the address and hour is kept, for one hour
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${ip}|${hour}|letters`));
  const key = `r/${[...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  const n = Number((await env.SUBMISSIONS.get(key)) ?? 0);
  if (n >= PER_HOUR) return true;
  await env.SUBMISSIONS.put(key, String(n + 1), { expirationTtl: 3600 });
  return false;
}

async function submit(req: Request, env: Env) {
  if (Number(req.headers.get('Content-Length') ?? 0) > MAX_BYTES) return json({ ok: false, error: 'The files are too large. Please keep them under 10 MB in total, or email them to me.' }, 413);
  const text = await req.text();
  if (text.length > MAX_BYTES) return json({ ok: false, error: 'The files are too large. Please keep them under 10 MB in total, or email them to me.' }, 413);
  let body: any;
  try { body = JSON.parse(text); } catch { return json({ ok: false, error: 'The form could not be read. Please try again.' }, 400); }
  // a field people never see; bots fill it in
  if (body.website) return json({ ok: true, ref: 'ok' });
  const b64 = (x: unknown, max = MAX_BYTES) => typeof x === 'string' && x.length <= max && /^[A-Za-z0-9+/=]+$/.test(x);
  if (body.v !== 1 || body.consent !== true || !b64(body.key, 1024) || !b64(body.iv, 32) || !b64(body.data)) return json({ ok: false, error: 'The form could not be read. Please try again.' }, 400);
  if (await rateLimited(req, env)) return json({ ok: false, error: 'Too many submissions from this connection. Please try again in an hour.' }, 429);
  const at = new Date().toISOString();
  const ref = crypto.randomUUID().slice(0, 8);
  await env.SUBMISSIONS.put(`s/${at}-${ref}`, JSON.stringify({ v: 1, key: body.key, iv: body.iv, data: body.data }), { metadata: { at, size: text.length } });
  return json({ ok: true, ref });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    if (req.method === 'GET' && (path === '/' || path === '/index.html')) return respond(page(), 'text/html; charset=utf-8', 200, { 'Cache-Control': 'no-cache' });
    if (req.method === 'GET' && path === '/form.js') return respond(script, 'text/javascript; charset=utf-8', 200, { 'Cache-Control': 'no-cache' });
    if (req.method === 'GET' && path === '/form.css') return respond(style, 'text/css; charset=utf-8', 200, { 'Cache-Control': 'no-cache' });
    if (req.method === 'POST' && path === '/submit') return submit(req, env);

    if (path.startsWith('/api/')) {
      if (!(await authorized(req, env))) return json({ error: 'Not authorized' }, 401);
      const m = path.match(/^\/api\/submissions(?:\/([^/]+))?$/);
      if (m?.[1]) m[1] = decodeURIComponent(m[1]);
      if (!m || (m[1] && !/^[A-Za-z0-9:.-]+$/.test(m[1]))) return json({ error: 'Not found' }, 404);
      if (!m[1] && req.method === 'GET') {
        const out: { id: string; at?: string; size?: number }[] = [];
        let cursor: string | undefined;
        do {
          const r = await env.SUBMISSIONS.list<{ at: string; size: number }>({ prefix: 's/', cursor });
          for (const k of r.keys) out.push({ id: k.name.slice(2), ...k.metadata });
          cursor = r.list_complete ? undefined : r.cursor;
        } while (cursor);
        return json({ submissions: out });
      }
      if (m[1] && req.method === 'GET') {
        const v = await env.SUBMISSIONS.get(`s/${m[1]}`);
        return v ? respond(v, 'application/json; charset=utf-8', 200, { 'Cache-Control': 'no-store' }) : json({ error: 'Not found' }, 404);
      }
      if (m[1] && req.method === 'DELETE') { await env.SUBMISSIONS.delete(`s/${m[1]}`); return json({ ok: true }); }
      return json({ error: 'Not found' }, 404);
    }
    return respond('Not found', 'text/plain; charset=utf-8', 404);
  },
};
