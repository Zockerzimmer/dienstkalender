// Cloudflare Worker + D1. Speichert nur verschlüsselte Blöcke.
import { verifyIdToken } from './google.js';
const MAX_BLOB = 1_900_000; // D1-Zeilengrenze liegt bei 2 MB
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
  'access-control-allow-headers': 'content-type,authorization',
};
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors } });
const fail = (status, error, extra = {}) => reply({ error, ...extra }, status);
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const rand = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const isBlob = (s) => typeof s === 'string' && s.length <= MAX_BLOB && /^[\w-]+\.[\w-]+$/.test(s);

async function newSession(env, userId) {
  const token = rand();
  await env.DB.prepare('INSERT INTO sessions (token, user_id, created) VALUES (?, ?, ?)').bind(await sha(token), userId, Date.now()).run();
  return token;
}
const session = async (env, userId) => reply({ token: await newSession(env, userId) });

// Datenschlüssel eines Google-Kontos: aus einem Geheimnis des Servers und der Google-Kennung.
// Hier liest der Server mit (anders als beim Konto mit Passwort), dafür braucht es kein Passwort.
async function googleKey(env, sub) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.GOOGLE_KEY_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('dienstkalender-google-key:' + sub)));
  let s = '';
  for (const b of mac) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function handle(request, env) {
  const url = new URL(request.url);
  // Bestätigt Android, dass dieser Link zur App gehört (Fingerabdruck des Signaturzertifikats)
  if (url.pathname === '/.well-known/assetlinks.json') {
    return new Response(JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'at.dienstkalender.app', sha256_cert_fingerprints: ['7F:9E:65:B6:EA:E2:0C:54:D7:F6:C5:39:6B:A3:78:3B:66:54:F2:20:13:6F:81:F4:74:FF:B6:7A:FB:2B:EF:FB'] } }]), { headers: { 'content-type': 'application/json' } });
  }
  if (!url.pathname.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(request) : fail(404, 'Nicht gefunden');
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  const path = url.pathname.slice(4);
  const db = env.DB;
  let body = {};
  if (request.method === 'POST' || request.method === 'PUT') {
    const text = await request.text();
    if (text.length > MAX_BLOB + 1000) return fail(413, 'Zu groß');
    try { body = JSON.parse(text); } catch { return fail(400, 'Ungültige Anfrage'); }
  }

  if (path === '/register' || path === '/login') {
    const email = String(body.email || '').trim().toLowerCase();
    const auth = String(body.auth || '');
    if (request.method !== 'POST' || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200 || !/^[\w-]{43}$/.test(auth)) return fail(400, 'E-Mail oder Passwort ungültig');
    // Neue Konten nur mit dem Einladungswort (Secret INVITE), falls eines gesetzt ist
    if (path === '/register' && env.INVITE && String(body.invite || '').trim().toLowerCase() !== env.INVITE.trim().toLowerCase()) return fail(403, 'Das Einladungswort stimmt nicht');
    const user = await db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
    if (path === '/register') {
      if (user) return fail(409, 'Für diese E-Mail gibt es schon ein Konto');
      const salt = rand();
      await db.prepare('INSERT INTO users (email, salt, hash, fails, locked_until) VALUES (?, ?, ?, 0, 0)').bind(email, salt, await sha(salt + auth)).run();
      const created = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
      return session(env, created.id);
    }
    if (user && user.locked_until > Date.now()) return fail(429, 'Zu viele Versuche. Bitte in 15 Minuten nochmal.');
    if (!user || (await sha(user.salt + auth)) !== user.hash) {
      if (user) await db.prepare('UPDATE users SET fails = ?, locked_until = ? WHERE id = ?').bind(user.fails >= 9 ? 0 : user.fails + 1, user.fails >= 9 ? Date.now() + 900_000 : 0, user.id).run();
      return fail(401, 'E-Mail oder Passwort falsch');
    }
    await db.prepare('UPDATE users SET fails = 0, locked_until = 0 WHERE id = ?').bind(user.id).run();
    return session(env, user.id);
  }

  // Passwort vergessen: Der Wiederherstellungscode beweist, wem das Konto gehört.
  // Er verlässt das Handy nie; der Server bekommt nur den daraus abgeleiteten Nachweis.
  if ((path === '/recover' || path === '/reset') && request.method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const user = await db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
    if (user && user.locked_until > Date.now()) return fail(429, 'Zu viele Versuche. Bitte in 15 Minuten nochmal.');
    const rec = user && (await db.prepare('SELECT * FROM recovery WHERE user_id = ?').bind(user.id).first());
    if (!rec || (await sha(rec.salt + String(body.auth || ''))) !== rec.hash) {
      if (user) await db.prepare('UPDATE users SET fails = ?, locked_until = ? WHERE id = ?').bind(user.fails >= 9 ? 0 : user.fails + 1, user.fails >= 9 ? Date.now() + 900_000 : 0, user.id).run();
      return fail(401, 'E-Mail oder Wiederherstellungscode falsch');
    }
    const row = await db.prepare('SELECT blob, version FROM data WHERE user_id = ?').bind(user.id).first();
    const version = row?.version || 0;
    if (path === '/recover') return reply({ key: rec.blob, blob: row?.blob || null, version });
    if (!/^[\w-]{43}$/.test(String(body.newAuth || '')) || !isBlob(body.key) || (row && !isBlob(body.blob))) return fail(400, 'Ungültige Daten');
    if (body.base !== version) return fail(409, 'Am Server liegt ein neuerer Stand', { version });
    const salt = rand();
    await db.batch([
      db.prepare('UPDATE users SET salt = ?, hash = ?, fails = 0, locked_until = 0 WHERE id = ?').bind(salt, await sha(salt + body.newAuth), user.id),
      db.prepare('UPDATE recovery SET blob = ? WHERE user_id = ?').bind(body.key, user.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
      ...(row ? [db.prepare('UPDATE data SET blob = ?, version = ? WHERE user_id = ?').bind(body.blob, version + 1, user.id)] : []),
    ]);
    return session(env, user.id);
  }

  // Ist die Google-Anmeldung eingerichtet? Die Client-ID ist öffentlich.
  if (path === '/config' && request.method === 'GET') return reply({ google: env.GOOGLE_CLIENT_ID && env.GOOGLE_KEY_SECRET ? env.GOOGLE_CLIENT_ID : '' });

  // Google-Anmeldung: Die Seite google.html reicht das Token von Google weiter (callback),
  // die App holt sich damit ihre Sitzung ab (redeem). Das Geheimnis (verifier) kennt nur die App.
  if (path === '/google/callback' && request.method === 'POST') {
    let who;
    try { who = await verifyIdToken(body.id_token, env); } catch (e) { return fail(401, 'Google-Anmeldung abgelehnt: ' + e.message); }
    if (!/^[0-9a-f]{64}$/.test(who.nonce)) return fail(400, 'Ungültige Anfrage');
    await db.prepare('DELETE FROM google_tickets WHERE created < ?').bind(Date.now() - 600_000).run();
    await db.prepare('INSERT INTO google_tickets (nonce, sub, email, created) VALUES (?, ?, ?, ?) ON CONFLICT(nonce) DO UPDATE SET sub = excluded.sub, email = excluded.email, created = excluded.created').bind(who.nonce, who.sub, who.email, Date.now()).run();
    return reply({ ok: true });
  }
  if (path === '/google/redeem' && request.method === 'POST') {
    if (!env.GOOGLE_KEY_SECRET) return fail(503, 'Google-Anmeldung ist nicht eingerichtet');
    if (!/^[\w-]{43}$/.test(String(body.verifier || ''))) return fail(400, 'Ungültige Anfrage');
    const nonce = await sha(body.verifier);
    const ticket = await db.prepare('SELECT * FROM google_tickets WHERE nonce = ? AND created > ?').bind(nonce, Date.now() - 600_000).first();
    if (!ticket) return reply({ pending: true }, 202);
    let link = await db.prepare('SELECT user_id FROM google WHERE sub = ?').bind(ticket.sub).first();
    let isNew = false;
    if (!link) {
      if (env.INVITE && String(body.invite || '').trim().toLowerCase() !== env.INVITE.trim().toLowerCase()) return fail(403, 'Für ein neues Konto brauchst du das Einladungswort', { needInvite: true });
      if (await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(ticket.email).first()) return fail(409, 'Zu dieser E-Mail gibt es schon ein Konto mit Passwort. Melde dich damit an.');
      const salt = rand();
      await db.prepare('INSERT INTO users (email, salt, hash, fails, locked_until) VALUES (?, ?, ?, 0, 0)').bind(ticket.email, salt, rand()).run(); // kein Passwort möglich
      const created = await db.prepare('SELECT id FROM users WHERE email = ?').bind(ticket.email).first();
      await db.prepare('INSERT INTO google (sub, user_id) VALUES (?, ?)').bind(ticket.sub, created.id).run();
      link = { user_id: created.id };
      isNew = true;
    }
    await db.prepare('DELETE FROM google_tickets WHERE nonce = ?').bind(nonce).run();
    return reply({ token: await newSession(env, link.user_id), key: await googleKey(env, ticket.sub), email: ticket.email, isNew });
  }

  // Freigaben lesen geht ohne Konto: Kennung ist nicht erratbar, Inhalt verschlüsselt.
  const share = path.match(/^\/share\/([\w-]{22})$/);
  if (share && request.method === 'GET') {
    const row = await db.prepare('SELECT blob, updated FROM shares WHERE id = ?').bind(share[1]).first();
    return row ? reply(row) : fail(404, 'Diese Freigabe gibt es nicht (mehr)');
  }

  const token = (request.headers.get('authorization') || '').replace(/^Bearer /, '');
  const who = token && (await db.prepare('SELECT user_id FROM sessions WHERE token = ?').bind(await sha(token)).first());
  if (!who) return fail(401, 'Bitte neu anmelden');
  const uid = who.user_id;

  // Angemeldete dürfen das Einladungswort weitergeben
  if (path === '/invite' && request.method === 'GET') return reply({ invite: env.INVITE || '' });

  if (path === '/recovery' && request.method === 'PUT') {
    if (!/^[\w-]{43}$/.test(String(body.auth || '')) || !isBlob(body.blob)) return fail(400, 'Ungültige Daten');
    const salt = rand();
    await db.prepare('INSERT INTO recovery (user_id, salt, hash, blob) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET salt = excluded.salt, hash = excluded.hash, blob = excluded.blob').bind(uid, salt, await sha(salt + body.auth), body.blob).run();
    return reply({ ok: true });
  }

  if (path === '/data' && request.method === 'GET') {
    // gibt es schon einen Wiederherstellungscode? Das soll jedes Gerät wissen.
    const recovery = !!(await db.prepare('SELECT 1 FROM recovery WHERE user_id = ?').bind(uid).first());
    const row = await db.prepare('SELECT blob, version FROM data WHERE user_id = ?').bind(uid).first();
    return reply({ recovery, ...(row || { blob: null, version: 0 }) });
  }
  if (path === '/data' && request.method === 'PUT') {
    if (!isBlob(body.blob)) return fail(400, 'Ungültige Daten');
    const row = await db.prepare('SELECT version FROM data WHERE user_id = ?').bind(uid).first();
    const version = row?.version || 0;
    if (body.base !== version) return fail(409, 'Am Server liegt ein neuerer Stand', { version });
    await db.prepare('INSERT INTO data (user_id, blob, version) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET blob = excluded.blob, version = excluded.version').bind(uid, body.blob, version + 1).run();
    return reply({ version: version + 1 });
  }
  if (share) {
    const row = await db.prepare('SELECT user_id FROM shares WHERE id = ?').bind(share[1]).first();
    if (row && row.user_id !== uid) return fail(403, 'Nicht erlaubt');
    if (request.method === 'PUT') {
      if (!isBlob(body.blob)) return fail(400, 'Ungültige Daten');
      await db.prepare('INSERT INTO shares (id, user_id, blob, updated) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET blob = excluded.blob, updated = excluded.updated').bind(share[1], uid, body.blob, Date.now()).run();
      return reply({ ok: true });
    }
    if (request.method === 'DELETE') {
      await db.prepare('DELETE FROM shares WHERE id = ?').bind(share[1]).run();
      return reply({ ok: true });
    }
  }
  if (path === '/account' && request.method === 'DELETE') {
    for (const t of ['shares', 'data', 'sessions', 'recovery', 'google']) await db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(uid).run();
    await db.prepare('DELETE FROM users WHERE id = ?').bind(uid).run();
    return reply({ ok: true });
  }
  return fail(404, 'Nicht gefunden');
}

export default {
  async fetch(request, env) {
    try { return await handle(request, env); } catch (e) { console.error(e); return fail(500, 'Serverfehler'); }
  },
};
