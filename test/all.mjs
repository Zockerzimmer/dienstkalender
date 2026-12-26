// node --test test/all.mjs   (nur erfundene Daten)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../web/js/core.js';
import { convert, decodeDate, noteLines, cleanLine } from '../web/js/import.js';
import * as S from '../web/js/sync.js';
import { start } from '../server/local.mjs';
import * as F from '../web/js/find.js';
import { starterTypes, missingStarter } from '../web/js/starter.js';
import { cellColor, cleanText, weekendsFit } from '../web/js/scan.js';

const type = (id, texto, abre, a, b, dur, extra = {}) => ({ _id: id, texto, abreviatura: abre, horaInicio1: a, horaFinal1: b, tiempoTurno: dur, color: -16732433, colorTexto: -16777216, ...extra });
const raw = () => ({
  types: [
    type(1, 'PN', 'PN', '19:45', '07:15', '11:30', { alarma: 1, horaAlarma: '18:10' }),
    type(2, 'Nachtdienstguthaben', 'NG', '03:00', '05:00', '02:00'),
    type(3, 'Arzt', 'Arzt', '08:00', '08:00', '00:00'),
    type(4, 'GD', 'GD', '07:00', '13:00', '08:30', { turnoPartido: 1, horaInicio2: '13:30', horaFinal2: '16:15', tiempoDescanso: 15 }),
  ],
  days: [
    { fecha: 0 },
    // 2026-09-10, -10-10, -11-10 (Monat 0-basiert)
    { fecha: 20260810, notas: '<p dir="ltr"><b>!m.:</b> Feuerl&#246;scher kontrollieren</p>' },
    { fecha: 20260910, notas: '<p dir="ltr"><b>!mtl.:</b> Feuerl&#246;scher Kontrolle<br>\n+Quartal drucken<br>\n+<br>\n<b>&#128144;Geb. Erika Muster</b></p>' },
    { fecha: 20261010, turno1: 1, turno2: 2, notas: '<p>!mtl: Feuerl&#246;scher Kontrolle<br>+<br>Zahnarzt 9 Uhr</p>', notificacion: 1, hora: '12:00' },
    { fecha: 20261114, turno1: 4, turno2: 3, alarma1: 0, salidaAnticipadaT1: 30, notas: '<p>!j.: Versicherung<br>+<br>!v.j.: Abrechnung</p>' },
    { fecha: 20251114, notas: '<p>!j.: Versicherung</p>' },
  ],
});
const NOW = '2026-12-01';

test('Datum aus Sicherung: Monat beginnt bei 0', () => {
  assert.equal(decodeDate(20261108), '2026-12-08');
  assert.equal(decodeDate(20260931), '2026-10-31');
  assert.equal(decodeDate(0), null);
  assert.equal(decodeDate(20260131), null);
});

test('Notizen: nur erlaubte Formatierung bleibt', () => {
  assert.equal(cleanLine('<img src=x onerror=alert(1)><b onclick="x">fett</b> <script>a</script>'), '<b>fett</b> a');
  assert.deepEqual(noteLines('<p dir="ltr"><b>A<br>\nB</b></p>'), ['<b>A</b>', '<b>B</b>']);
});

test('Import: Serien, Geburtstag, Einzeltermin, Zusatzstunden', () => {
  const { data, report } = convert(raw(), NOW);
  const items = Object.values(data.items);
  const rent = items.filter((i) => /Feuerl/.test(i.title));
  assert.equal(rent.length, 1, 'eine Serie statt drei Kopien');
  assert.equal(rent[0].repeat, 'monthly');
  assert.equal(rent[0].dom, 10);
  assert.equal(items.find((i) => i.kind === 'birthday').repeat, 'yearly');
  assert.equal(items.find((i) => /Versicherung/.test(i.title)).repeat, 'yearly');
  assert.equal(items.find((i) => /Abrechnung/.test(i.title)).repeat, 'quarterly');
  const dentist = items.find((i) => /Zahnarzt/.test(i.title));
  assert.equal(dentist.repeat, 'none');
  assert.equal(dentist.private, true);
  assert.equal(C.overdueTodos(data, NOW).length, 0, 'Vergangenes gilt als erledigt');
  assert.deepEqual(data.types[0].extras, ['sh2']);
  assert.equal(data.days['2026-11-10'].reminders.length, 0, 'vergangene Erinnerung bleibt weg');
  const day = data.days['2026-12-14'];
  assert.equal(C.entryMinutes(data, day.entries[0]), 8 * 60);
  assert.equal(report.skipped.length, 1);
  // Serie läuft nach dem letzten übernommenen Termin weiter
  const next = C.itemsBetween(data, '2026-12-01', '2026-12-31').filter((o) => /Feuerl/.test(o.title));
  assert.deepEqual(next.map((o) => o.date), ['2026-12-10']);
  assert.equal(C.statistics(data, '2026-11-01', '2026-11-30').total, 11.5 * 60 + 120);
});

test('Überfälliges umplanen lässt die Serie unverändert', () => {
  const data = C.emptyData();
  data.items.a = { id: 'a', kind: 'todo', title: 'x', date: '2026-10-05', repeat: 'monthly', dom: 5 };
  const over = C.overdueTodos(data, '2026-11-20');
  assert.deepEqual(over.map((o) => o.date), ['2026-10-05', '2026-11-05']);
  C.reschedule(over[0], '2026-11-25');
  assert.deepEqual(C.itemsBetween(data, '2026-11-01', '2026-12-31').map((o) => o.date), ['2026-11-05', '2026-11-25', '2026-12-05']);
  C.setDone(C.overdueTodos(data, '2026-11-20')[0], true);
  assert.equal(C.overdueTodos(data, '2026-11-20').length, 0);
});

test('n-ter Wochentag und Monatsende', () => {
  const data = C.emptyData();
  data.items.a = { id: 'a', kind: 'todo', title: 'Flohmarkt', date: '2026-10-03', repeat: 'monthly', weekday: { day: 6, nth: 1 } };
  data.items.b = { id: 'b', kind: 'todo', title: 'Ende', date: '2026-01-31', repeat: 'monthly', dom: 31 };
  assert.deepEqual(C.itemsBetween(data, '2026-11-01', '2026-12-31').filter((o) => o.title === 'Flohmarkt').map((o) => o.date), ['2026-11-07', '2026-12-05']);
  assert.ok(C.itemsBetween(data, '2026-02-01', '2026-02-28').some((o) => o.date === '2026-02-28'));
});

test('Wecker: Pausen, Dienstende nach Mitternacht, Vortag', () => {
  const t = { start: '19:45', end: '07:15', breaks: [{ from: '01:00', to: '01:30' }] };
  const hm = (ms) => { const d = new Date(ms); return `${C.iso(d)} ${C.pad(d.getHours())}:${C.pad(d.getMinutes())}`; };
  assert.equal(hm(C.alarmTimes(t, { anchor: 'breakStart', offset: -5 }, '2026-12-14')[0]), '2026-12-15 00:55');
  assert.equal(hm(C.alarmTimes(t, { anchor: 'end', offset: 10 }, '2026-12-14')[0]), '2026-12-15 07:25');
  assert.equal(hm(C.alarmTimes(t, { anchor: 'fixed', time: '18:00', dayBefore: true }, '2026-12-14')[0]), '2026-12-13 18:00');
  const split = { start: '07:00', end: '13:00', start2: '13:30', end2: '16:15', breaks: [] };
  assert.equal(hm(C.alarmTimes(split, { anchor: 'breakEnd', offset: -5 }, '2026-12-14')[0]), '2026-12-14 13:25');
});

test('Freigabe enthält nichts Privates', () => {
  const { data } = convert(raw(), NOW);
  data.items.w = { id: 'w', kind: 'event', title: 'Stationsfest', detail: 'intern', date: '2026-12-20', repeat: 'none', work: true, private: false };
  const share = C.buildShare(data, { name: 'x', groups: C.DEFAULT_SHARE_GROUPS, times: true, workEvents: true }, NOW);
  const text = JSON.stringify(share);
  for (const secret of ['Feuerl', 'Zahnarzt', 'Erika', 'Versicherung', 'Arzt', 'intern', '18:10']) assert.ok(!text.includes(secret), secret);
  assert.ok(text.includes('Stationsfest') && text.includes('"GD"'));
  const none = C.buildShare(data, { name: 'x', groups: [] }, NOW);
  assert.deepEqual(none.days, {});
  assert.deepEqual(none.items, []);
});

test('Server: Konto, verschlüsselte Daten, Code, Sperren', async (t) => {
  const server = start(8799);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const url = 'http://localhost:8799';
  const owner = await S.signIn(url, 'a@example.test', 'ein-langes-passwort', true);
  await assert.rejects(S.signIn(url, 'a@example.test', 'falsches-passwort', false), /falsch/);
  await assert.rejects(S.signIn(url, 'A@example.test', 'ein-langes-passwort', true), /schon ein Konto/);

  const blob = await S.seal({ geheim: 'Arzt' }, owner.key);
  assert.ok(!blob.includes('Arzt'));
  assert.equal((await S.api(url, '/data', { method: 'PUT', token: owner.token, body: { base: 0, blob } })).version, 1);
  await assert.rejects(S.api(url, '/data', { method: 'PUT', token: owner.token, body: { base: 0, blob } }), /neuerer Stand/);
  await assert.rejects(S.api(url, '/data'), /anmelden/);

  const share = S.newShareSecret();
  const code = S.codeOf(url, share);
  await S.api(url, '/share/' + share.id, { method: 'PUT', token: owner.token, body: { blob: await S.seal({ ok: 1 }, share.key) } });
  const parsed = S.parseCode('Hier: ' + code);
  assert.deepEqual(await S.open((await S.api(parsed.server, '/share/' + parsed.id)).blob, parsed.key), { ok: 1 });

  const other = await S.signIn(url, 'b@example.test', 'noch-ein-passwort', true);
  await assert.rejects(S.api(url, '/share/' + share.id, { method: 'DELETE', token: other.token }), /Nicht erlaubt/);
  await assert.rejects(S.api(url, '/share/' + share.id, { method: 'PUT', token: other.token, body: { blob } }), /Nicht erlaubt/);
  assert.equal((await S.api(url, '/data', { token: other.token })).blob, null);
  await S.api(url, '/share/' + share.id, { method: 'DELETE', token: owner.token });
  await assert.rejects(S.api(url, '/share/' + share.id), /nicht/);
});

test('Server: neue Konten nur mit Einladungswort', async () => {
  const { default: worker } = await import('../server/worker.js');
  const register = (invite) => worker.fetch(new Request('http://x/api/register', { method: 'POST', body: JSON.stringify({ email: 'c@example.test', auth: 'x'.repeat(43), invite }) }), { INVITE: 'Testwort' });
  assert.equal((await register('falsch')).status, 403);
  assert.equal((await register(undefined)).status, 403);
});

test('Server: Einladungswort sehen nur Angemeldete', async () => {
  const { default: worker } = await import('../server/worker.js');
  const DB = { prepare: () => ({ bind: () => ({ first: async () => ({ user_id: 1 }) }) }) };
  const ask = (headers) => worker.fetch(new Request('http://x/api/invite', { headers }), { DB, INVITE: 'geheim' });
  assert.equal((await ask({})).status, 401);
  assert.deepEqual(await (await ask({ authorization: 'Bearer t' })).json(), { invite: 'geheim' });
});

test('Freigabe: „Familie“ nur mit beiden Haken, ToDos und Privates nie', () => {
  const data = C.emptyData();
  const item = (id, kind, extra) => (data.items[id] = { id, kind, title: id, date: '2026-12-20', repeat: 'none', private: false, ...extra });
  item('Arzttermin', 'event', { family: true });
  item('Geheim', 'event', { private: true, family: true });
  item('Einkaufen', 'todo', { family: true });
  item('Ohne', 'event', {});
  const titles = (cfg) => C.buildShare(data, { name: 'x', groups: [], ...cfg }, '2026-12-01').items.map((i) => i.title);
  assert.deepEqual(titles({ family: true }), ['Arzttermin']);
  assert.deepEqual(titles({ workEvents: true, birthdays: true }), []);
});

test('Laufender Nachtdienst von gestern', () => {
  const plan = { types: [{ id: 'n', start: '19:00', end: '07:00' }], days: { '2026-12-14': { entries: [{ type: 'n' }] } }, items: [] };
  assert.equal(C.runningNight(plan, new Date(2026, 11, 15, 6, 30)).id, 'n');
  assert.equal(C.runningNight(plan, new Date(2026, 11, 15, 7, 30)), null);
});

test('Server: Passwort mit dem Wiederherstellungscode neu setzen', async (t) => {
  const server = start(8798);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const url = 'http://localhost:8798';
  const me = await S.signIn(url, 'r@example.test', 'altes-passwort-1', true);
  await S.api(url, '/data', { method: 'PUT', token: me.token, body: { base: 0, blob: await S.seal({ geheim: 'Dienstplan' }, me.key) } });
  const code = await S.setupRecovery(me);
  assert.match(code, /^([A-Z2-9]{4}-){5}[A-Z2-9]{4}$/);
  await assert.rejects(S.recover(url, 'r@example.test', 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA', 'neues-passwort-1'), /falsch/);
  await assert.rejects(S.recover(url, 'niemand@example.test', code, 'neues-passwort-1'), /falsch/);

  const after = await S.recover(url, 'R@example.test', code.toLowerCase().replace(/-/g, ' '), 'neues-passwort-1');
  await assert.rejects(S.api(url, '/data', { token: me.token }), /anmelden/);
  await assert.rejects(S.signIn(url, 'r@example.test', 'altes-passwort-1', false), /falsch/);
  const again = await S.signIn(url, 'r@example.test', 'neues-passwort-1', false);
  assert.equal(again.key, after.key);
  assert.deepEqual(await S.open((await S.api(url, '/data', { token: again.token })).blob, again.key), { geheim: 'Dienstplan' });
  // ein anderes Gerät erfährt, dass es schon einen Code gibt
  assert.equal((await S.api(url, '/data', { token: again.token })).recovery, true);
  // derselbe Code gilt weiter
  await S.recover(url, 'r@example.test', code, 'drittes-passwort-1');

  for (let i = 0; i < 10; i++) await assert.rejects(S.recover(url, 'r@example.test', 'BBBB-BBBB-BBBB-BBBB-BBBB-BBBB', 'x'.repeat(12)));
  await assert.rejects(S.recover(url, 'r@example.test', code, 'viertes-passwort'), /Zu viele/);
});

test('Name im Plan: Groß/klein, Umlaute und Sonderzeichen egal', async () => {
  const F = await import('../web/js/find.js');
  const line = (text, x, y) => ({ text, x, y, w: text.length * 7, h: 12 });
  const lines = [line('MUELLER, Jürgen', 20, 100), line('Maier-Huber, Zoe', 20, 140), line('GROSS,', 20, 180), line('Rene', 75, 181), line('PN', 300, 100)];
  for (const q of ['Müller Jürgen', 'juergen mueller', 'MULLER']) assert.equal(F.findName(lines, q)[0]?.y, 100, q);
  assert.equal(F.findName(lines, 'maier huber zoë')[0]?.y, 140);
  assert.equal(F.findName(lines, 'Groß René')[0]?.y, 180);
  assert.equal(F.findName(lines, 'Muler')[0]?.y, 100, 'ein Lesefehler ist erlaubt');
  assert.equal(F.findName(lines, 'Berger').length, 0);
  assert.equal(F.findName(lines, '').length, 0);
});

test('Zeile im Raster finden', async () => {
  const { findRow } = await import('../web/js/find.js');
  const W = 1100, H = 200, gray = new Uint8Array(W * H).fill(230);
  for (let y = 40; y <= 140; y += 20) for (let x = 20; x < 1040; x++) gray[y * W + x] = gray[(y + 1) * W + x] = 60;
  const columns = [20, ...Array.from({ length: 31 }, (_, i) => 200 + i * 26), 1040];
  for (const x of columns) for (let y = 40; y <= 141; y++) gray[y * W + x] = gray[y * W + x + 1] = 60;
  const c = findRow(gray, W, H, { x: 30, y: 84, w: 90, h: 12 }, 30);
  assert.ok(c, 'gefunden');
  assert.ok(Math.abs(c[0].x - 200) <= 2 && Math.abs(c[1].x - 980) <= 2, c[0].x + ' ' + c[1].x);
  assert.ok(Math.abs(c[0].y - 80) <= 2 && Math.abs(c[2].y - 100) <= 2, c[0].y + ' ' + c[2].y);
});

test('Name im Plan: zusammengeklebt oder mit Lesefehler', async () => {
  const F = await import('../web/js/find.js');
  const at = (text, y) => [{ text, x: 20.5, y, w: 70.2, h: 12.4 }];
  assert.equal(F.findName(at('BERGERThomas', 10), 'Berger').length, 1);
  assert.equal(F.findName(at('HOLZ. Ana', 10), 'Anna Holz').length, 1);
});

test('Widget: Dienste, Termine und Geburtstage, nie ToDos', () => {
  const data = C.emptyData();
  data.types.push({ id: 't', name: 'Nachtdienst', short: 'N', group: 'dienst', start: '19:00', end: '07:00', color: '#112233', textColor: '#ffffff' });
  data.days['2026-12-01'] = { entries: [{ id: 'e', type: 't' }] };
  const item = (id, kind, title, extra) => (data.items[id] = { id, kind, title, date: '2026-12-02', repeat: 'none', ...extra });
  item('a', 'event', 'Zahnarzt', { time: '10:00', private: true });
  item('b', 'birthday', 'Oma');
  item('c', 'todo', 'Geheim');
  const w = C.widgetData(C.ownPlan(data, '2026-12-01'), 'Mein Dienst', 0, '2026-12-01');
  assert.equal(w.days.length, 45);
  assert.deepEqual(w.days[0].s, [{ k: 'N', n: 'Nachtdienst', t: '19:00–07:00', c: '#112233', f: '#ffffff' }]);
  assert.equal(w.days[1].i.length, 2);
  assert.ok(w.days[1].i.includes('10:00 Zahnarzt'));
  assert.ok(!JSON.stringify(w).includes('Geheim'));
  data.types.push({ id: 'u', name: 'Urlaub', short: 'U', group: 'urlaub', color: '#39b54a' });
  data.days['2026-12-03'] = { entries: [{ id: 'f', type: 'u' }] };
  const v = C.widgetData(C.ownPlan(data, '2026-12-01'), 'Mein Dienst', 0, '2026-12-01');
  assert.equal(v.days[2].s[0].v, 1);
  assert.equal(v.days[0].s[0].v, undefined);
});

test('Monat vom Blatt lesen', async () => {
  const { findMonth } = await import('../web/js/find.js');
  const l = (text) => ({ text, x: 0, y: 0, w: 10, h: 10 });
  assert.equal(findMonth([l('Nachtdienste'), l('November 2026 - Soll [Auszug]')]), '2026-11');
  assert.equal(findMonth([l('Novemher 2026 - Soll')]), '2026-11');
  assert.equal(findMonth([l('MÄRZ 2027')]), '2027-03');
  assert.equal(findMonth([l('Jänner 2027')]), '2027-01');
  assert.equal(findMonth([l('Dienstplan'), l('Seite 1')]), null);
});

test('WhatsApp: Änderungen erkennen und Nummern prüfen', async () => {
  const W = await import('../web/js/whatsapp.js');
  const store = {};
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = String(v)) };
  const C = await import('../web/js/core.js');
  const data = C.emptyData();
  data.types.push({ id: 'f', short: 'F', name: 'Frühdienst', group: 'dienst', color: '#fff', textColor: '#000' });
  C.addEntry(data, '2026-12-03', 'f');
  assert.deepEqual(W.pending(data, '2026-12-01'), []);
  W.save({ recipients: [{ id: 'a', name: 'Familie', phone: '', sent: {} }] });
  W.markSent(data, 'a', '2026-12');
  assert.deepEqual(W.pending(data, '2026-12-01'), []);
  C.addEntry(data, '2026-12-04', 'f');
  assert.equal(W.pending(data, '2026-12-01')[0].months[0], '2026-12');
  const r = W.reminder(data, '2026-12-01'); // Erinnerung kommt erst in 5 Minuten
  assert.equal(r.kind, 'reminder');
  assert.ok(r.at > Date.now());
  W.markSent(data, 'a', '2026-12');
  assert.deepEqual(W.pending(data, '2026-12-01'), []);
  assert.equal(W.phoneDigits('0664 123 4567'), '436641234567');
  assert.equal(W.phoneDigits('+49 170 1234567'), '491701234567');
  assert.equal(W.phoneDigits('0043 664 1234567'), '436641234567');
  assert.equal(W.phoneDigits('12'), '');
});

test('Server: Anmeldung mit Google (Token geprüft, Schlüssel vom Server, Einladungswort für neue Konten)', async () => {
  const { default: worker } = await import('../server/worker.js');
  const { d1 } = await import('../server/local.mjs');
  const { generateKeyPairSync, createSign, createHash } = await import('node:crypto');
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const token = (claims, key = privateKey) => {
    const head = enc({ alg: 'RS256', kid: 'k1', typ: 'JWT' }) + '.' + enc({ iss: 'https://accounts.google.com', aud: 'client-1', sub: 'g-123', email: 'Mama@Example.Test', email_verified: true, exp: Math.floor(Date.now() / 1000) + 600, ...claims });
    return head + '.' + createSign('RSA-SHA256').update(head).sign(key).toString('base64url');
  };
  const env = { DB: d1(), GOOGLE_CLIENT_ID: 'client-1', GOOGLE_KEY_SECRET: 'geheim', GOOGLE_JWKS: JSON.stringify({ keys: [jwk] }), INVITE: 'Wort' };
  const call = async (path, body) => { const r = await worker.fetch(new Request('http://x/api' + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body) }), env); return { status: r.status, json: await r.json() }; };
  const verifier = 'v'.repeat(43), nonce = createHash('sha256').update(verifier).digest('hex');

  assert.equal((await call('/config')).json.google, 'client-1');
  assert.equal((await call('/google/callback', { id_token: token({ nonce }, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey) })).status, 401); // fremde Signatur
  assert.equal((await call('/google/callback', { id_token: token({ nonce, aud: 'anderer' }) })).status, 401);
  assert.equal((await call('/google/callback', { id_token: token({ nonce, exp: 1 }) })).status, 401);
  assert.equal((await call('/google/callback', { id_token: token({ nonce, email_verified: false }) })).status, 401);
  assert.equal((await call('/google/redeem', { verifier })).status, 202); // noch nichts angekommen
  assert.equal((await call('/google/callback', { id_token: token({ nonce }) })).status, 200);
  assert.equal((await call('/google/redeem', { verifier: 'w'.repeat(43) })).status, 202); // falsches Geheimnis
  assert.equal((await call('/google/redeem', { verifier })).status, 403); // neues Konto: Einladungswort fehlt
  const got = await call('/google/redeem', { verifier, invite: 'wort' });
  assert.equal(got.status, 200);
  assert.equal(got.json.email, 'mama@example.test');
  assert.ok(got.json.isNew && got.json.token && got.json.key);
  assert.equal((await call('/google/redeem', { verifier, invite: 'wort' })).status, 202); // nur einmal einlösbar

  // zweite Anmeldung: gleiches Konto, gleicher Schlüssel, ohne Einladungswort
  const v2 = 'x'.repeat(43);
  await call('/google/callback', { id_token: token({ nonce: createHash('sha256').update(v2).digest('hex') }) });
  const again = await call('/google/redeem', { verifier: v2 });
  assert.equal(again.json.key, got.json.key);
  assert.equal(again.json.isNew, false);
  const mine = await worker.fetch(new Request('http://x/api/data', { headers: { authorization: 'Bearer ' + again.json.token } }), env);
  assert.equal(mine.status, 200);

  // Konto mit Passwort zur selben E-Mail wird nicht übernommen
  await worker.fetch(new Request('http://x/api/register', { method: 'POST', body: JSON.stringify({ email: 'andere@example.test', auth: 'y'.repeat(43), invite: 'Wort' }) }), env);
  const v3 = 'z'.repeat(43);
  await call('/google/callback', { id_token: token({ nonce: createHash('sha256').update(v3).digest('hex'), sub: 'g-999', email: 'andere@example.test' }) });
  assert.equal((await call('/google/redeem', { verifier: v3, invite: 'wort' })).status, 409);
});

const kinds = () => ({
  ...C.emptyData(),
  types: [['V10', 'dienst'], ['V2', 'dienst'], ['Büro', 'sonstiges', false], ['AT', 'dienst'], ['PN', 'dienst'], ['NG', 'sonstiges'], ['U', 'urlaub'], ['Arzt', 'arzt', false], ['RN', 'dienst']]
    .map(([short, group, wg]) => ({ id: short, short, name: short, group, ...(wg === false ? { wg } : {}), start: '07:00', end: '15:00', alarms: [{ id: 'a', anchor: 'start', offset: -60, on: true, note: '' }], extras: short === 'PN' ? ['NG'] : [], taskTemplate: [] })),
});

test('Schichten alphabetisch, Wohngruppe zuerst', () => {
  const b = C.typeBlocks(kinds());
  assert.deepEqual(b.group.map((t) => t.short), ['AT', 'NG', 'PN', 'RN', 'U', 'V2', 'V10']);
  assert.deepEqual(b.other.map((t) => t.short), ['Arzt', 'Büro']);
});

test('Wecker aus: nur Wecker, bis einschließlich Datum', () => {
  const d = kinds(), now = new Date(2027, 0, 4, 12).getTime();
  for (const day of ['2027-01-05', '2027-01-06', '2027-01-07']) C.addEntry(d, day, 'AT');
  const days = () => C.upcomingAlarms(d, now).filter((a) => a.kind === 'alarm').map((a) => new Date(a.at).getDate());
  assert.deepEqual(days(), [5, 6, 7]);
  d.settings.alarmsOff = { until: '2027-01-06' };
  assert.deepEqual(days(), [7]);
  assert.equal(C.alarmsMuted(d, now), true);
  assert.equal(C.alarmsMuted(d, new Date(2027, 0, 7, 1).getTime()), false);
  d.settings.alarmsOff = { until: '' };
  assert.deepEqual(days(), []);
});

test('Plan einlesen: Zusatzzeile, Unverändertes und Privates bleiben', () => {
  const d = kinds(), day = '2027-01-08', shorts = (r) => r && [r.remove.map((e) => e.type), r.add];
  assert.deepEqual(shorts(C.rosterDiff(d, day, ['AT', 'RN'])), [[], ['AT', 'RN']]);
  C.addEntry(d, day, 'AT'); C.addEntry(d, day, 'Arzt');
  assert.equal(C.rosterDiff(d, day, ['AT', '']), null);
  assert.deepEqual(shorts(C.rosterDiff(d, day, ['AT', 'RN'])), [[], ['RN']]);
  assert.deepEqual(shorts(C.rosterDiff(d, day, ['V2'])), [['AT'], ['V2']]);
  assert.deepEqual(shorts(C.rosterDiff(d, day, [''])), [['AT'], []]);
});

test('Feldfarben auch bei gelblichem Licht', () => {
  const fill = (rgb) => { const data = new Uint8ClampedArray(20 * 10 * 4); for (let i = 0; i < 200; i++) data.set([...rgb, 255], i * 4); return { width: 20, height: 10, data }; };
  const white = [220, 210, 180], lit = (r, g, b) => fill([r, g, b].map((v, i) => (v * white[i]) / 255));
  for (const [rgb, name] of [[[250, 250, 250], 'weiss'], [[240, 230, 60], 'gelb'], [[120, 190, 70], 'gruen'], [[230, 130, 130], 'rot'], [[30, 90, 160], 'blau'], [[110, 60, 170], 'lila']]) assert.equal(cellColor(lit(...rgb), white).name, name);
});

test('Raster: Zeile, Felder und Zusatzzeile an den schwarzen Linien', () => {
  const W = 1300, H = 400, gray = new Float32Array(W * H).fill(225), slope = 0.02, x0 = 250, cw = 32, rh = 22;
  const put = (x, y, v) => { if (x >= 0 && y >= 0 && x < W && y < H) gray[y * W + x] = v; };
  for (let r = 0; r <= 10; r++) for (let x = 60; x <= x0 + 31 * cw; x++) for (let k = 0; k < 2; k++) put(x, Math.round(60 + r * rh + x * slope) + k, 40);
  for (let c = 0; c <= 31; c++) for (let y = 60; y <= 60 + 10 * rh; y++) for (let k = 0; k < 2; k++) put(x0 + c * cw + k, Math.round(y + (x0 + c * cw) * slope), 40);
  for (let y = 60; y <= 60 + 10 * rh; y++) put(60, Math.round(y + 1), 40);
  // Name in der fünften Zeile
  const top = 60 + 4 * rh + 100 * slope, box = { x: 70, y: top + 5, w: 110, h: 13 };
  for (let x = 72; x < 178; x += 6) for (let y = 0; y < 11; y++) put(x, Math.round(top + 6 + y), 50);
  const row = F.findRow(gray, W, H, box, 31);
  assert.ok(row);
  const { cells } = F.cellGrid(gray, W, H, row, 31);
  assert.equal(cells.length, 31);
  cells.forEach(([a, b, , d], i) => {
    assert.ok(Math.abs(a.x - (x0 + i * cw)) < 4 && Math.abs(b.x - (x0 + (i + 1) * cw)) < 4, `Spalte ${i + 1}: ${a.x}`);
    assert.ok(Math.abs(a.y - (60 + 4 * rh + a.x * slope)) < 4 && Math.abs(d.y - (60 + 5 * rh + d.x * slope)) < 4, `Höhe ${i + 1}: ${a.y} ${d.y}`);
  });
});

test('Gelesener Text und Wochenenden', () => {
  assert.equal(cleanText(' f Bn\n', ['FBn', 'NG']), 'FBn');
  assert.equal(cleanText(null, ['NG']), '');
  const weekend = Array.from({ length: 31 }, (_, i) => [1, 2].includes(i % 7)), row = (shift) => weekend.map((_, i) => (weekend[(i + shift) % 31] ? 'gelb' : 'weiss'));
  assert.equal(weekendsFit(row(0), weekend), true);
  assert.equal(weekendsFit(row(2), weekend), false);
  assert.equal(weekendsFit(weekend.map(() => 'weiss'), weekend), null); // Schwarz-Weiß-Druck
});

test('Wecker reichen 90 Tage, nach 6 Wochen kommt eine Erinnerung', () => {
  const d = kinds(), now = new Date(2027, 0, 4, 12).getTime();
  assert.equal(C.openReminder(C.upcomingAlarms(d, now), now), null);
  C.addEntry(d, C.addDays('2027-01-04', 89), 'AT');
  C.addEntry(d, C.addDays('2027-01-04', 95), 'AT');
  const list = C.upcomingAlarms(d, now);
  assert.equal(list.length, 1);
  assert.equal(new Date(C.openReminder(list, now).at).toDateString(), new Date(2027, 1, 15).toDateString());
});

const plan2 = () => {
  const d = C.emptyData();
  const t = (id, group, start = '', end = '', alarms = []) => ({ id, short: id, name: id, group, start, end, hours: 0, alarms, extras: [], taskTemplate: [] });
  d.types = [t('H2', 'dienst', '07:00', '15:00', [{ id: 'w', anchor: 'start', offset: -105, on: true, vib: true, note: '' }]), t('ND', 'dienst', '20:00', '07:00'), t('U', 'urlaub'), t('frei', 'frei')];
  d.types[1].name = 'Dienst nachts';
  return d;
};

test('Feiertage in Österreich', () => {
  const of = (y) => { const out = []; for (let d = `${y}-01-01`; d <= `${y}-12-31`; d = C.addDays(d, 1)) if (C.holiday(d)) out.push(d.slice(5)); return out.join(' '); };
  assert.equal(of(2027), '01-01 01-06 03-29 05-01 05-06 05-17 05-27 08-15 10-26 11-01 12-08 12-25 12-26');
  assert.equal(C.holiday('2026-04-06'), 'Ostermontag');
  const d = plan2();
  C.addEntry(d, '2027-01-06', 'H2');
  d.types[0].hours = 480;
  assert.equal(C.statistics(d, '2027-01-01', '2027-01-31').holidayDuty, 1);
});

test('Nächste freie Tage: Nachtdienst-Ende zählt nicht, Ende des Plans auch nicht', () => {
  const d = plan2();
  assert.equal(C.freeOutlook(d, '2027-01-04'), null);
  for (const [date, t] of [['2027-01-04', 'H2'], ['2027-01-05', 'ND'], ['2027-01-09', 'H2']]) C.addEntry(d, date, t);
  assert.deepEqual(C.freeOutlook(d, '2027-01-04'), { duties: 2, from: '2027-01-07', to: '2027-01-08', next: '2027-01-09' });
  assert.equal(C.freeOutlook(d, '2027-01-07').duties, 0);
  assert.equal(C.freeOutlook(d, '2027-01-09'), null);
  // 08:00–08:00 aus Shifter ist kein Nachtdienst
  Object.assign(d.types[0], { start: '08:00', end: '08:00', name: 'Team' });
  C.addEntry(d, '2027-01-20', 'H2');
  assert.equal(C.freeOutlook(d, '2027-01-09').from, '2027-01-10');
  assert.equal(C.searchAll(d, 'nachtdienst', '2027-01-01').coming.length, 1);
});

test('Resturlaub: Wochenende und Feiertag je nach Einstellung', () => {
  const d = plan2();
  for (let i = 4; i <= 10; i++) C.addEntry(d, `2027-01-${C.pad(i)}`, 'U'); // Mo–So, Mi ist Feiertag
  assert.deepEqual(C.vacationDays(d, 2027, 'mofr', '2027-01-05'), { used: 2, planned: 2 });
  assert.deepEqual(C.vacationDays(d, 2027, 'mosa', '2027-01-05'), { used: 2, planned: 3 });
  assert.deepEqual(C.vacationDays(d, 2027, 'alle', '2027-01-05'), { used: 2, planned: 5 });
  assert.deepEqual(C.vacationDays(d, 2026), { used: 0, planned: 0 });
});

test('Wecker: nur Vibration, einmal auslassen, Vorschau am Vorabend', () => {
  const d = plan2(), now = new Date(2027, 0, 4, 12).getTime();
  C.addEntry(d, '2027-01-05', 'H2'); C.addEntry(d, '2027-01-07', 'H2');
  d.items.a = { id: 'a', kind: 'event', title: 'Zahnarzt', detail: '', date: '2027-01-05', time: '16:00', repeat: 'none' };
  d.items.t = { id: 't', kind: 'todo', title: 'Privat', detail: '', date: '2027-01-06', time: '', repeat: 'none' };
  let list = C.upcomingAlarms(d, now);
  assert.equal(list[0].vib, true);
  let pre = C.previews(d, list, now);
  assert.deepEqual(pre.map((p) => [p.title, p.note, new Date(p.at).getHours()]), [['Morgen: H2 07:00–15:00', 'Wecker um 05:15 · 16:00 Zahnarzt', 19], ['Morgen: H2 07:00–15:00', 'Wecker um 05:15', 19]]);
  C.skipAlarm(d, list[0], now);
  assert.equal(C.isSkipped(d, list[0].key.replace(/\|0$/, ''), now), true);
  assert.equal(C.upcomingAlarms(d, now).length, list.length - 1);
  assert.equal(C.previews(d, C.upcomingAlarms(d, now), now)[0].note, '16:00 Zahnarzt');
  d.types[0].alarms[0].offset = -60; // Zeit geändert: das Auslassen gilt nicht mehr
  assert.equal(C.skippedAlarms(d, now).length, 0);
  d.types[0].alarms[0].offset = -105;
  assert.equal(C.skippedAlarms(d, now).length, 1);
  C.unskip(d, list[0].key);
  assert.equal(C.upcomingAlarms(d, now).length, list.length);
  d.settings.preview = { off: true };
  assert.equal(C.previews(d, list, now).length, 0);
});

test('Notizen ohne Datum, Abhaklisten je Termin, nichts davon wird geteilt', () => {
  const d = plan2();
  d.items.n = { id: 'n', kind: 'note', title: 'Einkauf', detail: '', date: '', repeat: 'none', private: true, checks: [{ id: '1', text: 'Milch' }] };
  d.items.s = { id: 's', kind: 'todo', title: 'Putzen', detail: '', date: '2027-01-04', repeat: 'weekly', checks: [{ id: '1', text: 'Bad' }] };
  C.tick(d.items.n, '', '1', true); C.tick(d.items.s, '2027-01-04', '1', true);
  assert.equal(C.ticked(d.items.n, '').has('1'), true);
  assert.equal(C.ticked(d.items.s, '2027-01-11').has('1'), false);
  assert.equal(C.notes(d).length, 1);
  assert.equal(C.itemsBetween(d, '2000-01-01', '2030-01-01').some((o) => o.item.kind === 'note'), false);
  assert.equal(C.overdueTodos(d, '2027-01-05').length, 1);
  const share = JSON.stringify(C.buildShare(d, { name: 'x', groups: ['dienst'], workEvents: true, birthdays: true, family: true }, '2027-01-04'));
  assert.equal(/Einkauf|Milch|Putzen|Bad/.test(share), false);
});

test('Suche im ganzen Kalender', () => {
  const d = plan2();
  C.addEntry(d, '2027-01-02', 'ND'); C.addEntry(d, '2027-01-05', 'ND'); C.addEntry(d, '2027-01-06', 'H2');
  d.items.n = { id: 'n', kind: 'note', title: 'Einkauf', detail: '', date: '', repeat: 'none', checks: [{ id: '1', text: 'Milch' }] };
  const r = C.searchAll(d, 'Nachtdienst', '2027-01-04');
  assert.deepEqual([r.coming.map((h) => h.date), r.past.map((h) => h.date)], [['2027-01-05'], ['2027-01-02']]);
  assert.equal(C.searchAll(d, 'h2', '2027-01-04').coming.length, 1);
  assert.equal(C.searchAll(d, 'milch', '2027-01-04').notes.length, 1);
  assert.equal(C.searchAll(d, 'ostermontag', '2027-01-04').coming[0].date, '2027-03-29');
  assert.equal(C.searchAll(d, ' ', '2027-01-04').coming.length, 0);
});

test('Standard-Dienste: ohne Wecker, Vorhandenes bleibt', () => {
  const all = starterTypes();
  assert.equal(new Set(all.map((t) => t.id)).size, all.length);
  assert.equal(new Set(all.map((t) => t.short.toLowerCase())).size, all.length);
  assert.equal(all.some((t) => t.alarms.length || !C.GROUPS[t.group] || !/^#[0-9a-f]{6}$/.test(t.color)), false);
  const pn = all.find((t) => t.short === 'PN');
  assert.deepEqual([pn.name, pn.hours, pn.extras], ['Bereitschaftsdienst', 690, ['std-ng']]);
  assert.equal(all.find((t) => t.short === 'U').hours, 0);
  const d = C.emptyData();
  d.types = [{ ...pn, id: 'x', short: 'ng' }, { ...pn, id: 'y', short: 'H2' }];
  const add = missingStarter(d);
  assert.equal(add.length, all.length - 2);
  assert.deepEqual(add.find((t) => t.short === 'PN').extras, ['x']);
  d.types.push(...add);
  assert.equal(missingStarter(d).length, 0);
});

const typ = (id, short, x = {}) => ({ id, short, name: short, group: 'dienst', start: '08:00', end: '20:00', start2: '', end2: '', hours: 600, color: '#00aeef', textColor: '#000000', alarms: [], extras: [], taskTemplate: [], ...x });
const konto = () => { const d = C.emptyData(); d.types = [typ('sh1', 'H2', { alarms: [{ id: 'a', anchor: 'fixed', time: '05:00', on: true }] }), typ('sh2', 'PN', { start: '19:45', end: '07:15', extras: ['sh3'] }), typ('sh3', 'NG', { name: 'Nachtdienstguthaben', start: '03:00', end: '05:00' })]; d.shares = [{ id: 's', name: 'Familie' }]; d.settings.scanName = 'Muster'; d.days['2027-01-05'] = { entries: [{ id: 'e', type: 'sh1', tasks: [] }], note: '', reminders: [], updated: 100 }; d.updated = 1000; return d; };

test('Neues Handy: das Konto gewinnt, auch wenn schon eingerichtet wurde', () => {
  const neu = C.emptyData();
  neu.types = starterTypes();
  neu.settings.scanName = 'Anders';
  C.addEntry(neu, '2027-01-09', 'std-h2');
  C.addEntry(neu, '2027-01-10', 'std-pn');
  C.addEntry(neu, '2027-01-11', 'std-kd');
  C.stampSections(neu, {}, 9999);
  const m = C.merge(neu, konto(), { first: true });
  assert.deepEqual(m.types.map((t) => t.id), ['sh1', 'sh2', 'sh3', 'std-kd']);
  assert.equal(m.types[0].alarms.length, 1);
  assert.equal(m.shares.length, 1);
  assert.equal(m.settings.scanName, 'Muster');
  assert.deepEqual(m.days['2027-01-10'].entries.map((e) => [e.type, e.auto]), [['sh2', undefined], ['sh3', 'sh2']]);
  assert.equal(m.days['2027-01-05'].entries.length, 1);
});

test('Zwei Handys ändern verschiedene Teile: beides bleibt', () => {
  const a = konto(), b = JSON.parse(JSON.stringify(a));
  const ka = C.sectionKeys(a), kb = C.sectionKeys(b);
  a.types[0].name = 'Neuer Name'; C.stampSections(a, ka, 2000);
  b.settings.snooze = 20; b.days['2027-01-06'] = { entries: [], updated: 3000 }; C.stampSections(b, kb, 3000);
  for (const m of [C.merge(a, b), C.merge(b, a)]) {
    assert.equal(m.types[0].name, 'Neuer Name');
    assert.equal(m.settings.snooze, 20);
    assert.ok(m.days['2027-01-06']);
  }
  // ältere App ohne Zeiten je Teil: ihr letzter Stand zählt
  const alt = { ...a, types: [], updated: 5000 };
  assert.equal(C.merge(a, alt).types.length, 0);
});

test('Wiederherstellen und Rückgängig überstehen den Abgleich', () => {
  const now = konto(), old = JSON.parse(JSON.stringify(now));
  now.days['2027-01-05'] = { entries: [], updated: 5000 };
  now.items.x = { id: 'x', kind: 'todo', title: 'neu', date: '2027-01-05', updated: 5000 };
  const server = JSON.parse(JSON.stringify(now));
  C.stampReplaced(now, old, 6000);
  const m = C.merge(old, server);
  assert.equal(m.days['2027-01-05'].entries.length, 1);
  assert.equal(m.items.x.deleted, true);
});

test('Kurze Zeiten im Kalender', () => {
  assert.deepEqual(C.shortTimes(typ('a', 'H2')), ['8–20']);
  assert.deepEqual(C.shortTimes(typ('a', 'G1', { start: '07:00', end: '13:00', start2: '16:30', end2: '20:00' })), ['7–13', '16:30–20']);
  assert.deepEqual(C.shortTimes(typ('a', 'PN', { start: '19:45', end: '07:15' })), ['19:45–7:15']);
  for (const t of [typ('a', 'NG'), typ('a', 'U', { group: 'urlaub' }), typ('a', 'ZA', { group: 'za' }), typ('a', 'X', { start: '08:00', end: '08:00' }), typ('a', 'X', { start: undefined })]) assert.deepEqual(C.shortTimes(t), []);
});

test('Dienst tauschen: Aufgaben und Guthaben wandern mit, Termine bleiben', () => {
  const d = konto();
  d.types.push(typ('arzt', 'Arzt', { group: 'arzt', start: '', end: '' }));
  C.addEntry(d, '2027-01-07', 'sh2');
  C.addEntry(d, '2027-01-07', 'arzt');
  const pn = d.days['2027-01-07'].entries[0];
  pn.tasks = [{ id: 't', time: '22:00', label: 'KG' }];
  assert.deepEqual(C.movable(d, '2027-01-07').map((e) => e.type), ['sh2']);
  C.moveEntry(d, '2027-01-07', '2027-01-05', pn.id, 'e');
  assert.deepEqual(d.days['2027-01-05'].entries.map((e) => e.type), ['sh2', 'sh3']);
  assert.equal(d.days['2027-01-05'].entries[0].tasks.length, 1);
  assert.deepEqual(d.days['2027-01-07'].entries.map((e) => e.type), ['arzt', 'sh1']);
  // nur verschieben, der Dienst am Zieltag bleibt; Guthaben nicht doppelt
  C.addEntry(d, '2027-01-08', 'sh2');
  C.moveEntry(d, '2027-01-08', '2027-01-05', d.days['2027-01-08'].entries[0].id);
  assert.deepEqual(d.days['2027-01-05'].entries.map((e) => e.type), ['sh2', 'sh3', 'sh2']);
  assert.equal(d.days['2027-01-08'].entries.length, 0);
});

test('Stundenkonto', () => {
  const d = konto();
  assert.equal(C.hoursAccount(d, '2027-01'), null);
  d.settings.hours = { from: '2027-01', carry: 120, target: 540, months: { '2027-02': 660 } };
  d.days['2027-02-03'] = { entries: [{ id: 'f', type: 'sh1' }] };
  assert.deepEqual(C.hoursAccount(d, '2027-01'), { target: 540, actual: 600, diff: 60, planned: true, total: 180 });
  assert.equal(C.hoursAccount(d, '2027-02').total, 120);
  assert.equal(C.hoursAccount(d, '2027-03').total, 120); // noch kein Plan: kein Minus
  assert.equal(C.hoursAccount(d, '2026-12'), null);
});

test('Monats-Widget und Vollbild bekommen Kürzel und Farbe', () => {
  const d = konto();
  d.types.push(typ('sh5', 'U', { group: 'urlaub' }));
  C.addEntry(d, '2027-01-07', 'sh2');
  C.addEntry(d, '2027-01-08', 'sh1');
  C.addEntry(d, '2027-01-08', 'sh5');
  const w = C.widgetMonths(C.ownPlan(d, '2027-01-01', 100), '2027-01-20');
  assert.equal(w.until, '2027-03');
  assert.deepEqual(w.months['2027-01-05'], ['H2', '#00aeef', '#000000', 0]); // auch vergangene Tage
  assert.equal(w.months['2027-01-07'][0], 'PN'); // Guthaben zählt nicht als zweiter Dienst
  assert.equal(w.months['2027-01-08'][3], 1);
  const a = C.upcomingAlarms(d, new Date(2027, 0, 4).getTime()).find((x) => x.kind === 'alarm');
  assert.deepEqual([a.code, a.color, a.ink, a.time], ['H2', '#00aeef', '#000000', 'ab 08:00']);
});

test('Notizen zu Terminen werden nur mit Häkchen geteilt', () => {
  const d = konto();
  const add = (id, x) => { d.items[id] = { id, kind: 'event', title: id, detail: 'Text ' + id, date: '2027-01-06', repeat: 'none', updated: 1, ...x }; };
  add('fam', { family: true });
  add('privat', { private: true, family: true });
  const cfg = { name: 'x', groups: ['dienst'], family: true };
  const ohne = C.buildShare(d, cfg, '2027-01-04'), mit = C.buildShare(d, { ...cfg, notes: true }, '2027-01-04');
  assert.ok(!JSON.stringify(ohne).includes('Text'));
  assert.deepEqual(mit.items.map((i) => i.detail), ['Text fam']);
});

test('Nächster Dienst: Urlaub, Frei und Guthaben zählen nicht', () => {
  const d = konto();
  d.types.push(typ('u', 'U', { group: 'urlaub' }), typ('ng', 'NG', { name: 'Nachtdienstguthaben' }));
  d.days = {};
  C.addEntry(d, '2027-01-05', 'u');
  C.addEntry(d, '2027-01-06', 'ng');
  C.addEntry(d, '2027-01-09', 'sh1');
  assert.deepEqual([C.nextDuty(d, '2027-01-04').date, C.nextDuty(d, '2027-01-04').type.short], ['2027-01-09', 'H2']);
  assert.equal(C.nextDuty(d, '2027-01-09'), null);
});

test('Geteilter Plan: Änderungen seit dem letzten Öffnen', () => {
  const T = [typ('a', 'H2'), typ('b', 'PN')], plan = (days, items = []) => ({ types: T, items, from: '2027-01-01', to: '2028-01-01', days: Object.fromEntries(Object.entries(days).map(([d, t]) => [d, { entries: [{ type: t }] }])) });
  const p1 = plan({ '2027-01-05': 'a', '2027-01-08': 'a', '2027-01-09': 'a' });
  const p2 = plan({ '2027-01-05': 'b', '2027-01-08': 'b', '2027-01-10': 'a', '2027-02-01': 'a' });
  const c = C.planChanges(p1, p2, null, '2027-01-06');
  assert.deepEqual(Object.keys(c.days), ['2027-01-08', '2027-01-09', '2027-01-10']); // Vergangenes zählt nicht
  assert.equal(c.days['2027-01-08'].shifts[0].short, 'H2');
  assert.deepEqual(c.months, ['2027-02']); // ganzer neuer Monat statt vieler Punkte
  // nochmal geöffnet, nichts Neues: Punkte bleiben bis zum Ansehen
  assert.deepEqual(C.planChanges(p2, p2, c, '2027-01-06'), c);
  // zurückgeändert: kein Punkt mehr
  assert.deepEqual(Object.keys(C.planChanges(p2, p1, c, '2027-01-06').days), []);
  assert.deepEqual(C.planChanges(p1, p1, null, '2027-01-06'), { days: {}, months: [] });
});

test('Die Seite ohne Internet kennt alle Dateien', async () => {
  const fs = await import('node:fs');
  const sw = fs.readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8');
  for (const f of fs.readdirSync(new URL('../web/js/', import.meta.url))) assert.ok(sw.includes(`'${f.replace('.js', '')}'`), f);
});

test('Tag und Uhrzeit aus dem Titel lesen', () => {
  const now = '2026-12-26', p = (s) => { const r = C.parseEntry(s, now); return r && [r.title, r.date, r.time].join('|'); }; // Samstag
  for (const [text, want] of [
    ['Zahnarzt 14.1. 10:30', 'Zahnarzt|2027-01-14|10:30'], ['Zahnarzt am 14. Jänner um 10 Uhr 30', 'Zahnarzt|2027-01-14|10:30'], ['Friseur Do 7.1. um 9', 'Friseur|2027-01-07|09:00'],
    ['morgen Müll', 'Müll|2026-12-27|'], ['Übermorgen 8 Uhr Blutabnahme', 'Blutabnahme|2026-12-28|08:00'], ['Essen am Samstag', 'Essen|2027-01-02|'], ['Essen nächsten Montag 18.30 Uhr', 'Essen|2026-12-28|18:30'],
    ['Oma 28.12.', 'Oma|2026-12-28|'], ['Oma Geburtstag 3.4.1950', 'Oma Geburtstag|1950-04-03|'], ['Urlaub 5. März 2027 buchen', 'Urlaub buchen|2027-03-05|'], ['Kontrolle 29.2.28', 'Kontrolle|2028-02-29|'],
    ['Termin 14.1. 10 Uhr', 'Termin|2027-01-14|10:00'], ['Kurs 14.1. 10:00-12:00', 'Kurs 10:00-12:00|2027-01-14|'], ['14.1.', '14.1.|2027-01-14|'],
    ['Zahnarzt 14.1 10:30', 'Zahnarzt|2027-01-14|10:30'], ['Zahnarzt am 14.1', 'Zahnarzt|2027-01-14|'], ['Zahnarzt Do 14.1 um 9 Uhr', 'Zahnarzt|2027-01-14|09:00'], ['Rezept bis Freitag holen', 'Rezept holen|2027-01-01|'], ['Formular bis zum 14.1. abgeben', 'Formular abgeben|2027-01-14|'],
  ]) assert.equal(p(text), want, text);
  for (const text of ['Urlaub vom 14.1. bis 20.1.', 'Kuchen für Samstag', 'Karten für 14.1.', 'nach Montag anrufen', 'Milch 3.5 % kaufen', 'Rezept holen', 'jeden Montag Müll', 'am Morgen Tablette', '2 Eier', 'Termin 45.13.', 'Um 10 Euro tanken', 'Mai Tai mixen', 'Sonntagskleid holen', '3 Mal gießen']) assert.equal(p(text), null, text);
});

test('Suche: antippen statt tippen, Nachtdienst in einer Zeile', () => {
  const d = C.emptyData();
  d.types = [{ ...typ('pn', 'PN'), name: 'Nachtdienst', extras: ['ng'] }, { ...typ('ng', 'NG'), name: 'Nachtdienstguthaben' }, typ('h', 'H2'), { ...typ('u', 'U'), group: 'urlaub' }];
  C.addEntry(d, '2027-01-05', 'pn'); C.addEntry(d, '2027-01-06', 'h'); C.addEntry(d, '2027-01-08', 'u');
  const r = C.searchAll(d, 'nachtdienst', '2027-01-01');
  assert.equal(r.coming.length, 1);
  assert.deepEqual(r.coming[0].types.map((t) => t.short), ['PN', 'NG']);
  assert.deepEqual(C.searchAll(d, '', '2027-01-01', { type: 'h' }).coming.map((h) => h.date), ['2027-01-06']);
  assert.deepEqual(C.searchAll(d, '', '2027-01-01', { vacation: true }).coming.map((h) => h.date), ['2027-01-08']);
});

test('Anderer Dienst: Gutschrift aus Shifter geht mit', () => {
  const d = C.emptyData();
  d.types = [{ ...typ('pn', 'PN'), extras: ['ng'], taskTemplate: [{ time: '22:00', label: 'DG', note: '' }] }, { ...typ('p2', 'P2'), extras: ['ng'] }, typ('ng', 'NG'), typ('h', 'H2')];
  const day = (...types) => { d.days['2027-01-05'] = { entries: types.map((type, i) => ({ id: 'e' + i, type, tasks: [] })), note: '', reminders: [] }; return () => d.days['2027-01-05'].entries.map((e) => e.type).join('+'); };
  let now = day('pn', 'ng'); C.replaceEntry(d, '2027-01-05', 'e0', 'h'); assert.equal(now(), 'h');
  now = day('pn', 'ng'); C.replaceEntry(d, '2027-01-05', 'e0', 'p2'); assert.equal(now(), 'p2+ng');
  now = day('pn', 'p2', 'ng'); C.replaceEntry(d, '2027-01-05', 'e0'); assert.equal(now(), 'p2+ng');
  C.addEntry(d, '2027-01-06', 'pn');
  const e = d.days['2027-01-06'].entries[0];
  assert.equal(C.hasOwnDetails(d, e), false);
  e.tasks.push({ id: 'x', time: '02:00', label: 'DG', note: '' });
  assert.equal(C.hasOwnDetails(d, e), true);
});

test('Eigene Wecker: Wochentage, freie Tage, einmal', () => {
  const d = C.emptyData(), now = new Date(2027, 0, 4, 12).getTime(); // Montag
  d.types = [{ ...typ('h', 'H2'), group: 'dienst', start: '08:00', end: '20:00' }, { ...typ('n', 'PN'), group: 'dienst', start: '20:00', end: '07:00' }];
  C.addEntry(d, '2027-01-05', 'h'); C.addEntry(d, '2027-01-06', 'n');
  const run = (c, days = 6) => { d.settings.clocks = [{ id: 'a', time: '07:30', days: [], note: '', on: true, ...c }]; return C.upcomingAlarms(d, now, days).filter((a) => a.key.startsWith('w|')).map((a) => a.key.slice(4)); };
  assert.deepEqual(run({ mode: 'tage', days: [1, 3] }), ['2027-01-06']); // Montag 07:30 ist schon vorbei
  assert.deepEqual(run({ mode: 'frei' }), ['2027-01-08', '2027-01-09', '2027-01-10']); // 7.1.: in der Früh endet der Nachtdienst
  assert.ok(run({ mode: 'frei' }, 45).every((x) => x.startsWith('2027-01'))); // Februar hat noch keinen Plan
  assert.deepEqual(run({ mode: 'einmal', date: C.nextOnce('07:30', now) }), ['2027-01-05']);
  assert.equal(C.nextOnce('13:00', now), '2027-01-04');
  assert.deepEqual(run({ mode: 'tage', days: [1, 3], on: false }), []);
  d.settings.alarmsOff = {}; assert.deepEqual(run({ mode: 'tage', days: [3] }), C.alarmsMuted(d) ? [] : ['2027-01-06']);
});
