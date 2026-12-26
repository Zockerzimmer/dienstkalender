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

// Anderer Dienst statt dieses. Die Gutschrift (NG) des alten geht mit, auch wenn sie aus Shifter kommt und nicht als automatisch markiert ist.
export function replaceEntry(data, date, entryId, typeId = '') {
  const old = getDay(data, date).entries.find((e) => e.id === entryId);
  if (!old) return;
  removeEntry(data, date, entryId);
  const day = data.days[date], needed = new Set(day.entries.flatMap((e) => typeById(data, e.type)?.extras || []));
  const extras = (typeById(data, old.type)?.extras || []).filter((id) => !needed.has(id));
  day.entries = day.entries.filter((e) => !extras.includes(e.type));
  if (typeId) addEntry(data, date, typeId);
}
// Selbst eingetragen, also mehr als die Vorlage des Dienstes?
export function hasOwnDetails(data, entry) {
  const plain = (list) => JSON.stringify((list || []).map((x) => [x.time || '', x.label || '', String(x.count ?? ''), x.note || '', !!x.alarm, !!x.vib]));
  return !!(entry.overtime || entry.early || (entry.tasks?.length && plain(entry.tasks) !== plain(typeById(data, entry.type)?.taskTemplate)));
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

// Erster Dienst nach einem Tag, im eigenen oder in einem geteilten Plan: { date, type } oder null
export function nextDuty(plan, after = today()) {
  const types = new Map(plan.types.map((t) => [t.id, t]));
  const duty = (d) => plan.days[d].entries.map((e) => types.get(e.type)).find((t) => BUSY.includes(t?.group) && !/nachtdienstguthaben/i.test(t.name));
  const date = Object.keys(plan.days).filter((d) => d > after && duty(d)).sort()[0];
  return date ? { date, type: duty(date) } : null;
}

export const isFree = (data, d) => !busyEntries(data, d).length && !busyEntries(data, addDays(d, -1)).some((e) => spanOverMidnight(typeById(data, e.type)));

// Die nächsten freien Tage: { duties: Arbeitstage bis dahin (ab heute), from, to, next: erster Dienst danach }.
// Leere Tage nach dem letzten eingetragenen Dienst zählen nicht: da fehlt nur der Plan.
// Ein Tag, an dem in der Früh noch ein Nachtdienst endet, ist nicht frei.
export function freeOutlook(data, from = today()) {
  const last = Object.keys(data.days).filter((d) => d > from && busyEntries(data, d).length).sort().pop();
  if (!last) return null;
  const free = (d) => isFree(data, d);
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

// So zeigt das Vollbild beim Klingeln den Dienst
const look = (t) => ({ code: t.short || t.name, color: t.color, ink: t.textColor, time: t.start && t.start !== t.end ? `ab ${t.start}` : '' });

// ----- Eigene Wecker ohne Dienst -----
// data.settings.clocks: [{ id, time, mode: 'tage' | 'frei' | 'einmal', days: [0..6, Sonntag = 0], date, note, vib, on }]
export const clockName = (c) => c.note || 'Wecker';
export const nextOnce = (time, now = Date.now()) => { const d = iso(new Date(now)); return at(d, minutes(time)) > now ? d : addDays(d, 1); };
const monthPlanned = (data, m) => Object.keys(data.days).some((d) => d.startsWith(m) && busyEntries(data, d).length);
// „frei“ gilt nur in Monaten, in denen schon ein Dienst steht: sonst fehlt nur der Plan
export function clockRings(data, c, date, planned = (m) => monthPlanned(data, m)) {
  if (!c.on || !c.time) return false;
  if (c.mode === 'einmal') return c.date === date;
  if (c.mode === 'frei') return isFree(data, date) && planned(date.slice(0, 7));
  return (c.days || []).includes(parse(date).getDay());
}
const CLOCK_DAYS = 45; // reicht, weil nach 42 Tagen ohne Öffnen eine Erinnerung kommt
function clockAlarms(data, now, daysAhead) {
  const clocks = data.settings?.clocks || [], out = [], months = new Map(), start = iso(new Date(now));
  if (!clocks.length) return out;
  const planned = (m) => { if (!months.has(m)) months.set(m, monthPlanned(data, m)); return months.get(m); };
  for (let i = 0; i <= Math.min(daysAhead, CLOCK_DAYS); i++) {
    const date = addDays(start, i);
    for (const c of clocks) if (clockRings(data, c, date, planned)) out.push({ key: `w|${c.id}|${date}`, at: at(date, minutes(c.time)), kind: 'alarm', title: clockName(c), note: '', ...(c.vib ? { vib: true } : {}) });
  }
  return out;
}

function allAlarms(data, now, daysAhead) {
  const out = clockAlarms(data, now, daysAhead);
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
          note: a.note || '', ...(a.vib ? { vib: true } : {}), ...look(t),
        }));
      }
      const s = minutes(t.start);
      for (const task of e.tasks || []) {
        if (!task.alarm || !task.time) continue;
        let m = minutes(task.time);
        if (s !== null && m < s && spanOverMidnight(t)) m += 1440;
        out.push({ key: `t|${e.id}|${task.id}`, at: at(date, m), kind: 'alarm', title: `${task.label}${task.count ? ` (${task.count}×)` : ''}`, note: task.note || '', ...(task.vib ? { vib: true } : {}), ...look(t) });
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
// pick statt Text: { type: Schichtart } | { vacation: true } | { kind: 'birthday' }
export function searchAll(data, query, now = today(), pick = null) {
  const byDate = (hits) => {
    hits.sort((a, b) => a.date.localeCompare(b.date));
    // mehrere Schichten eines Tages (Nachtdienst und Gutschrift) in einer Zeile
    const lines = [];
    for (const h of hits) { const last = lines[lines.length - 1]; if (h.types && last?.types && last.date === h.date) { last.types.push(...h.types); last.text = [last.text, h.text].filter(Boolean).join(' · '); } else lines.push(h); }
    return { coming: lines.filter((h) => h.date >= now), past: lines.filter((h) => h.date < now).reverse() };
  };
  if (pick) {
    const hits = [];
    if (pick.kind) for (const o of itemsBetween(data, addDays(now, -366), addDays(now, 366))) { if (o.item.kind === pick.kind) hits.push({ date: o.date, occ: o }); }
    else for (const [date, day] of Object.entries(data.days)) for (const e of day.entries) { const t = typeById(data, e.type); if (t && (pick.vacation ? isVacation(t) : t.id === pick.type)) hits.push({ date, types: [t], text: '' }); }
    return { ...byDate(hits), notes: [] };
  }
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
      if (typeHit.has(e.type) || tasks.length) hits.push({ date, types: [typeById(data, e.type)].filter(Boolean), text: tasks.map((x) => [x.time, x.label, x.note].filter(Boolean).join(' ')).join(' · ') });
    }
    for (const r of day.reminders || []) if (has(r.note)) hits.push({ date, text: '🔔 ' + r.note });
  }
  for (const o of itemsBetween(data, '2000-01-01', addDays(now, 366))) if (itemHit(o)) hits.push({ date: o.date, occ: o });
  for (let y = Number(now.slice(0, 4)) - 1; y <= Number(now.slice(0, 4)) + 1; y++) for (const [date, name] of Object.entries(holidaysOf(y))) if (q.length > 1 && has(name)) hits.push({ date, text: name });
  return { ...byDate(hits), notes: notes(data).filter((i) => itemHit({ item: i, title: i.title, detail: i.detail })) };
}

// „Zahnarzt 14.1. 10:30“ -> { title, date, time }; was nicht dasteht, ist ''. Ohne Tag und Uhrzeit: null.
const MONTHS = ['j[äa]n(?:ner|uar)?', 'feb(?:er|ruar)?', 'm[äa]rz', 'apr(?:il)?', 'mai', 'juni?', 'juli?', 'aug(?:ust)?', 'sep(?:t(?:ember)?)?', 'okt(?:ober)?', 'nov(?:ember)?', 'dez(?:ember)?'];
const WEEKDAYS = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag'];
export function parseEntry(text, now = today()) {
  let rest = String(text), date = '', time = '';
  const L = '(?<![\\p{L}\\d.,:])', R = '(?![\\p{L}\\d])', pre = `(?:(?:am|den|ab)\\s+)?(?:(?:${WEEKDAYS.join('|')}|mo|di|mi|do|fr|sa|so)\\.?,?\\s+)?(?:den\\s+)?`;
  // „bis Freitag“ ist der Tag, „für/vom/nach Freitag“ gehört zum Titel und bleibt unangetastet
  const find = (pattern, use) => { const m = new RegExp(`${L}(?:bis\\s+(?:(?:zum|am)\\s+)?)?${pattern}`, 'iu').exec(rest); if (!m || /(?<![\p{L}])(?:für|vom|von|nach|vor|seit)\s+(?:den\s+|dem\s+)?$/iu.test(rest.slice(0, m.index)) || !use(m)) return false; rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length); return true; };
  const day = (d, m, y) => {
    let year = y ? Number(y) + (y.length === 2 ? 2000 : 0) : Number(now.slice(0, 4));
    const make = () => `${year}-${pad(m)}-${pad(d)}`, ok = () => m >= 1 && m <= 12 && d >= 1 && d <= new Date(year, m, 0).getDate();
    if (!y && (!ok() || make() < now)) year++; // ohne Jahr ist der nächste gemeint
    if (!ok()) return false;
    date = make();
    return true;
  };
  find(`${pre}(\\d{1,2})\\.\\s?(\\d{1,2})\\.(?:\\s?(\\d{4}|\\d{2})(?![\\d:.]|\\s*uhr))?`, (m) => day(Number(m[1]), Number(m[2]), m[3]))
    // „14.1 10:30“ ohne zweiten Punkt: nur mit Uhrzeit dahinter oder „am“/Wochentag davor, sonst wäre auch „3.5 %“ ein Tag
    || find(`${pre}(\\d{1,2})\\.(\\d{1,2})(?=,?\\s+(?:um\\s+)?\\d{1,2}(?::\\d{2}|(?:\\.\\d{2})?\\s*uhr))`, (m) => day(Number(m[1]), Number(m[2])))
    || find(`(?:am\\s+|(?:${WEEKDAYS.join('|')}|mo|di|mi|do|fr|sa|so)\\.?,?\\s+)(\\d{1,2})\\.(\\d{1,2})(?![\\d.:]|\\s*(?:uhr|€|%))`, (m) => day(Number(m[1]), Number(m[2])))
    || find(`${pre}(\\d{1,2})\\.?\\s?(${MONTHS.join('|')})${R}\\.?(?:\\s(\\d{4})${R})?`, (m) => day(Number(m[1]), MONTHS.findIndex((x) => new RegExp(`^(?:${x})$`, 'iu').test(m[2])) + 1, m[3]))
    || find(`(übermorgen|heute|(?<!(?:am|jeden|guten|diesen)\\s)morgen)${R}`, (m) => { date = addDays(now, { heute: 0, morgen: 1 }[m[1].toLowerCase()] ?? 2); return true; })
    || find(`(?<!(?:jeden|jeder|jede)\\s)(?:am\\s+)?(?:(?:nächsten|kommenden|diesen)\\s+)?(${WEEKDAYS.join('|')})${R}`, (m) => { date = addDays(now, ((WEEKDAYS.indexOf(m[1].toLowerCase()) - parse(now).getDay() + 6) % 7) + 1); return true; });
  const clock = (h, min) => { if (h > 23 || min > 59) return false; time = `${pad(h)}:${pad(min)}`; return true; };
  // Von-bis-Zeiten bleiben im Titel stehen, es gibt nur eine Uhrzeit
  const alone = '(?!\\s*(?:-|–|bis)\\s*\\d)';
  if (!/\d\s*(?:uhr\s*)?(?:-|–|bis)\s*\d/i.test(rest)) find(`(?:um\\s+)?(\\d{1,2}):(\\d{2})(?!\\d)(?:\\s*uhr${R})?${alone}`, (m) => clock(Number(m[1]), Number(m[2])))
    || find(`(?:um\\s+)?(\\d{1,2})(?:\\.(\\d{2}))?\\s*uhr${R}(?:\\s(\\d{2})(?![\\d.]))?`, (m) => clock(Number(m[1]), Number(m[2] || m[3] || 0)))
    || find(`um\\s+(\\d{1,2})(?:\\.(\\d{2}))?(?![\\d.:€%]|\\s*(?:€|euro))${R}`, (m) => clock(Number(m[1]), Number(m[2] || 0)));
  if (!date && !time) return null;
  const title = rest.replace(/\s+/g, ' ').replace(/\s+([,.])/g, '$1').replace(/^[\s,–-]+|[\s,–-]+$/g, '');
  return { title: title || String(text).trim(), date, time };
}

// Die Wecker reichen 90 Tage und werden beim Öffnen erneuert. Wer 6 Wochen nicht öffnet, wird erinnert.
export function openReminder(list, now = Date.now()) {
  if (!list.some((a) => a.kind === 'alarm')) return null;
  const d = new Date(now);
  return { key: 'oeffnen', at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 42, 18).getTime(), kind: 'reminder', title: 'Bitte einmal den Dienstkalender öffnen', note: 'Beim Öffnen werden deine Wecker neu gestellt.' };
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
      if (work || bday || family) items.push({ date: o.date, time: o.item.time || '', title: o.title, kind: o.item.kind, ...(cfg.notes && o.detail ? { detail: o.detail } : {}) });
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

// Was hat sich in einem geteilten Plan seit dem letzten Öffnen geändert, ab heute?
// { days: { Tag: was vorher dort stand (wie planDay) }, months: [neu eingetragene Monate] }
// seen: noch nicht angesehene Änderungen von früher; der älteste Stand zählt, bis der Tag angesehen wurde.
export function planChanges(old, plan, seen = null, from = today()) {
  const timed = (p) => p.types.some((t) => t.start), times = timed(old) && timed(plan);
  const sig = ({ shifts, items }) => JSON.stringify([shifts.map((t) => [t.short, t.name, times ? fullTimes(t) : '']).sort(), items.map((x) => [x.time, x.title, x.detail || '']).sort()]);
  const months = (p) => new Set(Object.keys(p.days).map((d) => d.slice(0, 7)));
  const before = months(old), fresh = new Set([...(seen?.months || []), ...[...months(plan)].filter((m) => !before.has(m) && m + '-31' >= from)]);
  const all = new Set([...Object.keys(old.days), ...Object.keys(plan.days), ...old.items.map((x) => x.date), ...plan.items.map((x) => x.date), ...Object.keys(seen?.days || {})]);
  const days = {};
  for (const d of [...all].sort()) {
    if (d < from || (d > old.to && !seen?.days[d]) || fresh.has(d.slice(0, 7))) continue;
    const was = seen?.days[d] || planDay(old, d);
    if (sig(was) !== sig(planDay(plan, d))) days[d] = { shifts: was.shifts, items: was.items };
  }
  return { days, months: [...fresh].filter((m) => m >= from.slice(0, 7) && months(plan).has(m)).sort() };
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

// Für das Monats-Widget: { until: letzter Monat, months: { Tag: [Kürzel, Farbe, Schrift, Urlaub] } }, dieser Monat und die nächsten zwei
export function widgetMonths(plan, from = today()) {
  const start = from.slice(0, 7), until = nextMonth(start, 2), months = {};
  for (let d = start + '-01'; d.slice(0, 7) <= until; d = addDays(d, 1)) {
    const { shifts } = planDay(plan, d), main = shifts.find((t) => isVacation(t)) || shifts[0];
    if (main) months[d] = [(main.short || main.name) + (shifts.length > 1 && !isVacation(main) && shifts.slice(1).some((t) => shortTimes(t).length) ? '+' : ''), main.color, main.textColor, isVacation(main) ? 1 : 0];
  }
  return { until, months };
}

// ---------- Zusammenführen zweier Stände (zwei Geräte) ----------

// Tage und Einträge tragen je ihre eigene Zeit (updated). Diese Teile bekommen sie über data.stamps.
const SECTIONS = ['types', 'settings', 'shares', 'received', 'taskLabels'];
export const sectionKeys = (data) => Object.fromEntries(SECTIONS.map((k) => [k, JSON.stringify(k === 'received' ? (data[k] || []).map((r) => r.code) : data[k])]));
// stampsAt zeigt, ob die Zeiten noch stimmen: eine ältere App-Version schreibt nur data.updated fort
const stampOf = (data, k) => (data.stamps && data.stampsAt === data.updated ? data.stamps[k] || 0 : data.updated || 0);

// Vor dem Speichern: geänderte Teile bekommen die Zeit von jetzt. before: sectionKeys vom letzten Mal
export function stampSections(data, before, now = Date.now()) {
  const keys = sectionKeys(data);
  data.stamps = Object.fromEntries(SECTIONS.map((k) => [k, keys[k] === before[k] ? stampOf(data, k) : now]));
  data.updated = data.stampsAt = now;
  return keys;
}

// Nach Rückgängig oder Wiederherstellen gilt der alte Stand als neu geändert, sonst holt der Abgleich alles wieder zurück
export function stampReplaced(before, data, now = Date.now()) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const d of new Set([...Object.keys(before.days), ...Object.keys(data.days)])) if (!same(before.days[d], data.days[d])) getDay(data, d, true).updated = now;
  for (const id of new Set([...Object.keys(before.items), ...Object.keys(data.items)])) {
    if (!same(before.items[id], data.items[id])) data.items[id] = data.items[id] ? { ...data.items[id], updated: now } : { id, deleted: true, updated: now };
  }
}

// first: Dieses Gerät meldet sich zum ersten Mal an. Dann gelten Schichtarten, Einstellungen und Codes aus dem Konto,
// auch wenn hier schon etwas eingerichtet wurde.
export function merge(local, remote, { first = false } = {}) {
  let days = local.days;
  const out = { ...remote };
  if (first) {
    const key = (t) => String(t.short || t.name || '').trim().toLowerCase();
    const byKey = new Map(remote.types.map((t) => [key(t), t.id])), ids = new Set(remote.types.map((t) => t.id));
    const used = new Set(Object.values(local.days).flatMap((d) => d.entries.map((e) => e.type)));
    const swap = new Map(), extra = [];
    for (const t of local.types) {
      if (ids.has(t.id)) continue;
      if (byKey.has(key(t))) swap.set(t.id, byKey.get(key(t)));
      else if (used.has(t.id) || !String(t.id).startsWith('std-')) extra.push(t); // unbenutzte Standard-Dienste braucht das Konto nicht
    }
    const to = (id) => swap.get(id) || id;
    out.types = [...remote.types, ...extra.map((t) => ({ ...t, extras: (t.extras || []).map(to) }))];
    days = Object.fromEntries(Object.entries(local.days).map(([d, day]) => [d, { ...day, entries: day.entries.map((e) => ({ ...e, type: to(e.type), ...(e.auto ? { auto: to(e.auto) } : {}) })) }]));
    const codes = new Set(remote.received.map((r) => r.code));
    out.received = [...remote.received, ...local.received.filter((r) => !codes.has(r.code))];
  } else for (const k of SECTIONS) out[k] = stampOf(remote, k) > stampOf(local, k) ? remote[k] : local[k];
  const pick = (a, b) => (!a ? b : !b ? a : (b.updated || 0) > (a.updated || 0) ? b : a);
  const map = (a = {}, b = {}) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, pick(a[k], b[k])]));
  out.days = map(days, remote.days);
  out.items = map(local.items, remote.items);
  out.stamps = Object.fromEntries(SECTIONS.map((k) => [k, first ? stampOf(remote, k) : Math.max(stampOf(remote, k), stampOf(local, k))]));
  out.updated = out.stampsAt = Math.max(remote.updated || 0, local.updated || 0);
  return out;
}

// ---------- Zeiten im Kalender ----------

// Kurze Arbeitszeiten für das Farbfeld: ['7–13', '16:30–20']. Leer bei Urlaub, Zeitausgleich und
// Nachtdienstguthaben: deren Zeiten sind nur eine Gutschrift.
export function shortTimes(t) {
  if (!t?.start || !t.end || t.start === t.end || ['urlaub', 'za'].includes(t.group) || /nachtdienstguthaben/i.test(t.name) || /^ng$/i.test(t.short || '')) return [];
  const f = (x) => { const [h, m] = x.split(':'); return Number(h) + (m === '00' ? '' : ':' + m); };
  return [f(t.start) + '–' + f(t.end), ...(t.start2 && t.end2 && t.start2 !== t.end2 ? [f(t.start2) + '–' + f(t.end2)] : [])];
}
// Volle Uhrzeiten: „07:00–13:00 / 16:30–20:00“
export const fullTimes = (t) => (t?.start && t.end && t.start !== t.end ? `${t.start}–${t.end}${t.start2 && t.end2 ? ` / ${t.start2}–${t.end2}` : ''}` : '');

// ---------- Dienst verschieben oder tauschen ----------

// Dienste eines Tages, die man tauschen kann (Einträge aus dem Dienstplan, keine automatischen Gutschriften)
export const movable = (data, date) => getDay(data, date).entries.filter((e) => !e.auto && ROSTER.includes(typeById(data, e.type)?.group) && !/nachtdienstguthaben/i.test(typeById(data, e.type).name));

// entryId wandert von from nach to; otherId (ein Dienst am Zieltag) kommt dafür zurück. Aufgaben und Zusatzstunden gehen mit.
export function moveEntry(data, from, to, entryId, otherId = '') {
  if (from === to) return false;
  const take = (date, id) => {
    const day = getDay(data, date, true), e = day.entries.find((x) => x.id === id);
    if (!e) return [];
    const alone = !day.entries.some((x) => x !== e && x.type === e.type);
    // aus Shifter übernommene Gutschriften sind nicht als automatisch markiert, gehören aber dazu
    const extras = alone ? day.entries.filter((x) => x !== e && (x.auto ? x.auto === e.type : (typeById(data, e.type)?.extras || []).includes(x.type))) : [];
    day.entries = day.entries.filter((x) => x !== e && !extras.includes(x));
    return [e, ...extras];
  };
  const mine = take(from, entryId), theirs = otherId ? take(to, otherId) : [];
  if (!mine.length) return false;
  const put = (date, list) => {
    const day = getDay(data, date, true);
    list.forEach((e, i) => { if (!i || !day.entries.some((x) => x.type === e.type)) day.entries.push(e); });
    day.updated = Date.now();
  };
  put(to, mine);
  put(from, theirs);
  return true;
}

// ---------- Stundenkonto ----------

const monthEnd = (m) => iso(new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0, 12));
export const nextMonth = (m, n = 1) => iso(new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1, 12)).slice(0, 7);

// settings.hours: { from: 'JJJJ-MM', carry, target, months: { 'JJJJ-MM': soll } } in Minuten.
// Ergebnis für einen Monat: { target, actual, diff, total }. Monate ohne Einträge zählen nicht: da fehlt nur der Plan.
export function hoursAccount(data, month) {
  const h = data.settings?.hours;
  if (!h?.from || !h.target || month < h.from) return null;
  let total = h.carry || 0, last;
  for (let m = h.from; m <= month; m = nextMonth(m)) {
    const s = statistics(data, m + '-01', monthEnd(m)), target = h.months?.[m] ?? h.target;
    last = { target, actual: s.total, diff: s.count ? s.total - target : 0, planned: !!s.count };
    total += last.diff;
  }
  return { ...last, total };
}
