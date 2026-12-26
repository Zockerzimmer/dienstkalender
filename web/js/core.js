// Reine Logik ohne Oberfläche: Datum, Wiederholungen, Stunden, Wecker, Freigaben.
// Läuft gleich im Browser, in der Android-WebView und in den Node-Tests.

export const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
export const today = () => iso(new Date());
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const minutes = (hhmm) => { if (!hhmm) return null; const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
export const fmtHours = (min) => `${min < 0 ? '−' : ''}${Math.floor(Math.abs(min) / 60)}h ${pad(Math.abs(min) % 60)}m`;

export const GROUPS = {
  dienst: 'Arbeitsdienste', urlaub: 'Urlaub', frei: 'Frei', fortbildung: 'Fortbildung', team: 'Teamsitzung',
  wunschfrei: 'Wunschfrei', za: 'Zeitausgleich', feiertag: 'Feiertag', krank: 'Krank',
  arzt: 'Arzt', termin: 'Termin-Markierung', sonstiges: 'Sonstiges',
};
// Von den Nutzern so festgelegt: diese Gruppen sehen andere standardmäßig.
export const DEFAULT_SHARE_GROUPS = ['dienst', 'urlaub', 'frei', 'fortbildung', 'team'];

export const emptyData = () => ({
  version: 1,
  types: [],
  days: {},      // 'JJJJ-MM-TT' -> { entries: [], note: '', reminders: [] }
  items: {},     // id -> Termin, ToDo, Geburtstag, Todestag
  taskLabels: ['DG (Durchgang)', 'Umlagerung', 'KG (Kontrollgang)', 'Sonstiges'],
  settings: { view: 'voll', fontScale: 1 },
  shares: [],    // eigene Freigabe-Codes
  received: [],  // erhaltene Codes
});

// Urlaub sieht überall anders aus als ein Dienst, egal welche Farbe die Schichtart hat
export const isVacation = (t) => t?.group === 'urlaub';

// Schichten zum Auswählen, alphabetisch nach Kürzel: erst die für die Wohngruppe, dann die übrigen
export function typeBlocks(data) {
  const sorted = [...data.types].sort((a, b) => (a.short || a.name).localeCompare(b.short || b.name, 'de', { numeric: true, sensitivity: 'base' }));
  return { group: sorted.filter((t) => t.wg !== false), other: sorted.filter((t) => t.wg === false) };
}

// Sind die klingelnden Wecker zu diesem Zeitpunkt ausgeschaltet? alarmsOff: { until } – until leer = bis auf Weiteres
export function alarmsMuted(data, ms = Date.now()) {
  const off = data.settings?.alarmsOff;
  return !!off && (!off.until || iso(new Date(ms)) <= off.until);
}

// Was ändert ein eingelesener Tag? wanted: Schichtarten aus Haupt- und Zusatzzeile.
// Nur Einträge aus roster können aus dem Plan stammen; alles andere bleibt unangetastet.
const ROSTER = ['dienst', 'urlaub', 'fortbildung', 'team', 'za', 'krank', 'wunschfrei'];
const ONE_OF_GROUP = ['urlaub', 'fortbildung', 'team', 'za', 'wunschfrei']; // hier gilt jede Schichtart der Gruppe als gleich
export function rosterDiff(data, date, wanted) {
  const entries = getDay(data, date).entries;
  const type = (e) => typeById(data, e.type);
  const has = entries.filter((e) => !e.auto && ROSTER.includes(type(e)?.group) && !/nachtdienstguthaben/i.test(type(e).name));
  const add = [], keep = new Set();
  for (const id of [...new Set(wanted.filter(Boolean))]) {
    const t = typeById(data, id);
    if (!t) continue;
    const same = entries.find((e) => !keep.has(e) && e.type === id) || has.find((e) => !keep.has(e) && ONE_OF_GROUP.includes(t.group) && type(e).group === t.group);
    if (same) keep.add(same); else add.push(id);
  }
  const gone = has.filter((e) => !keep.has(e));
  // mit einem Nachtdienst fällt auch dessen Gutschrift (NG) weg
  const extras = gone.flatMap((e) => type(e).extras || []);
  const remove = [...gone, ...entries.filter((e) => !gone.includes(e) && !keep.has(e) && !e.auto && extras.includes(e.type))];
  return remove.length || add.length ? { remove, add } : null;
}

export const typeById = (data, id) => data.types.find((t) => t.id === id);

export function getDay(data, date, create = false) {
  let d = data.days[date];
  if (!d && create) d = data.days[date] = { entries: [], note: '', reminders: [] };
  return d || { entries: [], note: '', reminders: [] };
}

export function addEntry(data, date, typeId, { withExtras = true } = {}) {
  const t = typeById(data, typeId);
  if (!t) return;
  const day = getDay(data, date, true);
  day.entries.push({ id: uid(), type: typeId, tasks: (t.taskTemplate || []).map((x) => ({ ...x, id: uid() })) });
  if (withExtras) {
    for (const extra of t.extras || []) {
      if (typeById(data, extra) && !day.entries.some((e) => e.type === extra)) {
        day.entries.push({ id: uid(), type: extra, tasks: [], auto: typeId });
      }
    }
  }
  day.updated = Date.now();
}

export function removeEntry(data, date, entryId) {
  const day = data.days[date];
  if (!day) return;
  const gone = day.entries.find((e) => e.id === entryId);
  day.entries = day.entries.filter((e) => e.id !== entryId);
  // automatisch dazugekommene Zusatzstunden mitnehmen
  if (gone && !day.entries.some((e) => e.type === gone.type)) day.entries = day.entries.filter((e) => e.auto !== gone.type);
  day.updated = Date.now();
}

export function entryMinutes(data, entry) {
  const t = typeById(data, entry.type);
  if (!t) return 0;
  return Math.max(0, (t.hours || 0) + (entry.overtime || 0) - (entry.early || 0));
}

export function spanMinutes(t) {
  const span = (a, b) => (a && b ? (minutes(b) - minutes(a) + 1440) % 1440 : 0);
  return Math.max(0, span(t.start, t.end) + span(t.start2, t.end2) - (t.breakMin || 0));
}

// ---------- Wiederholungen ----------

export const REPEAT = { none: 'einmalig', daily: 'täglich', weekly: 'wöchentlich', monthly: 'monatlich', quarterly: 'vierteljährlich', yearly: 'jährlich' };
const STEP = { monthly: 1, quarterly: 3, yearly: 12 };
const lastDom = (y, m) => new Date(y, m + 1, 0).getDate();

// n-ter Wochentag im Monat (z. B. 1. Samstag)
function nthWeekday(y, m, weekday, nth) {
  const first = new Date(y, m, 1).getDay();
  let day = 1 + ((weekday - first + 7) % 7) + (nth - 1) * 7;
  while (day > lastDom(y, m)) day -= 7;
  return new Date(y, m, day, 12);
}

// Termine nach Regel im Zeitraum [from, to]
function ruleDates(item, from, to) {
  const out = [];
  const rep = item.repeat || 'none';
  const start = item.date;
  if (!start) return out;
  const end = item.until && item.until < to ? item.until : to;
  if (rep === 'none') { if (start >= from && start <= end) out.push(start); return out; }
  if (rep === 'daily' || rep === 'weekly') {
    const step = rep === 'daily' ? 1 : 7;
    let d = start;
    if (d < from) d = addDays(d, Math.ceil(diffDays(d, from) / step) * step);
    for (; d <= end; d = addDays(d, step)) out.push(d);
    return out;
  }
  const s = parse(start);
  for (let i = 0; i < 2400; i += STEP[rep]) {
    const y = s.getFullYear() + Math.floor((s.getMonth() + i) / 12);
    const m = (s.getMonth() + i) % 12;
    const d = item.weekday
      ? nthWeekday(y, m, item.weekday.day, item.weekday.nth)
      : new Date(y, m, Math.min(item.dom || s.getDate(), lastDom(y, m)), 12);
    const v = iso(d);
    if (v > end) break;
    if (v >= from && v >= start) out.push(v);
  }
  return out;
}

// Alle Vorkommen eines Eintrags. key = ursprünglicher Termin (für erledigt/verschoben).
export function occurrences(item, from, to) {
  const res = new Map();
  const ov = item.overrides || {};
  for (const key of ruleDates(item, from, to)) {
    if (item.ruleAfter && key <= item.ruleAfter) continue; // Vergangenheit kommt aus den importierten Terminen
    res.set(key, key);
  }
  for (const [key, o] of Object.entries(ov)) res.set(key, o.date || key);
  const out = [];
  for (const [key, date] of res) {
    if (date < from || date > to) continue;
    const o = ov[key] || {};
    if (o.skip) continue;
    out.push({
      item, key, date,
      title: o.title ?? item.title,
      detail: o.detail ?? item.detail ?? '',
      done: !!(item.done && item.done[key]) || (!!item.doneBefore && key < item.doneBefore),
    });
  }
  return out;
}

export function itemsBetween(data, from, to) {
  const out = [];
  for (const item of Object.values(data.items)) if (!item.deleted) out.push(...occurrences(item, from, to));
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.item.time || '99').localeCompare(b.item.time || '99') || a.title.localeCompare(b.title));
}

export function overdueTodos(data, now = today()) {
  return itemsBetween(data, '2000-01-01', addDays(now, -1)).filter((o) => o.item.kind === 'todo' && !o.done);
}

// Ein einzelnes Vorkommen verschieben, die Serie bleibt wie sie ist.
export function reschedule(occ, newDate) {
  const item = occ.item;
  if ((item.repeat || 'none') === 'none') { item.date = newDate; if (item.overrides) delete item.overrides[occ.key]; }
  else {
    item.overrides ||= {};
    item.overrides[occ.key] = { ...item.overrides[occ.key], date: newDate };
  }
  item.updated = Date.now();
}

export function setDone(occ, done) {
  const item = occ.item;
  item.done ||= {};
  if (done) item.done[occ.key] = true;
  else {
    delete item.done[occ.key];
    if (item.doneBefore && occ.key < item.doneBefore) item.doneBefore = occ.key;
  }
  item.updated = Date.now();
}

// ---------- Feiertage (Österreich) ----------

const holidayCache = {};
function holidaysOf(y) {
  if (holidayCache[y]) return holidayCache[y];
  // Ostersonntag nach Gauß/Butcher
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  const easter = `${y}-${pad(Math.floor(n / 31))}-${pad((n % 31) + 1)}`;
  return (holidayCache[y] = {
    [`${y}-01-01`]: 'Neujahr', [`${y}-01-06`]: 'Heilige Drei Könige', [addDays(easter, 1)]: 'Ostermontag',
    [`${y}-05-01`]: 'Staatsfeiertag', [addDays(easter, 39)]: 'Christi Himmelfahrt', [addDays(easter, 50)]: 'Pfingstmontag',
    [addDays(easter, 60)]: 'Fronleichnam', [`${y}-08-15`]: 'Mariä Himmelfahrt', [`${y}-10-26`]: 'Nationalfeiertag',
    [`${y}-11-01`]: 'Allerheiligen', [`${y}-12-08`]: 'Mariä Empfängnis', [`${y}-12-25`]: 'Christtag', [`${y}-12-26`]: 'Stefanitag',
  });
}
export const holiday = (date) => holidaysOf(Number(date.slice(0, 4)))[date] || '';

// ---------- Freie Tage und Urlaub ----------

const BUSY = ['dienst', 'fortbildung', 'team'];
const busyEntries = (data, d) => getDay(data, d).entries.filter((e) => BUSY.includes(typeById(data, e.type)?.group));

// Die nächsten freien Tage: { duties: Arbeitstage bis dahin (ab heute), from, to, next: erster Dienst danach }.
// Leere Tage nach dem letzten eingetragenen Dienst zählen nicht: da fehlt nur der Plan.
// Ein Tag, an dem in der Früh noch ein Nachtdienst endet, ist nicht frei.
export function freeOutlook(data, from = today()) {
  const last = Object.keys(data.days).filter((d) => d > from && busyEntries(data, d).length).sort().pop();
  if (!last) return null;
  const free = (d) => !busyEntries(data, d).length && !busyEntries(data, addDays(d, -1)).some((e) => spanOverMidnight(typeById(data, e.type)));
  let duties = 0, d = from;
  for (; d < last && !free(d); d = addDays(d, 1)) if (busyEntries(data, d).length) duties++;
  if (d >= last) return null;
  let to = d;
  while (free(addDays(to, 1))) to = addDays(to, 1);
  return { duties, from: d, to, next: addDays(to, 1) };
}

// Urlaubstage eines Jahres. count: 'mofr' | 'mosa' (jeweils ohne Feiertage) | 'alle' eingetragenen Tage
export const VACATION_COUNT = { mofr: 'Montag bis Freitag, ohne Feiertage', mosa: 'Montag bis Samstag, ohne Feiertage', alle: 'jeder eingetragene Urlaubstag' };
export function vacationDays(data, year, count = 'mofr', now = today()) {
  let used = 0, planned = 0;
  for (const [date, day] of Object.entries(data.days)) {
    if (date.slice(0, 4) !== String(year) || !day.entries.some((e) => isVacation(typeById(data, e.type)))) continue;
    const wd = parse(date).getDay();
    if (count !== 'alle' && (wd === 0 || (wd === 6 && count === 'mofr') || holiday(date))) continue;
    if (date <= now) used++; else planned++;
  }
  return { used, planned };
}

// Nächster Tag ohne Arbeitsdienst, Fortbildung oder Teamsitzung
export function nextFreeDay(data, from = today()) {
  for (let i = 1; i <= 90; i++) {
    const d = addDays(from, i);
    const busy = getDay(data, d).entries.some((e) => {
      const t = typeById(data, e.type);
      return t && ['dienst', 'fortbildung', 'team'].includes(t.group);
    });
    if (!busy) return d;
  }
  return addDays(from, 1);
}

// ---------- Wecker ----------

export const ANCHORS = { fixed: 'feste Uhrzeit', start: 'Dienstbeginn', breakStart: 'Pausenanfang', breakEnd: 'Pausenende', end: 'Dienstende' };

const at = (date, min) => { const d = parse(date); d.setHours(0, min, 0, 0); return d.getTime(); };

// Zeitpunkte eines Schicht-Weckers für einen Tag (mehrere Pausen => mehrere Zeitpunkte)
export function alarmTimes(type, alarm, date) {
  const base = alarm.dayBefore ? addDays(date, -1) : date;
  if (alarm.anchor === 'fixed') return alarm.time ? [at(base, minutes(alarm.time))] : [];
  const s = minutes(type.start);
  if (s === null) return [];
  // Zeiten nach Mitternacht gehören beim Nachtdienst zum Folgetag
  const rel = (t) => { const v = minutes(t); return v < s ? v + 1440 : v; };
  const pauses = [...(type.breaks || [])];
  if (type.start2 && type.end) pauses.unshift({ from: type.end, to: type.start2 });
  let points = [];
  if (alarm.anchor === 'start') points = [s];
  else if (alarm.anchor === 'end') { const e = type.end2 || type.end; if (e) points = [rel(e)]; }
  else points = pauses.map((p) => (alarm.anchor === 'breakStart' ? p.from : p.to)).filter(Boolean).map(rel);
  return points.map((p) => at(base, p + (alarm.offset || 0)));
}

export function upcomingAlarms(data, now = Date.now(), daysAhead = 90) {
  const skipped = data.settings?.skipped || {};
  // Android erlaubt einer App höchstens 500 (dazu kommen bis zu 45 Vorschauen und einzelne Hinweise)
  return allAlarms(data, now, daysAhead).filter((a) => a.kind !== 'alarm' || skipped[a.key] !== a.at).slice(0, 440);
}

// Ausgelassene Wecker, die es (zu dieser Zeit) wirklich noch gibt
export function skippedAlarms(data, now = Date.now()) {
  const skipped = data.settings?.skipped || {};
  return Object.keys(skipped).length ? allAlarms(data, now, 90).filter((a) => a.kind === 'alarm' && skipped[a.key] === a.at) : [];
}

function allAlarms(data, now, daysAhead) {
  const out = [];
  const start = iso(new Date(now));
  for (let i = -1; i <= daysAhead; i++) {
    const date = addDays(start, i);
    const day = getDay(data, date);
    for (const e of day.entries) {
      const t = typeById(data, e.type);
      if (!t) continue;
      for (const a of t.alarms || []) {
        if (!a.on || (e.alarmsOff || []).includes(a.id)) continue;
        alarmTimes(t, a, date).forEach((ms, n) => out.push({
          key: `s|${e.id}|${a.id}|${n}`, at: ms, kind: 'alarm',
          title: `${t.short || t.name} · ${a.anchor === 'fixed' ? 'Wecker' : ANCHORS[a.anchor]}`,
          note: a.note || '', ...(a.vib ? { vib: true } : {}),
        }));
      }
      const s = minutes(t.start);
      for (const task of e.tasks || []) {
        if (!task.alarm || !task.time) continue;
        let m = minutes(task.time);
        if (s !== null && m < s && spanOverMidnight(t)) m += 1440;
        out.push({ key: `t|${e.id}|${task.id}`, at: at(date, m), kind: 'alarm', title: `${task.label}${task.count ? ` (${task.count}×)` : ''}`, note: task.note || '', ...(task.vib ? { vib: true } : {}) });
      }
    }
    for (const r of day.reminders || []) {
      if (!r.on || !r.time) continue;
      out.push({ key: `d|${date}|${r.id}`, at: at(r.dayBefore ? addDays(date, -1) : date, minutes(r.time)), kind: 'reminder', title: 'Erinnerung', note: r.note || '' });
    }
  }
  for (const o of itemsBetween(data, start, addDays(start, daysAhead + 1))) {
    const r = o.item.reminder;
    if (!r || !r.time || o.done) continue;
    out.push({ key: `i|${o.item.id}|${o.key}`, at: at(r.dayBefore ? addDays(o.date, -1) : o.date, minutes(r.time)), kind: r.alarm ? 'alarm' : 'reminder', title: o.title, note: r.note || '', ...(r.alarm && r.vib ? { vib: true } : {}) });
  }
  return out.filter((a) => a.at > now && !(a.kind === 'alarm' && alarmsMuted(data, a.at))).sort((a, b) => a.at - b.at);
}

// Einen einzelnen Wecker auslassen: gilt nur für genau diesen Zeitpunkt. Vergangenes wird aufgeräumt.
export function skipAlarm(data, alarm, now = Date.now()) {
  const old = Object.entries(data.settings.skipped || {}).filter(([, ms]) => ms > now);
  data.settings.skipped = { ...Object.fromEntries(old), [alarm.key]: alarm.at };
}
export function unskip(data, prefix) {
  for (const k of Object.keys(data.settings.skipped || {})) if (k === prefix || k.startsWith(prefix + '|')) delete data.settings.skipped[k];
}
export const isSkipped = (data, prefix, now = Date.now()) => skippedAlarms(data, now).some((a) => a.key === prefix || a.key.startsWith(prefix + '|'));

// Leise Vorschau am Vorabend, wenn am nächsten Tag etwas eingetragen ist. alarms: Ergebnis von upcomingAlarms
export const previewTime = (data) => data.settings?.preview?.time || '19:00';
export function previews(data, alarms, now = Date.now(), count = 45) {
  if (data.settings?.preview?.off) return [];
  const hm = (ms) => { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const out = [], start = iso(new Date(now));
  for (let i = 0; i < count; i++) {
    const eve = addDays(start, i), date = addDays(eve, 1), ms = at(eve, minutes(previewTime(data)));
    if (ms <= now) continue;
    const shifts = getDay(data, date).entries.filter((e) => !e.auto).map((e) => typeById(data, e.type)).filter(Boolean)
      .map((t) => (isVacation(t) ? 'Urlaub' : t.short || t.name) + (t.start && t.start !== t.end ? ` ${t.start}–${t.end}` : ''));
    const events = itemsBetween(data, date, date).filter((o) => o.item.kind === 'event' || o.item.kind === 'birthday')
      .map((o) => `${o.item.kind === 'birthday' ? '🎂 ' : ''}${o.item.time ? o.item.time + ' ' : ''}${o.title}`);
    if (!shifts.length && !events.length) continue;
    const first = alarms.find((a) => a.kind === 'alarm' && iso(new Date(a.at)) === date);
    const note = [first ? `Wecker um ${hm(first.at)}` : shifts.length && alarmsMuted(data, at(date, 0)) ? 'Die Wecker sind aus' : '', ...(shifts.length ? events : events.slice(1))].filter(Boolean).join(' · ');
    out.push({ key: 'v|' + date, at: ms, kind: 'reminder', title: 'Morgen: ' + (shifts.join(' + ') || events[0]), note });
  }
  return out;
}

// ---------- Notizen und Listen ----------

export const notes = (data) => Object.values(data.items).filter((i) => !i.deleted && i.kind === 'note').sort((a, b) => (b.updated || 0) - (a.updated || 0));
// Abgehakte Zeilen gelten bei Serien nur für den einzelnen Termin (key); Notizen haben keinen Termin
const tickKey = (item, key) => ((item.repeat || 'none') === 'none' ? '-' : key);
export const ticked = (item, key) => new Set(item.ticks?.[tickKey(item, key)] || []);
export function tick(item, key, id, on) {
  const set = ticked(item, key);
  if (on) set.add(id); else set.delete(id);
  item.ticks = { ...item.ticks, [tickKey(item, key)]: [...set] };
  item.updated = Date.now();
}

// ---------- Suche im ganzen Kalender ----------

// Treffer je Tag: Dienste, Termine, ToDos, Geburtstage, Feiertage, Aufgaben und Erinnerungen; dazu Notizen ohne Datum
export function searchAll(data, query, now = today()) {
  const q = query.trim().toLowerCase();
  if (!q) return { coming: [], past: [], notes: [] };
  const has = (s) => String(s || '').replace(/<[^>]*>/g, ' ').toLowerCase().includes(q);
  const typeHit = new Set(data.types.filter((t) => String(t.short || '').toLowerCase().startsWith(q) || (q.length > 1 && has(t.name))
    || (q.length > 3 && 'nachtdienst'.startsWith(q) && t.group === 'dienst' && spanOverMidnight(t))).map((t) => t.id));
  const itemHit = (o) => has(o.title) || has(o.detail) || (o.item.checks || []).some((x) => has(x.text));
  const hits = [];
  for (const [date, day] of Object.entries(data.days)) {
    for (const e of day.entries) {
      const tasks = (e.tasks || []).filter((x) => q.length > 1 && (has(x.label) || has(x.note)));
      if (typeHit.has(e.type) || tasks.length) hits.push({ date, type: typeById(data, e.type), text: tasks.map((x) => [x.time, x.label, x.note].filter(Boolean).join(' ')).join(' · ') });
    }
    for (const r of day.reminders || []) if (has(r.note)) hits.push({ date, text: '🔔 ' + r.note });
  }
  for (const o of itemsBetween(data, '2000-01-01', addDays(now, 366))) if (itemHit(o)) hits.push({ date: o.date, occ: o });
  for (let y = Number(now.slice(0, 4)) - 1; y <= Number(now.slice(0, 4)) + 1; y++) for (const [date, name] of Object.entries(holidaysOf(y))) if (q.length > 1 && has(name)) hits.push({ date, text: name });
  hits.sort((a, b) => a.date.localeCompare(b.date));
  return { coming: hits.filter((h) => h.date >= now), past: hits.filter((h) => h.date < now).reverse(), notes: notes(data).filter((i) => itemHit({ item: i, title: i.title, detail: i.detail })) };
}

// Die Wecker reichen 90 Tage und werden beim Öffnen erneuert. Wer 6 Wochen nicht öffnet, wird erinnert.
export function openReminder(list, now = Date.now()) {
  if (!list.some((a) => a.kind === 'alarm')) return null;
  const d = new Date(now);
  return { key: 'oeffnen', at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 42, 18).getTime(), kind: 'reminder', title: 'Bitte einmal den Dienstkalender öffnen', note: 'Beim Öffnen werden deine Wecker für die nächsten 90 Tage neu gestellt.' };
}

function spanOverMidnight(t) {
  // gleiche Zeit (08:00–08:00) heißt bei Einträgen aus Shifter „ohne Zeit“, nicht 24 Stunden
  return t.start && t.end && minutes(t.end) < minutes(t.start);
}

// ---------- Auswertung ----------

export function statistics(data, from, to) {
  const rows = new Map();
  let total = 0, count = 0, nights = 0, weekends = 0, holidayDuty = 0;
  for (const [date, day] of Object.entries(data.days)) {
    if (date < from || date > to) continue;
    let duty = false, free = !!holiday(date);
    for (const e of day.entries) {
      const t = typeById(data, e.type);
      if (!t) continue;
      const m = entryMinutes(data, e);
      const row = rows.get(t.id) || { type: t, count: 0, minutes: 0 };
      row.count++; row.minutes += m; rows.set(t.id, row);
      total += m; count++;
      if (t.group === 'feiertag') free = true;
      if (t.group === 'dienst' && t.start !== t.end) {
        if (spanOverMidnight(t)) nights++;
        if (m > 0) duty = true;
      }
    }
    const wd = parse(date).getDay();
    if (duty && (wd === 0 || wd === 6)) weekends++;
    if (duty && free) holidayDuty++;
  }
  return { rows: [...rows.values()].sort((a, b) => b.minutes - a.minutes || b.count - a.count), total, count, nights, weekends, holidayDuty };
}

// ---------- Freigabe ----------

// Baut die Kopie, die ein Code-Empfänger sehen darf. Alles, was nicht
// ausdrücklich erlaubt ist, fehlt darin komplett.
export function buildShare(data, cfg, now = today()) {
  const from = addDays(now, -62);
  const to = addDays(now, 400);
  const groups = new Set(cfg.groups);
  const types = new Map();
  const days = {};
  for (const [date, day] of Object.entries(data.days)) {
    if (date < from || date > to) continue;
    const entries = [];
    for (const e of day.entries) {
      const t = typeById(data, e.type);
      if (!t || !groups.has(t.group)) continue;
      types.set(t.id, {
        id: t.id, name: t.name, short: t.short, color: t.color, textColor: t.textColor, group: t.group,
        ...(cfg.times ? { start: t.start, end: t.end, start2: t.start2, end2: t.end2 } : {}),
      });
      entries.push({
        type: t.id,
        ...(cfg.tasks && e.tasks?.length ? { tasks: e.tasks.map((x) => ({ time: x.time, label: x.label, count: x.count })) } : {}),
      });
    }
    if (entries.length) days[date] = { entries };
  }
  const items = [];
  if (cfg.workEvents || cfg.birthdays || cfg.family) {
    for (const o of itemsBetween(data, from, to)) {
      const work = cfg.workEvents && o.item.kind === 'event' && o.item.work && !o.item.private;
      const bday = cfg.birthdays && o.item.kind === 'birthday' && !o.item.private;
      // „Familie“: je Eintrag und je Code freizugeben; ToDos nie
      const family = cfg.family && o.item.family && (o.item.kind === 'event' || o.item.kind === 'birthday') && !o.item.private;
      if (work || bday || family) items.push({ date: o.date, time: o.item.time || '', title: o.title, kind: o.item.kind });
    }
  }
  return { owner: cfg.ownerName || '', label: cfg.name, updated: Date.now(), from, to, types: [...types.values()], days, items };
}

// Ein Tag aus einem Plan (Ergebnis von buildShare oder ownPlan): Dienste und Termine
export function planDay(plan, date) {
  const types = new Map(plan.types.map((t) => [t.id, t]));
  return {
    shifts: (plan.days[date]?.entries || []).map((e) => types.get(e.type)).filter(Boolean),
    items: plan.items.filter((i) => i.date === date),
  };
}

// Läuft noch der Nachtdienst von gestern? Dann dessen Schichtart.
export function runningNight(plan, now) {
  const hm = pad(now.getHours()) + ':' + pad(now.getMinutes());
  return planDay(plan, addDays(iso(now), -1)).shifts.find((t) => t.start && t.end && t.end < t.start && hm < t.end) || null;
}

// Der eigene Plan für Widget: alle Dienste, Termine und Geburtstage, nie ToDos
export function ownPlan(data, from = today(), count = 45) {
  const to = addDays(from, count);
  const days = {};
  for (const [date, day] of Object.entries(data.days)) if (date >= addDays(from, -1) && date <= to) days[date] = day;
  const items = itemsBetween(data, from, to)
    .filter((o) => o.item.kind === 'event' || o.item.kind === 'birthday')
    .map((o) => ({ date: o.date, time: o.item.time || '', title: o.title, kind: o.item.kind }));
  return { types: data.types, days, items };
}

// Fertige Tagesliste für das Widget, aus dem eigenen oder einem erhaltenen Plan
export function widgetData(plan, title, stamp = 0, from = today(), count = 45) {
  const days = [];
  for (let i = 0; i < count; i++) {
    const date = addDays(from, i);
    const { shifts, items } = planDay(plan, date);
    days.push({
      d: date,
      s: shifts.map((t) => ({ k: t.short || t.name, n: t.name, t: t.start && t.start !== t.end ? `${t.start}–${t.end}` : '', c: t.color, f: t.textColor, ...(isVacation(t) ? { v: 1 } : {}) })),
      i: items.map((x) => `${x.kind === 'birthday' ? '🎂 ' : ''}${x.time ? x.time + ' ' : ''}${x.title}`),
    });
  }
  return { title, stamp, days };
}

// ---------- Zusammenführen zweier Stände (zwei Geräte) ----------

export function merge(local, remote) {
  const pick = (a, b) => (!a ? b : !b ? a : (b.updated || 0) > (a.updated || 0) ? b : a);
  const map = (a = {}, b = {}) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, pick(a[k], b[k])]));
  const newer = (remote.updated || 0) > (local.updated || 0) ? remote : local;
  return { ...newer, days: map(local.days, remote.days), items: map(local.items, remote.items) };
}
