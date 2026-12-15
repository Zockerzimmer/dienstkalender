// Google-Anmeldung: prüft das ID-Token (RS256) gegen Googles öffentliche Schlüssel.
const b64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const json = (s) => JSON.parse(new TextDecoder().decode(b64u(s)));

let cache = { keys: null, at: 0 };
export async function googleKeys(env) {
  if (env.GOOGLE_JWKS) return JSON.parse(env.GOOGLE_JWKS).keys; // nur für Tests
  if (cache.keys && Date.now() - cache.at < 3_600_000) return cache.keys;
  const res = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  if (!res.ok) throw new Error('Google nicht erreichbar');
  cache = { keys: (await res.json()).keys, at: Date.now() };
  return cache.keys;
}

// Gibt { sub, email, nonce } zurück oder wirft einen Fehler.
export async function verifyIdToken(token, env, now = Date.now()) {
  const parts = String(token).split('.');
  if (parts.length !== 3) throw new Error('Ungültiges Token');
  const header = json(parts[0]), payload = json(parts[1]);
  if (header.alg !== 'RS256') throw new Error('Ungültiges Token');
  const jwk = (await googleKeys(env)).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('Unbekannter Schlüssel');
  const key = await crypto.subtle.importKey('jwk', { ...jwk, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) throw new Error('Ungültige Signatur');
  if (!env.GOOGLE_CLIENT_ID || payload.aud !== env.GOOGLE_CLIENT_ID) throw new Error('Falsche Anwendung');
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(payload.iss)) throw new Error('Falscher Aussteller');
  if (!(payload.exp * 1000 > now)) throw new Error('Token abgelaufen');
  if (!payload.sub || !payload.email || payload.email_verified !== true) throw new Error('E-Mail nicht bestätigt');
  return { sub: String(payload.sub), email: String(payload.email).toLowerCase(), nonce: String(payload.nonce || '') };
}
