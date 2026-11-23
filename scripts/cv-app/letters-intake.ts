// Collects letter requests from the intake form (letters.rasmusrosenberg.com): lists the waiting
// encrypted submissions, decrypts each with the private key in the macOS Keychain, files it under
// the student (new or matched: see receiveIntake), saves the attached files in the student's
// files/ folder, and then deletes the submission from Cloudflare. Run hourly by the dashboard and
// on "Check for requests". State (when last checked, what arrived) is in
// private/letters/intake-state.json.
import { createPrivateKey, privateDecrypt, createDecipheriv, constants } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { keychainGet } from '../letters/intake-keys.ts';
import { LETTERS, settings, receiveIntake } from './letters.ts';
import { safeName } from './letters-form.ts';

const STATE = join(LETTERS, 'intake-state.json');
type Received = { ref: string; student: string; name: string; at: string; files: number; isNew: boolean; seen?: boolean };
type State = { checked_at?: string; error?: string; received: Received[] };

export const readState = (): State => (existsSync(STATE) ? { received: [], ...JSON.parse(readFileSync(STATE, 'utf8')) } : { received: [] });
const writeState = (s: State) => { mkdirSync(LETTERS, { recursive: true }); writeFileSync(STATE, JSON.stringify(s, null, 2)); };

const baseUrl = () => (process.env.LETTERS_INTAKE_URL || (settings() as any).intake_url || 'https://letters.rasmusrosenberg.com').replace(/\/$/, '');
export const configured = () => !!keychainGet('private-key') && !!keychainGet('fetch-token');

/** decrypt one submission: RSA-OAEP (SHA-256) unwraps the AES-256-GCM key; GCM's tag is the last 16 bytes */
export function decrypt(payload: { key: string; iv: string; data: string }, pem: string) {
  const key = privateDecrypt({ key: createPrivateKey(pem), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(payload.key, 'base64'));
  const data = Buffer.from(payload.data, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(payload.iv, 'base64'));
  decipher.setAuthTag(data.subarray(data.length - 16));
  const plain = Buffer.concat([decipher.update(data.subarray(0, data.length - 16)), decipher.final()]);
  return JSON.parse(plain.toString('utf8')) as { answers: Record<string, any>; files: { name: string; type: string; size: number; data: string }[]; submitted_at: string };
}

let running: Promise<any> | null = null;
/** collect everything waiting; returns how many arrived */
export function check() {
  running ??= collect().finally(() => { running = null; });
  return running;
}

async function collect() {
  const state = readState();
  const token = keychainGet('fetch-token');
  const b64 = keychainGet('private-key');
  if (!token || !b64) return { ok: false, message: 'The intake form is not set up on this Mac (no keys in the Keychain).' };
  const pem = Buffer.from(b64, 'base64').toString('utf8');
  const headers = { Authorization: `Bearer ${token}` };
  const arrived: Received[] = [];
  state.error = undefined;
  try {
    const r = await fetch(`${baseUrl()}/api/submissions`, { headers, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`the form site answered ${r.status}`);
    const { submissions } = await r.json() as { submissions: { id: string; at?: string }[] };
    for (const sub of submissions.sort((a, b) => a.id.localeCompare(b.id))) {
      const g = await fetch(`${baseUrl()}/api/submissions/${encodeURIComponent(sub.id)}`, { headers, signal: AbortSignal.timeout(60000) });
      // Cloudflare's listing can lag up to a minute behind a delete: 404 means already collected
      if (g.status === 404) continue;
      if (!g.ok) { state.error = `A request (${sub.id}) could not be downloaded (${g.status}); it was left on the server.`; continue; }
      let content;
      try { content = decrypt(await g.json(), pem); }
      catch { state.error = `A request (${sub.id}) could not be decrypted; it was left on the server.`; continue; }
      const date = (sub.at ?? content.submitted_at ?? new Date().toISOString()).slice(0, 10);
      const { id, isNew } = receiveIntake(content.answers, 'form', date);
      // attached files: the student's files/ folder, named date_original-name.ext
      const dir = join(LETTERS, 'students', id, 'files');
      mkdirSync(dir, { recursive: true });
      for (const f of content.files ?? []) {
        const ext = extname(f.name).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 6);
        let name = `${date}_${safeName(f.name.replace(/\.[^.]+$/, '')).slice(0, 60) || 'file'}${ext}`, n = 2;
        while (existsSync(join(dir, name))) name = name.replace(/(_\d+)?(\.[^.]*)?$/, `_${n++}$2`);
        writeFileSync(join(dir, name), Buffer.from(f.data, 'base64'));
      }
      // filed safely: now remove it from Cloudflare
      await fetch(`${baseUrl()}/api/submissions/${encodeURIComponent(sub.id)}`, { method: 'DELETE', headers, signal: AbortSignal.timeout(20000) });
      arrived.push({ ref: sub.id.slice(-8), student: id, name: `${content.answers.preferred || content.answers.first} ${content.answers.last}`, at: sub.at ?? date, files: content.files?.length ?? 0, isNew });
    }
  } catch (e: any) {
    state.error = `Could not reach the request form: ${e.message}`;
  }
  state.checked_at = new Date().toISOString();
  state.received = [...arrived, ...state.received].slice(0, 200);
  writeState(state);
  return { ok: !state.error, arrived: arrived.length, message: state.error ?? (arrived.length ? `${arrived.length} new request${arrived.length > 1 ? 's' : ''} filed.` : 'No new requests.') };
}

/** opening a student's page marks their arrivals as seen (they leave the notifications) */
export function markSeen(student: string) {
  const s = readState();
  let changed = false;
  for (const r of s.received) if (r.student === student && !r.seen) { r.seen = true; changed = true; }
  if (changed) writeState(s);
}
