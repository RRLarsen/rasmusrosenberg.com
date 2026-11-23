// One-time setup for the letters intake form: makes the encryption keypair and the fetch token.
//   node scripts/letters/intake-keys.ts            create them (refuses if they already exist)
//   node scripts/letters/intake-keys.ts --show-token   print the fetch token (to set it on Cloudflare)
//
// The private key and the token go into the macOS Keychain (never into files or the repository).
// The public key is written to workers/letters-intake/public-key.json (public by design: it can
// only lock, not unlock). Students' browsers encrypt with it; only this Mac can decrypt.
// Back up the private key (e.g. in your password manager) with:
//   security find-generic-password -s "rasmusrosenberg.com letters intake" -a private-key -w
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const SERVICE = 'rasmusrosenberg.com letters intake';

export function keychainGet(account: string): string | null {
  try { return execFileSync('security', ['find-generic-password', '-s', SERVICE, '-a', account, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return null; }
}
function keychainSet(account: string, value: string) {
  execFileSync('security', ['add-generic-password', '-s', SERVICE, '-a', account, '-w', value, '-U']);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--show-token')) {
    const t = keychainGet('fetch-token');
    if (!t) { console.error('No token yet: run without --show-token first.'); process.exit(1); }
    process.stdout.write(t);
    process.exit(0);
  }
  if (keychainGet('private-key')) {
    console.error('Keys already exist in the Keychain. Making new ones would make waiting submissions unreadable; delete the Keychain items first if you really mean to.');
    process.exit(1);
  }
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 4096, publicExponent: 0x10001 });
  // stored base64-encoded so the Keychain holds a single line
  keychainSet('private-key', Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' }) as string).toString('base64'));
  keychainSet('fetch-token', randomBytes(32).toString('base64url'));
  const jwk = publicKey.export({ format: 'jwk' });
  writeFileSync(join(process.cwd(), 'workers', 'letters-intake', 'public-key.json'), JSON.stringify({ ...jwk, alg: 'RSA-OAEP-256', ext: true, key_ops: ['encrypt'] }, null, 2) + '\n');
  console.log('Keys made. Private key and fetch token are in the Keychain; public key in workers/letters-intake/public-key.json.');
}
