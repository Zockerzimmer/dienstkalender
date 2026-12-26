import * as C from './core.js';
import * as P from './platform.js';
import * as S from './sync.js';
import * as X from './scan.js';
import * as F from './find.js';
import { scanSheet, scanActions, scanChanges, setupScan, closeDayPanel } from './scanui.js';
import { createViewer, exitFullViewer } from './viewer.js';
import * as W from './whatsapp.js';
import { missingStarter } from './starter.js';
import { convert, cleanLine, plain, RAW_QUERIES } from './import.js';

// ---------- Zustand ----------
let data = P.load() || C.emptyData();
// PN ist im Plan immer der Bereitschaftsdienst: einmalig so benennen, wenn noch kein eigener Name da ist
if (!data.settings.pnNamed && data.types.length) {
  for (const t of data.types) if (/^pn$/i.test(t.short) && /^(pn)?$/i.test(t.name.trim())) t.name = 'Bereitschaftsdienst';
  data.settings.pnNamed = true;
}
let account = JSON.parse(localStorage.getItem('dk-account') || 'null');
let tab = 'heute';
let month = C.today().slice(0, 7);
let paint = null;                     // Schichtart im Malmodus
let filter = { dienst: true, event: true, todo: true, birthday: true };
let todoView = 'faellig', search = '';
let period = { mode: 'monat', from: '', to: '' };
const monday = (d) => C.addDays(d, -((C.parse(d).getDay() + 6) % 7));
const weekNo = (d) => { const t = C.parse(C.addDays(monday(d), 3)); return Math.ceil(((Math.floor((t - new Date(t.getFullYear(), 0, 1)) / 864e5)) + 1) / 7); };
let weekStart = monday(C.today());
let viewing = null;                   // geöffnete fremde Freigabe
let pendingAlarm = 0, pendingSync = 0;
const undoStack = [];

const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rich = (html) => String(html || '').split('<br>').map(cleanLine).join('<br>');
const color = (c, fallback = '#888888') => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : fallback);
const dfmt = (d, opt = { weekday: 'short', day: 'numeric', month: 'numeric' }) => C.parse(d).toLocaleDateString('de-AT', opt);
const monthName = (m) => C.parse(m + '-01').toLocaleDateString('de-AT', { month: 'long', year: 'numeric' });
// Schichtname neben dem Zeichen; bei „Urlaub“ steht er schon darin
const typeName = (t) => (C.isVacation(t) && /^urlaub$/i.test(t.name) ? '' : esc(t.name));
const shiftBox = (t) => (C.isVacation(t) ? '<div class="shift vac">🌴<br>Urlaub</div>'
  : `<div class="shift" style="background:${color(t.color)};color:${color(t.textColor, '#000000')}">${esc(t.short)}</div>`);
const badge = (t) => C.isVacation(t) ? '<span class="badge vac">🌴 Urlaub</span>' : `<span class="badge" style="background:${color(t.color)};color:${color(t.textColor, '#000000')}">${esc(t.short)}</span>`;
// Auswahl der Schichten in zwei Blöcken (Wohngruppe / weitere), jeweils alphabetisch
const shiftButton = (t, act, on) => `<button data-a="${act}" data-v="${t.id}" title="${esc(t.name)}" class="${C.isVacation(t) ? 'vac ' : ''}${on ? 'on' : ''}" ${C.isVacation(t) ? '' : `style="background:${color(t.color)};color:${color(t.textColor, '#000000')}"`}>${C.isVacation(t) ? '🌴 ' + esc(t.name) : esc(t.short)}</button>`;
const shiftPalette = (act, selected, first = '') => {
  const { group, other } = C.typeBlocks(data);
  const block = (list, before = '') => `<div class="palette">${before}${list.map((t) => shiftButton(t, act, t.id === selected)).join('')}</div>`;
  return (other.length ? '<div class="block-h">Wohngruppe</div>' : '') + block(group, first) + (other.length ? `<div class="block-h">Weitere Schichten</div>${block(other)}` : '');
};
const opts = (obj, sel) => Object.entries(obj).map(([k, v]) => `<option value="${esc(k)}" ${String(k) === String(sel) ? 'selected' : ''}>${esc(v)}</option>`).join('');

// ---------- Speichern ----------
function change(fn) {
  undoStack.push(JSON.stringify(data));
  if (undoStack.length > 20) undoStack.shift();
  fn();
  persist();
}
function persist() {
  data.updated = Date.now();
  try { P.save(data); } catch { toast('Speichern fehlgeschlagen!'); }
  clearTimeout(pendingAlarm);
  pendingAlarm = setTimeout(plan, 300);
  clearTimeout(pendingSync);
  if (account) pendingSync = setTimeout(() => sync().catch((e) => console.warn(e)), 2500);
}
function undo() {
  const last = undoStack.pop();
  if (!last) return toast('Nichts rückgängig zu machen.');
  const before = data.days;
  data = JSON.parse(last);
  // zurückgenommene Tage gelten als neu geändert, sonst holt der Abgleich mit dem Konto sie wieder
  for (const d of new Set([...Object.keys(before), ...Object.keys(data.days)])) {
    if (JSON.stringify(before[d]) !== JSON.stringify(data.days[d])) C.getDay(data, d, true).updated = Date.now();
  }
  persist();
  render();
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 4000);
}

// ---------- Konto und Freigaben ----------
const saveAccount = () => localStorage.setItem('dk-account', JSON.stringify(account));

// Welcher Plan steht im Widget? null = der eigene. Gilt nur für dieses Gerät.
function widgetPlan() {
  const chosen = localStorage.getItem('dk-widget');
  if (chosen === 'own') return null;
  return data.received.find((r) => r.code === chosen) || (!data.types.length && data.received[0]) || null;
}

function updateWidget() {
  const r = widgetPlan();
  const name = r?.cache?.owner || r?.name || 'Plan';
  P.setWidget(!r ? C.widgetData(C.ownPlan(data), 'Mein Dienst')
    : r.gone || !r.cache ? { title: name, gone: r.gone, days: [] }
      : C.widgetData(r.cache, name, r.cache.updated));
}

const snooze = () => data.settings.snooze || 10;

// Wecker und Widget auf den aktuellen Stand bringen
function plan() {
  const wa = W.reminder(data);
  const alarms = C.upcomingAlarms(data), open = C.openReminder(alarms);
  P.setAlarms([...alarms, ...C.previews(data, alarms), ...(open ? [open] : []), ...(wa ? [wa] : [])].map((a) => (a.kind === 'alarm' ? { ...a, snooze: snooze() } : a)));
  updateWidget();
}

async function sync() {
  if (!account) return;
  const remote = await S.api(account.server, '/data', { token: account.token });
  if (remote.blob && remote.version !== account.version) {
    data = C.merge(data, await S.open(remote.blob, account.key));
    P.save(data);
    plan();
    render();
  }
  const res = await S.api(account.server, '/data', { method: 'PUT', token: account.token, body: { base: remote.version, blob: await S.seal(data, account.key) } });
  account.version = res.version;
  account.recovery = remote.recovery;
  account.synced = Date.now();
  saveAccount();
  for (const share of data.shares) await publishShare(share);
}

async function publishShare(share) {
  const blob = await S.seal(C.buildShare(data, share), share.key);
  await S.api(account.server, '/share/' + share.id, { method: 'PUT', token: account.token, body: { blob } });
}

const codesIn = (text) => [...String(text).matchAll(/DK1\.[\w.-]+/g)].map((m) => m[0]);
// Ein Link kann einen oder mehrere Codes enthalten, getrennt durch ~. Der Schlüssel steht hinter dem #, nie beim Server.
const linkFor = (codes, server) => `${(server || DEFAULT_SERVER).replace(/\/$/, '')}/#p=${codes.join('~')}`;

// Codes hinzufügen (auch aus einem Link); mit Konto landen sie über die Daten automatisch im Konto
async function addCodes(codes, { reset = false } = {}) {
  const added = [];
  for (const code of [...new Set(codes)]) {
    const r = data.received.find((x) => x.code === code) || { code };
    try { await fetchReceived(r); added.push(r); } catch (e) { console.warn(e); }
  }
  if (!added.length) throw new Error('Dieser Code oder Link ist ungültig oder gesperrt.');
  change(() => (data.received = [...data.received.filter((x) => !added.some((a) => a.code === x.code)), ...added]));
  toast(added.length > 1 ? `${added.length} Pläne hinzugefügt.` : 'Plan hinzugefügt.');
  viewing = { plan: added[0].cache, month: C.today().slice(0, 7), offline: false };
  if (reset) { sheetStack = []; tab = 'heute'; render(); }
  openSheet(viewerSheet);
}

async function takeLink() {
  const url = P.takeLink();
  if (!url) return;
  await addCodes(codesIn(decodeURIComponent(url.split('#')[1] || '')), { reset: true });
}
window.onLink = () => guard(takeLink);

async function fetchReceived(r) {
  const code = S.parseCode(r.code);
  const res = await S.api(code.server, '/share/' + code.id);
  r.cache = await S.open(res.blob, code.key);
  r.fetched = Date.now();
  r.gone = false;
  P.save(data);
  updateWidget();
  return r.cache;
}

// ---------- Ansichten ----------
function render() {
  const tabs = [['heute', '🏠', 'Heute'], ['kalender', '📅', 'Kalender'], ['todos', '☑️', 'ToDos'], ['auswertung', '📊', 'Auswertung'], ['mehr', '⚙️', 'Mehr']];
  $('#tabs').innerHTML = tabs.map(([k, i, l]) => `<button data-a="tab" data-v="${k}" class="${tab === k ? 'on' : ''}"><span>${i}</span>${l}</button>`).join('');
  document.documentElement.style.setProperty('--fs', data.settings.fontScale || 1);
  $('#top').innerHTML = '';
  ({ heute: renderToday, kalender: renderCalendar, todos: renderTodos, auswertung: renderStats, mehr: renderMore })[tab]();
}

function entryLine(date, e) {
  const t = C.typeById(data, e.type);
  if (!t) return '';
  const times = t.start && t.start !== t.end ? `${t.start}–${t.end}${t.start2 ? ` / ${t.start2}–${t.end2}` : ''}` : '';
  const tasks = (e.tasks || []).map((x) => `<div class="detail">${esc(x.time)} ${esc(x.label)}${x.count ? ` · ${esc(x.count)}×` : ''}${x.note ? ' · ' + esc(x.note) : ''}</div>`).join('');
  return `<div class="item">${badge(t)}<div class="body" data-a="day" data-v="${date}">${typeName(t)}<div class="detail">${[esc(times), C.entryMinutes(data, e) ? C.fmtHours(C.entryMinutes(data, e)) : ''].filter(Boolean).join(' ' + String.fromCharCode(183) + ' ')}</div>${tasks}</div></div>`;
}

function itemLine(o, { withDate = false } = {}) {
  const icon = { todo: '', event: '📌', birthday: '🎂', memorial: '🪦' }[o.item.kind];
  const ref = `data-id="${o.item.id}" data-k="${o.key}"`;
  return `<div class="item">${o.item.kind === 'todo' ? `<input type="checkbox" data-c="done" ${ref} ${o.done ? 'checked' : ''} aria-label="erledigt">` : `<span>${icon}</span>`}
    <div class="body" data-a="item" ${ref}><span class="${o.done ? 'line done' : ''}" style="font-size:1rem;white-space:normal">${esc(o.title)}</span>
    <div class="detail">${esc([withDate ? dfmt(o.date, { weekday: 'short', day: 'numeric', month: 'numeric', year: '2-digit' }) : '', o.item.time, o.item.repeat !== 'none' ? '↻ ' + C.REPEAT[o.item.repeat] : '', o.item.kind === 'event' && o.item.work ? 'Arbeit' : '', checkCount(o.item, o.key)].filter(Boolean).join(' · '))}</div></div></div>`;
}

// Zeilen einer Liste zum Abhaken; fields: im Formular mit änderbarem Text
const checkRow = (item, key, x, fields) => `<div class="row nowrap checkrow" data-cid="${esc(x.id)}"><input type="checkbox" data-c="tick" data-id="${esc(item.id)}" data-k="${esc(key || '')}" ${C.ticked(item, key).has(x.id) ? 'checked' : ''} aria-label="abhaken">${fields
  ? `<input class="grow" value="${esc(x.text)}" placeholder="Neue Zeile" autocomplete="off"><button type="button" class="small danger" data-a="delcheck" aria-label="Zeile löschen">✕</button>` : `<span class="grow">${esc(x.text)}</span>`}</div>`;
const checkCount = (item, key) => (item.checks?.length ? `☑ ${item.checks.filter((x) => C.ticked(item, key).has(x.id)).length}/${item.checks.length}` : '');

// „Noch 2 Dienste, dann frei von … bis …“
function outlookCard() {
  const f = C.freeOutlook(data);
  if (!f) return '';
  const day = (d) => dfmt(d, { weekday: 'long', day: 'numeric', month: 'numeric' });
  const range = f.from === f.to ? `<b>${esc(day(f.from))}</b>` : `<b>${esc(day(f.from))}</b> bis <b>${esc(day(f.to))}</b>`;
  const text = f.from === C.today() ? (f.to === f.from ? 'Heute frei' : `Frei bis <b>${esc(day(f.to))}</b>`)
    : f.duties ? `Noch ${f.duties === 1 ? 'ein Dienst' : f.duties + ' Dienste'}${C.getDay(data, C.today()).entries.some((e) => ['dienst', 'fortbildung', 'team'].includes(C.typeById(data, e.type)?.group)) ? ' (mit heute)' : ''}, dann frei: ${range}` : `Frei: ${range}`;
  const next = C.getDay(data, f.next).entries.map((e) => C.typeById(data, e.type)).find((t) => t && ['dienst', 'fortbildung', 'team'].includes(t.group));
  return `<div class="card">🌿 ${text}${next ? `<div class="detail">Danach: ${esc(day(f.next))}, ${esc(next.short || next.name)}</div>` : ''}</div>`;
}

// Fehlt etwas, damit Wecker klingeln? Nur, wenn überhaupt welche gestellt sind.
function alarmWarning() {
  const s = P.alarmStatus();
  if (!s || C.alarmsMuted(data) || !C.upcomingAlarms(data).some((a) => a.kind === 'alarm')) return '';
  const missing = [s.notifications === false && 'Mitteilungen sind nicht erlaubt', s.exact === false && 'genaue Wecker sind nicht erlaubt', s.fullScreen === false && 'die Anzeige am Sperrbildschirm ist nicht erlaubt'].filter(Boolean);
  const battery = s.battery === false && !localStorage.getItem('dk-battery');
  if (!missing.length && !battery) return '';
  return `<div class="card alert"><b>⚠️ Deine Wecker klingeln vielleicht nicht</b><div>${esc([...missing, battery && 'der Akku-Sparmodus kann die App stoppen'].filter(Boolean).join(', ').replace(/^./, (x) => x.toUpperCase()))}.</div><div class="row" style="margin-top:.6rem"><button class="primary" data-a="alarmsetup">Jetzt beheben</button>${missing.length ? '' : '<button data-a="hidebattery">Nicht mehr anzeigen</button>'}</div></div>`;
}

function renderToday() {
  const now = C.today();
  $('#top').innerHTML = `<h1>${esc(dfmt(now, { weekday: 'long', day: 'numeric', month: 'long' }))}</h1>`;
  const overdue = C.overdueTodos(data);
  const alarm = C.upcomingAlarms(data, Date.now(), 14).find((a) => a.kind === 'alarm');
  let html = '';
  html += alarmWarning();
  if (update) html += `<div class="card">Es gibt eine neue Version der App${esc(updateName)}.${updateButton()}</div>`;
  const changed = W.pending(data);
  if (changed.length) html += `<div class="card">💬 Dein Plan hat sich geändert. Noch nicht gesendet an: <b>${esc(changed.map((x) => x.recipient.name).join(', '))}</b><div class="row" style="margin-top:.6rem"><button class="primary" data-a="whatsapp">Per WhatsApp senden</button></div></div>`;
  html += data.received.map(receivedCard).join('');
  if (!data.types.length && !data.received.length) html += `<div class="card">Willkommen! Die Einrichtung führt dich Schritt für Schritt.<div class="row" style="margin-top:.6rem"><button class="primary" data-a="setup">Einrichtung starten</button></div></div>`;
  if (C.alarmsMuted(data)) html += `<div class="card warn">🔕 <b>Wecker sind aus</b>${data.settings.alarmsOff.until ? ` bis einschließlich ${esc(dfmt(data.settings.alarmsOff.until, { weekday: 'long', day: 'numeric', month: 'long' }))}` : ''}<div class="row" style="margin-top:.6rem"><button data-a="alarmson">Wecker wieder einschalten</button></div></div>`;
  if (alarm) html += `<div class="card">⏰ Nächster Wecker: <b>${esc(new Date(alarm.at).toLocaleString('de-AT', { weekday: 'short', hour: '2-digit', minute: '2-digit' }))}</b><div class="detail">${esc(alarm.title)} ${esc(alarm.note)}</div><div class="row" style="margin-top:.5rem"><button class="small" data-a="skipalarm" data-v="${esc(alarm.key)}">Diesmal auslassen</button></div></div>`;
  for (const { key, at: ms } of C.skippedAlarms(data)) html += `<div class="card row nowrap"><span class="grow">🔕 Ausgelassen: <b>${esc(new Date(ms).toLocaleString('de-AT', { weekday: 'short', hour: '2-digit', minute: '2-digit' }))}</b></span><button class="small" data-a="unskip" data-v="${esc(key)}">Doch wecken</button></div>`;
  html += outlookCard();
  // Wer nur fremde Pläne ansieht, braucht den leeren eigenen Tag nicht
  for (const [d, label] of data.types.length || !data.received.length ? [[now, 'Heute'], [C.addDays(now, 1), 'Morgen']] : []) {
    const day = C.getDay(data, d);
    const items = C.itemsBetween(data, d, d);
    html += `<h2>${label}${C.holiday(d) ? ` · <span class="warn">${esc(C.holiday(d))}</span>` : ''}</h2><div class="card">${day.entries.map((e) => entryLine(d, e)).join('')}${items.map((o) => itemLine(o)).join('') || (day.entries.length ? '' : '<span class="muted">Nichts eingetragen.</span>')}
      <div class="row" style="margin-top:.5rem"><button class="small" data-a="day" data-v="${d}">Tag öffnen</button></div></div>`;
  }
  if (overdue.length) html += `<h2 class="warn">Überfällig (${overdue.length})</h2><div class="card">${overdue.slice(0, 5).map((o) => itemLine(o, { withDate: true })).join('')}<button class="small" data-a="overdue">Alle ansehen und umplanen</button></div>`;
  $('#view').innerHTML = html;
}

const shiftText = (t) => `${badge(t)} ${typeName(t)}${t.start && t.start !== t.end ? ` <span class="detail">${esc(t.start)}–${esc(t.end)}</span>` : ''}`;

function receivedCard(r, i) {
  const plan = r.cache;
  if (!plan) return '';
  const now = C.today();
  const night = C.runningNight(plan, new Date());
  const line = (date, label) => {
    const { shifts, items } = C.planDay(plan, date);
    const parts = [...shifts.map(shiftText), ...items.map((x) => `${x.kind === 'birthday' ? '🎂' : '📌'} ${esc(x.time)} ${esc(x.title)}`)];
    return `<div class="item"><b style="width:4.5rem">${label}</b><div class="body">${parts.join('<br>') || '<span class="muted">nichts eingetragen</span>'}</div></div>`;
  };
  return `<div class="card" data-a="openreceived" data-v="${i}" role="button" tabindex="0"><b>${esc(plan.owner || 'Plan')}</b>
    ${night ? `<div class="warn">Noch im Dienst bis ${esc(night.end)}</div>` : ''}${line(now, 'Heute')}${line(C.addDays(now, 1), 'Morgen')}
    <div class="muted">${r.gone ? 'Diese Freigabe wurde gesperrt. ' : ''}Stand: ${esc(new Date(plan.updated).toLocaleString('de-AT', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }))}</div></div>`;
}

// Erhaltene Pläne im Hintergrund auffrischen, höchstens alle 15 Minuten
async function refreshReceived() {
  let changed = false;
  for (const r of data.received) {
    if (Date.now() - (r.fetched || 0) < 900_000) continue;
    try { await fetchReceived(r); r.gone = false; changed = true; }
    catch (e) { if (e.status === 404) { r.gone = true; changed = true; P.save(data); updateWidget(); } }
  }
  if (changed) { P.save(data); if (tab === 'heute' && !sheetStack.length) render(); }
}

function gridDates(m) {
  const first = m + '-01';
  const start = C.addDays(first, -((C.parse(first).getDay() + 6) % 7));
  const out = [];
  for (let i = 0; i < 42; i++) out.push(C.addDays(start, i));
  return out[35].slice(0, 7) === m ? out : out.slice(0, 35);
}

let calOptions = false;
let applied = null; // oberster Rückgängig-Stand direkt nach dem Übernehmen eines Fotos
function renderCalendar() {
  const full = data.settings.view === 'voll';
  $('#top').innerHTML = `<div class="row nowrap"><button data-a="month" data-v="-1" aria-label="voriger Monat">‹</button><h1 data-a="thismonth">${esc(monthName(month))}</h1><button data-a="month" data-v="1" aria-label="nächster Monat">›</button></div>
    <div class="chips"><button class="small ${paint !== null ? 'on' : ''}" data-a="paint">🖌️ Malen</button><button class="small" data-a="undo">↶ Zurück</button><button class="small" data-a="calsearch">🔍 Suchen</button><button class="small ${calOptions ? 'on' : ''}" data-a="calopts" aria-expanded="${calOptions}">👁 Anzeige${Object.values(filter).every(Boolean) ? '' : ' (gefiltert)'}</button></div>
    ${calOptions ? `<div class="chips">${[['dienst', 'Dienste'], ['event', 'Termine'], ['todo', 'ToDos'], ['birthday', 'Geburtstage']].map(([k, l]) => `<button class="small ${filter[k] ? 'on' : ''}" data-a="filter" data-v="${k}">${l}</button>`).join('')}<button class="small ${full ? 'on' : ''}" data-a="view">Mit Text</button></div>` : ''}
    ${applied && undoStack[undoStack.length - 1] === applied ? '<div class="card row nowrap"><span class="grow">✓ Dienstplan übernommen</span><button data-a="undoscan">Rückgängig</button><button data-a="hideapplied" aria-label="Schließen">✕</button></div>' : ''}
    ${paint !== null ? `${shiftPalette('pick', paint)}<div class="muted">${paint ? 'Tage antippen. Nochmal antippen entfernt die Schicht.' : 'Schichtart wählen.'}</div>` : ''}`;
  const dates = gridDates(month);
  const items = {};
  for (const o of C.itemsBetween(data, dates[0], dates[dates.length - 1])) {
    const kind = o.item.kind === 'memorial' ? 'birthday' : o.item.kind;
    if (filter[kind]) (items[o.date] ||= []).push(o);
  }
  const max = full ? 4 : 0;
  $('#view').innerHTML = `<div class="month ${full ? 'full' : ''}">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => `<div class="wd">${d}</div>`).join('')}${dates.map((d) => {
    const day = C.getDay(data, d), list = items[d] || [];
    const shifts = filter.dienst ? day.entries.map((e) => { const t = C.typeById(data, e.type); return t ? shiftBox(t) : ''; }).join('') : '';
    // steht der Feiertag schon als eigener Eintrag da (z. B. aus Shifter), nicht doppelt zeigen
    const hol = C.holiday(d), holText = hol && full && !list.some((o) => o.title.includes(hol)) ? `<div class="line hol">${esc(hol)}</div>` : '';
    const extra = holText + (full
      ? list.slice(0, max).map((o) => `<div class="line ${o.item.kind === 'todo' ? 'todo' : ''} ${o.done ? 'done' : ''}">${esc(o.title)}</div>`).join('') + (list.length > max ? `<div class="line">+${list.length - max}</div>` : '')
      : `<div class="dots">${list.slice(0, 8).map((o) => `<span class="dot ${o.item.kind}"></span>`).join('')}</div>`);
    return `<div class="cell ${shifts.includes('shift vac') ? 'vacday' : ''} ${d.slice(0, 7) !== month ? 'out' : ''} ${d === C.today() ? 'today' : ''} ${C.parse(d).getDay() === 0 || hol ? 'sun' : ''}"${hol ? ` title="${esc(hol)}"` : ''} data-a="cell" data-v="${d}" role="button" tabindex="0"><div class="num">${Number(d.slice(8))}</div>${shifts}${extra}</div>`;
  }).join('')}</div>`;
}

function renderTodos() {
  const now = C.today();
  $('#top').innerHTML = `<div class="row nowrap"><h1>ToDos &amp; Termine</h1><button class="primary" data-a="new" data-v="${now}" data-kind="${{ notizen: 'note', event: 'event', birthday: 'birthday' }[todoView] || 'todo'}">+ Neu</button></div>
    <div class="chips">${[['faellig', 'Offene ToDos'], ['notizen', 'Notizen'], ['erledigt', 'Erledigt'], ['event', 'Termine'], ['birthday', 'Geburtstage']].map(([k, l]) => `<button class="small ${todoView === k ? 'on' : ''}" data-a="todoview" data-v="${k}">${l}</button>`).join('')}</div>
    <input type="search" id="search" placeholder="Suchen …" value="${esc(search)}">`;
  drawTodoList();
}

function drawTodoList() {
  const now = C.today();
  const q = search.trim().toLowerCase();
  const match = (o) => !q || (o.title + ' ' + plain(o.detail) + ' ' + (o.item.checks || []).map((x) => x.text).join(' ')).toLowerCase().includes(q);
  const section = (title, list, cls = '') => (list.length ? `<h2 class="${cls}">${title} (${list.length})</h2><div class="card">${list.slice(0, 80).map((o) => itemLine(o, { withDate: true })).join('')}</div>` : '');
  let html = '';
  if (todoView === 'faellig') {
    const over = C.overdueTodos(data).filter(match);
    const coming = C.itemsBetween(data, now, C.addDays(now, 62)).filter((o) => o.item.kind === 'todo' && !o.done && match(o));
    if (over.length) {
      html += `<div class="card"><b class="warn">${over.length} überfällig – alle verschieben auf:</b><div class="row" style="margin-top:.5rem">
        <button class="small" data-a="moveall" data-v="today">Heute</button><button class="small" data-a="moveall" data-v="tomorrow">Morgen</button><button class="small" data-a="moveall" data-v="free">Nächsten freien Tag</button><input type="date" data-c="moveall" style="width:auto" aria-label="Datum wählen"></div></div>`;
      html += section('Überfällig', over, 'warn');
    }
    html += section('Heute', coming.filter((o) => o.date === now)) + section('Demnächst', coming.filter((o) => o.date > now));
  } else if (todoView === 'notizen') {
    const list = C.notes(data).filter((i) => match({ item: i, title: i.title, detail: i.detail }));
    html += list.map(noteCard).join('') || (q ? '' : '<div class="card muted">Hier ist Platz für alles ohne Datum, zum Beispiel eine Einkaufsliste. Tippe auf „+ Neu“.</div>');
  } else if (todoView === 'erledigt') {
    html += section('Erledigt', C.itemsBetween(data, C.addDays(now, -62), C.addDays(now, 62)).filter((o) => o.item.kind === 'todo' && o.done && match(o)).reverse());
  } else {
    const kinds = todoView === 'event' ? ['event'] : ['birthday', 'memorial'];
    const list = C.itemsBetween(data, now, C.addDays(now, 366)).filter((o) => kinds.includes(o.item.kind) && match(o));
    html += section('Nächste 12 Monate', list);
    if (q && todoView === 'event') html += section('Früher', C.itemsBetween(data, '2000-01-01', C.addDays(now, -1)).filter((o) => o.item.kind === 'event' && match(o)).reverse());
  }
  $('#view').innerHTML = html || '<div class="card muted">Nichts gefunden.</div>';
}

const noteCard = (i) => `<div class="card"><div data-a="item" data-id="${esc(i.id)}" data-k="" role="button" tabindex="0"><b>${esc(i.title)}</b>${plain(i.detail) ? `<div class="detail">${esc(plain_lines(i.detail))}</div>` : ''}</div>${(i.checks || []).map((x) => checkRow(i, '', x)).join('')}</div>`;

// ----- Suche im ganzen Kalender -----
let calQuery = '';
const searchSheet = () => ['Suchen', `<input type="search" id="calsearch" placeholder="z. B. H2, Nachtdienst, Zahnarzt" value="${esc(calQuery)}" autocomplete="off"><div id="calhits">${searchHits()}</div>`];
function searchHits() {
  if (!calQuery.trim()) return '<div class="card muted">Findet Dienste, Termine, ToDos, Geburtstage, Feiertage und Notizen.</div>';
  const r = C.searchAll(data, calQuery);
  const line = (h) => (h.occ ? itemLine(h.occ, { withDate: true })
    : `<div class="item" data-a="day" data-v="${h.date}" role="button" tabindex="0">${h.type ? badge(h.type) : '<span>📅</span>'}<div class="body">${esc(dfmt(h.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}${h.text ? `<div class="detail">${esc(h.text)}</div>` : ''}</div></div>`);
  const block = (title, list) => (list.length ? `<h2>${title} (${list.length})</h2><div class="card">${list.slice(0, 60).map(line).join('')}${list.length > 60 ? '<div class="muted">Es werden die ersten 60 gezeigt.</div>' : ''}</div>` : '');
  return block('Ab heute', r.coming) + block('Früher', r.past) + (r.notes.length ? `<h2>Notizen (${r.notes.length})</h2>${r.notes.map(noteCard).join('')}` : '') || '<div class="card muted">Nichts gefunden.</div>';
}

// ----- Urlaub -----
function vacationCard() {
  const y = month.slice(0, 4), v = data.settings.vacation || {}, total = v.days?.[y];
  if (!data.types.some(C.isVacation) && total === undefined) return '';
  const { used, planned } = C.vacationDays(data, y, v.count);
  const left = total - used - planned, num = (n) => String(Math.round(n * 100) / 100).replace('.', ',');
  return `<div class="card"><b>🌴 Urlaub ${y}</b><div>${used} verbraucht, ${planned} geplant${total === undefined ? '' : `, <b class="${left < 0 ? 'warn' : ''}">${num(left)} übrig</b>`}</div>
    <details ${total === undefined ? 'open' : ''}><summary class="muted">Anspruch einstellen</summary><label class="field">Urlaubstage für ${y} (mit Rest vom Vorjahr)<input type="number" min="0" step="0.5" inputmode="decimal" data-c="vacdays" data-v="${y}" value="${esc(total ?? '')}" placeholder="z. B. 25"></label>
    <label class="field">Als Urlaubstag zählt<select data-c="vaccount">${opts(C.VACATION_COUNT, v.count || 'mofr')}</select></label></details></div>`;
}

function periodRange() {
  if (period.mode === 'woche') return [weekStart, C.addDays(weekStart, 6)];
  if (period.mode === 'jahr') return [month.slice(0, 4) + '-01-01', month.slice(0, 4) + '-12-31'];
  if (period.mode === 'zeitraum' && period.from && period.to) return [period.from, period.to];
  const last = C.iso(new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0, 12));
  return [month + '-01', last];
}

// Woche: Tag für Tag. Monat und Zeitraum: Woche für Woche.
function statsDays(from, to) {
  const short = { day: 'numeric', month: 'numeric' };
  if (period.mode === 'woche') {
    const rows = Array.from({ length: 7 }, (_, i) => C.addDays(from, i)).map((d) => {
      const entries = C.getDay(data, d).entries;
      const minutes = entries.reduce((a, e) => a + C.entryMinutes(data, e), 0);
      return `<tr><td>${esc(dfmt(d, { weekday: 'short', day: 'numeric', month: 'numeric' }))}</td><td>${entries.map((e) => { const t = C.typeById(data, e.type); return t ? badge(t) : ''; }).join(' ') || '<span class="muted">–</span>'}</td><td>${minutes ? C.fmtHours(minutes) : ''}</td></tr>`;
    });
    return `<div class="card"><table><tr><th>Tag</th><th>Dienst</th><th>Stunden</th></tr>${rows.join('')}</table></div>`;
  }
  if (period.mode === 'jahr') return '';
  const rows = [];
  for (let w = monday(from); w <= to; w = C.addDays(w, 7)) {
    const a = w < from ? from : w, e = C.addDays(w, 6), b = e > to ? to : e;
    const x = C.statistics(data, a, b);
    if (x.count) rows.push(`<tr><td>KW ${weekNo(w)} <span class="detail">${esc(dfmt(a, short))}–${esc(dfmt(b, short))}</span></td><td>${x.count}</td><td>${C.fmtHours(x.total)}</td></tr>`);
  }
  return rows.length ? `<div class="card"><table><tr><th>Woche</th><th>Dienste</th><th>Stunden</th></tr>${rows.join('')}</table></div>` : '';
}

function renderStats() {
  const [from, to] = periodRange();
  const s = C.statistics(data, from, to);
  const short = { day: 'numeric', month: 'numeric' };
  const label = period.mode === 'woche' ? `KW ${weekNo(weekStart)} · ${dfmt(from, short)} – ${dfmt(to, short)}`
    : period.mode === 'jahr' ? month.slice(0, 4) : period.mode === 'monat' ? monthName(month) : 'Zeitraum';
  $('#top').innerHTML = `<div class="row nowrap"><button data-a="statstep" data-v="-1">‹</button><h1>${esc(label)}</h1><button data-a="statstep" data-v="1">›</button></div>
    <div class="chips">${[['woche', 'Woche'], ['monat', 'Monat'], ['jahr', 'Jahr'], ['zeitraum', 'Zeitraum']].map(([k, l]) => `<button class="small ${period.mode === k ? 'on' : ''}" data-a="period" data-v="${k}">${l}</button>`).join('')}</div>`;
  const key = from + '_' + to;
  const soll = data.settings.soll?.[key.slice(0, 7)];
  $('#view').innerHTML = `${period.mode === 'zeitraum' ? `<div class="row nowrap"><input type="date" data-c="from" value="${from}"><input type="date" data-c="to" value="${to}"></div>` : ''}
    <div class="card"><table><tr><th>Art</th><th>Anzahl</th><th>Stunden</th></tr>${s.rows.map((r) => `<tr><td>${badge(r.type)} ${typeName(r.type)}</td><td>${r.count}</td><td>${C.fmtHours(r.minutes)}</td></tr>`).join('')}<tr><th>Gesamt</th><th>${s.count}</th><th>${C.fmtHours(s.total)}</th></tr></table></div>
    ${vacationCard()}
    ${statsDays(from, to)}
    <div class="card">Nachtdienste: <b>${s.nights}</b><br>Wochenendtage mit Dienst: <b>${s.weekends}</b><br>Feiertage mit Dienst: <b>${s.holidayDuty}</b></div>
    ${period.mode === 'monat' ? `<div class="card"><label class="field">Stunden laut ausgedrucktem Plan (Spalte „Ist“)<input type="number" step="0.01" inputmode="decimal" data-c="soll" value="${esc(soll ?? '')}"></label>${soll ? `<div>Abweichung: <b class="${Math.abs(s.total / 60 - soll) > 0.01 ? 'warn' : ''}">${(s.total / 60 - soll).toFixed(2).replace('.', ',')} h</b></div>` : ''}</div>` : ''}
    <button data-a="csv">Als Tabelle (CSV) speichern</button>`;
}

function renderMore() {
  $('#top').innerHTML = '<h1>Mehr</h1>';
  const row = (act, icon, title, sub) => `<div class="mrow" data-a="${act}" role="button" tabindex="0"><span class="ic">${icon}</span><span class="grow"><b>${title}</b>${sub ? `<div class="muted">${sub}</div>` : ''}</span><span class="go">›</span></div>`;
  const group = (name, rows) => `<div class="menu-h">${name}</div>${rows.filter(Boolean).join('')}`;
  const android = P.isAndroid;
  $('#view').innerHTML = group('Mein Dienstplan', [
    row('types', '🎨', 'Schichtarten & Wecker', `${data.types.length} Arten`),
    row('labels', '🌙', 'Nachtdienst-Aufgaben', esc(data.taskLabels.join(', '))),
    row('scan', '📷', 'Dienstplan fotografieren', 'Deine Zeile vom Ausdruck einlesen'),
    android && row('alarmsetup', '⏰', 'Wecker einrichten & testen', 'Wichtig auf POCO/Xiaomi'),
    android && row('widget', '🧩', 'Widget', 'Plan auf dem Startbildschirm'),
  ]) + group('Teilen', [
    row('sharing', '👥', 'Konto & Teilen', account ? `${esc(account.email)} · ${data.shares.length} Codes` : 'Anmelden, online sichern, Codes vergeben'),
    P.isAndroid && row('whatsapp', '💬', 'Plan per WhatsApp', 'Als Bild an Personen oder Gruppen senden'),
    row('received', '📥', 'Pläne von anderen', `${data.received.length} erhalten`),
  ]) + group('Einstellungen', [
    row('settings', '⚙️', 'Einstellungen', `Wecker ${C.alarmsMuted(data) ? '<b class="warn">aus</b>' : 'an'}, Schriftgröße, Name im Dienstplan, App-Version`),
  ]) + `<details class="rare"><summary>Selten gebraucht</summary>${[
    row('backup', '💾', 'Sicherung als Datei', 'Speichern oder wiederherstellen'),
    row('import', '📦', 'Aus Shifter übernehmen', 'Sicherungsdatei (.Shifter) wählen'),
    row('invite', '📲', 'App weitergeben', 'Download-Link senden'),
    row('setup', '🧭', 'Einrichtung wiederholen', 'Schritt für Schritt durch die wichtigsten Einstellungen'),
  ].join('')}</details>`;
}

// ---------- WhatsApp ----------
let waMonth = C.today().slice(0, 7), waImage = { key: '', url: '' };
function waPicture() {
  const key = waMonth + W.planHash(data, waMonth);
  if (waImage.key !== key) waImage = { key, url: W.monthImage(data, waMonth, 'Dienstplan') };
  return waImage.url;
}
const waSheet = () => {
  const wa = W.load();
  const open = new Map(W.pending(data).map((x) => [x.recipient.id, x.months]));
  const months = [C.today().slice(0, 7), shiftMonth(C.today().slice(0, 7), 1)];
  return ['Plan per WhatsApp', `<div class="card">Dein Plan als Bild. Die App öffnet WhatsApp mit dem Bild, du tippst nur noch auf Senden. Automatisch senden erlaubt WhatsApp nicht. Dafür erinnert dich die App, wenn sich dein Plan ändert.</div>
    <div class="chips">${months.map((m) => `<button class="small ${m === waMonth ? 'on' : ''}" data-a="wamonth" data-v="${m}">${esc(monthName(m))}</button>`).join('')}</div>
    <img src="${waPicture()}" alt="Vorschau des Plans" style="width:100%;border-radius:.6rem;margin:.6rem 0;background:#fff">
    <h2>Empfänger</h2>
    ${wa.recipients.map((r) => `<div class="card"><b>${esc(r.name)}</b>${r.phone ? ` <span class="muted">+${esc(r.phone)}</span>` : ' <span class="muted">Gruppe oder Chat in WhatsApp wählen</span>'}
      <div class="detail ${open.has(r.id) ? 'warn' : ''}">${open.has(r.id) ? 'Plan geändert, noch nicht gesendet' : r.sent?.[waMonth] ? '✓ Dieser Monat wurde gesendet' : 'Noch nichts gesendet'}</div>
      <div class="row" style="margin-top:.5rem"><button class="small primary" data-a="wasend" data-v="${r.id}">${open.has(r.id) ? 'Neuen Plan senden' : 'Senden'}</button><button class="small" data-a="waremove" data-v="${r.id}">Entfernen</button></div></div>`).join('') || '<div class="muted">Noch niemand. Füge Personen oder Gruppen hinzu, dann merkt sich die App, wem du welchen Stand geschickt hast.</div>'}
    <button data-a="wasend" data-v="" style="margin:.6rem 0">Einmal senden, Chat in WhatsApp wählen</button>
    <form id="waform" class="card"><b>Empfänger hinzufügen</b>
      <label class="field">Name (nur für dich)<input name="name" required placeholder="z. B. Familie oder Anna" autocomplete="off"></label>
      <label class="field">Handynummer (nur bei Einzelpersonen)<input name="phone" type="tel" inputmode="tel" placeholder="0664 1234567" autocomplete="off"></label>
      <div class="muted">Mit Nummer öffnet sich der Chat gleich. Gruppen kann WhatsApp nicht vorauswählen, dort suchst du die Gruppe selbst aus.</div>
      <button class="primary" type="submit" style="margin-top:.5rem">Hinzufügen</button></form>`];
};

const alarmChoice = () => (!C.alarmsMuted(data) ? 'on' : data.settings.alarmsOff.until ? 'until' : 'off');
const settingsSheet = () => ['Einstellungen', `<div class="card"><label class="field">Wecker<select data-c="alarmsoff">${opts({ on: '⏰ an', off: '🔕 aus', until: '🔕 aus bis zu einem Datum' }, alarmChoice())}</select></label>
    ${alarmChoice() === 'until' ? `<label class="field">Aus bis einschließlich<input type="date" data-c="alarmsuntil" min="${C.today()}" value="${esc(data.settings.alarmsOff.until)}"></label><div class="muted">Am Tag danach klingeln die Wecker von selbst wieder.</div>` : ''}
    <div class="muted">Leise Erinnerungen kommen weiterhin.</div>
    ${P.isAndroid ? `<div class="row nowrap" style="margin-top:.6rem"><span class="grow">Weckton<div class="muted">${esc(P.toneName())}</div></span><button data-a="picktone">Ändern</button></div>` : ''}
    <label class="field">Schlummern<select data-c="snooze">${opts({ 5: '5 Minuten', 10: '10 Minuten', 15: '15 Minuten', 20: '20 Minuten', 30: '30 Minuten' }, snooze())}</select></label>
    <div class="muted">Nur Vibration ohne Ton stellst du beim einzelnen Wecker ein: Mehr → Schichtarten &amp; Wecker.</div></div>
  <div class="card"><label class="check"><input type="checkbox" data-c="previewon" ${data.settings.preview?.off ? '' : 'checked'}>Vorschau am Vorabend</label>
    ${data.settings.preview?.off ? '' : `<label class="field">Uhrzeit<input type="time" data-c="previewtime" value="${esc(C.previewTime(data))}"></label>`}
    <div class="muted">Leise Mitteilung, zum Beispiel „Morgen: H2 07:00–15:00, Wecker um 05:15“. Nur wenn etwas eingetragen ist.</div></div>
  <div class="card"><label class="field">Dein Name im Dienstplan<input data-c="ownname" value="${esc(data.settings.scanName || '')}" placeholder="z. B. Nachname" autocomplete="off"></label><div class="muted">Danach sucht der Foto-Scan deine Zeile.</div></div>
  <div class="card"><label class="field">Schriftgröße<select data-c="font">${opts({ 1: 'normal', 1.15: 'groß', 1.3: 'sehr groß' }, data.settings.fontScale)}</select></label></div>
  ${versionCard()}`];

// updateChecked: null = noch nicht geprüft, false = keine Verbindung, true = geprüft
const versionCard = () => (!P.appVersion() ? '' : `<div class="card">App-Version <b>${esc(P.versionName())}</b><div class="muted">${update ? `Es gibt eine neue Version${esc(updateName)}.` : updateChecked ? '✓ Das ist die neueste Version.' : updateChecked === false ? 'Ob es eine neuere gibt, ließ sich gerade nicht prüfen.' : 'Suche nach einer neueren Version …'}</div>${update ? updateButton() : ''}</div>`);

const widgetSheet = () => ['Widget', `<div class="card">Zeigt die nächsten Tage mit Diensten, Terminen und Geburtstagen (nie ToDos). Beim eigenen Plan auch private Termine.${data.received.length ? `<label class="field">Es zeigt<select data-c="widgetplan">${opts({ own: 'Mein Dienst', ...Object.fromEntries(data.received.map((r) => [r.code, r.cache?.owner || r.name || 'Plan'])) }, widgetPlan()?.code || 'own')}</select></label>` : ''}</div>
  <button class="primary" data-a="pinwidget">Widget hinzufügen</button>`];

// ---------- Einrichtungs-Assistent ----------
let setupStep = 0;
function setupSheet() {
  const android = P.isAndroid;
  const has = data.types.length;
  const steps = [
    ['Willkommen', `<div class="card">In ein paar Schritten ist alles bereit. Jeden Schritt kannst du überspringen. Später geht es wieder unter <b>Mehr → Selten gebraucht → Einrichtung wiederholen</b>.</div>`],
    ['Dein Name', `<div class="card">So steht dein Name auf dem Dienstplan. Damit findet die App später deine Zeile auf dem Foto.</div><label class="field">Name im Dienstplan<input data-c="ownname" value="${esc(data.settings.scanName || '')}" placeholder="z. B. Nachname" autocomplete="off"></label>`],
    ['Deine Dienste', `${has ? `<div class="card">✓ ${has} Schichtarten sind schon da.</div>` : '<div class="card">Woher kommen deine Dienste?</div>'}
      <div class="stack">${android ? '<button data-a="import">📦 Aus Shifter übernehmen</button>' : ''}${missingStarter(data).length ? `<button data-a="starter">✨ ${has ? 'Fehlende Standard-Dienste ergänzen' : 'Mit Standard-Diensten beginnen'}</button>` : ''}<button data-a="received">📥 Ich habe einen Code bekommen</button></div>`],
    ...(android ? [['Wecker', '<div class="card">Damit Wecker zuverlässig klingeln, braucht die App ein paar Erlaubnisse. Besonders wichtig auf POCO/Xiaomi.</div><button class="primary" data-a="alarmsetup">⏰ Wecker einrichten</button>']] : []),
    ['Konto (freiwillig)', `<div class="card">${account ? `✓ Angemeldet als ${esc(account.email)}` : 'Mit einem Konto sind deine Daten online gesichert, und du kannst deinen Plan mit anderen teilen. Du brauchst es nicht, um die App zu benutzen.'}</div><button ${account ? '' : 'class="primary"'} data-a="sharing">👥 ${account ? 'Konto ansehen' : 'Anmelden'}</button>`],
    ...(android ? [['Widget', '<div class="card">Die nächsten Tage direkt auf dem Startbildschirm.</div><button class="primary" data-a="pinwidget">🧩 Widget hinzufügen</button>']] : []),
    ['Fertig', '<div class="card">Das war\'s. Viel Freude mit dem Dienstkalender! 🎉</div>'],
  ];
  setupStep = Math.min(setupStep, steps.length - 1);
  const last = setupStep === steps.length - 1;
  const [title, body] = steps[setupStep];
  return [esc(title), `<div class="muted">Schritt ${setupStep + 1} von ${steps.length}</div><div class="dots-row">${steps.map((_, i) => `<i class="${i <= setupStep ? 'on' : ''}"></i>`).join('')}</div>${body}
    <div class="row" style="margin-top:1rem">${setupStep ? '<button data-a="setupprev">‹ Zurück</button>' : ''}<button class="primary grow" data-a="${last ? 'back' : 'setupnext'}">${last ? 'Fertig' : setupStep ? 'Weiter' : 'Los geht\'s'}</button></div>${last ? '' : '<div style="text-align:center;margin-top:.5rem"><button class="small" data-a="back">Später einrichten</button></div>'}`];
}

// ---------- Blatt (Unterseiten) ----------
let sheetStack = [];
const mounts = {}; // Elemente, die über Neuzeichnen hinweg bestehen bleiben (z. B. der Foto-Betrachter)
function openSheet(fn, push = true) {
  if (push) sheetStack.push(fn);
  const el = $('#sheet');
  el.hidden = false;
  const [title, html] = fn();
  el.innerHTML = `<div class="row nowrap"><button data-a="back">‹ Zurück</button><h2 class="grow" style="margin:0">${title}</h2></div>${html}`;
  el.querySelectorAll('[data-mount]').forEach((m) => mounts[m.dataset.mount]?.(m));
}
const redraw = () => { const y = $('#sheet').scrollTop; openSheet(sheetStack[sheetStack.length - 1], false); $('#sheet').scrollTop = y; };
function closeSheet() {
  exitFullViewer();
  document.documentElement.classList.remove('viewer-open');
  sheetStack.pop();
  if (sheetStack.length) return redraw();
  $('#sheet').hidden = true;
  render();
}

function daySheet(date) {
  return () => {
    const day = C.getDay(data, date);
    const items = C.itemsBetween(data, date, date);
    const entries = day.entries.map((e) => {
      const t = C.typeById(data, e.type);
      if (!t) return '';
      const night = t.start && C.minutes(t.end) <= C.minutes(t.start);
      const tasks = (e.tasks || []).map((x) => `<div class="row" data-task="${x.id}" data-e="${e.id}" style="margin-top:.4rem">
          <input type="time" data-c="task" data-f="time" value="${esc(x.time)}" style="width:7rem">
          <select data-c="task" data-f="label" class="grow">${data.taskLabels.map((l) => `<option ${l === x.label ? 'selected' : ''}>${esc(l)}</option>`).join('')}${data.taskLabels.includes(x.label) ? '' : `<option selected>${esc(x.label)}</option>`}</select>
          <input type="number" min="0" data-c="task" data-f="count" value="${esc(x.count ?? '')}" placeholder="Anz." style="width:4.5rem">
          <input data-c="task" data-f="note" value="${esc(x.note)}" placeholder="Notiz" class="grow">
          <select data-c="task" data-f="alarm" style="width:auto" aria-label="Wecker">${opts({ '': '🔕 kein Wecker', ton: '⏰ Ton', vib: '📳 nur Vibration' }, !x.alarm ? '' : x.vib ? 'vib' : 'ton')}</select>
          <button class="small danger" data-a="deltask">✕</button></div>`).join('');
      return `<div class="card"><div class="row nowrap">${badge(t)}<span class="grow">${typeName(t)}<div class="detail">${C.fmtHours(C.entryMinutes(data, e))}</div></span><button class="small danger" data-a="delentry" data-v="${e.id}">Entfernen</button></div>
        ${(t.alarms || []).map((a) => `<label class="check"><input type="checkbox" data-c="alarmday" data-e="${e.id}" data-v="${a.id}" ${a.on && !(e.alarmsOff || []).includes(a.id) && !C.isSkipped(data, `s|${e.id}|${a.id}`) ? 'checked' : ''} ${a.on ? '' : 'disabled'}>⏰ ${esc(alarmText(a))}${a.note ? ' – ' + esc(a.note) : ''}</label>`).join('')}
        ${night || e.tasks?.length ? `<div>${tasks}<button class="small" data-a="addtask" data-v="${e.id}">+ Durchgang / Aufgabe</button></div>` : `<button class="small" data-a="addtask" data-v="${e.id}">+ Aufgabe</button>`}
        <div class="row nowrap"><label class="field grow">Mehrzeit (Minuten)<input type="number" min="0" data-c="extra" data-e="${e.id}" data-f="overtime" value="${esc(e.overtime ?? '')}"></label><label class="field grow">Früher gegangen (Minuten)<input type="number" min="0" data-c="extra" data-e="${e.id}" data-f="early" value="${esc(e.early ?? '')}"></label></div></div>`;
    }).join('');
    const reminders = (day.reminders || []).map((r) => `<div class="row" data-rem="${r.id}" style="margin:.3rem 0"><input type="time" data-c="rem" data-f="time" value="${esc(r.time)}" style="width:7rem"><input class="grow" data-c="rem" data-f="note" value="${esc(r.note)}" placeholder="Notiz zum Wecker"><label class="check"><input type="checkbox" data-c="rem" data-f="on" ${r.on ? 'checked' : ''}>an</label><button class="small danger" data-a="delrem">✕</button></div>`).join('');
    return [esc(dfmt(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })), `<div data-date="${date}">${C.holiday(date) ? `<div class="warn" style="text-align:center;margin-bottom:.4rem">${esc(C.holiday(date))}</div>` : ''}
      <div class="row nowrap"><button data-a="daystep" data-v="-1">‹ Vortag</button><span class="grow"></span><button data-a="daystep" data-v="1">Folgetag ›</button></div>
      ${entries}
      <h2>Schicht dazu</h2>${shiftPalette('addentry')}
      <h2>Termine &amp; ToDos</h2><div class="card">${items.map((o) => itemLine(o)).join('') || '<span class="muted">Noch nichts.</span>'}<div style="margin-top:.5rem"><button class="small primary" data-a="new" data-v="${date}">+ Neu</button></div></div>
      <h2>Erinnerungen</h2><div class="card">${reminders}<button class="small" data-a="addrem">+ Erinnerung</button></div></div>`];
  };
}

const alarmText = (a) => {
  const when = a.anchor === 'fixed' ? `um ${a.time}` : `${a.offset ? `${Math.abs(a.offset)} Min. ${a.offset < 0 ? 'vor' : 'nach'} ` : 'bei '}${C.ANCHORS[a.anchor]}`;
  return when + (a.dayBefore ? ' (am Vortag)' : '');
};

function itemSheet(id, key, date, kind = 'todo') {
  const draft = id ? null : { id: C.uid(), kind, title: '', detail: '', date, time: '', repeat: 'none', private: true, work: false };
  return () => {
    const item = draft || data.items[id];
    const occ = id ? { item, key, date: item.overrides?.[key]?.date || (item.repeat === 'none' ? item.date : key) } : { date };
    const o = id ? item.overrides?.[key] : null;
    const title = o?.title ?? item.title;
    const detail = plain_lines(o?.detail ?? item.detail);
    const r = item.reminder || {}, note = item.kind === 'note';
    return [id ? 'Bearbeiten' : 'Neuer Eintrag', `<form id="itemform" data-id="${id || ''}" data-new="${esc(draft?.id || '')}" data-k="${key || ''}">
      <label class="field">Art<select name="kind" data-c="kind">${opts({ todo: 'ToDo (nur du)', note: 'Notiz ohne Datum (nur du)', event: 'Termin', birthday: 'Geburtstag', memorial: 'Todestag' }, item.kind)}</select></label>
      <label class="field">Titel<input name="title" value="${esc(title)}" required></label>
      <label class="field">Notiz<textarea name="detail" rows="${note ? 3 : 5}">${esc(detail)}</textarea></label>
      <div class="muted">Liste zum Abhaken</div><div id="checks">${(item.checks || []).map((x) => checkRow(item, key, x, true)).join('')}</div><button type="button" class="small" data-a="addcheck" data-id="${esc(item.id)}" data-k="${esc(key || '')}">+ Zeile</button>
      <fieldset id="dated" ${note ? 'hidden disabled' : ''}>
      <div class="row nowrap"><label class="field grow">Datum<input type="date" name="date" value="${occ.date || C.today()}" required></label><label class="field grow">Uhrzeit<input type="time" name="time" value="${esc(item.time)}"></label></div>
      <label class="field">Wiederholung<select name="repeat">${opts(C.REPEAT, item.repeat)}</select></label>
      <label class="field">Sichtbarkeit<select name="vis">${opts({ private: 'Privat – wird nie geteilt', family: 'Familie – Termin oder Geburtstag zeigen', work: 'Arbeit – kann geteilt werden', open: 'Geburtstag: darf geteilt werden' }, item.work ? 'work' : item.family ? 'family' : item.private === false ? 'open' : 'private')}</select></label>
      <label class="field">Erinnern um<input type="time" name="rtime" value="${esc(r.time)}"></label>
      <label class="check"><input type="checkbox" name="rbefore" ${r.dayBefore ? 'checked' : ''}>am Vortag</label>
      <label class="field">Art der Erinnerung<select name="rkind">${opts({ leise: 'leise Mitteilung', ton: 'Wecker mit Ton', vib: 'Wecker nur mit Vibration' }, !r.alarm ? 'leise' : r.vib ? 'vib' : 'ton')}</select></label>
      <label class="field">Text beim Klingeln<input name="rnote" value="${esc(r.note)}"></label></fieldset>
      <div class="row"><button class="primary" type="submit">Speichern</button>${id ? `<button type="button" class="danger" data-a="delitem" data-id="${id}" data-k="${key}">Löschen</button>${item.repeat !== 'none' ? `<button type="button" class="danger" data-a="skipitem" data-id="${id}" data-k="${key}">Nur diesen Termin löschen</button>` : ''}` : ''}</div></form>`];
  };
}
const plain_lines = (html) => String(html || '').split('<br>').map(plain).join('\n');

function submitItem(form) {
  const f = Object.fromEntries(new FormData(form));
  const id = form.dataset.id || form.dataset.new, key = form.dataset.k;
  if (f.kind === 'note') Object.assign(f, { date: '', time: '', repeat: 'none', vis: 'private', rtime: '' });
  const rows = [...form.querySelectorAll('.checkrow')].map((el) => ({ id: el.dataset.cid, text: el.querySelector('input:not([type=checkbox])').value.trim(), on: el.querySelector('[type=checkbox]').checked })).filter((x) => x.text);
  change(() => {
    const old = data.items[id];
    const item = old || { id, date: f.date, repeat: 'none' };
    const series = old && old.repeat !== 'none' && f.repeat === old.repeat;
    const oldTitle = old?.overrides?.[key]?.title ?? old?.title;
    const oldDetail = old?.overrides?.[key]?.detail ?? old?.detail;
    // unveränderter Text behält seine Fett-Formatierung
    const detail = old && f.detail.replace(/\r/g, '') === plain_lines(oldDetail) ? oldDetail : f.detail.split(/\r?\n/).map((l) => l.replace(/</g, '&lt;')).join('<br>');
    Object.assign(item, {
      kind: f.kind, time: f.time, repeat: f.repeat, private: f.vis === 'private', work: f.vis === 'work', family: f.vis === 'family',
      reminder: f.rtime ? { time: f.rtime, dayBefore: !!f.rbefore, alarm: f.rkind !== 'leise', vib: f.rkind === 'vib', note: f.rnote } : null,
      checks: rows.map(({ id: cid, text }) => ({ id: cid, text })),
      updated: Date.now(),
    });
    for (const x of rows) if (x.on !== C.ticked(item, key).has(x.id)) C.tick(item, key, x.id, x.on);
    if (series) {
      // Text gilt für die ganze Serie, ein geändertes Datum nur für diesen Termin
      if (f.title !== oldTitle || detail !== oldDetail) {
        item.title = f.title; item.detail = detail;
        for (const [k, o] of Object.entries(item.overrides || {})) if (k >= key) { delete o.title; delete o.detail; }
      }
      const current = item.overrides?.[key]?.date || key;
      if (f.date !== current) C.reschedule({ item, key }, f.date);
    } else {
      Object.assign(item, { title: f.title, detail, date: f.date });
      delete item.overrides; delete item.ruleAfter; delete item.dom; delete item.weekday; delete item.until;
    }
    data.items[id] = item;
  });
  closeSheet();
}

// ----- Schichtarten -----
function typesSheet() {
  const { group, other } = C.typeBlocks(data);
  const card = (t) => `<div class="card row nowrap" data-a="type" data-v="${t.id}" role="button">${badge(t)}<span class="grow">${esc(t.name)}<div class="detail">${esc(t.start && t.start !== t.end ? `${t.start}–${t.end}` : C.GROUPS[t.group])}${t.alarms.length ? ' · ' + t.alarms.length + ' Wecker' : ''}</div></span></div>`;
  return ['Schichtarten & Wecker', `<button class="primary" data-a="newtype">+ Neue Schichtart</button>${group.length && other.length ? '<h2>Wohngruppe</h2>' : ''}${group.map(card).join('')}${other.length ? `<h2>Weitere Schichten</h2>${other.map(card).join('')}` : ''}${missingStarter(data).length ? `<h2>Standard-Dienste</h2><div class="card"><button data-a="starter">✨ ${missingStarter(data).length} fehlende ergänzen</button><div class="muted" style="margin-top:.4rem">Kürzel, Zeiten und Farben sind schon eingestellt, Wecker nicht. Vorhandene Schichtarten bleiben unverändert.</div></div>` : ''}`];
}

function typeSheet(id) {
  return () => {
    const t = C.typeById(data, id);
    const alarms = t.alarms.map((a) => `<div class="card" data-alarm="${a.id}">
      <label class="check"><input type="checkbox" data-c="al" data-f="on" ${a.on ? 'checked' : ''}>Wecker an</label>
      <label class="field">Bezogen auf<select data-c="al" data-f="anchor">${opts(C.ANCHORS, a.anchor)}</select></label>
      ${a.anchor === 'fixed' ? `<label class="field">Uhrzeit<input type="time" data-c="al" data-f="time" value="${esc(a.time)}"></label>`
        : `<div class="row nowrap"><label class="field grow">Minuten<input type="number" min="0" data-c="al" data-f="minutes" value="${Math.abs(a.offset || 0)}"></label><label class="field grow">vorher / nachher<select data-c="al" data-f="dir">${opts({ '-1': 'vorher', 1: 'nachher' }, a.offset > 0 ? 1 : -1)}</select></label></div>`}
      <label class="check"><input type="checkbox" data-c="al" data-f="dayBefore" ${a.dayBefore ? 'checked' : ''}>am Vortag</label>
      <label class="field">Klingeln<select data-c="al" data-f="vib">${opts({ '': '⏰ Ton und Vibration', 1: '📳 nur Vibration' }, a.vib ? '1' : '')}</select></label>
      <label class="field">Notiz beim Klingeln<input data-c="al" data-f="note" value="${esc(a.note)}"></label>
      <button class="small danger" data-a="delalarm" data-v="${a.id}">Wecker löschen</button></div>`).join('');
    const time = (f, l) => `<label class="field grow">${l}<input type="time" data-c="ty" data-f="${f}" value="${esc(t[f])}"></label>`;
    return [esc(t.name), `<div data-type="${t.id}">
      <label class="field">Name<input data-c="ty" data-f="name" value="${esc(t.name)}"></label>
      <div class="row nowrap"><label class="field grow">Kürzel<input data-c="ty" data-f="short" value="${esc(t.short)}"></label><label class="field">Farbe<input type="color" data-c="ty" data-f="color" value="${color(t.color)}" style="width:4rem"></label><label class="field">Schrift<input type="color" data-c="ty" data-f="textColor" value="${color(t.textColor, '#000000')}" style="width:4rem"></label></div>
    ${C.isVacation(t) ? '<div class="muted">Urlaub wird immer mit 🌴 und Streifen angezeigt, unabhängig von der Farbe.</div>' : ''}
      <label class="check"><input type="checkbox" data-c="ty" data-f="wg" ${t.wg === false ? '' : 'checked'}>Für die Wohngruppe relevant</label><div class="muted">Relevante Schichten stehen beim Auswählen oben, die anderen in einem eigenen Block darunter.</div>
      <label class="field">Gruppe (bestimmt, wer es sehen darf)<select data-c="ty" data-f="group">${opts(C.GROUPS, t.group)}</select></label>
      <div class="row nowrap">${time('start', 'Beginn')}${time('end', 'Ende')}</div>
      <div class="row nowrap">${time('start2', '2. Teil von')}${time('end2', '2. Teil bis')}</div>
      <label class="field">Pausen (für Pausenwecker), z. B. 12:00-12:30, 18:00-18:15<input data-c="ty" data-f="breaks" value="${esc((t.breaks || []).map((b) => `${b.from}-${b.to}`).join(', '))}"></label>
      <div class="row nowrap"><label class="field grow">Unbezahlte Pause (Min.)<input type="number" min="0" data-c="ty" data-f="breakMin" value="${t.breakMin || 0}"></label><label class="field grow">Zählt als Stunden<input type="number" step="0.01" min="0" data-c="ty" data-f="hours" value="${(t.hours || 0) / 60}"></label></div>
      <label class="field">Automatisch dazu eintragen<select data-c="ty" data-f="extras">${opts(Object.fromEntries([['', '– nichts –'], ...Object.values(C.typeBlocks(data)).flat().filter((x) => x.id !== t.id).map((x) => [x.id, x.name])]), t.extras?.[0] || '')}</select></label>
      <label class="field">Vorlage Aufgaben (je Zeile: Uhrzeit Aufgabe)<textarea rows="4" data-c="ty" data-f="template">${esc((t.taskTemplate || []).map((x) => `${x.time} ${x.label}`).join('\n'))}</textarea></label>
      <h2>Wecker</h2>${alarms}<button data-a="addalarm">+ Wecker</button>
      <h2></h2><button class="danger" data-a="deltype">Schichtart löschen</button></div>`];
  };
}

function editType(el) {
  const t = C.typeById(data, el.closest('[data-type]').dataset.type);
  const f = el.dataset.f;
  change(() => {
    if (f === 'breaks') t.breaks = [...el.value.matchAll(/(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/g)].map((m) => ({ from: m[1].padStart(5, '0'), to: m[2].padStart(5, '0') }));
    else if (f === 'breakMin') t.breakMin = Number(el.value) || 0;
    else if (f === 'hours') t.hours = Math.round((Number(el.value) || 0) * 60);
    else if (f === 'extras') t.extras = el.value ? [el.value] : [];
    else if (f === 'template') t.taskTemplate = el.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const m = l.match(/^(\d{1,2}:\d{2})?\s*(.*)$/); return { time: (m[1] || '').padStart(m[1] ? 5 : 0, '0'), label: m[2] }; });
    else if (f === 'wg') t.wg = el.checked;
    else t[f] = el.value;
    if (['start', 'end', 'start2', 'end2', 'breakMin'].includes(f)) t.hours = C.spanMinutes(t);
  });
  redraw();
}

function labelsSheet() {
  return ['Nachtdienst-Aufgaben', `<label class="field">Eine Bezeichnung je Zeile (ändern oder ergänzen)<textarea rows="10" data-c="labels">${esc(data.taskLabels.join('\n'))}</textarea></label>`];
}

// ----- Server und Updates -----
const DEFAULT_SERVER = 'https://dienstkalender.jesuheim.workers.dev';
const REPO = 'Zockerzimmer/dienstkalender'; // "besitzer/name" auf GitHub; leer = keine Update-Prüfung
let update = null, updateChecked = null, updateName = ''; // updateName: ' (1.0.1)' oder leer
async function checkUpdate() {
  const current = P.appVersion();
  if (!current || !REPO) return;
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`);
  if (!res.ok) throw new Error('Update-Prüfung: ' + res.status);
  const latest = await res.json();
  updateChecked = true;
  if (Number(latest.tag_name?.replace(/^v/, '')) > current) { update = latest.html_url; const name = String(latest.name || '').match(/\d+\.\d+\.\d+/); updateName = name ? ` (${name[0]})` : ''; if (tab === 'heute' && !sheetStack.length) render(); }
}

// Stand der Installation: '' | laden | erlaubnis | installieren | fehler
let installing = '', installPart = 0;
const updateButton = () => {
  const busy = installing === 'laden', text = { erlaubnis: 'Android braucht einmal deine Erlaubnis: Schalte „Dieser Quelle vertrauen“ ein, geh zurück und tippe nochmal auf „Aktualisieren“.', installieren: 'Bestätige jetzt die Installation. Danach die App neu öffnen. Deine Daten bleiben erhalten.', fehler: 'Das hat nicht geklappt. Prüfe die Internetverbindung und versuche es nochmal, oder lade die Datei im Browser.' }[installing] || '';
  return `${text ? `<div class="${installing === 'fehler' ? 'warn' : 'muted'}" style="margin-top:.4rem">${text}</div>` : ''}<div class="row" style="margin-top:.6rem"><button class="primary" data-a="getupdate" ${busy ? 'disabled' : ''}>${busy ? `Wird geladen … ${installPart} %` : 'Aktualisieren'}</button>${installing === 'fehler' ? '<button data-a="updateweb">Im Browser laden</button>' : ''}</div>`;
};
function showInstall(state, value) {
  installing = state; installPart = value || 0;
  if (sheetStack[sheetStack.length - 1] === settingsSheet) redraw();
  else if (tab === 'heute' && !sheetStack.length) render();
}

async function searchUpdate() {
  try { await checkUpdate(); } catch { updateChecked ||= false; }
  if (sheetStack[sheetStack.length - 1] === settingsSheet && !document.activeElement?.matches('#sheet input, #sheet select')) redraw();
}

// ----- Teilen -----
let serverConfig = null, googleWait = null;
async function loadConfig() {
  if (serverConfig) return;
  serverConfig = {};
  try { serverConfig = await S.api(data.settings.server || (location.hostname === 'localhost' ? location.origin : DEFAULT_SERVER), '/config'); } catch { serverConfig = {}; }
  if (sheetStack.length) redraw();
}

// Mit Google anmelden: Browser öffnen, dann auf das Ergebnis warten
async function googleLogin() {
  const server = data.settings.server || (location.hostname === 'localhost' ? location.origin : DEFAULT_SERVER);
  const invite = ($('[name=invite]')?.value || '').trim();
  if (!googleWait) {
    const g = await S.googleStart(server, serverConfig.google);
    googleWait = { ...g, server, tries: 0 };
    P.openUrl(g.url);
  }
  const wait = googleWait;
  redraw();
  while (googleWait === wait && wait.tries++ < 150) {
    let got;
    try { got = await S.googleRedeem(server, wait.verifier, invite || wait.invite); } catch (e) {
      if (e.needInvite) { wait.invite = ''; wait.needInvite = true; redraw(); return; }
      googleWait = null; redraw(); throw e;
    }
    if (got) {
      googleWait = null;
      account = { ...got, isNew: undefined };
      data.settings.server = server;
      saveAccount();
      await sync();
      redraw();
      toast(got.isNew ? 'Konto angelegt.' : 'Angemeldet.');
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (googleWait === wait) { googleWait = null; redraw(); toast('Die Anmeldung hat zu lange gedauert. Bitte nochmal versuchen.'); }
}

function sharingSheet() {
  if (!account) {
    loadConfig();
    const google = serverConfig?.google
      ? (googleWait
        ? `<div class="card">${googleWait.needInvite ? 'Für ein neues Konto brauchst du das <b>Einladungswort</b>. Trag es unten ein und tippe dann nochmal auf „Mit Google anmelden“.' : 'Melde dich im Browser bei Google an. Danach kommst du hierher zurück. Das geht von selbst weiter.'}<div class="row" style="margin-top:.6rem">${googleWait.needInvite ? '<button class="primary" data-a="google">Mit Google anmelden</button>' : ''}<button data-a="googlecancel">Abbrechen</button></div></div>`
        : `<button class="primary" data-a="google" style="width:100%">Mit Google anmelden</button><div class="muted" style="margin:.4rem 0 1rem">Kein Passwort nötig. Dein Google-Konto ist dann dein Schlüssel. Die Daten sind auf dem Server gesichert, aber nicht gegen den Betreiber des Servers verschlüsselt.</div><h2>Oder mit E-Mail und Passwort</h2>`)
      : '';
    return ['Konto', google + `<form id="loginform"><div class="card muted">Einmal anlegen. Deine Daten werden auf deinem Handy verschlüsselt, der Server kann sie nicht lesen. Beim Anlegen bekommst du einen <b>Wiederherstellungscode</b>. Ohne Passwort und ohne diesen Code sind die Online-Daten verloren.</div>
      <label class="field">Adresse des Servers<input name="server" type="url" required placeholder="https://…" value="${esc(data.settings.server || (location.hostname === 'localhost' ? location.origin : DEFAULT_SERVER))}"></label>
      <label class="field">E-Mail<input name="email" type="email" required autocomplete="username"></label>
      <label class="field">Passwort (mindestens 10 Zeichen)<input name="password" type="password" minlength="10" required autocomplete="current-password"></label>
      <label class="field">Einladungswort (nur beim Anlegen eines Kontos)<input name="invite" autocomplete="off" autocapitalize="off"></label>
      <div class="row"><button class="primary" type="submit" value="login">Anmelden</button><button type="submit" value="register">Konto anlegen</button></div></form><button class="small" data-a="forgot">Passwort vergessen?</button>`];
  }
  return ['Konto & Teilen', `<div class="card">${esc(account.email)}<div class="muted">${account.synced ? 'Zuletzt gesichert: ' + esc(new Date(account.synced).toLocaleString('de-AT')) : 'Noch nicht gesichert'}</div><div class="row" style="margin-top:.5rem"><button class="small" data-a="syncnow">Jetzt sichern</button><button class="small" data-a="logout">Abmelden</button>${account.google ? '' : `<button class="small" data-a="newrecovery">Wiederherstellungscode ${account.recovery ? 'neu' : 'erstellen'}</button>`}</div>${account.google ? '<div class="muted">Angemeldet mit Google. Ein Passwort oder Code ist nicht nötig.</div>' : account.recovery ? '' : '<div class="warn">Noch kein Wiederherstellungscode.</div>'}</div>
    <h2>Meine Codes</h2>${data.shares.map((s) => `<div class="card"><b>${esc(s.name)}</b><div class="detail">${esc(s.groups.map((g) => C.GROUPS[g]).join(', '))}</div><div class="row" style="margin-top:.5rem"><button class="small primary" data-a="sendshare" data-v="${s.id}">Link senden</button><button class="small" data-a="editshare" data-v="${s.id}">Ändern</button><button class="small danger" data-a="delshare" data-v="${s.id}">Sperren</button></div></div>`).join('')}
    <button class="primary" data-a="editshare" data-v="">+ Neuer Code</button>${data.shares.length > 1 ? '<button data-a="links" style="margin-top:.5rem">Link mit mehreren Codes</button>' : ''}`];
}

const codeSheet = (code) => () => ['Wiederherstellungscode', `<div class="card">Schreib diesen Code auf und heb ihn gut auf. Vergisst du das Passwort, kommst du nur damit wieder an deine Daten. Er wird <b>nur jetzt</b> angezeigt.</div>
  <div class="card" style="font:700 1.25rem monospace;text-align:center;user-select:all">${esc(code)}</div><button class="primary" data-a="back">Ich habe ihn aufgeschrieben</button>`];

async function makeRecovery() {
  const code = await S.setupRecovery(account);
  account.recovery = true;
  saveAccount();
  openSheet(codeSheet(code));
}

const forgotSheet = () => ['Passwort vergessen', `<form id="forgotform">
  <label class="field">Adresse des Servers<input name="server" type="url" required value="${esc(data.settings.server || (location.hostname === 'localhost' ? location.origin : DEFAULT_SERVER))}"></label>
  <label class="field">E-Mail<input name="email" type="email" required autocomplete="username"></label>
  <label class="field">Wiederherstellungscode<input name="code" required autocomplete="off" autocapitalize="characters"></label>
  <label class="field">Neues Passwort (mindestens 10 Zeichen)<input name="password" type="password" minlength="10" required autocomplete="new-password"></label>
  <button class="primary" type="submit">Passwort setzen</button></form>`];

const linksSheet = () => ['Link mit mehreren Codes', `<form id="linksform"><div class="card">Wähle die Codes, die im Link stehen sollen. Wer ihn öffnet, sieht alle diese Pläne.</div>
  ${data.shares.map((x) => `<label class="check"><input type="checkbox" name="code" value="${x.id}" checked>${esc(x.name)}</label>`).join('')}
  <button class="primary" type="submit" style="margin-top:.6rem">Link senden</button></form>`];

function shareSheet(id) {
  const draft = id ? null : { ...S.newShareSecret(), name: '', ownerName: '', groups: [...C.DEFAULT_SHARE_GROUPS], times: true, tasks: false, workEvents: false, birthdays: false, family: false };
  return () => {
    const s = draft || data.shares.find((x) => x.id === id);
    const check = (name, label, on, value = '') => `<label class="check"><input type="checkbox" name="${name}" value="${value}" ${on ? 'checked' : ''}>${label}</label>`;
    window.shareDraft = s;
    return [id ? 'Code ändern' : 'Neuer Code', `<form id="shareform">
      <label class="field">Für wen? (nur für dich)<input name="name" value="${esc(s.name)}" required placeholder="z. B. Familie"></label>
      <label class="field">Dein Name, den die anderen sehen<input name="ownerName" value="${esc(s.ownerName || data.shares[0]?.ownerName || '')}"></label>
      <h2>Sichtbar ist</h2><div class="card">${Object.entries(C.GROUPS).map(([k, l]) => check('group', l, s.groups.includes(k), k)).join('')}</div>
      <div class="card">${check('times', 'Uhrzeiten der Dienste', s.times)}${check('tasks', 'Nachtdienst-Aufgaben', s.tasks)}${check('workEvents', 'Termine mit „Arbeit“', s.workEvents)}${check('birthdays', 'freigegebene Geburtstage', s.birthdays)}${check('family', 'Einträge mit „Familie“', s.family)}</div>
      <div class="muted">Private Termine, ToDos, Notizen und Erinnerungen werden nie geteilt.</div>
      <button class="primary" type="submit">Speichern</button></form>`];
  };
}

async function submitShare(form) {
  const f = new FormData(form);
  const s = { ...window.shareDraft, name: f.get('name'), ownerName: f.get('ownerName'), groups: f.getAll('group'), times: f.has('times'), tasks: f.has('tasks'), workEvents: f.has('workEvents'), birthdays: f.has('birthdays'), family: f.has('family') };
  change(() => { data.shares = [...data.shares.filter((x) => x.id !== s.id), s]; });
  closeSheet();
  await publishShare(s);
  toast('Code gespeichert und aktualisiert.');
}

function receivedSheet() {
  return ['Pläne von anderen', `${data.received.map((r, i) => `<div class="card"><b>${esc(r.cache?.owner || r.name || 'Plan')}</b><div class="muted">${r.fetched ? 'Stand: ' + esc(new Date(r.cache.updated).toLocaleString('de-AT')) : ''}</div><div class="row" style="margin-top:.5rem"><button class="small primary" data-a="openreceived" data-v="${i}">Ansehen</button><button class="small danger" data-a="delreceived" data-v="${i}">Entfernen</button></div></div>`).join('')}
    <form id="codeform"><label class="field">Code oder Link, den du bekommen hast<textarea name="code" rows="3" required></textarea></label><button class="primary" type="submit">Hinzufügen</button></form>`];
}

function viewerSheet() {
  return [esc(viewing.plan.owner || 'Plan'), planHtml(viewing.plan, viewing.month, viewing.offline)];
}

function planHtml(plan, m, offline) {
  const dates = gridDates(m);
  const types = Object.fromEntries(plan.types.map((t) => [t.id, t]));
  const rows = dates.filter((d) => d.slice(0, 7) === m && (plan.days[d] || plan.items.some((i) => i.date === d)));
  return `<div class="row nowrap"><button data-a="vmonth" data-v="-1">‹</button><h2 class="grow" style="text-align:center">${esc(monthName(m))}</h2><button data-a="vmonth" data-v="1">›</button></div>
    <div class="muted">Stand: ${esc(new Date(plan.updated).toLocaleString('de-AT'))}${offline ? ' (ohne Verbindung)' : ''}</div>
    <div class="month">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => `<div class="wd">${d}</div>`).join('')}${dates.map((d) => `<div class="cell ${(plan.days[d]?.entries || []).some((e) => C.isVacation(types[e.type])) ? 'vacday' : ''} ${d.slice(0, 7) !== m ? 'out' : ''} ${d === C.today() ? 'today' : ''}"><div class="num">${Number(d.slice(8))}</div>${(plan.days[d]?.entries || []).map((e) => { const t = types[e.type]; return t ? shiftBox(t) : ''; }).join('')}</div>`).join('')}</div>
    <div class="card">${rows.map((d) => `<div class="item"><b style="width:4.5rem">${esc(dfmt(d))}</b><div class="body">${(plan.days[d]?.entries || []).map((e) => { const t = types[e.type]; return t ? `<div>${badge(t)} ${typeName(t)} <span class="detail">${esc(t.start && t.start !== t.end ? `${t.start}–${t.end}` : '')}</span>${(e.tasks || []).map((x) => `<div class="detail">${esc(x.time)} ${esc(x.label)} ${x.count ? esc(x.count) + '×' : ''}</div>`).join('')}</div>` : ''; }).join('')}${plan.items.filter((i) => i.date === d).map((i) => `<div>${i.kind === 'birthday' ? '🎂' : '📌'} ${esc(i.time)} ${esc(i.title)}</div>`).join('')}</div></div>`).join('') || '<span class="muted">Keine Einträge.</span>'}</div>`;
}

// ----- Import, Sicherung, Wecker -----
let imported = null;
function importSheet() {
  if (!imported) {
    return ['Aus Shifter übernehmen', `<div class="card">1. In Shifter eine Sicherung erstellen.<br>2. Hier die Datei <b>.Shifter</b> wählen.<br><span class="muted">Die Datei bleibt auf deinem Handy.</span></div><button class="primary" data-a="pickbackup">Datei wählen</button>`];
  }
  const { report: r } = imported;
  return ['Prüfen und übernehmen', `<div class="card"><b>${r.types}</b> Schichtarten<br><b>${r.days}</b> Tage mit Schichten<br><b>${r.series.filter((s) => s.active).length}</b> wiederkehrende ToDos (${r.series.length - r.series.filter((s) => s.active).length} beendete)<br><b>${r.persons}</b> Geburts- und Todestage<br><b>${r.oneTime}</b> einmalige Termine</div>
    ${r.unsure.length ? `<h2 class="warn">Bitte prüfen: Rhythmus unklar</h2><div class="card">${r.unsure.map((u) => `<div class="item"><div class="body">${esc(u.title)}<div class="detail">${C.REPEAT[u.repeat]} · zuletzt ${u.dates.map((d) => esc(dfmt(d, { day: 'numeric', month: 'numeric', year: '2-digit' }))).join(', ')}</div></div></div>`).join('')}</div>` : ''}
    <h2>Wiederkehrende ToDos</h2><div class="card">${r.series.filter((s) => s.active).map((s) => `<div class="item"><div class="body">${esc(s.title)}<div class="detail">${C.REPEAT[s.repeat]}</div></div></div>`).join('')}</div>
    <div class="card warn">„Übernehmen“ ersetzt alle Schichten und Einträge in dieser App. Deine Codes bleiben.</div>
    <button class="primary" data-a="applyimport">Übernehmen</button>`];
}

function backupSheet() {
  return ['Sicherung als Datei', `<div class="card warn">Die Datei enthält alle deine Daten unverschlüsselt. Nicht in Gruppen weiterschicken.</div><div class="row"><button class="primary" data-a="exportfile">Speichern</button><button data-a="restorefile">Wiederherstellen</button></div>`];
}

function alarmSheet() {
  const s = P.alarmStatus();
  if (!s) return ['Wecker', '<div class="card">Wecker gibt es nur in der Android-App.</div>'];
  const row = (ok, label, which) => `<div class="card row nowrap"><span>${ok === null ? '❔' : ok ? '✅' : '❌'}</span><span class="grow">${label}</span><button class="small" data-a="setting" data-v="${which}">Öffnen</button></div>`;
  return ['Wecker einrichten', row(s.notifications, 'Mitteilungen erlaubt', 'notifications') + row(s.exact, 'Exakte Wecker erlaubt', 'exact') + row(s.fullScreen, 'Anzeige über dem Sperrbildschirm', 'fullscreen') + row(s.battery, 'Akku: keine Einschränkungen', 'battery') + row(null, 'Xiaomi/POCO: „Autostart“ einschalten und unter „Weitere Berechtigungen“ die Anzeige am Sperrbildschirm und Pop-ups erlauben', 'app')
    + '<div class="row"><button class="primary" data-a="testalarm">Testwecker in 1 Minute</button><button data-a="testalarm" data-v="vib">Test nur mit Vibration</button></div><div class="muted">Danach das Handy sperren und warten. Bis das zuverlässig klappt, die Wecker in Shifter eingeschaltet lassen.</div>'];
}

function csv() {
  const [from, to] = periodRange();
  const q = (v) => `"${String(v).replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
  const rows = [['Datum', 'Kürzel', 'Art', 'Stunden']];
  for (const d of Object.keys(data.days).sort()) {
    if (d < from || d > to) continue;
    for (const e of data.days[d].entries) { const t = C.typeById(data, e.type); if (t) rows.push([d, t.short, t.name, (C.entryMinutes(data, e) / 60).toFixed(2).replace('.', ',')]); }
  }
  P.saveFile(`dienste_${from}_${to}.csv`, '﻿' + rows.map((r) => r.map(q).join(';')).join('\r\n'), 'text/csv');
}

// ---------- Ereignisse ----------
const occFrom = (el) => { const item = data.items[el.dataset.id]; const key = el.dataset.k; return { item, key }; };
const sheetDate = () => $('#sheet [data-date]').dataset.date;
const shiftMonth = (m, n) => C.iso(new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1, 12)).slice(0, 7);

function moveAll(date) {
  const list = C.overdueTodos(data);
  change(() => list.forEach((o) => C.reschedule(o, date)));
  render();
  toast(`${list.length} ToDos verschoben. „Zurück“ im Kalender macht es rückgängig.`);
}

const actions = {
  tab: (el) => { tab = el.dataset.v; render(); window.scrollTo(0, 0); },
  back: closeSheet,
  day: (el) => openSheet(daySheet(el.dataset.v)),
  cell: (el) => {
    const d = el.dataset.v;
    if (!paint) return openSheet(daySheet(d));
    change(() => {
      const found = C.getDay(data, d).entries.find((e) => e.type === paint);
      if (found) C.removeEntry(data, d, found.id); else C.addEntry(data, d, paint);
    });
    render();
  },
  month: (el) => { month = shiftMonth(month, Number(el.dataset.v)); render(); },
  thismonth: () => { month = C.today().slice(0, 7); render(); },
  filter: (el) => { filter[el.dataset.v] = !filter[el.dataset.v]; render(); },
  view: () => { data.settings.view = data.settings.view === 'voll' ? 'kompakt' : 'voll'; persist(); render(); },
  paint: () => { paint = paint === null ? '' : null; render(); },
  pick: (el) => { paint = el.dataset.v; render(); },
  undo,
  overdue: () => { tab = 'todos'; todoView = 'faellig'; search = ''; render(); },
  todoview: (el) => { todoView = el.dataset.v; render(); },
  moveall: (el) => moveAll({ today: C.today(), tomorrow: C.addDays(C.today(), 1), free: C.nextFreeDay(data) }[el.dataset.v]),
  item: (el) => openSheet(itemSheet(el.dataset.id, el.dataset.k)),
  new: (el) => openSheet(itemSheet(null, null, el.dataset.v, el.dataset.kind)),
  delitem: (el) => { if (!confirm('Ganzen Eintrag (alle Wiederholungen) löschen?')) return; change(() => (data.items[el.dataset.id] = { id: el.dataset.id, deleted: true, updated: Date.now() })); closeSheet(); },
  skipitem: (el) => { change(() => { const { item, key } = occFrom(el); item.overrides ||= {}; item.overrides[key] = { ...item.overrides[key], skip: true }; item.updated = Date.now(); }); closeSheet(); },
  daystep: (el) => { sheetStack[sheetStack.length - 1] = daySheet(C.addDays(sheetDate(), Number(el.dataset.v))); redraw(); },
  addentry: (el) => { change(() => C.addEntry(data, sheetDate(), el.dataset.v)); redraw(); },
  delentry: (el) => { change(() => C.removeEntry(data, sheetDate(), el.dataset.v)); redraw(); },
  addtask: (el) => { change(() => { const day = C.getDay(data, sheetDate()); const e = day.entries.find((x) => x.id === el.dataset.v); (e.tasks ||= []).push({ id: C.uid(), time: '', label: data.taskLabels[0] || 'Aufgabe', count: '', note: '' }); day.updated = Date.now(); }); redraw(); },
  deltask: (el) => { const row = el.closest('[data-task]'); change(() => { const day = C.getDay(data, sheetDate()); const e = day.entries.find((x) => x.id === row.dataset.e); e.tasks = e.tasks.filter((x) => x.id !== row.dataset.task); day.updated = Date.now(); }); redraw(); },
  addrem: () => { change(() => { const day = C.getDay(data, sheetDate(), true); day.reminders ||= []; day.reminders.push({ id: C.uid(), time: '09:00', note: '', on: true }); day.updated = Date.now(); }); redraw(); },
  delrem: (el) => { const id = el.closest('[data-rem]').dataset.rem; change(() => { const day = C.getDay(data, sheetDate()); day.reminders = day.reminders.filter((r) => r.id !== id); day.updated = Date.now(); }); redraw(); },
  statstep: (el) => {
    const v = Number(el.dataset.v);
    if (period.mode === 'woche') { weekStart = C.addDays(weekStart, 7 * v); month = weekStart.slice(0, 7); } else month = shiftMonth(month, v * (period.mode === 'jahr' ? 12 : 1));
    if (period.mode === 'zeitraum') period.mode = 'monat';
    render();
  },
  period: (el) => { period.mode = el.dataset.v; if (period.mode === 'woche') weekStart = monday(month === C.today().slice(0, 7) ? C.today() : month + '-01'); if (period.mode === 'zeitraum' && !period.from) [period.from, period.to] = [month + '-01', C.today()]; render(); },
  csv,
  types: () => openSheet(typesSheet),
  type: (el) => openSheet(typeSheet(el.dataset.v)),
  newtype: () => { const id = C.uid(); change(() => data.types.push({ id, name: 'Neue Schicht', short: 'Neu', group: 'dienst', start: '08:00', end: '16:00', start2: '', end2: '', breakMin: 0, breaks: [], hours: 480, color: '#8ecae6', textColor: '#000000', alarms: [], extras: [], taskTemplate: [] })); openSheet(typeSheet(id)); },
  deltype: (el) => {
    const id = el.closest('[data-type]').dataset.type;
    const used = Object.values(data.days).filter((d) => d.entries.some((e) => e.type === id)).length;
    if (!confirm(used ? `Diese Schichtart steht an ${used} Tagen. Samt diesen Einträgen löschen?` : 'Schichtart löschen?')) return;
    change(() => { data.types = data.types.filter((t) => t.id !== id); for (const d of Object.values(data.days)) if (d.entries.some((e) => e.type === id)) { d.entries = d.entries.filter((e) => e.type !== id); d.updated = Date.now(); } });
    closeSheet();
  },
  addalarm: (el) => { const t = C.typeById(data, el.closest('[data-type]').dataset.type); change(() => t.alarms.push({ id: C.uid(), anchor: 'start', offset: -60, time: '', dayBefore: false, note: '', on: true })); redraw(); },
  delalarm: (el) => { const t = C.typeById(data, el.closest('[data-type]').dataset.type); change(() => (t.alarms = t.alarms.filter((a) => a.id !== el.dataset.v))); redraw(); },
  labels: () => openSheet(labelsSheet),
  sharing: () => openSheet(sharingSheet),
  editshare: (el) => openSheet(shareSheet(el.dataset.v)),
  links: () => openSheet(linksSheet),
  google: () => googleLogin(),
  googlecancel: () => { googleWait = null; redraw(); },
  whatsapp: () => openSheet(waSheet),
  wamonth: (el) => { waMonth = el.dataset.v; redraw(); },
  wasend: async (el) => {
    const r = W.load().recipients.find((x) => x.id === el.dataset.v);
    const ok = await P.shareImage(waPicture(), r?.phone || '', `Dienstplan ${monthName(waMonth)}`);
    if (!ok) return toast('WhatsApp konnte nicht geöffnet werden.');
    if (r) W.markSent(data, r.id, waMonth);
    if (r && !r.phone) toast(`Wähle in WhatsApp: ${r.name}`);
    redraw();
  },
  waremove: (el) => { const wa = W.load(); wa.recipients = wa.recipients.filter((x) => x.id !== el.dataset.v); W.save(wa); plan(); redraw(); },
  sendshare: async (el) => {
    const s = data.shares.find((x) => x.id === el.dataset.v);
    await publishShare(s);
    await P.shareText(`Mein Dienstplan, einfach antippen:\n${linkFor([S.codeOf(account.server, s)], account.server)}`);
    if (!P.isAndroid && !navigator.share) toast('Link kopiert.');
  },
  delshare: async (el) => {
    if (!confirm('Diesen Code sperren? Wer ihn hat, sieht dann nichts Neues mehr.')) return;
    await S.api(account.server, '/share/' + el.dataset.v, { method: 'DELETE', token: account.token });
    change(() => (data.shares = data.shares.filter((s) => s.id !== el.dataset.v)));
    redraw();
  },
  syncnow: async () => { await sync(); redraw(); toast('Gesichert.'); },
  logout: () => { account = null; localStorage.removeItem('dk-account'); redraw(); },
  received: () => openSheet(receivedSheet),
  forgot: () => openSheet(forgotSheet),
  pinwidget: () => {
    updateWidget();
    const how = 'Sonst: Startbildschirm lange drücken → Widgets → Dienstkalender.';
    toast(P.pinWidget() ? `Bestätige die Nachfrage. ${how}` : how);
  },
  newrecovery: async () => {
    // beim Server nachfragen: der Code kann auf einem anderen Gerät erzeugt worden sein
    const { recovery } = await S.api(account.server, '/data', { token: account.token });
    if (recovery && !confirm('Es gibt schon einen Code. Neuen erzeugen? Der bisherige gilt dann nicht mehr.')) return;
    await makeRecovery();
  },
  openreceived: async (el) => {
    const r = data.received[Number(el.dataset.v)];
    let offline = false;
    try { await fetchReceived(r); } catch (e) { if (!r.cache || e.status === 404) throw e; offline = true; }
    viewing = { plan: r.cache, month: C.today().slice(0, 7), offline };
    openSheet(viewerSheet);
  },
  delreceived: (el) => { change(() => data.received.splice(Number(el.dataset.v), 1)); redraw(); },
  vmonth: (el) => { viewing.month = shiftMonth(viewing.month, Number(el.dataset.v)); linkMode ? renderLinkPage() : redraw(); },
  linkplan: (el) => { viewing = { plan: linkPlans[Number(el.dataset.v)], month: C.today().slice(0, 7), offline: false }; renderLinkPage(); },
  import: () => { imported = null; openSheet(importSheet); },
  starter: () => { const add = missingStarter(data); change(() => data.types.push(...add)); render(); if (sheetStack.length) redraw(); toast(`${add.length} Schichtarten hinzugefügt.`); },
  settings: () => { openSheet(settingsSheet); searchUpdate(); },
  alarmson: () => { change(() => delete data.settings.alarmsOff); render(); toast('Die Wecker sind wieder an.'); },
  widget: () => openSheet(widgetSheet),
  setup: () => { setupStep = 0; openSheet(setupSheet); },
  setupnext: () => { setupStep++; redraw(); $('#sheet').scrollTop = 0; },
  setupprev: () => { setupStep--; redraw(); },
  pickbackup: async () => {
    const raw = await P.pickBackup(RAW_QUERIES);
    toast('Wird gelesen …');
    imported = convert(raw);
    redraw();
  },
  applyimport: () => {
    change(() => { data = { ...imported.data, shares: data.shares, received: data.received, settings: { ...data.settings, ...imported.data.settings } }; });
    imported = null;
    sheetStack = [];
    $('#sheet').hidden = true;
    tab = 'kalender';
    render();
    toast('Übernommen.');
  },
  backup: () => openSheet(backupSheet),
  exportfile: () => P.saveFile(`dienstkalender_${C.today()}.json`, JSON.stringify(data)),
  restorefile: async () => {
    const file = await P.pickFile('.json,application/json');
    if (!file) return;
    const restored = JSON.parse(await file.text());
    if (restored.version !== 1 || !Array.isArray(restored.types) || !restored.days || !restored.items) throw new Error('Das ist keine Sicherung dieser App.');
    if (!confirm('Aktuelle Daten durch die Sicherung ersetzen?')) return;
    change(() => (data = { ...C.emptyData(), ...restored }));
    closeSheet();
  },
  alarmsetup: () => openSheet(alarmSheet),
  setting: (el) => P.openSetting(el.dataset.v),
  picktone: () => P.pickTone((ok) => { if (!ok) toast('Dieser Ton lässt sich nicht verwenden. Bitte einen anderen wählen.'); else toast('Weckton geändert.'); if (sheetStack.length) redraw(); }),
  skipalarm: (el) => {
    const alarm = C.upcomingAlarms(data).find((a) => a.key === el.dataset.v);
    if (alarm) change(() => C.skipAlarm(data, alarm));
    render();
  },
  unskip: (el) => { change(() => C.unskip(data, el.dataset.v)); render(); },
  calsearch: () => { openSheet(searchSheet); $('#calsearch').focus(); },
  addcheck: (el) => {
    $('#checks').insertAdjacentHTML('beforeend', checkRow({ id: el.dataset.id }, el.dataset.k, { id: C.uid(), text: '' }, true));
    $('#checks .checkrow:last-child input:not([type=checkbox])').focus();
  },
  delcheck: (el) => el.closest('.checkrow').remove(),
  testalarm: (el) => { P.testAlarm(el.dataset.v === 'vib', snooze()); toast('Testwecker in 1 Minute.'); },
  getupdate: () => { if (installing === 'laden') return; if (P.installUpdate(showInstall)) showInstall('laden', 0); else P.openUrl(update); },
  updateweb: () => P.openUrl(update),
  hidebattery: () => { localStorage.setItem('dk-battery', '1'); render(); },
  undoscan: () => { applied = null; undo(); toast('Rückgängig gemacht.'); },
  hideapplied: () => { applied = null; render(); },
  calopts: () => { calOptions = !calOptions; render(); },
  invite: async () => {
    let text = 'Dienstkalender – die App für den Dienstplan (Android)\n\n1. Herunterladen: https://github.com/' + REPO + '/releases/latest\n2. Die Datei Dienstkalender.apk antippen und die Installation aus dieser Quelle erlauben';
    if (account) {
      const { invite } = await S.api(account.server, '/invite', { token: account.token });
      if (invite) text += '\n3. Für ein eigenes Konto: Mehr → Konto & Teilen\nEinladungswort: ' + invite;
    }
    await P.shareText(text);
    if (!P.isAndroid) toast('Text kopiert.');
  },
};

const changes = {
  done: (el) => { change(() => C.setDone(occFrom(el), el.checked)); if (sheetStack.length) redraw(); else render(); },
  // Haken in einer Liste gilt sofort; beim neuen Eintrag erst mit „Speichern“
  tick: (el) => {
    const item = data.items[el.dataset.id];
    if (!item) return;
    change(() => C.tick(item, el.dataset.k, el.closest('.checkrow').dataset.cid, el.checked));
    if (!sheetStack.length) render();
  },
  kind: (el) => { const f = $('#dated'); f.hidden = f.disabled = el.value === 'note'; },
  snooze: (el) => { data.settings.snooze = Number(el.value); persist(); },
  previewon: (el) => { data.settings.preview = { ...data.settings.preview, off: !el.checked }; persist(); redraw(); },
  previewtime: (el) => { if (el.value) { data.settings.preview = { ...data.settings.preview, time: el.value }; persist(); } },
  vacdays: (el) => { const v = (data.settings.vacation ||= {}); v.days = { ...v.days, [el.dataset.v]: el.value === '' ? undefined : Number(el.value) }; persist(); render(); },
  vaccount: (el) => { data.settings.vacation = { ...data.settings.vacation, count: el.value }; persist(); render(); },
  moveall: (el) => el.value && moveAll(el.value),
  from: (el) => { period.from = el.value; render(); },
  to: (el) => { period.to = el.value; render(); },
  soll: (el) => { data.settings.soll ||= {}; data.settings.soll[month] = el.value === '' ? undefined : Number(el.value); persist(); render(); },
  widgetplan: (el) => { localStorage.setItem('dk-widget', el.value); updateWidget(); },
  ownname: (el) => { data.settings.scanName = el.value.trim(); persist(); },
  alarmsoff: (el) => {
    change(() => { if (el.value === 'on') delete data.settings.alarmsOff; else data.settings.alarmsOff = { until: el.value === 'until' ? C.addDays(C.today(), 7) : '' }; });
    redraw();
  },
  alarmsuntil: (el) => { if (el.value) change(() => (data.settings.alarmsOff = { until: el.value })); redraw(); },
  font: (el) => { data.settings.fontScale = Number(el.value); persist(); render(); },
  labels: (el) => change(() => (data.taskLabels = el.value.split('\n').map((l) => l.trim()).filter(Boolean))),
  alarmday: (el) => change(() => { const day = C.getDay(data, sheetDate()); const e = day.entries.find((x) => x.id === el.dataset.e); const off = new Set(e.alarmsOff); if (el.checked) off.delete(el.dataset.v); else off.add(el.dataset.v); if (el.checked) C.unskip(data, `s|${e.id}|${el.dataset.v}`); e.alarmsOff = [...off]; day.updated = Date.now(); }),
  extra: (el) => { change(() => { const day = C.getDay(data, sheetDate()); day.entries.find((x) => x.id === el.dataset.e)[el.dataset.f] = Number(el.value) || 0; day.updated = Date.now(); }); redraw(); },
  task: (el) => change(() => { const row = el.closest('[data-task]'); const day = C.getDay(data, sheetDate()); const task = day.entries.find((x) => x.id === row.dataset.e).tasks.find((x) => x.id === row.dataset.task); if (el.dataset.f === 'alarm') { task.alarm = !!el.value; task.vib = el.value === 'vib'; } else task[el.dataset.f] = el.value; day.updated = Date.now(); }),
  rem: (el) => change(() => { const day = C.getDay(data, sheetDate()); day.reminders.find((r) => r.id === el.closest('[data-rem]').dataset.rem)[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; day.updated = Date.now(); }),
  ty: editType,
  al: (el) => {
    const t = C.typeById(data, el.closest('[data-type]').dataset.type);
    const a = t.alarms.find((x) => x.id === el.closest('[data-alarm]').dataset.alarm);
    const f = el.dataset.f;
    change(() => {
      if (f === 'on' || f === 'dayBefore') a[f] = el.checked;
      else if (f === 'minutes') a.offset = (a.offset > 0 ? 1 : -1) * Math.abs(Number(el.value) || 0);
      else if (f === 'dir') a.offset = Number(el.value) * Math.abs(a.offset || 0);
      else a[f] = el.value;
    });
    if (f === 'anchor') redraw();
  },
};

setupScan({ get data() { return data; }, mounts, shiftPalette, badge, color, createViewer, change, redraw, toast, esc, dfmt, monthName, shiftMonth, C, X, P, F, done: (m) => { sheetStack = []; $('#sheet').hidden = true; tab = 'kalender'; month = m; applied = undoStack[undoStack.length - 1]; render(); } });
actions.scan = () => openSheet(scanSheet());
Object.assign(actions, scanActions);
Object.assign(changes, scanChanges);

const guard = async (fn) => { try { await fn(); } catch (e) { console.error(e); toast(e.message || 'Fehler'); } };

document.addEventListener('click', (ev) => {
  if (ev.target.closest('input, select, textarea, label')) return;
  const el = ev.target.closest('[data-a]');
  if (el && actions[el.dataset.a]) guard(() => actions[el.dataset.a](el));
});
document.addEventListener('change', (ev) => {
  const c = ev.target.dataset.c;
  if (c && changes[c]) guard(() => changes[c](ev.target));
});
document.addEventListener('input', (ev) => { if (ev.target.id === 'search') { search = ev.target.value; drawTodoList(); } if (ev.target.id === 'calsearch') { calQuery = ev.target.value; $('#calhits').innerHTML = searchHits(); } });
// Eingabetaste in einer Liste: nächste Zeile statt speichern
document.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.matches('.checkrow input:not([type=checkbox])')) { ev.preventDefault(); if (ev.target.value.trim()) actions.addcheck($('[data-a=addcheck]')); } });
document.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const form = ev.target;
  const button = ev.submitter;
  guard(async () => {
    if (form.id === 'itemform') submitItem(form);
    if (form.id === 'shareform') await submitShare(form);
    if (form.id === 'loginform') {
      const f = Object.fromEntries(new FormData(form));
      if (button) button.disabled = true;
      try {
        account = await S.signIn(f.server, f.email, f.password, button?.value === 'register', (f.invite.match(/Einladungswort:\s*(\S+)/)?.[1] || f.invite).trim()); // auch die ganze Nachricht darf eingefügt werden
        data.settings.server = f.server;
        saveAccount();
        await sync();
        redraw();
        if (button?.value === 'register') await makeRecovery();
      } finally { if (button) button.disabled = false; }
    }
    if (form.id === 'forgotform') {
      const f = Object.fromEntries(new FormData(form));
      if (button) button.disabled = true;
      try {
        account = await S.recover(f.server, f.email, f.code, f.password);
        data.settings.server = f.server;
        saveAccount();
        closeSheet();
        await sync();
        redraw();
        toast('Neues Passwort gesetzt. Dein Code gilt weiter.');
      } finally { if (button) button.disabled = false; }
    }
    if (form.id === 'codeform') {
      const codes = codesIn(new FormData(form).get('code')).filter((c) => S.parseCode(c));
      if (!codes.length) throw new Error('Das ist kein gültiger Code oder Link.');
      await addCodes(codes);
    }
    if (form.id === 'waform') {
      const f = new FormData(form), wa = W.load();
      const phone = W.phoneDigits(f.get('phone'));
      if (String(f.get('phone')).trim() && !phone) throw new Error('Die Handynummer ist nicht gültig.');
      wa.recipients.push({ id: C.uid(), name: String(f.get('name')).trim(), phone, sent: {} });
      W.save(wa);
      redraw();
    }
    if (form.id === 'linksform') {
      const picked = data.shares.filter((x) => new FormData(form).getAll('code').includes(x.id));
      if (!picked.length) throw new Error('Wähle mindestens einen Code.');
      for (const x of picked) await publishShare(x);
      await P.shareText(`Meine Dienstpläne, einfach antippen:\n${linkFor(picked.map((x) => S.codeOf(account.server, x)), account.server)}`);
    }
  });
});

// Zurück-Taste von Android
window.onAndroidBack = () => { if (exitFullViewer() || closeDayPanel()) return true; if (sheetStack.length) { closeSheet(); return true; } if (tab !== 'heute') { tab = 'heute'; render(); return true; } return false; };
document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (!sheetStack.length) render(); else if (sheetStack[sheetStack.length - 1] === alarmSheet) redraw(); plan(); if (account) sync().catch(() => {}); refreshReceived(); } });

// ----- Link im Browser (ohne App und ohne Konto) -----
const linkMode = !P.isAndroid && location.hash.startsWith('#p=');
let linkPlans = [];
function renderLinkPage() {
  $('#top').innerHTML = '<h1>Dienstplan</h1>';
  const open = `dienstkalender://p${location.hash}`;
  const intro = `<div class="card">Du siehst den Plan ohne Anmeldung. Mit der kostenlosen App <b>Dienstkalender</b> hast du ihn immer dabei.<div class="row" style="margin-top:.6rem">${/Android/.test(navigator.userAgent) ? `<a class="btnlink primary" href="${esc(open)}">In der App öffnen</a>` : ''}<a class="btnlink" href="https://github.com/${REPO}/releases/latest">App herunterladen</a></div></div>`;
  const tabs = linkPlans.length > 1 ? `<div class="chips">${linkPlans.map((p, i) => `<button class="small ${p === viewing?.plan ? 'on' : ''}" data-a="linkplan" data-v="${i}">${esc(p.owner || 'Plan')}</button>`).join('')}</div>` : '';
  $('#view').innerHTML = viewing ? intro + tabs + `<h2>${esc(viewing.plan.owner || 'Plan')}</h2>` + planHtml(viewing.plan, viewing.month, false) : intro + '<div class="card warn">Dieser Link ist ungültig oder wurde gesperrt.</div>';
}
async function startLinkMode() {
  $('#tabs').hidden = true;
  $('#view').innerHTML = '<div class="card">Plan wird geladen …</div>';
  for (const c of location.hash.slice(3).split('~')) {
    const code = S.parseCode(c);
    if (!code) continue;
    try { linkPlans.push(await S.open((await S.api(code.server, '/share/' + code.id)).blob, code.key)); } catch (e) { console.warn(e); }
  }
  viewing = linkPlans.length ? { plan: linkPlans[0], month: C.today().slice(0, 7), offline: false } : null;
  renderLinkPage();
}

if (linkMode) startLinkMode(); else {
render();
plan();
takeLink().catch((e) => toast(e.message));
if (!localStorage.getItem('dk-setup') && !data.types.length && !data.received.length) {
  localStorage.setItem('dk-setup', '1');
  setupStep = 0;
  openSheet(setupSheet);
}
if (account) sync().catch((e) => console.warn(e));
searchUpdate(); // ohne Netz einfach kein Hinweis
refreshReceived();
}
