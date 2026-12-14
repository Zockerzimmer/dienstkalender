// Übernahme einer Shifter-Sicherung (SQLite). Die Datenbank wird außerhalb gelesen
// (Android bzw. Node) und kommt hier als { types, days, name } mit Rohzeilen an.
import { emptyData, uid, iso, parse, addDays, diffDays, minutes, today, spanMinutes } from './core.js';

export const RAW_QUERIES = {
  types: 'SELECT * FROM tablaTurnos ORDER BY codigoSecuencial',
  days: 'SELECT fecha,turno1,turno2,alarma1,alarma2,alarma1T2,alarma2T2,notas,notificacion,hora,notificacionDiaAntes,notificacion2,hora2,notificacion2DiaAntes,horasExtraT1,horasExtraT2,salidaAnticipadaT1,salidaAnticipadaT2,icono FROM dias ORDER BY fecha',
  name: 'SELECT nombre FROM nombreCalendario LIMIT 1',
};

// Monat ist in der Sicherung 0-basiert.
export function decodeDate(v) {
  const n = Number(v);
  const y = Math.floor(n / 10000), m = Math.floor((n % 10000) / 100), d = n % 100;
  if (y < 2000 || m > 11 || d < 1) return null;
  const dt = new Date(y, m, d, 12);
  return dt.getMonth() === m ? iso(dt) : null;
}

const hex = (v) => '#' + ((Number(v) >>> 0) & 0xffffff).toString(16).padStart(6, '0');
const time = (s) => (/^\d{1,2}:\d{2}$/.test(s || '') ? s.padStart(5, '0') : '');

export function groupFor(name, short) {
  const s = `${name} ${short}`.toLowerCase();
  const rules = [
    [/urlaub|u am we/, 'urlaub'], [/wunschfrei/, 'wunschfrei'], [/^frei\b/, 'frei'], [/fortbildung/, 'fortbildung'],
    [/team/, 'team'], [/zeitausgleich/, 'za'], [/feiertag/, 'feiertag'], [/krank/, 'krank'], [/arzt/, 'arzt'],
    [/termin/, 'termin'], [/individuelle/, 'sonstiges'],
  ];
  return rules.find(([re]) => re.test(s))?.[1] || 'dienst';
}

function convertType(r) {
  const short = (r.abreviatura || '').trim() || (r.texto || '').trim();
  const name = (r.texto || short).trim();
  const group = groupFor(name, short);
  const t = {
    id: 'sh' + r._id, name, short: short || name, group,
    start: time(r.horaInicio1), end: time(r.horaFinal1),
    start2: r.turnoPartido ? time(r.horaInicio2) : '', end2: r.turnoPartido ? time(r.horaFinal2) : '',
    breakMin: Number(r.tiempoDescanso) || 0, breaks: [],
    color: hex(r.color), textColor: hex(r.colorTexto),
    alarms: [], extras: [], taskTemplate: [],
  };
  if (t.start === t.end && !t.start2) { t.start = ''; t.end = ''; }
  const manual = minutes(time(r.tiempoTurno));
  t.hours = manual ?? spanMinutes(t);
  if (r.alarma && time(r.horaAlarma)) t.alarms.push({ id: 'a1', anchor: 'fixed', time: time(r.horaAlarma), offset: 0, dayBefore: !!r.alarmaDiaAntes, note: '', on: true });
  if (r.alarma2 && time(r.horaAlarma2)) t.alarms.push({ id: 'a2', anchor: 'fixed', time: time(r.horaAlarma2), offset: 0, dayBefore: !!r.alarma2DiaAntes, note: '', on: true });
  return t;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', apos: "'" };
export const plain = (html) => html.replace(/<[^>]*>/g, '')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&(\w+);/g, (m, n) => ENT[n] ?? m)
  .replace(/\s+/g, ' ').trim();

// Nur Fett/Kursiv/Unterstrichen behalten, alles andere raus.
export function cleanLine(html) {
  const open = [];
  let out = '';
  for (const part of html.split(/(<[^>]*>)/)) {
    const m = part.match(/^<\s*(\/)?\s*([a-z0-9]+)/i);
    if (!m) { out += part.replace(/</g, '&lt;'); continue; }
    const tag = m[2].toLowerCase();
    if (!['b', 'i', 'u'].includes(tag)) continue;
    if (!m[1]) { open.push(tag); out += `<${tag}>`; }
    else if (open.includes(tag)) { let x; do { x = open.pop(); out += `</${x}>`; } while (x !== tag); }
  }
  while (open.length) out += `</${open.pop()}>`;
  let prev;
  do { prev = out; out = out.replace(/<(b|i|u)>(\s*)<\/\1>/g, '$2').replace(/<\/(b|i|u)><\1>/g, ''); } while (out !== prev);
  return out.trim();
}

// Zeilen einer Notiz; Formatierung über Zeilenumbrüche hinweg wird je Zeile geschlossen.
export function noteLines(html) {
  const lines = [];
  let open = [];
  for (const raw of (html || '').replace(/\r?\n/g, '').split(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/i)) {
    const line = open.map((t) => `<${t}>`).join('') + raw;
    for (const m of raw.matchAll(/<(\/)?([biu])>/gi)) {
      if (m[1]) { const i = open.lastIndexOf(m[2]); if (i >= 0) open.splice(i, 1); } else open.push(m[2]);
    }
    const c = cleanLine(line);
    if (plain(c)) lines.push(c);
  }
  return lines;
}

const bare = (line) => plain(line).replace(/^[+\s]+/, '').replace(/^(?:\p{Extended_Pictographic}|️|‍|\s)+/u, '');
const PREFIX = /^!\s*(v\s*\.?\s*jl?|v\s*\.?\s*j|jl|j|mtl|m)\s*\.?\s*(:|(?=\s))/i;
const PERSON = /^(geb|gest)\s*\./i;

export function prefixRule(text) {
  const m = bare(text).match(PREFIX);
  if (!m) return null;
  const p = m[1].toLowerCase().replace(/[\s.]/g, '');
  if (p.startsWith('v')) return 'quarterly';
  return p.startsWith('j') ? 'yearly' : 'monthly';
}

// Blöcke an Zeilen trennen, die nur aus "+" bestehen.
export function blocks(lines) {
  const out = [[]];
  for (const l of lines) {
    if (/^\++$/.test(plain(l).replace(/\s/g, ''))) out.push([]);
    else out[out.length - 1].push(l);
  }
  return out.filter((b) => b.length);
}

// Zeilen mit "Geb."/"Gest." aus normalen Blöcken herauslösen.
function splitPersons(block) {
  if (prefixRule(block[0])) return [block];
  const rest = [], persons = [];
  let current = null;
  for (const line of block) {
    if (PERSON.test(bare(line))) persons.push((current = [line]));
    else if (current && (/^\s/.test(plain_keep(line)) || /^(geb|gest|v\.|\d)/i.test(bare(line)))) current.push(line);
    else { current = null; rest.push(line); }
  }
  return [...(rest.length ? [rest] : []), ...persons];
}
const plain_keep = (l) => l.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/g, ' ');

const titleOf = (line) => bare(line).replace(PREFIX, '').replace(/^[\s:.+]+/, '').trim() || bare(line);
const words = (s) => s.toLowerCase().replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 1);

function seriesKey(kind, rule, title, date) {
  const w = words(title);
  if (kind === 'birthday' || kind === 'memorial') {
    const name = w.filter((x) => !['geb', 'gest'].includes(x)).slice(0, 1).join(' ');
    return `${kind}|${date.slice(5)}|${name}`;
  }
  // Wortanfänge vergleichen: "Feuerlöscher Kontrolle" = "Feuerlöscher kontrollieren"
  const base = w.slice(0, 2).map((x) => x.slice(0, 5)).join(' ') || title;
  if (rule === 'yearly') return `y|${date.slice(5, 7)}|${base}`;
  return `${rule}|${base}`;
}

const periodOf = (rule, date) => (rule === 'yearly' ? date.slice(0, 4)
  : rule === 'monthly' ? date.slice(0, 7)
    : date.slice(0, 4) + 'Q' + Math.floor((Number(date.slice(5, 7)) - 1) / 3));

const mode = (arr) => {
  const c = new Map();
  for (const v of arr) c.set(v, (c.get(v) || 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1])[0];
};

// Regel aus den letzten Vorkommen ableiten: fester Tag oder n-ter Wochentag.
function anchor(dates) {
  const recent = dates.slice(-8);
  const [dom, domN] = mode(recent.map((d) => parse(d).getDate()));
  const [wd, wdN] = mode(recent.map((d) => { const x = parse(d); return `${x.getDay()}-${Math.ceil(x.getDate() / 7)}`; }));
  if (recent.length >= 3 && wdN >= recent.length * 0.7 && wdN > domN) {
    const [day, nth] = wd.split('-').map(Number);
    return { weekday: { day, nth }, sure: true };
  }
  return { dom, sure: recent.length < 2 || domN >= recent.length * 0.6 };
}

const PERIOD_DAYS = { monthly: 31, quarterly: 92, yearly: 366 };

export function convert(raw, now = today()) {
  const data = emptyData();
  const report = { types: 0, days: 0, series: [], oneTime: 0, persons: 0, unsure: [], skipped: [] };
  data.types = raw.types.map(convertType);
  report.types = data.types.length;
  const byShifterId = new Map(raw.types.map((r) => [Number(r._id), 'sh' + r._id]));
  const groups = new Map();

  for (const r of raw.days) {
    const date = decodeDate(r.fecha);
    if (!date) { report.skipped.push(String(r.fecha)); continue; }
    const day = { entries: [], note: '', reminders: [], updated: 1 };

    for (const slot of [1, 2]) {
      const id = byShifterId.get(Number(r['turno' + slot]));
      if (!id) continue;
      const t = data.types.find((x) => x.id === id);
      const e = { id: uid(), type: id, tasks: [] };
      // 0 = Wecker an diesem Tag ausgeschaltet
      const off = [];
      if (r[slot === 1 ? 'alarma1' : 'alarma1T2'] === 0) off.push('a1');
      if (r[slot === 1 ? 'alarma2' : 'alarma2T2'] === 0) off.push('a2');
      if (off.length && t.alarms.length) e.alarmsOff = off;
      const over = Number(r['horasExtraT' + slot]) || 0;
      const early = Number(r['salidaAnticipadaT' + slot]) || 0;
      if (over) e.overtime = over;
      if (early) e.early = early;
      day.entries.push(e);
    }

    const lines = noteLines(r.notas);
    for (const block of blocks(lines).flatMap(splitPersons)) {
      const head = bare(block[0]);
      const rule = prefixRule(block[0]);
      const person = head.match(PERSON) || (rule === 'yearly' && titleOf(block[0]).match(/(?:^|\s)(geb|gest)\s*\./i));
      const detail = block.join('<br>');
      let kind, repeat;
      if (person) { kind = person[1].toLowerCase() === 'gest' ? 'memorial' : 'birthday'; repeat = 'yearly'; }
      else if (rule) { kind = 'todo'; repeat = rule; }
      else {
        const id = uid();
        data.items[id] = { id, kind: 'event', title: titleOf(block[0]), detail, date, repeat: 'none', private: true, work: false, updated: 1 };
        report.oneTime++;
        continue;
      }
      let title = titleOf(block[0]);
      if (/^[^:]{0,3}$/.test(title) && block[1]) title = bare(block[1]);
      const key = seriesKey(kind, repeat, title, date);
      if (!groups.has(key)) groups.set(key, { kind, repeat, occ: [] });
      groups.get(key).occ.push({ date, title, detail });
    }

    // Persönliche Erinnerungen des Tages (nur künftige)
    if (date >= now) {
      const text = plain(lines.join(' · ')).slice(0, 200);
      if (r.notificacion === 1 && time(r.hora)) day.reminders.push({ id: 'r1', time: time(r.hora), dayBefore: !!r.notificacionDiaAntes, note: text, on: true });
      if (r.notificacion2 === 1 && time(r.hora2)) day.reminders.push({ id: 'r2', time: time(r.hora2), dayBefore: !!r.notificacion2DiaAntes, note: text, on: true });
    }
    if (day.entries.length || day.reminders.length) { data.days[date] = day; report.days++; }
  }

  for (const g of groups.values()) {
    g.occ.sort((a, b) => a.date.localeCompare(b.date));
    // zwei Vorkommen in derselben Periode: das zweite bleibt ein Einzeleintrag
    const perPeriod = new Map();
    for (const o of g.occ) {
      const p = periodOf(g.repeat, o.date);
      if (!perPeriod.has(p)) perPeriod.set(p, o);
      else if (perPeriod.get(p).date !== o.date) {
        const id = uid();
        data.items[id] = { id, kind: g.kind === 'todo' ? 'todo' : 'event', title: o.title, detail: o.detail, date: o.date, repeat: 'none', private: true, doneBefore: now, updated: 1 };
        report.oneTime++;
      }
    }
    const occ = [...perPeriod.values()];
    const past = occ.filter((o) => o.date <= now);
    const ref = past[past.length - 1] || occ[0];
    const last = occ[occ.length - 1].date;
    const isPerson = g.kind === 'birthday' || g.kind === 'memorial';
    const active = isPerson || diffDays(last, now) <= PERIOD_DAYS[g.repeat] * 2 + 40;
    const a = anchor(occ.map((o) => o.date));
    const id = uid();
    const overrides = {};
    for (const o of occ) overrides[o.date] = { title: o.title, detail: o.detail };
    data.items[id] = {
      // Künftige Termine ohne alte Monatsangabe wie "11/26"; die übernommenen behalten ihren Text
      id, kind: g.kind, title: ref.title.replace(/\s*\b\d{1,2}\/\d{2}\b/g, ''), detail: ref.detail.replace(/\s*\b\d{1,2}\/\d{2}\b/g, ''), date: occ[0].date, repeat: g.repeat,
      ...(a.weekday ? { weekday: a.weekday } : { dom: a.dom }),
      ruleAfter: last, ...(active ? {} : { until: last }),
      overrides, private: true, work: false,
      ...(g.kind === 'todo' ? { doneBefore: now } : {}),
      updated: 1,
    };
    if (isPerson) report.persons++;
    else {
      report.series.push({ id, title: ref.title, repeat: g.repeat, count: occ.length, last, active });
      if (!a.sure) report.unsure.push({ id, title: ref.title, repeat: g.repeat, dates: occ.slice(-4).map((o) => o.date) });
    }
  }

  // Nachtdienste bekommen die 2 Stunden Nachtdienstguthaben automatisch dazu
  const ng = data.types.find((t) => /nachtdienstguthaben/i.test(t.name));
  if (ng) for (const t of data.types) if (t.group === 'dienst' && t !== ng && t.start && minutes(t.end) <= minutes(t.start)) t.extras = [ng.id];

  report.series.sort((a, b) => a.title.localeCompare(b.title));
  return { data, report, name: raw.name?.[0]?.nombre || '' };
}
