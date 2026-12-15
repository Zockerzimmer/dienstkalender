// Konto, verschlüsselte Sicherung und Freigabe-Codes.
// Der Server sieht nur verschlüsselte Blöcke: Der Schlüssel zu den eigenen Daten
// entsteht aus dem Passwort, der Schlüssel zu einer Freigabe steckt im Code.

const enc = new TextEncoder();
export const b64 = (buf) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const random = (n) => crypto.getRandomValues(new Uint8Array(n));

export async function deriveKeys(email, password, salt = 'dienstkalender:') {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt + email.trim().toLowerCase()), iterations: 600000 }, base, 512));
  return { auth: b64(bits.slice(0, 32)), key: b64(bits.slice(32)) };
}

const aes = (key) => crypto.subtle.importKey('raw', unb64(key), 'AES-GCM', false, ['encrypt', 'decrypt']);
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

export async function seal(obj, key) {
  const zipped = await pipe(enc.encode(JSON.stringify(obj)), new CompressionStream('gzip'));
  const iv = random(12);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(key), zipped);
  return b64(iv) + '.' + b64(data);
}

export async function open(blob, key) {
  const [iv, data] = blob.split('.');
  const zipped = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aes(key), unb64(data));
  return JSON.parse(new TextDecoder().decode(await pipe(new Uint8Array(zipped), new DecompressionStream('gzip'))));
}

export const newShareSecret = () => ({ id: b64(random(16)), key: b64(random(32)) });
export const codeOf = (server, s) => `DK1.${b64(enc.encode(server))}.${s.id}.${s.key}`;
export function parseCode(text) {
  const m = String(text).match(/DK1\.([\w-]+)\.([\w-]{22})\.([\w-]{43})/);
  if (!m) return null;
  const server = new TextDecoder().decode(unb64(m[1]));
  if (!/^https:\/\/|^http:\/\/localhost[:/]/.test(server)) return null;
  return { server, id: m[2], key: m[3] };
}

export async function api(server, path, { method = 'GET', token, body } = {}) {
  let res;
  try {
    res = await fetch(server.replace(/\/$/, '') + '/api' + path, {
      method,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw new Error('Server nicht erreichbar.'); }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || `Serverfehler ${res.status}`), { status: res.status, body: json });
  return json;
}

export async function signIn(server, email, password, isNew, invite) {
  const { auth, key } = await deriveKeys(email, password);
  const { token } = await api(server, isNew ? '/register' : '/login', { method: 'POST', body: { email: email.trim().toLowerCase(), auth, invite: isNew ? invite : undefined } });
  return { server, email: email.trim().toLowerCase(), token, key };
}

// ---------- Anmeldung mit Google ----------
// Die App öffnet Google im Browser; das Geheimnis (verifier) bleibt in der App, der Server prüft das Token.
const hexSha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
export async function googleStart(server, clientId) {
  const verifier = b64(random(32));
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: server.replace(/\/$/, '') + '/google.html', response_type: 'id_token', scope: 'openid email', nonce: await hexSha(verifier), prompt: 'select_account' });
  return { verifier, url: 'https://accounts.google.com/o/oauth2/v2/auth?' + q };
}
// Ein Abruf: null, solange Google noch nicht fertig ist
export async function googleRedeem(server, verifier, invite) {
  const res = await fetch(server.replace(/\/$/, '') + '/api/google/redeem', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ verifier, invite }) }).catch(() => null);
  if (!res) return null;
  const json = await res.json().catch(() => ({}));
  if (res.status === 202) return null;
  if (!res.ok) throw Object.assign(new Error(json.error || 'Serverfehler ' + res.status), json);
  return { server, email: json.email, token: json.token, key: json.key, google: true, isNew: json.isNew };
}

// ---------- Wiederherstellungscode ----------
// Ein zufälliger Code (119 Bit), mit dem sich der Datenschlüssel zurückholen lässt.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newRecoveryCode() {
  let s = '';
  while (s.length < 24) { const [n] = random(1); if (n < 248) s += LETTERS[n % 31]; } // ohne Schieflage
  return s.match(/.{4}/g).join('-');
}
const plainCode = (code) => String(code).toUpperCase().replace(/[^A-Z0-9]/g, '');
const recoveryKeys = (email, code) => deriveKeys(email, plainCode(code), 'dienstkalender-recovery:');

export async function setupRecovery(account) {
  const code = newRecoveryCode();
  const r = await recoveryKeys(account.email, code);
  await api(account.server, '/recovery', { method: 'PUT', token: account.token, body: { auth: r.auth, blob: await seal({ key: account.key }, r.key) } });
  return code;
}

// Neues Passwort setzen: Daten mit dem alten Schlüssel öffnen und mit dem neuen verschließen.
export async function recover(server, email, code, password) {
  email = email.trim().toLowerCase();
  const r = await recoveryKeys(email, code);
  const got = await api(server, '/recover', { method: 'POST', body: { email, auth: r.auth } });
  const old = (await open(got.key, r.key)).key;
  const next = await deriveKeys(email, password);
  const { token } = await api(server, '/reset', { method: 'POST', body: {
    email, auth: r.auth, newAuth: next.auth, base: got.version,
    blob: got.blob ? await seal(await open(got.blob, old), next.key) : null,
    key: await seal({ key: next.key }, r.key),
  } });
  return { server, email, token, key: next.key, recovery: true };
}
