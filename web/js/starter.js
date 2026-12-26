// Standard-Dienste für den Anfang, ohne Wecker. Urlaub und Zeitausgleich haben keine Stunden: die hängen vom Stundenausmaß ab.
import { spanMinutes } from './core.js';

// Kürzel, Name, Gruppe, Zeit, 2. Teil, unbezahlte Pause (Min.), Farbe, Schriftfarbe, Stunden in Minuten (nur wenn sie von der Zeit abweichen)
const ROWS = [
  ['Bio', 'Bio', 'dienst', '08:00-10:00', '', 0, '#f49ac2', '#000000'],
  ['H2', 'H2', 'dienst', '08:00-20:00', '', 120, '#00aeef', '#000000'],
  ['10 Lochau', '10 Lochau', 'dienst', '07:30-11:30', '13:00-20:00', 60, '#c1a6db', '#000000'],
  ['H1 Lochau', 'H1 Lochau', 'dienst', '07:00-19:00', '', 120, '#896f9b', '#000000'],
  ['10', '10', 'dienst', '08:00-11:30', '13:00-20:00', 30, '#c1a6db', '#000000'],
  ['G', 'G', 'dienst', '07:00-12:30', '16:30-20:00', 15, '#ae795a', '#000000'],
  ['GD', 'GD', 'dienst', '07:00-13:00', '13:30-16:15', 15, '#99ddf8', '#000000'],
  ['PN', 'Bereitschaftsdienst', 'dienst', '19:45-07:15', '', 0, '#434343', '#e4df00'],
  ['NG', 'Nachtdienstguthaben', 'dienst', '03:00-05:00', '', 0, '#cccccc', '#fff200'],
  ['Termin', 'Termin', 'termin', '', '', 0, '#ed1c24', '#8dc73f'],
  ['Arzt', 'Arzt', 'arzt', '', '', 0, '#fe4265', '#fff200'],
  ['frei', 'frei', 'frei', '', '', 0, '#d1f3f5', '#f6989d'],
  ['krank', 'krank', 'krank', '', '', 0, '#fff200', '#ed1c24'],
  ['Indiv.', 'Individuelle Schicht', 'sonstiges', '', '', 0, '#c6d7ec', '#000000'],
  ['U', 'Urlaub', 'urlaub', '', '', 0, '#39b54a', '#ed1c24'],
  ['U am WE/FT', 'U am WE/FT', 'urlaub', '', '', 0, '#8dc73f', '#ed1c24'],
  ['WFrei', 'Wunschfrei', 'wunschfrei', '', '', 0, '#e3f4e7', '#ed1c24'],
  ['ZA', 'Zeitausgleich', 'za', '', '', 0, '#fffef4', '#ed1c24'],
  ['Feiertag', 'Feiertag', 'feiertag', '', '', 0, '#ffed94', '#ed1c24'],
  ['FB', 'Fortbildung', 'fortbildung', '08:00-16:30', '', 30, '#f7941d', '#000000'],
  ['TS/FB', 'Team- & Fallbespr.', 'team', '12:45-13:45', '', 0, '#fea0b2', '#000000'],
  ['V2', 'V2', 'dienst', '08:00-13:00', '', 15, '#d9cae9', '#000000'],
  ['V3', 'V3', 'dienst', '07:00-13:00', '', 15, '#00aeef', '#000000'],
  ['V4', 'V4', 'dienst', '07:00-12:15', '', 15, '#f7bb80', '#000000'],
  ['G0 (Pf0)', 'G0 (Pf0)', 'dienst', '07:15-13:00', '16:00-19:00', 15, '#f49ac2', '#000000'],
  ['KD', 'KD', 'dienst', '07:00-16:00', '', 45, '#f7941d', '#000000'],
  ['EF', 'EF', 'dienst', '10:00-20:00', '', 45, '#f7bb80', '#000000'],
  ['F', 'F', 'dienst', '08:00-15:45', '', 45, '#00aeef', '#000000'],
  ['A3', 'A3', 'dienst', '09:00-12:00', '12:30-17:30', 0, '#bc8dbf', '#000000'],
  ['AR', 'AR', 'dienst', '07:00-13:00', '17:30-20:00', 15, '#7bcdc8', '#000000'],
  ['G8', 'G8', 'dienst', '07:00-13:00', '18:00-20:00', 15, '#fdc68a', '#000000'],
  ['AT', 'AT Aktivierung', 'dienst', '08:00-13:00', '16:15-19:00', 15, '#a0410d', '#000000'],
  ['BL', 'BL', 'dienst', '19:45-07:15', '', 0, '#666666', '#fff200'],
  ['LN', 'LN', 'dienst', '20:00-07:00', '', 0, '#434343', '#fff200'],
  ['HD', 'HD', 'dienst', '12:00-20:00', '', 30, '#f9a58b', '#000000'],
  ['G1', 'G1', 'dienst', '07:00-13:00', '16:30-20:00', 15, '#a36209', '#000000'],
  ['FD', 'FD', 'dienst', '10:00-20:00', '', 45, '#0054a6', '#000000'],
  ['ED', 'ED', 'dienst', '09:30-20:00', '', 45, '#440e62', '#ffffff'],
  ['AP', 'AP', 'dienst', '08:00-17:00', '', 60, '#92278f', '#000000'],
  ['NA', 'NA', 'dienst', '14:30-20:00', '', 30, '#ac6a6d', '#000000'],
  ['CD', 'CD', 'dienst', '11:30-20:00', '', 30, '#ed145b', '#434343'],
  ['ME', 'Medi', 'dienst', '07:00-12:45', '', 15, '#00aeef', '#000000'],
  ['P1', 'P1 Hausw.', 'dienst', '07:00-12:45', '16:30-18:30', 15, '#4d90ac', '#000000'],
  ['Aa', 'Aa', 'dienst', '09:00-12:15', '14:30-18:30', 15, '#39b54a', '#000000'],
];

const key = (s) => String(s || '').trim().toLowerCase();

export function starterTypes() {
  const list = ROWS.map(([short, name, group, time, time2, breakMin, color, textColor, hours]) => {
    const [start = '', end = ''] = time.split('-'), [start2 = '', end2 = ''] = time2.split('-');
    const t = { id: 'std-' + key(short).replace(/[^a-z0-9]+/g, '-'), short, name, group, start, end, start2, end2, breakMin, breaks: [], color, textColor, alarms: [], extras: [], taskTemplate: [] };
    t.hours = hours ?? spanMinutes(t);
    return t;
  });
  // Nachtdienste bekommen das Nachtdienstguthaben automatisch dazu
  for (const t of list) if (t.group === 'dienst' && t.start && t.end < t.start) t.extras = ['std-ng'];
  return list;
}

// Standard-Dienste, deren Kürzel es noch nicht gibt. Ein vorhandenes NG wird weiterverwendet.
export function missingStarter(data) {
  const have = new Map(data.types.map((t) => [key(t.short || t.name), t.id]));
  return starterTypes().filter((t) => !have.has(key(t.short))).map((t) => ({ ...t, extras: t.extras.map((x) => have.get('ng') || x) }));
}
