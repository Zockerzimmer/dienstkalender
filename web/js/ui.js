import * as C from './core.js';
import * as P from './platform.js';
import * as S from './sync.js';
import * as X from './scan.js';
import * as F from './find.js';
import { scanSheet, scanActions, scanChanges, setupScan, closeDayPanel } from './scanui.js';
import { createViewer, exitFullViewer } from './viewer.js';
import * as W from './whatsapp.js';
import { missingStarter } from './starter.js';
import { ic } from './icons.js';
import { printHtml, reportHtml } from './print.js';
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
const shiftBox = (t, times) => (C.isVacation(t) ? '<div class="shift vac">🌴<br>Urlaub</div>'
  : `<div class="shift" style="background:${color(t.color)};color:${color(t.textColor, '#000000')}">${esc(t.short)}${times ? C.shortTimes(t).map((x) => `<small>${esc(x).replace('–', '–<wbr>')}</small>`).join('') : ''}</div>`);
// Dienste eines Tages im Monat; die Zeiten nur, wenn genug Platz ist (ein Dienst mit Zeit, höchstens zwei weitere Zeilen)
const shiftBoxes = (types, lines = 0) => { const times = types.filter((t) => C.shortTimes(t).length).length === 1 && lines <= 2; return types.map((t) => shiftBox(t, times)).join(''); };
const badge = (t) => C.isVacation(t) ? '<span class="badge vac">🌴 Urlaub</span>' : `<span class="badge" style="background:${color(t.color)};color:${color(t.textColor, '#000000')}">${esc(t.short)}</span>`;
// Auswahl der Schichten in zwei Blöcken (Wohngruppe / weitere), jeweils alphabetisch
const shiftButton = (t, act, on) => `<button data-a="${act}" data-v="${t.id}" title="${esc(t.name)}" class="${C.isVacation(t) ? 'vac ' : ''}${on ? 'on' : ''}" ${C.isVacation(t) ? '' : `style="background:${color(t.color)};color:${color(t.textColor, '#000000')}"`}>${C.isVacation(t) ? '🌴 ' + esc(t.name) : esc(t.short)}</button>`;
const shiftPalette = (act, selected, first = '') => {
  const { group, other } = C.typeBlocks(data);
  const block = (list, before = '') => `<div class="palette">${before}${list.map((t) => shiftButton(t, act, t.id === selected)).join('')}</div>`;
  return (other.length ? '<div class="block-h">Wohngruppe</div>' : '') + block(group, first) + (other.length ? `<div class="block-h">Weitere Schichten</div>${block(other)}` : '');
};
// Zuerst nur die häufigsten, damit der Kalender sichtbar bleibt; „Alle …“ zeigt den Rest
let allTypes = false;
const quickPalette = (act, selected = '', first = '') => {
  if (data.types.length <= 8) return shiftPalette(act, selected, first);
  const toggle = `<button class="none" data-a="alltypes">${allTypes ? 'Weniger' : 'Alle …'}</button>`;
  if (allTypes) return shiftPalette(act, selected, first + toggle);
  const list = quickDuties(), chosen = C.typeById(data, selected);
  if (chosen && !list.includes(chosen)) list[list.length - 1] = chosen;
  return `<div class="palette">${first}${list.map((t) => shiftButton(t, act, t.id === selected)).join('')}${toggle}</div>`;
};
const opts = (obj, sel) => Object.entries(obj).map(([k, v]) => `<option value="${esc(k)}" ${String(k) === String(sel) ? 'selected' : ''}>${esc(v)}</option>`).join('');

// ---------- Speichern ----------
function change(fn) {
  hideUndo();
  undoStack.push(JSON.stringify(data));
  if (undoStack.length > 20) undoStack.shift();
  fn();
  persist();
}
let sections = C.sectionKeys(data); // Stand beim letzten Speichern, um geänderte Teile zu erkennen
function persist() {
  sections = C.stampSections(data, sections);
  try { P.save(data); } catch { toast('Speichern fehlgeschlagen!'); }
  clearTimeout(pendingAlarm);
  pendingAlarm = setTimeout(plan, 300);
  clearTimeout(pendingSync);
  if (account) pendingSync = setTimeout(() => sync().catch((e) => console.warn(e)), 2500);
}
function undo() {
  const last = undoStack.pop();
  if (!last) return toast('Nichts rückgängig zu machen.');
  const before = data;
  data = { ...JSON.parse(last), stamps: before.stamps, stampsAt: before.stampsAt, updated: before.updated };
  C.stampReplaced(before, data);
  persist();
  render();
}

let toastTimer;
function toast(msg, withUndo = false) {
  const t = $('#toast');
  t.textContent = msg;
  if (withUndo) t.insertAdjacentHTML('beforeend', ' <button data-a="undo">Rückgängig</button>');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), withUndo ? 7000 : 4000);
}
// Der Knopf gilt nur für die letzte Änderung
function hideUndo() { if ($('#toast [data-a=undo]')) $('#toast').hidden = true; }

// ---------- Konto und Freigaben ----------
const saveAccount = () => localStorage.setItem('dk-account', JSON.stringify(account));

// Welcher Plan steht im Widget? null = der eigene. Gilt nur für dieses Gerät.
function widgetPlan() {
  const chosen = localStorage.getItem('dk-widget');
  if (chosen === 'own') return null;
  return data.received.find((r) => r.code === chosen) || (!data.types.length && data.received[0]) || null;
}

// Widget und die Wache über geteilte Pläne auf den aktuellen Stand bringen
function updateWidget() {
  watchPlans();
  const r = widgetPlan();
  const name = r?.cache?.owner || r?.name || 'Plan';
  const monthStart = C.today().slice(0, 7) + '-01';
  P.setWidget(!r ? { ...C.widgetData(C.ownPlan(data), 'Mein Dienst'), ...C.widgetMonths(C.ownPlan(data, monthStart, 100)) }
    : r.gone || !r.cache ? { title: name, gone: r.gone, days: [] }
      : { ...C.widgetData(r.cache, name, r.cache.updated), ...C.widgetMonths(r.cache) });
}

const snooze = () => data.settings.snooze || 10;
const gentle = () => !data.settings.loudStart; // Wecker beginnen leise, außer man will es anders
// Klingeln die Wecker auf diesem Handy? Gilt nur für dieses Gerät und wird darum nicht mit dem Konto abgeglichen.
const rings = () => localStorage.getItem('dk-ring') !== 'off';
const myAlarms = (...args) => C.upcomingAlarms(data, ...args).filter((a) => a.kind !== 'alarm' || rings());

// Wecker und Widget auf den aktuellen Stand bringen
function plan() {
  const wa = W.reminder(data);
  const alarms = myAlarms(), open = C.openReminder(alarms);
  P.setAlarms([...alarms, ...C.previews(data, alarms), ...(open ? [open] : []), ...(wa ? [wa] : [])].map((a) => (a.kind === 'alarm' ? { ...a, snooze: snooze(), ...(gentle() && !a.vib ? { soft: true } : {}) } : a)));
  updateWidget();
}

// Abgleich mit dem Konto; immer nur einer zugleich. Ergebnis true: Dieses Gerät hat die Daten eines bestehenden Kontos übernommen.
let syncing = null, syncAgain = false;
function sync() {
  if (syncing) { syncAgain = true; return syncing; }
  syncing = runSync().finally(() => {
    syncing = null;
    if (syncAgain) { syncAgain = false; sync().catch((e) => console.warn(e)); }
  });
  return syncing;
}
async function runSync() {
  const acc = account;
  let joined = false;
  for (let tries = 0; acc; tries++) {
    const remote = await S.api(acc.server, '/data', { token: acc.token });
    const theirs = remote.blob && remote.version !== acc.version ? await S.open(remote.blob, acc.key) : null;
    if (account !== acc) return joined;
    const changed = acc.pushed !== data.updated;
    if (theirs) {
      const first = !acc.version && localStorage.getItem('dk-synced') !== acc.email;
      data = C.merge(data, theirs, { first });
      if (first) { data.settings.server = acc.server; joined = true; }
      sections = C.sectionKeys(data);
      undoStack.length = 0; // ein älterer Stand würde Änderungen vom anderen Gerät zurücknehmen
      acc.version = remote.version;
      P.save(data);
      plan();
      render();
    }
    const stamp = data.updated;
    if (changed || !remote.blob) {
      try {
        acc.version = (await S.api(acc.server, '/data', { method: 'PUT', token: acc.token, body: { base: remote.version, blob: await S.seal(data, acc.key) } })).version;
      } catch (e) { if (e.status === 409 && tries < 3) continue; throw e; } // inzwischen hat ein anderes Gerät gespeichert
    }
    if (account !== acc) return joined;
    acc.pushed = stamp;
    acc.recovery = remote.recovery;
    acc.synced = Date.now();
    localStorage.setItem('dk-synced', acc.email);
    saveAccount();
    for (const share of data.shares) await publishShare(share);
    return joined;
  }
  return joined;
}

// Nach jeder Anmeldung: Daten holen. Bringt das Konto schon welche mit, fragen, ob hier auch geweckt werden soll.
async function signedIn(next) {
  const other = localStorage.getItem('dk-synced');
  if (other && other !== next.email && (data.types.length || Object.keys(data.days).length)) {
    if (!confirm(`Auf diesem Gerät sind noch die Daten von ${other}. Sie werden hier durch die Daten von ${next.email} ersetzt. Weiter?`)) return false;
    data = C.emptyData();
    sections = C.sectionKeys(data);
    undoStack.length = 0;
  }
  account = next;
  data.settings.server = next.server;
  saveAccount();
  const joined = await sync();
  redraw();
  if (joined && P.isAndroid && data.types.some((t) => t.alarms.length)) openSheet(ringSheet);
  return true;
}
const ringSheet = () => ['Dein Plan ist da', `<div class="card">Schichten, Notizen, ToDos, Weckzeiten und Einstellungen sind auf diesem Handy.</div><h2>Sollen die Wecker auch hier klingeln?</h2>
  <div class="stack"><button class="primary" data-a="ring" data-v="on">Ja, dieses Handy soll mich wecken</button><button data-a="ring" data-v="off">Nein, nur mein anderes Handy</button></div>
  <div class="muted" style="margin-top:.6rem">Ändern kannst du das unter Mehr → Einstellungen. Weckton und Android-Erlaubnisse stellst du auf jedem Handy einmal ein.</div>`];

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
  viewing = { plan: added[0].cache, month: C.today().slice(0, 7), offline: false, code: added[0].code };
  if (reset) { sheetStack = []; tab = 'heute'; render(); }
  openSheet(viewerSheet);
  askWatch(added);
}

async function takeLink() {
  const url = P.takeLink();
  if (!url) return;
  const go = url.match(/^dienstkalender:\/\/go\/(\w+)/)?.[1];
  if (go) return openShortcut(go);
  await addCodes(codesIn(decodeURIComponent(url.split('#')[1] || '')), { reset: true });
}
window.onLink = () => guard(takeLink);

// Kurzbefehl am App-Icon oder Tipp auf das Monats-Widget
function openShortcut(name) {
  sheetStack = [];
  $('#sheet').hidden = true;
  tab = { kalender: 'kalender', todo: 'todos' }[name] || 'heute';
  if (name === 'kalender') { month = C.today().slice(0, 7); paint = null; }
  render();
  if (name === 'scan') actions.scan();
  if (name === 'suche') actions.calsearch();
  if (name === 'todo') openSheet(itemSheet(null, null, C.today(), 'todo'));
}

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
  const tabs = [['heute', 'home', 'Heute'], ['kalender', 'calendar', 'Kalender'], ['todos', 'check', 'ToDos'], ['auswertung', 'chart', 'Auswertung'], ['mehr', 'menu', 'Mehr']];
  $('#tabs').innerHTML = tabs.map(([k, i, l]) => `<button data-a="tab" data-v="${k}" class="${tab === k ? 'on' : ''}"><span>${ic(i)}</span>${l}</button>`).join('');
  document.documentElement.style.setProperty('--fs', data.settings.fontScale || 1);
  $('#top').innerHTML = '';
  ({ heute: renderToday, kalender: renderCalendar, todos: renderTodos, auswertung: renderStats, mehr: renderMore })[tab]();
  if (pop) drawPop();
}

function entryLine(date, e) {
  const t = C.typeById(data, e.type);
  if (!t) return '';
  const times = C.fullTimes(t);
  const tasks = (e.tasks || []).map((x) => `<div class="detail">${esc(x.time)} ${esc(x.label)}${x.count ? ` · ${esc(x.count)}×` : ''}${x.note ? ' · ' + esc(x.note) : ''}</div>`).join('');
  return `<div class="item">${badge(t)}<div class="body" data-a="day" data-v="${date}">${typeName(t)}<div class="detail">${[esc(times), C.entryMinutes(data, e) ? C.fmtHours(C.entryMinutes(data, e)) : ''].filter(Boolean).join(' ' + String.fromCharCode(183) + ' ')}</div>${tasks}</div></div>`;
}

function itemLine(o, { withDate = false } = {}) {
  const icon = { todo: '', event: ic('pin'), birthday: '🎂', memorial: '🪦' }[o.item.kind];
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
  if (!f) return !data.types.length || C.nextDuty(data, C.addDays(C.today(), -1)) ? '' : `<div class="card">${ic('calendar')} ${nextDutyText(data)}</div>`;
  const day = (d) => dfmt(d, { weekday: 'long', day: 'numeric', month: 'numeric' });
  const range = f.from === f.to ? `<b>${esc(day(f.from))}</b>` : `<b>${esc(day(f.from))}</b> bis <b>${esc(day(f.to))}</b>`;
  const text = f.from === C.today() ? (f.to === f.from ? 'Heute frei' : `Frei bis <b>${esc(day(f.to))}</b>`)
    : f.duties ? `Noch ${f.duties === 1 ? 'ein Dienst' : f.duties + ' Dienste'}${C.getDay(data, C.today()).entries.some((e) => ['dienst', 'fortbildung', 'team'].includes(C.typeById(data, e.type)?.group)) ? ' (mit heute)' : ''}, dann frei: ${range}` : `Frei: ${range}`;
  const next = C.getDay(data, f.next).entries.map((e) => C.typeById(data, e.type)).find((t) => t && ['dienst', 'fortbildung', 'team'].includes(t.group));
  return `<div class="card">${ic('leaf', 'green')} ${text}${next && !f.duties ? `<div style="margin-top:.4rem">Nächster Dienst: ${nextDutyText(data)}</div>` : next ? `<div class="detail">Danach: ${esc(day(f.next))}, ${esc(next.short || next.name)}</div>` : ''}</div>`;
}

// Fehlt etwas, damit Wecker klingeln? Nur, wenn überhaupt welche gestellt sind.
function alarmWarning() {
  const s = P.alarmStatus();
  if (!s || C.alarmsMuted(data) || !myAlarms().some((a) => a.kind === 'alarm')) return '';
  const missing = [s.notifications === false && 'Mitteilungen sind nicht erlaubt', s.exact === false && 'genaue Wecker sind nicht erlaubt', s.fullScreen === false && 'die Anzeige am Sperrbildschirm ist nicht erlaubt'].filter(Boolean);
  const battery = s.battery === false && !localStorage.getItem('dk-battery');
  if (!missing.length && !battery) return '';
  return `<div class="card alert"><b>${ic('warn', 'red')} Deine Wecker klingeln vielleicht nicht</b><div>${esc([...missing, battery && 'der Akku-Sparmodus kann die App stoppen'].filter(Boolean).join(', ').replace(/^./, (x) => x.toUpperCase()))}.</div><div class="row" style="margin-top:.6rem"><button class="primary" data-a="alarmsetup">Jetzt beheben</button>${missing.length ? '' : '<button data-a="hidebattery">Nicht mehr anzeigen</button>'}</div></div>`;
}

let plusOpen = false;
function renderToday() {
  const now = C.today();
  $('#top').innerHTML = `<div class="row nowrap"><h1 class="grow">${esc(dfmt(now, { weekday: 'long', day: 'numeric', month: 'long' }))}</h1><button class="primary" data-a="plus" aria-expanded="${plusOpen}">+ Neu</button></div>${plusOpen ? `<div class="plusrow">${data.types.length ? `<button data-a="plusduty">${ic('calendar')} Dienst</button>` : ''}<button data-a="new" data-v="${now}" data-kind="event">${ic('pin')} Termin</button><button data-a="new" data-v="${now}" data-kind="todo">${ic('check')} ToDo</button>${P.isAndroid ? `<button data-a="clock" data-v="">${ic('alarm')} Wecker</button>` : ''}</div>` : ''}`;
  const overdue = C.overdueTodos(data);
  const alarm = myAlarms(Date.now(), 14).find((a) => a.kind === 'alarm');
  let html = '';
  html += alarmWarning();
  if (update) html += `<div class="card">Es gibt eine neue Version der App${esc(updateName)}.${updateButton()}</div>`;
  const changed = W.pending(data);
  if (changed.length) html += `<div class="card">${ic('chat')} Dein Plan hat sich geändert. Noch nicht gesendet an: <b>${esc(changed.map((x) => x.recipient.name).join(', '))}</b><div class="row" style="margin-top:.6rem"><button class="primary" data-a="whatsapp">Per WhatsApp senden</button></div></div>`;
  html += data.received.map(receivedCard).join('');
  if (!data.types.length && !data.received.length) html += `<div class="card">Willkommen! Die Einrichtung führt dich Schritt für Schritt.<div class="row" style="margin-top:.6rem"><button class="primary" data-a="setup">Einrichtung starten</button></div></div>`;
  if (C.alarmsMuted(data)) html += `<div class="card warn">${ic('alarmoff')} <b>Wecker sind aus</b>${data.settings.alarmsOff.until ? ` bis einschließlich ${esc(dfmt(data.settings.alarmsOff.until, { weekday: 'long', day: 'numeric', month: 'long' }))}` : ''}<div class="row" style="margin-top:.6rem"><button data-a="alarmson">Wecker wieder einschalten</button></div></div>`;
  if (alarm) html += `<div class="card">${ic('alarm', 'gold')} Nächster Wecker: <b>${esc(new Date(alarm.at).toLocaleString('de-AT', { weekday: 'short', hour: '2-digit', minute: '2-digit' }))}</b><div class="detail">${esc(alarm.title)} ${esc(alarm.note)}</div><div class="row" style="margin-top:.5rem"><button class="small" data-a="skipalarm" data-v="${esc(alarm.key)}">Diesmal auslassen</button></div></div>`;
  if (!rings() && P.isAndroid) html += `<div class="card warn">${ic('alarmoff')} <b>Auf diesem Handy klingeln keine Wecker</b><div class="row" style="margin-top:.6rem"><button data-a="ring" data-v="on">Hier auch wecken</button></div></div>`;
  for (const { key, at: ms } of rings() ? C.skippedAlarms(data) : []) html += `<div class="card row nowrap"><span class="grow">${ic('alarmoff')} Ausgelassen: <b>${esc(new Date(ms).toLocaleString('de-AT', { weekday: 'short', hour: '2-digit', minute: '2-digit' }))}</b></span><button class="small" data-a="unskip" data-v="${esc(key)}">Doch wecken</button></div>`;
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

const shiftText = (t) => `${badge(t)} ${t.name === t.short ? '' : typeName(t)}${C.shortTimes(t).length ? ` <span class="detail">${esc(C.fullTimes(t))}</span>` : ''}`;

const planItem = (x) => `${x.kind === 'birthday' ? '🎂' : ic('pin')} ${esc(x.time)} ${esc(x.title)}`;
// „Montag, 28. Dezember, in 2 Tagen“ und der Dienst; gezählt wird immer ab heute
function nextDutyText(plan, after = C.today()) {
  const next = C.nextDuty(plan, after);
  if (!next) return '<span class="muted">Kein weiterer Dienst eingetragen</span>';
  const days = Math.round((C.parse(next.date) - C.parse(C.today())) / 864e5);
  return `${esc(dfmt(next.date, { weekday: 'long', day: 'numeric', month: 'long' }))}${days > 0 ? ` <span class="muted" style="white-space:nowrap">${days === 1 ? 'morgen' : `in ${days} Tagen`}</span>` : ''}<br>${shiftText(next.type)}`;
}
// Geteilte Pläne ohne freigegebene Dienste sollen nicht „kein Dienst“ behaupten
const showsDuties = (plan) => plan.types.some((t) => ['dienst', 'fortbildung', 'team'].includes(t.group));
const dutyOn = (plan, d) => C.nextDuty(plan, C.addDays(d, -1))?.date === d;
// Heute und morgen aus einem Plan, sind beide ohne Dienst, auch der nächste
function planSoon(plan) {
  const now = C.today(), night = C.runningNight(plan, new Date());
  const line = (date, label) => {
    const { shifts, items } = C.planDay(plan, date);
    return `<div class="dayrow"><b>${label}</b><div class="grow">${[...shifts.map(shiftText), ...items.map(planItem)].join('<br>') || '<span class="muted">nichts eingetragen</span>'}</div></div>`;
  };
  return `${night ? `<div class="warn">Noch im Dienst bis ${esc(night.end)}</div>` : ''}${line(now, 'Heute')}${line(C.addDays(now, 1), 'Morgen')}${!showsDuties(plan) || dutyOn(plan, now) || dutyOn(plan, C.addDays(now, 1)) ? '' : `<div class="dayrow"><b>Danach</b><div class="grow">Nächster Dienst: ${nextDutyText(plan)}</div></div>`}`;
}

function receivedCard(r, i) {
  const plan = r.cache;
  if (!plan) return '';
  return `<div class="card" data-a="openreceived" data-v="${i}" role="button" tabindex="0"><b>${esc(plan.owner || 'Plan')}</b>
    ${planSoon(plan)}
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
  $('#top').innerHTML = `<div class="row nowrap"><button data-a="month" data-v="-1" aria-label="voriger Monat">‹</button><h1 data-a="thismonth">${esc(monthName(month))}</h1><button class="primary" data-a="share" aria-label="Teilen oder drucken">${ic('share')}</button><button data-a="month" data-v="1" aria-label="nächster Monat">›</button></div>
    <div class="chips"><button class="small ${paint !== null ? 'on' : ''}" data-a="paint">${ic('brush')} Malen</button><button class="small" data-a="scan">${ic('camera')} Foto</button><button class="small" data-a="calsearch">${ic('search')} Suchen</button><button class="small ${calOptions ? 'on' : ''}" data-a="calopts" aria-expanded="${calOptions}">${ic('eye')} Anzeige${Object.values(filter).every(Boolean) ? '' : ' (gefiltert)'}</button>${undoStack.length || paint !== null ? `<button class="small" data-a="undo" ${undoStack.length ? '' : 'disabled'}>${ic('undo')} Rückgängig</button>` : ''}</div>
    ${calOptions ? `<div class="chips">${[['dienst', 'Dienste'], ['event', 'Termine'], ['todo', 'ToDos'], ['birthday', 'Geburtstage']].map(([k, l]) => `<button class="small ${filter[k] ? 'on' : ''}" data-a="filter" data-v="${k}">${l}</button>`).join('')}<button class="small ${full ? 'on' : ''}" data-a="view">Mit Text</button></div>` : ''}
    ${applied && undoStack[undoStack.length - 1] === applied ? '<div class="card row nowrap"><span class="grow">✓ Dienstplan übernommen</span><button data-a="undoscan">Rückgängig</button><button data-a="hideapplied" aria-label="Schließen">✕</button></div>' : ''}
    ${paint !== null ? `${quickPalette('pick', paint)}<div class="muted">${paint ? 'Tage antippen. Nochmal antippen entfernt die Schicht.' : 'Schichtart wählen.'}</div>` : ''}`;
  const dates = gridDates(month);
  const items = {};
  for (const o of C.itemsBetween(data, dates[0], dates[dates.length - 1])) {
    const kind = o.item.kind === 'memorial' ? 'birthday' : o.item.kind;
    if (filter[kind]) (items[o.date] ||= []).push(o);
  }
  const max = full ? 4 : 0;
  $('#view').innerHTML = `<div class="month ${full ? 'full' : ''}">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => `<div class="wd">${d}</div>`).join('')}${dates.map((d) => {
    const day = C.getDay(data, d), list = items[d] || [];
    const shifts = filter.dienst ? shiftBoxes(day.entries.map((e) => C.typeById(data, e.type)).filter(Boolean), full ? list.length : 0) : '';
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
let calQuery = '', calPick = '';
const PICKS = { urlaub: ['🌴 Urlaub', { vacation: true }], birthday: ['🎂 Geburtstage', { kind: 'birthday' }], event: ['Termine', { kind: 'event' }] };
const pickRow = () => `<div class="chips" id="calpicks">${data.types.length ? quickDuties().filter((t) => !C.isVacation(t)).map((t) => `<button data-a="calpick" data-v="${t.id}" class="${calPick === t.id ? 'on' : ''}">${badge(t)}</button>`).join('') : ''}${Object.entries(PICKS).map(([k, [label]]) => `<button data-a="calpick" data-v="${k}" class="${calPick === k ? 'on' : ''}">${label}</button>`).join('')}</div>`;
const searchSheet = () => ['Suchen', `${pickRow()}<input type="search" id="calsearch" placeholder="z. B. H2, Nachtdienst, Zahnarzt" value="${esc(calQuery)}" autocomplete="off"><div id="calhits">${searchHits()}</div>`];
function searchHits() {
  if (!calPick && !calQuery.trim()) return '<div class="card muted">Oben antippen oder ein Wort eingeben. Findet Dienste, Termine, ToDos, Geburtstage, Feiertage und Notizen.</div>';
  const r = C.searchAll(data, calQuery, C.today(), calPick ? PICKS[calPick]?.[1] || { type: calPick } : null);
  const icon = (k) => ({ todo: ic('check'), event: ic('pin'), birthday: '🎂', memorial: '🪦' }[k]);
  const what = (h) => (h.occ ? `${icon(h.occ.item.kind)} <span class="${h.occ.done ? 'line done' : ''}" style="font-size:1rem;white-space:normal">${esc([h.occ.item.time, h.occ.title].filter(Boolean).join(' '))}</span>` : `${(h.types || []).map(badge).join(' ')} ${esc(h.text || '')}`);
  const line = (h) => `<div class="item" data-a="hit" data-v="${h.date}" role="button" tabindex="0"><div class="body">${esc(dfmt(h.date, { weekday: 'short', day: 'numeric', month: 'long', ...(h.date.slice(0, 4) === C.today().slice(0, 4) ? {} : { year: 'numeric' }) }))}</div><div class="hitwhat">${what(h)}</div></div>`;
  const block = (title, list) => (list.length ? `<h2>${title} (${list.length})</h2><div class="card">${list.slice(0, 60).map(line).join('')}${list.length > 60 ? '<div class="muted">Es werden die ersten 60 gezeigt.</div>' : ''}</div>` : '');
  const next = r.coming[0], days = next && Math.round((C.parse(next.date) - C.parse(C.today())) / 864e5);
  const top = next ? `<div class="card nexthit" data-a="hit" data-v="${next.date}" role="button" tabindex="0"><div class="muted">Als Nächstes</div><b>${esc(dfmt(next.date, { weekday: 'long', day: 'numeric', month: 'long' }))}</b><div>${days ? days === 1 ? 'morgen' : `in ${days} Tagen` : 'heute'}</div><div style="margin-top:.3rem">${what(next)}</div></div>` : '';
  return top + block('Danach', r.coming.slice(1)) + block('Früher', r.past) + (r.notes.length ? `<h2>Notizen (${r.notes.length})</h2>${r.notes.map(noteCard).join('')}` : '') || '<div class="card muted">Nichts gefunden.</div>';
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

// ----- Stundenkonto -----
const hoursText = (min) => (min > 0 ? '+' : '') + C.fmtHours(min);
function hoursCard() {
  if (period.mode !== 'monat') return '';
  const h = data.settings.hours || {}, a = C.hoursAccount(data, month), dec = (min) => (min === undefined || min === null ? '' : Math.round((min / 60) * 100) / 100);
  const cls = (min) => (min < 0 ? 'warn' : '');
  return `<div class="card"><b>Stundenkonto</b>${a ? `<div>${a.planned ? `Soll ${C.fmtHours(a.target)}, eingetragen ${C.fmtHours(a.actual)}: <b class="${cls(a.diff)}">${hoursText(a.diff)}</b>` : '<span class="muted">Für diesen Monat ist noch nichts eingetragen.</span>'}</div><div>Stand Ende ${esc(monthName(month))}: <b class="${cls(a.total)}">${hoursText(a.total)}</b></div>`
    : `<div class="muted">${h.from && h.target ? `Das Konto beginnt erst im ${esc(monthName(h.from))}.` : 'Zeigt Plus und Minus zu deinen Sollstunden, Monat für Monat weitergerechnet.'}</div>`}
    <details><summary class="muted">${h.target ? 'Einstellen' : 'Einrichten'}</summary>
      <label class="field">Sollstunden pro Monat<input type="number" min="0" step="0.01" inputmode="decimal" data-c="hours" data-f="target" value="${esc(dec(h.target))}" placeholder="z. B. 104"></label>
      ${h.target ? `<label class="field">Nur im ${esc(monthName(month))} anders (leer = wie oben)<input type="number" min="0" step="0.01" inputmode="decimal" data-c="hours" data-f="month" value="${esc(dec(h.months?.[month]))}"></label>
      <label class="field">Beginnt mit<input type="month" data-c="hours" data-f="from" value="${esc(h.from || month)}"></label>
      <label class="field">Übertrag von davor (Minus mit −)<input type="number" step="0.01" data-c="hours" data-f="carry" value="${esc(dec(h.carry || 0))}"></label>` : ''}
      <div class="muted">Urlaub, Krankenstand und Zeitausgleich zählen so viele Stunden, wie bei der Schichtart eingestellt sind.</div></details></div>`;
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
    ${hoursCard()}
    ${vacationCard()}
    ${statsDays(from, to)}
    <div class="card">Nachtdienste: <b>${s.nights}</b><br>Wochenendtage mit Dienst: <b>${s.weekends}</b><br>Feiertage mit Dienst: <b>${s.holidayDuty}</b></div>
    ${period.mode === 'monat' ? `<div class="card"><label class="field">Stunden laut ausgedrucktem Plan (Spalte „Ist“)<input type="number" step="0.01" inputmode="decimal" data-c="soll" value="${esc(soll ?? '')}"></label>${soll ? `<div>Abweichung: <b class="${Math.abs(s.total / 60 - soll) > 0.01 ? 'warn' : ''}">${(s.total / 60 - soll).toFixed(2).replace('.', ',')} h</b></div>` : ''}</div>` : ''}
    ${period.mode === 'monat' ? `<button data-a="report">${ic('print')} Monatsabrechnung drucken oder als PDF</button>` : ''}
    <button data-a="csv">Als Tabelle (CSV) speichern</button>`;
}

function renderMore() {
  $('#top').innerHTML = '<h1>Mehr</h1>';
  const row = (act, icon, title, sub) => `<div class="mrow" data-a="${act}" role="button" tabindex="0"><span class="ic">${ic(icon)}</span><span class="grow"><b>${title}</b>${sub ? `<div class="muted">${sub}</div>` : ''}</span><span class="go">›</span></div>`;
  const group = (name, rows) => `<div class="menu-h">${name}</div>${rows.filter(Boolean).join('')}`;
  const android = P.isAndroid;
  $('#view').innerHTML = group('Mein Dienstplan', [
    row('types', 'palette', 'Schichtarten & Wecker', `${data.types.length} Arten`),
    row('labels', 'moon', 'Nachtdienst-Aufgaben', esc(data.taskLabels.join(', '))),
    row('scan', 'camera', 'Dienstplan fotografieren', 'Deine Zeile vom Ausdruck einlesen'),
    android && row('clocks', 'bell', 'Eigene Wecker', clocks().length ? `${clocks().length} ohne Dienst` : 'Für alles ohne Dienst'),
    android && row('alarmsetup', 'alarm', 'Wecker einrichten & testen', 'Wichtig auf POCO/Xiaomi'),
    android && row('widget', 'widget', 'Widgets', 'Plan auf dem Startbildschirm'),
  ]) + group('Teilen', [
    row('sharing', 'users', 'Konto & Teilen', account ? `${esc(account.email)} · ${data.shares.length} Codes` : 'Anmelden, online sichern, Codes vergeben'),
    P.isAndroid && row('whatsapp', 'chat', 'Plan per WhatsApp', 'Als Bild an Personen oder Gruppen senden'),
    row('received', 'inbox', 'Pläne von anderen', `${data.received.length} erhalten`),
  ]) + group('Einstellungen', [
    row('backup', 'save', 'Sicherung', P.canBackup ? `Jede Woche von selbst${lastBackup() ? ', zuletzt am ' + esc(dfmt(C.iso(new Date(lastBackup())), { day: 'numeric', month: 'long' })) : ''}` : 'Speichern oder wiederherstellen'),
    row('settings', 'settings', 'Einstellungen', `Wecker ${C.alarmsMuted(data) ? '<b class="warn">aus</b>' : 'an'}, Schriftgröße, Name im Dienstplan, App-Version`),
  ]) + `<details class="rare"><summary>Selten gebraucht</summary>${[
    row('import', 'box', 'Aus Shifter übernehmen', 'Sicherungsdatei (.Shifter) wählen'),
    row('invite', 'phone', 'App weitergeben', 'Download-Link senden'),
    row('setup', 'compass', 'Einrichtung wiederholen', 'Schritt für Schritt durch die wichtigsten Einstellungen'),
  ].join('')}</details>`;
}

// ---------- Eigene Wecker ----------
const clocks = () => data.settings.clocks || [];
const CLOCK_MODE = { tage: 'an bestimmten Wochentagen', frei: 'nur an freien Tagen', einmal: 'einmal' };
const CLOCK_HINT = { tage: '', frei: 'Klingelt an Tagen ohne Dienst, sobald für den Monat ein Plan eingetragen ist. Nach einem Nachtdienst bleibt er still.', einmal: 'Klingelt beim nächsten Mal, wenn es so spät ist, und schaltet sich dann aus.' };
const WEEK = [[1, 'Mo'], [2, 'Di'], [3, 'Mi'], [4, 'Do'], [5, 'Fr'], [6, 'Sa'], [0, 'So']];
const clockWhen = (c) => (c.mode !== 'tage' ? CLOCK_MODE[c.mode] : c.days.length === 7 ? 'jeden Tag' : WEEK.filter(([n]) => c.days.includes(n)).map(([, l]) => l).join(', '));
const clocksSheet = () => {
  const coming = myAlarms(Date.now(), 45), skipped = C.skippedAlarms(data);
  const card = (c) => {
    const own = (a) => a.key.startsWith(`w|${c.id}|`), next = coming.find(own), on = c.on && (c.mode !== 'einmal' || next || skipped.some(own));
    return `<div class="card row nowrap"><div class="grow" data-a="clock" data-v="${c.id}" role="button" tabindex="0"><b style="font-size:1.6rem">${esc(c.time)}</b><div>${esc(c.note)}</div><div class="detail">${esc(clockWhen(c))}${on && next ? ` · nächstes Mal ${esc(dfmt(C.iso(new Date(next.at))))}` : ''}</div></div><input type="checkbox" class="big" data-c="clockon" data-v="${c.id}" ${on ? 'checked' : ''} aria-label="Wecker ${esc(c.time)} an"></div>`;
  };
  return ['Eigene Wecker', `${C.alarmsMuted(data) ? '<div class="card warn">Zurzeit sind alle Wecker aus (Mehr → Einstellungen). Das gilt auch für diese.</div>' : ''}${!rings() ? '<div class="card warn">Auf diesem Handy klingeln keine Wecker (Mehr → Einstellungen).</div>' : ''}
    ${[...clocks()].sort((a, b) => a.time.localeCompare(b.time)).map(card).join('') || '<div class="card muted">Für alles, was nichts mit dem Dienst zu tun hat. Die Wecker zu deinen Diensten stehen unter Mehr → Schichtarten &amp; Wecker.</div>'}
    <button class="primary" data-a="clock" data-v="">+ Wecker</button>`];
};
const clockSheet = (id) => () => {
  const c = clocks().find((x) => x.id === id) || { time: '', mode: 'tage', days: [0, 1, 2, 3, 4, 5, 6], note: '' };
  return [id ? 'Wecker ändern' : 'Neuer Wecker', `<form id="clockform" data-id="${esc(id)}"><label class="field">Uhrzeit<input type="time" name="time" value="${esc(c.time)}" required style="font-size:1.6rem"></label>
    <label class="field">Wann<select name="mode" data-c="clockmode">${opts(CLOCK_MODE, c.mode)}</select></label><div class="muted" id="clockhint">${CLOCK_HINT[c.mode]}</div>
    <div class="chips" id="clockdays" ${c.mode === 'tage' ? '' : 'hidden'}>${WEEK.map(([n, l]) => `<label class="day"><input type="checkbox" name="day" value="${n}" ${c.days.includes(n) ? 'checked' : ''}>${l}</label>`).join('')}</div>
    <label class="field">Notiz (freiwillig)<input name="note" value="${esc(c.note)}" placeholder="z. B. Zug nach Wien" autocomplete="off"></label>
    <label class="check"><input type="checkbox" name="vib" ${c.vib ? 'checked' : ''}>nur Vibration</label>
    <div class="row savebar"><button class="primary grow" type="submit">Speichern</button>${id ? `<button type="button" class="danger" data-a="delclock" data-v="${esc(id)}">Löschen</button>` : ''}</div></form>`];
};
function submitClock(form) {
  const f = new FormData(form), id = form.dataset.id || C.uid(), mode = f.get('mode'), days = f.getAll('day').map(Number);
  if (mode === 'tage' && !days.length) throw new Error('Wähle mindestens einen Wochentag.');
  const c = { id, time: f.get('time'), mode, days: days.length ? days : [0, 1, 2, 3, 4, 5, 6], note: f.get('note').trim(), vib: f.has('vib'), on: true, ...(mode === 'einmal' ? { date: C.nextOnce(f.get('time')) } : {}) };
  change(() => (data.settings.clocks = [...clocks().filter((x) => x.id !== id), c]));
  closeSheet();
  const next = myAlarms(Date.now(), 45).find((a) => a.key.startsWith(`w|${id}|`));
  toast(next ? `Klingelt ${new Date(next.at).toLocaleString('de-AT', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.` : 'Gespeichert. Zurzeit klingelt er noch nicht.');
}

// ---------- Nachricht bei Planänderung ----------
// Gilt nur für dieses Handy: { Code: true | false }. Ohne Eintrag wurde noch nicht gefragt.
const watches = () => { try { return JSON.parse(localStorage.getItem('dk-watch')) || {}; } catch { return {}; } };
function watchPlans() {
  if (!P.canWatch) return;
  const w = watches();
  try {
    P.watchPlans(data.received.filter((r) => w[r.code] && r.cache && !r.gone).map((r) => { const { server, id, key } = S.parseCode(r.code); return { server, id, key, plan: r.cache }; }));
  } catch (e) { console.warn(e); } // Wecker und Widget dürfen daran nie scheitern
}
function setWatch(codes, on) {
  localStorage.setItem('dk-watch', JSON.stringify({ ...watches(), ...Object.fromEntries(codes.map((c) => [c, on])) }));
  watchPlans();
  if (on && P.alarmStatus()?.notifications === false) { toast('Erlaube dafür noch die Mitteilungen.'); P.openSetting('notifications'); }
}
let watchAsk = [];
function askWatch(list) {
  if (!P.canWatch) return;
  const w = watches();
  watchAsk = list.filter((r) => !(r.code in w)).map((r) => r.code);
  if (!watchAsk.length) return;
  setWatch(watchAsk, false); // aus, bis man Ja sagt
  openSheet(watchSheet);
}
const watchSheet = () => {
  const names = data.received.filter((r) => watchAsk.includes(r.code)).map((r) => r.cache?.owner).filter(Boolean);
  return ['Bescheid bekommen?', `<div class="card"><b>Soll dieses Handy melden, wenn sich der Plan${names.length ? ` von ${esc(names.join(' und '))}` : ''} ändert?</b><div class="muted">Eine leise Mitteilung mit den geänderten Tagen, zum Beispiel „Di., 29.12.: H2 → KD“. Sie kommt meist innerhalb einiger Stunden.</div></div>
    <div class="stack"><button class="primary" data-a="watchyes">Ja, bitte melden</button><button data-a="back">Nein, danke</button></div><div class="muted" style="margin-top:.6rem">Ändern kannst du das jederzeit unten im Plan.</div>`];
};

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
  const months = [...new Set([C.today().slice(0, 7), shiftMonth(C.today().slice(0, 7), 1), waMonth])].sort();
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
const settingsSheet = () => ['Einstellungen', `<div class="card"><label class="field">Wecker<select data-c="alarmsoff">${opts({ on: 'an', off: 'aus', until: 'aus bis zu einem Datum' }, alarmChoice())}</select></label>
    ${alarmChoice() === 'until' ? `<label class="field">Aus bis einschließlich<input type="date" data-c="alarmsuntil" min="${C.today()}" value="${esc(data.settings.alarmsOff.until)}"></label><div class="muted">Am Tag danach klingeln die Wecker von selbst wieder.</div>` : ''}
    <div class="muted">Leise Erinnerungen kommen weiterhin.</div>
    ${P.isAndroid && (account || !rings()) ? `<label class="check"><input type="checkbox" data-c="ringhere" ${rings() ? 'checked' : ''}>Wecker klingeln auf diesem Handy</label><div class="muted">Gilt nur hier, nicht auf deinen anderen Handys.</div>` : ''}
    ${P.isAndroid ? `<div class="row nowrap" style="margin-top:.6rem"><span class="grow">Weckton<div class="muted">${esc(P.toneName())}</div></span><button data-a="picktone">Ändern</button></div>` : ''}
    <label class="field">Schlummern<select data-c="snooze">${opts({ 5: '5 Minuten', 10: '10 Minuten', 15: '15 Minuten', 20: '20 Minuten', 30: '30 Minuten' }, snooze())}</select></label>
    <label class="check"><input type="checkbox" data-c="gentle" ${gentle() ? 'checked' : ''}>Wecker werden langsam lauter</label><div class="muted">Der Ton beginnt leise und ist nach 45 Sekunden voll da. Nach einer Minute kommt die Vibration dazu.</div>
    <div class="muted" style="margin-top:.5rem">Nur Vibration ohne Ton stellst du beim einzelnen Wecker ein: Mehr → Schichtarten &amp; Wecker.</div></div>
  <div class="card"><label class="check"><input type="checkbox" data-c="previewon" ${data.settings.preview?.off ? '' : 'checked'}>Vorschau am Vorabend</label>
    ${data.settings.preview?.off ? '' : `<label class="field">Uhrzeit<input type="time" data-c="previewtime" value="${esc(C.previewTime(data))}"></label>`}
    <div class="muted">Leise Mitteilung, zum Beispiel „Morgen: H2 07:00–15:00, Wecker um 05:15“. Nur wenn etwas eingetragen ist.</div></div>
  <div class="card"><label class="field">Dein Name im Dienstplan<input data-c="ownname" value="${esc(data.settings.scanName || '')}" placeholder="z. B. Nachname" autocomplete="off"></label><div class="muted">Danach sucht der Foto-Scan deine Zeile.</div></div>
  <div class="card"><label class="field">Schriftgröße<select data-c="font">${opts({ 1: 'normal', 1.15: 'groß', 1.3: 'sehr groß' }, data.settings.fontScale)}</select></label></div>
  ${versionCard()}`];

// updateChecked: null = noch nicht geprüft, false = keine Verbindung, true = geprüft
const versionCard = () => (!P.appVersion() ? '' : `<div class="card">App-Version <b>${esc(P.versionName())}</b><div class="muted">${update ? `Es gibt eine neue Version${esc(updateName)}.` : updateChecked ? '✓ Das ist die neueste Version.' : updateChecked === false ? 'Ob es eine neuere gibt, ließ sich gerade nicht prüfen.' : 'Suche nach einer neueren Version …'}</div>${update ? updateButton() : ''}</div>`);

const widgetSheet = () => ['Widgets', `<div class="card"><b>Nächste Tage</b><div>Dienste, Termine und Geburtstage als Liste (nie ToDos). Beim eigenen Plan auch private Termine.</div><button class="primary" data-a="pinwidget" style="margin-top:.6rem">Hinzufügen</button></div>
  <div class="card"><b>Ganzer Monat</b><div>Der laufende Monat in den Farben deiner Dienste.</div><button class="primary" data-a="pinwidget" data-v="monat" style="margin-top:.6rem">Hinzufügen</button></div>${data.received.length ? `<div class="card"><label class="field">Beide zeigen<select data-c="widgetplan">${opts({ own: 'Mein Dienst', ...Object.fromEntries(data.received.map((r) => [r.code, r.cache?.owner || r.name || 'Plan'])) }, widgetPlan()?.code || 'own')}</select></label></div>` : ''}`];

// ---------- Einrichtungs-Assistent ----------
let setupStep = 0;
function setupSheet() {
  const android = P.isAndroid;
  const has = data.types.length;
  const steps = [
    ['Willkommen', `${account ? `<div class="card">${ic('ok', 'green')} Angemeldet als ${esc(account.email)}</div>` : `<div class="card"><b>Hast du schon ein Konto?</b><div class="muted">Dann kommen deine Schichten, Notizen, Wecker und Einstellungen von selbst auf dieses Handy.</div><button class="primary" data-a="sharing" style="margin-top:.6rem">Anmelden</button></div>`}<div class="card">In ein paar Schritten ist alles bereit. Jeden Schritt kannst du überspringen. Später geht es wieder unter <b>Mehr → Selten gebraucht → Einrichtung wiederholen</b>.</div>`],
    ...(account && has ? [] : [['Dein Name', `<div class="card">So steht dein Name auf dem Dienstplan. Damit findet die App später deine Zeile auf dem Foto.</div><label class="field">Name im Dienstplan<input data-c="ownname" value="${esc(data.settings.scanName || '')}" placeholder="z. B. Nachname" autocomplete="off"></label>`],
    ['Deine Dienste', `${has ? `<div class="card">✓ ${has} Schichtarten sind schon da.</div>` : '<div class="card">Woher kommen deine Dienste?</div>'}
      <div class="stack">${android ? '<button data-a="import">' + ic('box') + ' Aus Shifter übernehmen</button>' : ''}${missingStarter(data).length ? `<button data-a="starter">${ic('sparkle')} ${has ? 'Fehlende Standard-Dienste ergänzen' : 'Mit Standard-Diensten beginnen'}</button>` : ''}<button data-a="received">${ic('inbox')} Ich habe einen Code bekommen</button></div>`]]),
    ...(android ? [['Wecker', '<div class="card">Damit Wecker zuverlässig klingeln, braucht die App ein paar Erlaubnisse. Besonders wichtig auf POCO/Xiaomi.</div><button class="primary" data-a="alarmsetup">' + ic('alarm') + ' Wecker einrichten</button>']] : []),
    ['Konto (freiwillig)', `<div class="card">${account ? `✓ Angemeldet als ${esc(account.email)}` : 'Mit einem Konto sind deine Daten online gesichert, und du kannst deinen Plan mit anderen teilen. Du brauchst es nicht, um die App zu benutzen.'}</div><button ${account ? '' : 'class="primary"'} data-a="sharing">${ic('users')} ${account ? 'Konto ansehen' : 'Anmelden'}</button>`],
    ...(android ? [['Widgets', '<div class="card">Dein Plan direkt auf dem Startbildschirm: die nächsten Tage als Liste oder der ganze Monat.</div><button class="primary" data-a="widget">' + ic('widget') + ' Widget aussuchen</button>']] : []),
    ['Fertig', '<div class="card"><b>Das war\'s!</b><div>Deine Daten sichert die App jede Woche von selbst, auch im Ordner Downloads. Mehr dazu unter <b>Mehr → Sicherung</b>.</div></div>'],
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
// ----- Popup zu einem Tag im Kalender -----
let pop = null; // { date, plan }: plan ist ein geteilter Plan, beim eigenen Kalender null
function openPop(date, plan = null) { allTypes = false; pop = { date, plan, was: plan ? takeChange(plan, date) : null }; drawPop(); $('#pop [data-a=popclose]').focus({ preventScroll: true }); }
function closePop() { if (!pop) return false; pop = null; $('#pop')?.remove(); return true; }
function drawPop() {
  const { date, plan } = pop, hol = C.holiday(date);
  let el = $('#pop');
  if (!el) {
    el = document.createElement('div');
    el.id = 'pop';
    el.dataset.a = 'popclose';
    document.body.append(el);
  }
  const was = pop.was && `<div class="popwas"><b>Geändert.</b> Vorher: ${[...pop.was.shifts.map(shiftText), ...pop.was.items.map(planItem)].join('<br>') || 'nichts eingetragen'}</div>`;
  const body = plan ? planInfo(plan, date) : ownInfo(date);
  const when = { [C.today()]: 'Heute', [C.addDays(C.today(), 1)]: 'Morgen', [C.addDays(C.today(), -1)]: 'Gestern' }[date];
  el.innerHTML = `<div class="popbox" data-a="popstay" role="dialog" aria-modal="true" aria-labelledby="poptitle">
    <div class="row nowrap"><button data-a="popstep" data-v="-1" aria-label="Vortag">‹</button><div class="grow" id="poptitle" style="text-align:center">${when ? `<div class="muted">${when}</div>` : ''}<b>${esc(dfmt(date, { weekday: 'long', day: 'numeric', month: 'long' }))}</b>${hol ? `<div style="color:var(--danger)">${esc(hol)}</div>` : ''}</div><button data-a="popstep" data-v="1" aria-label="Folgetag">›</button></div>
    <div class="popbody">${was || ''}${body || '<div class="muted" style="padding:.6rem 0">Nichts eingetragen.</div>'}${date >= C.today() && showsDuties(plan || data) && !dutyOn(plan || data, date) ? `<div class="popnext">Nächster Dienst: ${nextDutyText(plan || data, date)}</div>` : ''}</div>
    ${plan || !data.types.length ? '' : popDuties(date)}
    ${plan ? '' : `<div class="row nowrap"><button class="grow" data-a="new" data-v="${date}">+ Termin / ToDo</button><button class="primary grow" data-a="day" data-v="${date}">Bearbeiten</button></div>`}
    <button data-a="popclose" style="width:100%;margin-top:.5rem">Schließen</button></div>`;
}
// Ein Dienst ausführlich: jede Zeit in eigener Zeile, bei Nachtdiensten mit „am nächsten Tag“
function quickDuties() {
  const count = new Map(), since = C.addDays(C.today(), -120);
  for (const [d, day] of Object.entries(data.days)) if (d >= since) for (const e of day.entries) if (!e.auto) count.set(e.type, (count.get(e.type) || 0) + 1);
  const { group, other } = C.typeBlocks(data), extras = new Set(data.types.flatMap((t) => t.extras || [])); // Gutschriften kommen von selbst dazu
  const list = [...group, ...other].filter((t) => !extras.has(t.id)).map((t, i) => [t, count.get(t.id) || 0, i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]), used = list.filter((x) => x[1]);
  return (used.length > 3 ? used : list).slice(0, 8).map((x) => x[0]); // am Anfang ist noch nichts häufig
}
// Leerer Tag: Dienst wählen, dann geht es beim nächsten Tag weiter. Sonst den vorhandenen Dienst austauschen.
function popDuties(date) {
  if (!C.movable(data, date).length) return `<div class="popadd"><div class="row nowrap"><span class="muted grow">Dienst eintragen</span><button class="small" data-a="popstep" data-v="1">Frei, weiter ›</button></div>${quickPalette('popadd')}</div>`;
  const duties = C.movable(data, date), name = (e) => { const t = C.typeById(data, e.type); return esc(t.short || t.name); };
  const e = duties.find((x) => x.id === pop.swap);
  if (e) return `<div class="popadd"><div class="row nowrap"><span class="muted grow">Statt ${name(e)}</span><button class="small" data-a="popswap" data-v="">Abbrechen</button></div>${quickPalette('popreplace', e.type, '<button class="none" data-a="popreplace" data-v="">Kein Dienst</button>')}</div>`;
  return duties.length ? `<div class="row" style="margin-bottom:.5rem">${duties.map((x) => `<button class="grow" data-a="popswap" data-v="${x.id}">${ic('swap')} ${duties.length > 1 ? name(x) + ' ändern' : 'Anderer Dienst'}</button>`).join('')}</div>` : '';
}
function dutyInfo(t, extra = []) {
  const span = (a, b) => `${a} bis ${b} Uhr${b < a ? ' am nächsten Tag' : ''}`;
  const times = C.shortTimes(t).length ? [span(t.start, t.end), ...(t.start2 && t.end2 && t.start2 !== t.end2 ? [span(t.start2, t.end2)] : [])] : [];
  return `<div class="item">${badge(t)}<div class="body" style="cursor:auto">${t.name === t.short ? '' : `<b>${typeName(t)}</b>`}${times.map((x) => `<div>${esc(x)}</div>`).join('')}${extra.filter(Boolean).map((x) => `<div class="detail">${x}</div>`).join('')}</div></div>`;
}
const nightBefore = (types) => { const t = types.find((x) => x.group === 'dienst' && x.start && x.end && x.end < x.start && C.shortTimes(x).length); return t ? `<div class="muted">In der Früh noch ${esc(t.short || t.name)} vom Vortag, bis ${esc(t.end)} Uhr</div>` : ''; };
const noteText = (s) => (s && plain_lines(s).trim() ? `<div class="popnote">${esc(plain_lines(s).trim())}</div>` : '');
const taskInfo = (x) => `${esc(x.time)} ${esc(x.label)}${x.count ? ` · ${esc(x.count)}×` : ''}${x.note ? ' · ' + esc(x.note) : ''}`;
function planInfo(plan, date) {
  const types = new Map(plan.types.map((t) => [t.id, t]));
  const items = C.planDay(plan, date).items;
  return nightBefore(C.planDay(plan, C.addDays(date, -1)).shifts)
    + (plan.days[date]?.entries || []).filter((e) => types.has(e.type)).map((e) => dutyInfo(types.get(e.type), (e.tasks || []).map(taskInfo))).join('')
    + items.map((x) => `<div class="item"><div class="body" style="cursor:auto">${planItem(x)}${noteText(x.detail)}</div></div>`).join('');
}
function ownInfo(date) {
  const day = C.getDay(data, date), typesOf = (d) => C.getDay(data, d).entries.map((e) => C.typeById(data, e.type)).filter(Boolean);
  const duties = day.entries.map((e) => {
    const t = C.typeById(data, e.type), min = t && C.entryMinutes(data, e);
    if (!t) return '';
    const alarms = date < C.today() || !rings() || C.alarmsMuted(data, C.parse(date).getTime()) ? [] : (t.alarms || []).filter((a) => a.on && !(e.alarmsOff || []).includes(a.id) && !C.isSkipped(data, `s|${e.id}|${a.id}`));
    return dutyInfo(t, [min ? `${C.fmtHours(min)} Arbeitszeit` : '', ...(e.tasks || []).map(taskInfo), ...alarms.map((a) => `${ic('alarm', 'gold')} ${esc(alarmText(a))}${a.note ? ' · ' + esc(a.note) : ''}`)]);
  }).join('');
  const reminders = (day.reminders || []).filter((r) => r.on && r.time).map((r) => `<div class="item"><div class="body" style="cursor:auto">${ic('bell')} ${esc(r.time)} ${esc(r.note || 'Erinnerung')}</div></div>`).join('');
  return nightBefore(typesOf(C.addDays(date, -1))) + duties + C.itemsBetween(data, date, date).map((o) => itemLine(o) + noteText(o.detail) + (o.item.checks || []).map((x) => checkRow(o.item, o.key, x)).join('')).join('') + reminders;
}

// Nach einer Änderung im Popup: Kalender und, falls offen, das Blatt darunter
function refresh() { if (sheetStack.length) redraw(); render(); }
function openSheet(fn, push = true) {
  if (push) { sheetStack.push(fn); closePop(); hideUndo(); allTypes = false; }
  const el = $('#sheet');
  el.hidden = false;
  const [title, html] = fn();
  el.innerHTML = `<div class="row nowrap"><button data-a="back">‹ Zurück</button><h2 class="grow" style="margin:0">${title}</h2></div>${html}`;
  el.querySelectorAll('[data-mount]').forEach((m) => mounts[m.dataset.mount]?.(m));
}
const redraw = () => { const y = $('#sheet').scrollTop; openSheet(sheetStack[sheetStack.length - 1], false); $('#sheet').scrollTop = y; };
function closeSheet() {
  closePop();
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
          <select data-c="task" data-f="alarm" style="width:auto" aria-label="Wecker">${opts({ '': 'kein Wecker', ton: 'Ton', vib: 'nur Vibration' }, !x.alarm ? '' : x.vib ? 'vib' : 'ton')}</select>
          <button class="small danger" data-a="deltask">✕</button></div>`).join('');
      return `<div class="card"><div class="row nowrap">${badge(t)}<span class="grow">${typeName(t)}<div class="detail">${C.fmtHours(C.entryMinutes(data, e))}</div></span><button class="small danger" data-a="delentry" data-v="${e.id}">Entfernen</button></div>${C.movable(data, date).includes(e) ? `<button class="small" data-a="swap" data-v="${e.id}" style="margin:.4rem 0">${ic('swap')} Verschieben oder tauschen</button>` : ''}
        ${(t.alarms || []).map((a) => `<label class="check"><input type="checkbox" data-c="alarmday" data-e="${e.id}" data-v="${a.id}" ${a.on && !(e.alarmsOff || []).includes(a.id) && !C.isSkipped(data, `s|${e.id}|${a.id}`) ? 'checked' : ''} ${a.on ? '' : 'disabled'}>${ic('alarm', 'gold')} ${esc(alarmText(a))}${a.note ? ' – ' + esc(a.note) : ''}</label>`).join('')}
        ${night || e.tasks?.length ? `<div>${tasks}<button class="small" data-a="addtask" data-v="${e.id}">+ Durchgang / Aufgabe</button></div>` : `<button class="small" data-a="addtask" data-v="${e.id}">+ Aufgabe</button>`}
        <div class="row nowrap"><label class="field grow">Mehrzeit (Minuten)<input type="number" min="0" data-c="extra" data-e="${e.id}" data-f="overtime" value="${esc(e.overtime ?? '')}"></label><label class="field grow">Früher gegangen (Minuten)<input type="number" min="0" data-c="extra" data-e="${e.id}" data-f="early" value="${esc(e.early ?? '')}"></label></div></div>`;
    }).join('');
    const reminders = (day.reminders || []).map((r) => `<div class="row" data-rem="${r.id}" style="margin:.3rem 0"><input type="time" data-c="rem" data-f="time" value="${esc(r.time)}" style="width:7rem"><input class="grow" data-c="rem" data-f="note" value="${esc(r.note)}" placeholder="Notiz zum Wecker"><label class="check"><input type="checkbox" data-c="rem" data-f="on" ${r.on ? 'checked' : ''}>an</label><button class="small danger" data-a="delrem">✕</button></div>`).join('');
    return [esc(dfmt(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })), `<div data-date="${date}">${C.holiday(date) ? `<div class="warn" style="text-align:center;margin-bottom:.4rem">${esc(C.holiday(date))}</div>` : ''}
      <div class="row nowrap"><button data-a="daystep" data-v="-1">‹ Vortag</button><span class="grow"></span><button data-a="daystep" data-v="1">Folgetag ›</button></div>
      ${entries}
      <h2>Schicht dazu</h2>${quickPalette('addentry')}
      <h2>Termine &amp; ToDos</h2><div class="card">${items.map((o) => itemLine(o)).join('') || '<span class="muted">Noch nichts.</span>'}<div style="margin-top:.5rem"><button class="small primary" data-a="new" data-v="${date}">+ Neu</button></div></div>
      <h2>Erinnerungen</h2><div class="card">${reminders}<button class="small" data-a="addrem">+ Erinnerung</button></div></div>`];
  };
}

// ----- Dienst verschieben oder tauschen -----
let swapTo = '';
function swapSheet(date, entryId) {
  return () => {
    const day = (d) => esc(dfmt(d, { weekday: 'long', day: 'numeric', month: 'long' }));
    const t = C.typeById(data, C.getDay(data, date).entries.find((e) => e.id === entryId)?.type);
    if (!t) return ['Verschieben oder tauschen', '<div class="card">Diesen Dienst gibt es nicht mehr.</div>'];
    const there = swapTo && swapTo !== date ? C.movable(data, swapTo) : [];
    const button = (id, text, main) => `<button class="${main ? 'primary' : ''}" data-a="doswap" data-v="${id}">${text}</button>`;
    const label = (e) => esc(C.typeById(data, e.type).short || C.typeById(data, e.type).name);
    return ['Verschieben oder tauschen', `<div data-date="${date}" data-entry="${entryId}"><div class="card">${shiftText(t)}<div class="detail">${day(date)}</div></div>
      <label class="field">Auf welchen Tag?<input type="date" data-c="swapto" value="${esc(swapTo)}"></label>
      ${!swapTo ? '' : swapTo === date ? '<div class="card warn">Das ist derselbe Tag.</div>' : `<div class="card"><b>${day(swapTo)}</b><div>${C.getDay(data, swapTo).entries.map((e) => C.typeById(data, e.type)).filter(Boolean).map(shiftText).join('<br>') || '<span class="muted">nichts eingetragen</span>'}</div></div>
        <div class="stack">${there.map((e, i) => button(e.id, `Mit ${label(e)} tauschen`, !i)).join('')}${button('', there.length ? `Nur verschieben, ${there.map(label).join(' und ')} bleibt` : 'Auf diesen Tag verschieben', !there.length)}</div>`}
      <div class="muted" style="margin-top:.6rem">Aufgaben, Mehrzeit und Wecker gehen mit. Termine, Notizen und Erinnerungen bleiben an ihrem Tag.</div></div>`];
  };
}

// Beim Eintragen: Welcher Dienst ist an diesem Tag? Auch ein Nachtdienst, der in der Früh noch läuft.
function dutyHint(date) {
  if (!date) return '';
  const types = (d) => C.getDay(data, d).entries.filter((e) => !e.auto).map((e) => C.typeById(data, e.type)).filter(Boolean);
  const night = types(C.addDays(date, -1)).find((t) => t.group === 'dienst' && t.start && t.end && t.end < t.start && C.shortTimes(t).length);
  const lines = [...(night ? [`${badge(night)} bis ${esc(night.end)} (vom Vortag)`] : []), ...types(date).map(shiftText)];
  return lines.length ? `<div class="muted">An diesem Tag:</div>${lines.join('<br>')}` : data.types.length ? '<div class="muted">An diesem Tag ist kein Dienst eingetragen.</div>' : '';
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
    return [id ? 'Bearbeiten' : 'Neuer Eintrag', `<form id="itemform" data-mount="itemform" data-id="${id || ''}" data-new="${esc(draft?.id || '')}" data-k="${key || ''}">
      <label class="field">Art<select name="kind" data-c="kind">${opts({ todo: 'ToDo (nur du)', note: 'Notiz ohne Datum (nur du)', event: 'Termin', birthday: 'Geburtstag', memorial: 'Todestag' }, item.kind)}</select></label>
      <label class="field">Titel<input name="title" value="${esc(title)}" placeholder="${id ? '' : 'z. B. Zahnarzt 14.1. 10:30'}" autocomplete="off" required></label><div id="readhint"></div>
      <fieldset id="dated" ${note ? 'hidden disabled' : ''}>
      <div class="row nowrap"><label class="field grow">Datum<input type="date" name="date" value="${occ.date || C.today()}" required></label><label class="field grow">Uhrzeit<input type="time" name="time" value="${esc(item.time)}"></label></div>
      <div id="dutyhint">${dutyHint(occ.date || C.today())}</div>
      <div class="muted" style="margin-top:.5rem">Erinnerung</div><div class="chips" id="remind">${[['', 'keine'], ['1h', '1 Stunde vorher'], ['tag', 'am Vortag']].map(([k, l]) => `<button type="button" data-a="remind" data-v="${k}">${l}</button>`).join('')}</div><div class="muted" id="remindhint"></div></fieldset>
      <details id="more" ${note || (id && (detail.trim() || item.checks?.length || item.repeat !== 'none' || !item.private)) ? 'open' : ''}><summary>Mehr Optionen</summary>
      <label class="field">Notiz<textarea name="detail" rows="${note ? 3 : 5}">${esc(detail)}</textarea></label>
      <div class="muted">Liste zum Abhaken</div><div id="checks">${(item.checks || []).map((x) => checkRow(item, key, x, true)).join('')}</div><button type="button" class="small" data-a="addcheck" data-id="${esc(item.id)}" data-k="${esc(key || '')}">+ Zeile</button>
      <fieldset id="dated2" ${note ? 'hidden disabled' : ''}>
      <label class="field">Wiederholung<select name="repeat">${opts(C.REPEAT, item.repeat)}</select></label>
      <label class="field">Sichtbarkeit<select name="vis">${opts({ private: 'Privat – wird nie geteilt', family: 'Familie – Termin oder Geburtstag zeigen', work: 'Arbeit – kann geteilt werden', open: 'Geburtstag: darf geteilt werden' }, item.work ? 'work' : item.family ? 'family' : item.private === false ? 'open' : 'private')}</select></label>
      <label class="field">Erinnern um<input type="time" name="rtime" value="${esc(r.time)}"></label>
      <label class="check"><input type="checkbox" name="rbefore" ${r.dayBefore ? 'checked' : ''}>am Vortag</label>
      <label class="field">Art der Erinnerung<select name="rkind">${opts({ leise: 'leise Mitteilung', ton: 'Wecker mit Ton', vib: 'Wecker nur mit Vibration' }, !r.alarm ? 'leise' : r.vib ? 'vib' : 'ton')}</select></label>
      <label class="field">Text beim Klingeln<input name="rnote" value="${esc(r.note)}"></label></fieldset></details>
      <div class="row savebar"><button class="primary grow" type="submit">Speichern</button>${id ? `<button type="button" class="danger" data-a="delitem" data-id="${id}" data-k="${key}">Löschen</button>${item.repeat !== 'none' ? `<button type="button" class="danger" data-a="skipitem" data-id="${id}" data-k="${key}">Nur diesen Termin löschen</button>` : ''}` : ''}</div></form>`];
  };
}
// ----- Formular: Erinnerung mit einem Tipp, Tag und Uhrzeit aus dem Titel -----
const minus1h = (time) => { const m = C.minutes(time) - 60; return { time: `${C.pad(Math.floor(((m + 1440) % 1440) / 60))}:${C.pad((m + 1440) % 60)}`, before: m < 0 }; };
function drawRemind() {
  const f = $('#itemform').elements, t = f.rtime.value, before = f.rbefore.checked, h = f.time.value && minus1h(f.time.value);
  const now = !t ? '' : h && h.time === t && h.before === before ? '1h' : before ? 'tag' : 'eigen';
  for (const b of $('#remind').children) b.classList.toggle('on', b.dataset.v === now);
  const day = t && f.date.value && dfmt(before ? C.addDays(f.date.value, -1) : f.date.value, { weekday: 'long', day: 'numeric', month: 'long' });
  $('#remindhint').textContent = t ? `${{ leise: 'Leise Mitteilung', ton: 'Wecker mit Ton', vib: 'Wecker mit Vibration' }[f.rkind.value]} ${day ? `am ${day} ` : ''}um ${t}. Ändern unter „Mehr Optionen“.` : '';
  return now;
}
function setRemind(kind) {
  const f = $('#itemform').elements;
  if (kind === '1h' && !f.time.value) { toast('Trag zuerst eine Uhrzeit ein.'); f.time.focus(); return; }
  const h = kind === '1h' ? minus1h(f.time.value) : { time: kind ? '18:00' : '', before: !!kind };
  f.rtime.value = h.time; f.rbefore.checked = h.before;
  drawRemind();
}
// Nur bei neuen Einträgen und nur, solange Tag und Uhrzeit nicht selbst eingestellt wurden
let readFrom = null; // { date, time } vor dem Lesen | false: nicht lesen
function readTitle() {
  const form = $('#itemform'), f = form.elements;
  if (form.dataset.id || readFrom === false) return null;
  readFrom ||= { date: f.date.value, time: f.time.value };
  const r = f.kind.value === 'note' ? null : C.parseEntry(f.title.value), hour = drawRemind() === '1h';
  f.date.value = r?.date || readFrom.date; f.time.value = r?.time || readFrom.time;
  if (hour) setRemind(f.time.value ? '1h' : '');
  $('#dutyhint').innerHTML = dutyHint(f.date.value);
  $('#readhint').innerHTML = r ? `<div class="card readhint"><div>Erkannt: <b>${esc(r.title)}</b>, ${esc(dfmt(f.date.value, { weekday: 'long', day: 'numeric', month: 'long', ...(f.date.value.slice(0, 4) === C.today().slice(0, 4) ? {} : { year: 'numeric' }) }))}${r.time ? `, ${r.time} Uhr` : ''}</div><button type="button" class="small" data-a="readoff">Nicht übernehmen</button></div>` : '';
  drawRemind();
  return r;
}
function formInput(el) {
  if (el.name === 'title') return void readTitle();
  if (!['date', 'time', 'rtime', 'rbefore', 'rkind'].includes(el.name)) return;
  if (el.name === 'date') $('#dutyhint').innerHTML = dutyHint(el.value);
  // selbst eingestellt: Der Titel ändert Tag und Uhrzeit nicht mehr, der erkannte Text fällt aber weiterhin weg
  if (el.name === 'date' || el.name === 'time') { const r = readFrom && C.parseEntry($('#itemform').elements.title.value); if (r) { $('#itemform').elements.title.value = r.title; $('#readhint').innerHTML = ''; } readFrom = false; }
  if (el.name === 'time' && $('#remind .on')?.dataset.v === '1h') setRemind(el.value ? '1h' : ''); else drawRemind();
}
mounts.itemform = () => { readFrom = null; drawRemind(); };
const plain_lines = (html) => String(html || '').split('<br>').map(plain).join('\n');

function submitItem(form) {
  const read = readTitle();
  const f = Object.fromEntries(new FormData(form));
  if (read) f.title = read.title;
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
  return ['Schichtarten & Wecker', `<button class="primary" data-a="newtype">+ Neue Schichtart</button>${group.length && other.length ? '<h2>Wohngruppe</h2>' : ''}${group.map(card).join('')}${other.length ? `<h2>Weitere Schichten</h2>${other.map(card).join('')}` : ''}${missingStarter(data).length ? `<h2>Standard-Dienste</h2><div class="card"><button data-a="starter">${ic('sparkle')} ${missingStarter(data).length} fehlende ergänzen</button><div class="muted" style="margin-top:.4rem">Kürzel, Zeiten und Farben sind schon eingestellt, Wecker nicht. Vorhandene Schichtarten bleiben unverändert.</div></div>` : ''}`];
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
      <label class="field">Klingeln<select data-c="al" data-f="vib">${opts({ '': 'Ton und Vibration', 1: 'nur Vibration' }, a.vib ? '1' : '')}</select></label>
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
      if (await signedIn({ ...got, isNew: undefined })) toast(got.isNew ? 'Konto angelegt.' : 'Angemeldet.'); else redraw();
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (googleWait === wait) { googleWait = null; redraw(); toast('Die Anmeldung hat zu lange gedauert. Bitte nochmal versuchen.'); }
}

// Alles zum Teilen des gezeigten Monats an einer Stelle
function shareMenu() {
  const row = (act, icon, title, sub, v = '') => `<div class="mrow" data-a="${act}" data-v="${v}" role="button" tabindex="0"><span class="ic">${ic(icon)}</span><span class="grow"><b>${title}</b><div class="muted" style="white-space:normal">${sub}</div></span><span class="go">›</span></div>`;
  const live = 'Immer aktuell, öffnet sich im Browser';
  const links = !account ? row('sharing', 'link', 'Link senden', `${live}. Dafür brauchst du einmal ein Konto.`)
    : !data.shares.length ? row('editshare', 'link', 'Link senden', `${live}. Zuerst wählst du, was sichtbar ist.`)
      : data.shares.map((s) => row('sendshare', 'link', `Link senden: ${esc(s.name)}`, live, s.id)).join('');
  return [`${esc(monthName(month))} teilen`, `${links}${row('shareimage', 'chat', 'Bild per WhatsApp', 'Nur dieser Monat, so wie er jetzt ist')}${row('print', 'print', 'Drucken oder als PDF', 'Ein A4-Blatt')}
    <div class="muted" style="margin-top:.6rem">Private Notizen, ToDos und Termine sind nie dabei.</div>`];
}

function printPlan(p, m) {
  $('#print').innerHTML = printHtml(p, m);
  P.print(`Dienstplan ${monthName(m)}`);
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
  const draft = id ? null : { ...S.newShareSecret(), name: '', ownerName: '', groups: [...C.DEFAULT_SHARE_GROUPS], times: true, tasks: false, workEvents: false, birthdays: false, family: false, notes: false };
  return () => {
    const s = draft || data.shares.find((x) => x.id === id);
    const check = (name, label, on, value = '') => `<label class="check"><input type="checkbox" name="${name}" value="${value}" ${on ? 'checked' : ''}>${label}</label>`;
    window.shareDraft = s;
    return [id ? 'Code ändern' : 'Neuer Code', `<form id="shareform">
      <label class="field">Für wen? (nur für dich)<input name="name" value="${esc(s.name)}" required placeholder="z. B. Familie"></label>
      <label class="field">Dein Name, den die anderen sehen<input name="ownerName" value="${esc(s.ownerName || data.shares[0]?.ownerName || '')}"></label>
      <h2>Sichtbar ist</h2><div class="card">${Object.entries(C.GROUPS).map(([k, l]) => check('group', l, s.groups.includes(k), k)).join('')}</div>
      <div class="card">${check('times', 'Uhrzeiten der Dienste', s.times)}${check('tasks', 'Nachtdienst-Aufgaben', s.tasks)}${check('workEvents', 'Termine mit „Arbeit“', s.workEvents)}${check('birthdays', 'freigegebene Geburtstage', s.birthdays)}${check('family', 'Einträge mit „Familie“', s.family)}${check('notes', 'Notizen zu diesen Einträgen', s.notes)}</div>
      <div class="muted">Private Einträge, ToDos, Notizen ohne Datum, Notizen bei Aufgaben und Erinnerungen werden nie geteilt.</div>
      <button class="primary" type="submit">Speichern</button></form>`];
  };
}

async function submitShare(form) {
  const f = new FormData(form);
  const s = { ...window.shareDraft, name: f.get('name'), ownerName: f.get('ownerName'), groups: f.getAll('group'), times: f.has('times'), tasks: f.has('tasks'), workEvents: f.has('workEvents'), birthdays: f.has('birthdays'), family: f.has('family'), notes: f.has('notes') };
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
  return [esc(viewing.plan.owner || 'Plan'), planHtml(viewing.plan, viewing.month, viewing.offline) + (P.canWatch && viewing.code ? `<div class="card"><label class="check"><input type="checkbox" data-c="watch" ${watches()[viewing.code] ? 'checked' : ''}>Bei Änderungen benachrichtigen</label><div class="muted">Gilt nur für dieses Handy.</div></div>` : '')];
}

function planHtml(plan, m, offline, changed = {}) {
  const now = C.today(), stamp = new Date(plan.updated).toLocaleString('de-AT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const line = (d) => {
    const { shifts, items } = C.planDay(plan, d);
    const tasks = (plan.days[d]?.entries || []).flatMap((e) => e.tasks || []).map((x) => `<span class="detail">${esc(x.time)} ${esc(x.label)} ${x.count ? esc(x.count) + '×' : ''}</span>`);
    return `<div class="dayrow"><b>${esc(dfmt(d))}</b><div class="grow">${[...shifts.map(shiftText), ...tasks, ...items.map(planItem)].join('<br>')}</div></div>`;
  };
  const rows = gridDates(m).filter((d) => d.slice(0, 7) === m && (plan.days[d] || plan.items.some((i) => i.date === d)));
  const past = m === now.slice(0, 7) ? rows.filter((d) => d < now) : [], coming = rows.filter((d) => !past.includes(d));
  return `<div class="row nowrap"><span class="muted grow">Stand: ${esc(stamp)}${offline ? ' (ohne Verbindung)' : ''}</span><button class="small" data-a="printplan">${ic('print')} Drucken</button></div>
    <div class="card">${planSoon(plan)}</div>
    <div class="row nowrap"><button data-a="vmonth" data-v="-1" aria-label="voriger Monat">‹</button><h2 class="grow" style="text-align:center">${esc(monthName(m))}</h2><button data-a="vmonth" data-v="1" aria-label="nächster Monat">›</button></div>
    <div class="month" style="margin-top:.4rem">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => `<div class="wd">${d}</div>`).join('')}${gridDates(m).map((d) => { const { shifts } = C.planDay(plan, d); return `<div class="cell ${shifts.some(C.isVacation) ? 'vacday' : ''} ${d.slice(0, 7) !== m ? 'out' : ''} ${d === now ? 'today' : ''} ${C.parse(d).getDay() === 0 || C.holiday(d) ? 'sun' : ''} ${changed[d] ? 'chg' : ''}" data-a="planday" data-v="${d}" role="button" tabindex="0"><div class="num">${Number(d.slice(8))}</div>${shiftBoxes(shifts)}</div>`; }).join('')}</div>
    <div class="card">${coming.map(line).join('') || '<span class="muted">Keine weiteren Einträge in diesem Monat.</span>'}${past.length ? `<details><summary class="muted" style="padding:.5rem 0;cursor:pointer">Frühere Tage</summary>${past.map(line).join('')}</details>` : ''}</div>`;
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

// ----- Sicherung -----
const lastBackup = () => Number(localStorage.getItem('dk-backup')) || 0;
const inDownloads = () => localStorage.getItem('dk-backup-dl') !== 'off';
const hasData = () => data.types.length > 0 && (Object.values(data.days).some((d) => d.entries.length) || Object.values(data.items).some((i) => !i.deleted));
// Legt eine Sicherung am Handy ab. Leere Daten nie: sie würden gute Sicherungen verdrängen.
function backupNow() {
  if (!P.canBackup || !hasData()) return '';
  const error = P.backup(JSON.stringify(data), inDownloads());
  // Liegt die Sicherung in der App, zählt sie. Sonst käme bei jedem Öffnen eine neue und verdrängte die alten.
  if (error !== 'Speichern in der App') localStorage.setItem('dk-backup', Date.now());
  if (error) localStorage.setItem('dk-backup-error', error); else localStorage.removeItem('dk-backup-error');
  return error;
}
function weeklyBackup() {
  if (Date.now() - lastBackup() < 7 * 864e5) return;
  backupNow(); // ein Fehler steht unter Mehr → Sicherung
}
const backupName = (n) => { const m = n.match(/(\d{4}-\d\d-\d\d)_(\d\d)-(\d\d)/); return m ? `${dfmt(m[1], { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}, ${m[2]}:${m[3]}` : n; };

function backupSheet() {
  const list = P.listBackups();
  return ['Sicherung', `${account ? `<div class="card">${ic('ok', 'green')} <b>Mit deinem Konto gesichert</b><div class="muted">Auf einem neuen Handy meldest du dich nur an, dann ist alles wieder da.</div></div>` : `<div class="card"><b>Am besten mit Konto</b><div class="muted">Dann ist alles online gesichert, und auf einem neuen Handy ist nach dem Anmelden alles wieder da.</div><button data-a="sharing" style="margin-top:.6rem">Anmelden</button></div>`}
    ${P.canBackup ? `<h2>Automatisch am Handy</h2><div class="card">Die App sichert jede Woche von selbst.<label class="check"><input type="checkbox" data-c="backupdl" ${inDownloads() ? 'checked' : ''}>Auch im Ordner Downloads/Dienstkalender</label>${localStorage.getItem('dk-backup-error') ? `<div class="warn">Beim letzten Mal hat das nicht geklappt: ${esc(localStorage.getItem('dk-backup-error'))}.</div>` : ''}<div class="muted">Diese Dateien bleiben, wenn die App gelöscht wird. Sie enthalten alles unverschlüsselt.</div><button class="small" data-a="backupnow" style="margin-top:.6rem">Jetzt sichern</button></div>
    ${list.map((n) => `<div class="card row nowrap"><span class="grow">${esc(backupName(n))}</span><button class="small" data-a="restoreauto" data-v="${esc(n)}">Wiederherstellen</button></div>`).join('')}` : ''}
    <h2>Als Datei</h2><div class="card"><div class="row"><button data-a="exportfile">Datei speichern</button><button data-a="restorefile">Aus Datei wiederherstellen</button></div><div class="muted" style="margin-top:.5rem">Nach einer Neuinstallation findest du die automatischen Sicherungen im Ordner Downloads/Dienstkalender. Die Datei enthält alles unverschlüsselt, bitte nicht weiterschicken.</div></div>`];
}

// Alle Daten ersetzen (Wiederherstellen, Import). Mit Konto gilt der neue Stand als Änderung von jetzt, sonst käme beim Abgleich der alte zurück.
function replaceData(next) {
  change(() => {
    const before = data;
    data = { ...next, stamps: before.stamps, stampsAt: before.stampsAt, updated: before.updated };
    if (localStorage.getItem('dk-synced')) C.stampReplaced(before, data);
  });
}
function restore(text) {
  let saved;
  try { saved = JSON.parse(text); } catch { saved = null; }
  if (saved?.version !== 1 || !Array.isArray(saved.types) || !saved.days || !saved.items) throw new Error('Das ist keine Sicherung dieser App.');
  if (!confirm('Aktuelle Daten durch die Sicherung ersetzen?')) return;
  const unsaved = backupNow() === 'Speichern in der App';
  // Codes, die es jetzt gibt, bleiben: gesperrte aus der Sicherung sollen nicht wieder aufleben
  replaceData({ ...C.emptyData(), ...saved, ...(account ? { shares: data.shares, received: data.received } : {}) });
  closeSheet();
  toast(`Wiederhergestellt. „Rückgängig“ im Kalender nimmt es zurück.${unsaved ? ' Der Stand davor ließ sich nicht extra sichern.' : ''}`);
}

function alarmSheet() {
  const s = P.alarmStatus();
  if (!s) return ['Wecker', '<div class="card">Wecker gibt es nur in der Android-App.</div>'];
  const row = (ok, label, which) => `<div class="card row nowrap"><span>${ok === null ? ic('help') : ok ? ic('ok', 'green') : ic('no', 'red')}</span><span class="grow">${label}</span><button class="small" data-a="setting" data-v="${which}">Öffnen</button></div>`;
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
  toast(`${list.length} ToDos verschoben.`, true);
}

const actions = {
  tab: (el) => { plusOpen = false; tab = el.dataset.v; render(); window.scrollTo(0, 0); },
  back: closeSheet,
  day: (el) => openSheet(daySheet(el.dataset.v)),
  planday: (el) => openPop(el.dataset.v, viewing.plan),
  popstep: (el) => openPop(C.addDays(pop.date, Number(el.dataset.v)), pop.plan),
  popclose: closePop,
  popadd: (el) => {
    const t = C.typeById(data, el.dataset.v), day = pop.date;
    change(() => C.addEntry(data, day, t.id));
    refresh();
    openPop(C.addDays(day, 1));
    pop.back = day;
    toast(`${dfmt(day)}: ${t.short || t.name} eingetragen.`, true);
  },
  popswap: (el) => { pop.swap = el.dataset.v; allTypes = false; drawPop(); },
  popreplace: (el) => {
    const day = pop.date, old = C.getDay(data, day).entries.find((e) => e.id === pop.swap), t = C.typeById(data, el.dataset.v);
    if (!old || t?.id === old.type) { pop.swap = ''; return drawPop(); }
    if (C.hasOwnDetails(data, old) && !confirm('An diesem Tag sind Mehrzeit oder Aufgaben eingetragen. Sie fallen mit dem alten Dienst weg. Trotzdem ändern?')) return;
    change(() => C.replaceEntry(data, day, old.id, t?.id));
    pop.swap = '';
    refresh();
    toast(`${dfmt(day)}: ${t ? `jetzt ${t.short || t.name}` : 'kein Dienst mehr'}.`, true);
  },
  cell: (el) => {
    const d = el.dataset.v;
    if (!paint) return openPop(d);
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
  paint: () => { paint = paint === null ? '' : null; allTypes = false; render(); },
  alltypes: () => { allTypes = !allTypes; if (pop) drawPop(); else if (sheetStack.length) redraw(); else render(); },
  pick: (el) => { paint = el.dataset.v; allTypes = false; render(); },
  undo: () => { const back = pop?.back; undo(); hideUndo(); if (sheetStack.length) redraw(); if (back) openPop(back); },
  overdue: () => { tab = 'todos'; todoView = 'faellig'; search = ''; render(); },
  todoview: (el) => { todoView = el.dataset.v; render(); },
  moveall: (el) => moveAll({ today: C.today(), tomorrow: C.addDays(C.today(), 1), free: C.nextFreeDay(data) }[el.dataset.v]),
  item: (el) => openSheet(itemSheet(el.dataset.id, el.dataset.k)),
  new: (el) => { plusOpen = false; openSheet(itemSheet(null, null, el.dataset.v, el.dataset.kind)); },
  delitem: (el) => { if (!confirm('Ganzen Eintrag (alle Wiederholungen) löschen?')) return; change(() => (data.items[el.dataset.id] = { id: el.dataset.id, deleted: true, updated: Date.now() })); closeSheet(); },
  skipitem: (el) => { change(() => { const { item, key } = occFrom(el); item.overrides ||= {}; item.overrides[key] = { ...item.overrides[key], skip: true }; item.updated = Date.now(); }); closeSheet(); },
  daystep: (el) => { sheetStack[sheetStack.length - 1] = daySheet(C.addDays(sheetDate(), Number(el.dataset.v))); redraw(); },
  addentry: (el) => { change(() => C.addEntry(data, sheetDate(), el.dataset.v)); redraw(); },
  delentry: (el) => { change(() => C.removeEntry(data, sheetDate(), el.dataset.v)); redraw(); },
  swap: (el) => { swapTo = ''; openSheet(swapSheet(sheetDate(), el.dataset.v)); },
  doswap: (el) => {
    const from = sheetDate(), id = $('#sheet [data-entry]').dataset.entry, to = swapTo;
    change(() => C.moveEntry(data, from, to, id, el.dataset.v));
    closeSheet();
    toast(`${el.dataset.v ? 'Getauscht' : 'Verschoben'}.`, true);
  },
  ring: (el) => {
    localStorage.setItem('dk-ring', el.dataset.v);
    plan();
    if (sheetStack[sheetStack.length - 1] === ringSheet) {
      sheetStack.pop();
      if (sheetStack[sheetStack.length - 1] === sharingSheet) sheetStack.pop();
      sheetStack.push(null); // closeSheet nimmt den obersten weg und zeichnet den Rest
      closeSheet();
    } else render();
  },
  share: () => openSheet(shareMenu),
  shareimage: () => { waMonth = month; openSheet(waSheet); },
  print: () => {
    const cfg = { name: '', ownerName: data.shares.find((s) => s.ownerName)?.ownerName || '', groups: C.DEFAULT_SHARE_GROUPS, times: true };
    printPlan(C.buildShare(data, cfg, month + '-15'), month);
  },
  report: () => { $('#print').innerHTML = reportHtml(data, month, data.shares[0]?.ownerName || data.settings.scanName || ''); P.print(`Stunden ${monthName(month)}`, true); },
  printplan: () => printPlan(viewing.plan, viewing.month),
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
  logout: async () => { await sync().catch(() => {}); /* noch nicht Gesichertes mitnehmen */ account = null; localStorage.removeItem('dk-account'); redraw(); },
  received: () => openSheet(receivedSheet),
  forgot: () => openSheet(forgotSheet),
  pinwidget: (el) => {
    updateWidget();
    const how = 'Sonst: Startbildschirm lange drücken → Widgets → Dienstkalender.';
    toast(P.pinWidget(el.dataset.v === 'monat') ? `Bestätige die Nachfrage. ${how}` : how);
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
    viewing = { plan: r.cache, month: C.today().slice(0, 7), offline, code: r.code };
    openSheet(viewerSheet);
    askWatch([r]);
  },
  delreceived: (el) => { change(() => data.received.splice(Number(el.dataset.v), 1)); redraw(); },
  watchyes: () => { setWatch(watchAsk, true); closeSheet(); },
  clocks: () => openSheet(clocksSheet),
  clock: (el) => { plusOpen = false; openSheet(clockSheet(el.dataset.v)); },
  delclock: (el) => { change(() => (data.settings.clocks = clocks().filter((c) => c.id !== el.dataset.v))); closeSheet(); toast('Wecker gelöscht.', true); },
  vmonth: (el) => { viewing.month = shiftMonth(viewing.month, Number(el.dataset.v)); dropNewMonth(); linkMode ? renderLinkPage() : redraw(); },
  linkplan: (el) => { showLink(linkPlans[Number(el.dataset.v)]); renderLinkPage(); },
  linkmonth: (el) => { viewing.month = el.dataset.v; dropNewMonth(); renderLinkPage(); },
  linkseen: () => { viewing.link.changes = { days: {}, months: [] }; saveLinks(); renderLinkPage(); },
  linkinstall: async () => { const p = installPrompt; installPrompt = null; await p?.prompt(); renderLinkPage(); },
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
    replaceData({ ...imported.data, shares: data.shares, received: data.received, settings: { ...data.settings, ...imported.data.settings } });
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
    restore(await file.text());
  },
  restoreauto: (el) => restore(P.readBackup(el.dataset.v)),
  backupnow: () => { const error = backupNow(); redraw(); toast(error ? `Das hat nicht geklappt: ${error}.` : hasData() ? 'Gesichert.' : 'Es gibt noch nichts zu sichern.'); },
  alarmsetup: () => openSheet(alarmSheet),
  setting: (el) => P.openSetting(el.dataset.v),
  picktone: () => P.pickTone((ok) => { if (!ok) toast('Dieser Ton lässt sich nicht verwenden. Bitte einen anderen wählen.'); else toast('Weckton geändert.'); if (sheetStack.length) redraw(); }),
  skipalarm: (el) => {
    const alarm = C.upcomingAlarms(data).find((a) => a.key === el.dataset.v);
    if (alarm) change(() => C.skipAlarm(data, alarm));
    render();
  },
  unskip: (el) => { change(() => C.unskip(data, el.dataset.v)); render(); },
  calsearch: () => { calQuery = ''; calPick = ''; openSheet(searchSheet); },
  calpick: (el) => { calPick = calPick === el.dataset.v ? '' : el.dataset.v; calQuery = ''; redraw(); },
  hit: (el) => { month = el.dataset.v.slice(0, 7); render(); openPop(el.dataset.v); },
  plus: () => { plusOpen = !plusOpen; render(); },
  plusduty: () => { plusOpen = false; let d = C.today(); while (C.movable(data, d).length) d = C.addDays(d, 1); render(); openPop(d); },
  remind: (el) => setRemind(el.dataset.v),
  readoff: () => { const f = $('#itemform').elements; f.date.value = readFrom.date; f.time.value = readFrom.time; readFrom = false; $('#readhint').innerHTML = ''; $('#dutyhint').innerHTML = dutyHint(f.date.value); if ($('#remind .on')?.dataset.v === '1h' && !f.time.value) setRemind(''); drawRemind(); },
  addcheck: (el) => {
    $('#checks').insertAdjacentHTML('beforeend', checkRow({ id: el.dataset.id }, el.dataset.k, { id: C.uid(), text: '' }, true));
    $('#checks .checkrow:last-child input:not([type=checkbox])').focus();
  },
  delcheck: (el) => el.closest('.checkrow').remove(),
  testalarm: (el) => { P.testAlarm(el.dataset.v === 'vib', snooze(), gentle()); toast('Testwecker in 1 Minute.'); },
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
  backupdl: (el) => localStorage.setItem('dk-backup-dl', el.checked ? 'on' : 'off'),
  swapto: (el) => { swapTo = el.value; redraw(); },
  gentle: (el) => { data.settings.loudStart = !el.checked; persist(); },
  watch: (el) => setWatch([viewing.code], el.checked),
  clockon: (el) => { change(() => { const c = clocks().find((x) => x.id === el.dataset.v); c.on = el.checked; if (c.mode === 'einmal') c.date = C.nextOnce(c.time); }); redraw(); },
  clockmode: (el) => { $('#clockdays').hidden = el.value !== 'tage'; $('#clockhint').textContent = CLOCK_HINT[el.value]; },
  ringhere: (el) => { localStorage.setItem('dk-ring', el.checked ? 'on' : 'off'); plan(); },
  kind: (el) => { const note = el.value === 'note'; for (const f of [$('#dated'), $('#dated2')]) f.hidden = f.disabled = note; if (note) $('#more').open = true; readTitle(); },
  snooze: (el) => { data.settings.snooze = Number(el.value); persist(); },
  previewon: (el) => { data.settings.preview = { ...data.settings.preview, off: !el.checked }; persist(); redraw(); },
  previewtime: (el) => { if (el.value) { data.settings.preview = { ...data.settings.preview, time: el.value }; persist(); } },
  hours: (el) => {
    const h = { ...data.settings.hours }, f = el.dataset.f, n = el.value === '' ? undefined : Math.round(Number(el.value) * 60);
    if (f === 'from') { if (/^\d{4}-\d{2}$/.test(el.value)) h.from = el.value; }
    else if (f === 'month') h.months = { ...h.months, [month]: n };
    else h[f] = n;
    if (f === 'target') h.from ||= month;
    data.settings.hours = h;
    persist();
    render();
  },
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
document.addEventListener('input', (ev) => { if (ev.target.form?.id === 'itemform') formInput(ev.target); if (ev.target.id === 'search') { search = ev.target.value; drawTodoList(); } if (ev.target.id === 'calsearch') { calQuery = ev.target.value; if (calPick) { calPick = ''; $('#calpicks .on')?.classList.remove('on'); } $('#calhits').innerHTML = searchHits(); } });
// Eingabetaste in einer Liste: nächste Zeile statt speichern
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closePop(); if (ev.key === 'Enter' && ev.target.matches('.cell, .item[data-a], .nexthit')) ev.target.click(); if (ev.key === 'Enter' && ev.target.matches('.checkrow input:not([type=checkbox])')) { ev.preventDefault(); if (ev.target.value.trim()) actions.addcheck($('[data-a=addcheck]')); } });
document.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const form = ev.target;
  const button = ev.submitter;
  guard(async () => {
    if (form.id === 'itemform') submitItem(form);
    if (form.id === 'clockform') submitClock(form);
    if (form.id === 'shareform') await submitShare(form);
    if (form.id === 'loginform') {
      const f = Object.fromEntries(new FormData(form));
      if (button) button.disabled = true;
      try {
        const next = await S.signIn(f.server, f.email, f.password, button?.value === 'register', (f.invite.match(/Einladungswort:\s*(\S+)/)?.[1] || f.invite).trim()); // auch die ganze Nachricht darf eingefügt werden
        if (!(await signedIn(next))) return;
        if (button?.value === 'register') await makeRecovery();
      } finally { if (button) button.disabled = false; }
    }
    if (form.id === 'forgotform') {
      const f = Object.fromEntries(new FormData(form));
      if (button) button.disabled = true;
      try {
        const next = await S.recover(f.server, f.email, f.code, f.password);
        closeSheet();
        if (!(await signedIn(next))) return;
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
window.onAndroidBack = () => { if (closePop() || exitFullViewer() || closeDayPanel()) return true; if (sheetStack.length) { closeSheet(); return true; } if (tab !== 'heute') { tab = 'heute'; render(); return true; } return false; };
document.addEventListener('visibilitychange', () => { if (linkMode) { if (!document.hidden) loadLinks().catch((e) => console.warn(e)); return; } if (!document.hidden) { if (!sheetStack.length) render(); else if (sheetStack[sheetStack.length - 1] === alarmSheet) redraw(); plan(); if (account) sync().catch(() => {}); refreshReceived(); weeklyBackup(); } });

// ----- Link im Browser (ohne App und ohne Konto) -----
// Der zuletzt gesehene Stand bleibt auf diesem Gerät: für „ohne Internet“ und um Änderungen zu zeigen.
// Vom Startbildschirm kommt die Seite mit ?plan statt mit dem Link; dann gelten die gemerkten Links.
const fromHome = location.search === '?plan';
const linkMode = !P.isAndroid && (location.hash.startsWith('#p=') || fromHome);
let linkPlans = []; // { code, id, plan, changes, offline }
let linkFailed = '';
let installPrompt = null;
const storedLinks = () => { try { return JSON.parse(localStorage.getItem('dk-links')) || {}; } catch { return {}; } };
function saveLinks() {
  const all = storedLinks();
  for (const { code, id, plan, changes } of linkPlans) all[id] = { code, plan, changes };
  try { localStorage.setItem('dk-links', JSON.stringify(all)); } catch { /* privater Modus: dann eben ohne */ }
}
function showLink(link, m = C.today().slice(0, 7)) { viewing = { link, plan: link.plan, month: m, offline: link.offline }; dropNewMonth(); }
// Angesehen: Der Punkt verschwindet, im Popup steht noch, was vorher da war
function takeChange(plan, date) {
  const link = viewing?.link, was = link?.plan === plan && link.changes.days[date];
  if (!was) return null;
  delete link.changes.days[date];
  saveLinks();
  renderLinkPage();
  return was;
}
function dropNewMonth() {
  const link = viewing?.link;
  if (!link?.changes.months.includes(viewing.month)) return;
  link.changes.months = link.changes.months.filter((m) => m !== viewing.month);
  saveLinks();
}
function changesCard({ changes }) {
  const days = Object.keys(changes.days).sort();
  if (!days.length && !changes.months.length) return '';
  return `<div class="card">${changes.months.map((m) => `<div class="row nowrap"><span class="grow">Neu eingetragen: <b>${esc(monthName(m))}</b></span><button class="small" data-a="linkmonth" data-v="${m}">Ansehen</button></div>`).join('')}
    ${days.length ? `<div class="row nowrap"><b class="grow"><span class="chgdot"></span> ${days.length === 1 ? 'Ein Tag hat' : `${days.length} Tage haben`} sich geändert</b><button class="small" data-a="linkseen">Gesehen</button></div><div class="chips" style="margin-top:.4rem">${days.slice(0, 12).map((d) => `<button class="small" data-a="planday" data-v="${d}">${esc(dfmt(d))}</button>`).join('')}${days.length > 12 ? `<span class="muted">und ${days.length - 12} weitere</span>` : ''}</div>` : ''}</div>`;
}
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Android|Edg/.test(navigator.userAgent));
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function homeCard() {
  if (standalone()) return '';
  const how = isApple ? 'Tippe im Browser auf das <b>Teilen-Symbol</b> (Quadrat mit Pfeil nach oben), dann auf <b>Zum Home-Bildschirm</b>.' : 'Öffne das <b>Menü des Browsers</b> (drei Punkte) und wähle <b>Zum Startbildschirm hinzufügen</b> oder <b>App installieren</b>.';
  return `<div class="card"><b>Auf den Startbildschirm legen</b><div class="muted">Dann öffnest du den Plan wie eine App. Ohne Internet siehst du den letzten Stand.</div>${installPrompt ? '<button data-a="linkinstall" style="margin-top:.6rem">Hinzufügen</button>' : `<div style="margin-top:.4rem">${how}</div>`}</div>`;
}
function renderLinkPage() {
  const link = viewing?.link, owner = viewing?.plan.owner;
  $('#top').innerHTML = `<h1>${owner ? `Dienstplan von ${esc(owner)}` : 'Dienstplan'}</h1>`;
  document.title = owner ? `Dienstplan von ${owner}` : 'Dienstplan';
  const app = `<div class="card"><div class="muted">Mit der kostenlosen App Dienstkalender hast du den Plan immer dabei, auch ohne Internet. Eine Anmeldung brauchst du dafür nicht.</div><div class="row" style="margin-top:.6rem">${/Android/.test(navigator.userAgent) && location.hash ? `<a class="btnlink" href="${esc(`dienstkalender://p${location.hash}`)}">In der App öffnen</a>` : ''}<a class="btnlink" href="https://github.com/${REPO}/releases/latest">App herunterladen</a></div></div>`;
  const tabs = linkPlans.length > 1 ? `<div class="chips">${linkPlans.map((l, i) => `<button class="small ${l === link ? 'on' : ''}" data-a="linkplan" data-v="${i}">${esc(l.plan.owner || 'Plan')}</button>`).join('')}</div>` : '';
  $('#view').innerHTML = (link ? tabs + changesCard(link) + planHtml(viewing.plan, viewing.month, viewing.offline, link.changes.days) + homeCard() : `<div class="card warn">${linkFailed}</div>`) + (standalone() ? '' : app);
}
let loadingLinks = false;
async function loadLinks() {
  if (loadingLinks) return;
  loadingLinks = true;
  try {
    const stored = storedLinks(), known = viewing?.link.id, next = [];
    const codes = location.hash.startsWith('#p=') ? location.hash.slice(3).split('~') : Object.values(stored).map((x) => x.code);
    let offline = false;
    for (const c of codes) {
      const code = S.parseCode(c);
      if (!code) continue;
      try {
        const plan = await S.open((await S.api(code.server, '/share/' + code.id)).blob, code.key);
        const old = storedLinks()[code.id]; // erst jetzt lesen: beim Laden kann schon ein Tag angesehen worden sein
        next.push({ code: c, id: code.id, plan, offline: false, changes: old ? C.planChanges(old.plan, plan, old.changes) : { days: {}, months: [] } });
      } catch (e) {
        console.warn(e);
        const old = storedLinks()[code.id];
        if (e.status === 404) { // gesperrt: auch der gemerkte Stand verschwindet
          const all = storedLinks();
          delete all[code.id];
          try { localStorage.setItem('dk-links', JSON.stringify(all)); } catch { /* siehe oben */ }
        } else if (old) next.push({ ...old, id: code.id, offline: true });
        else offline = true;
      }
    }
    linkPlans = next;
    linkFailed = offline ? 'Der Plan konnte nicht geladen werden. Bitte prüfe die Internetverbindung und öffne die Seite nochmal.' : codes.length ? 'Dieser Link ist ungültig oder wurde gesperrt.' : 'Hier ist noch kein Plan gemerkt. Öffne einmal den Link, den du bekommen hast.';
    const link = next.find((l) => l.id === known) || next[0];
    if (link) { showLink(link, viewing?.month); saveLinks(); } else viewing = null;
    if (pop) { if (link) pop.plan = link.plan; else closePop(); }
    renderLinkPage();
    if (pop) drawPop();
  } finally { loadingLinks = false; }
}
async function startLinkMode() {
  $('#tabs').hidden = true;
  // zuerst der gemerkte Stand, dann der neue: bei schlechtem Empfang sieht man sofort etwas
  const stored = storedLinks(), first = S.parseCode(location.hash.slice(3).split('~')[0])?.id || Object.keys(stored)[0];
  if (stored[first]) { linkPlans = [{ ...stored[first], id: first, offline: true }]; showLink(linkPlans[0]); renderLinkPage(); } else $('#view').innerHTML = '<div class="card">Plan wird geladen …</div>';
  // Apple merkt sich die Adresse samt Link selbst; mit Manifest ginge er dort verloren
  document.head.insertAdjacentHTML('beforeend', isApple ? '<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Dienstplan"><link rel="apple-touch-icon" href="icons/180.png">' : '<link rel="manifest" href="manifest.json">');
  window.addEventListener('beforeinstallprompt', (ev) => { ev.preventDefault(); installPrompt = ev; if (viewing) renderLinkPage(); });
  window.addEventListener('appinstalled', () => { installPrompt = null; if (viewing) renderLinkPage(); });
  navigator.serviceWorker?.register('sw.js').catch((e) => console.warn(e));
  await loadLinks();
}
// Ein anderer Link im selben Fenster lädt die Seite nicht von selbst neu
window.addEventListener('hashchange', () => { if (!P.isAndroid && location.hash.startsWith('#p=')) location.reload(); });

if (linkMode) startLinkMode(); else {
render();
plan();
takeLink().catch((e) => toast(e.message)).then(() => { if (!sheetStack.length) askWatch(data.received.filter((r) => r.cache && !r.gone)); });
if (!localStorage.getItem('dk-setup') && !data.types.length && !data.received.length) {
  localStorage.setItem('dk-setup', '1');
  setupStep = 0;
  openSheet(setupSheet);
}
if (account) sync().catch((e) => console.warn(e));
searchUpdate(); // ohne Netz einfach kein Hinweis
refreshReceived();
weeklyBackup();
}
