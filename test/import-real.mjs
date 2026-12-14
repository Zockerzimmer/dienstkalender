// Prüft den Import gegen eine echte Sicherung: node test/import-real.mjs <datei>
// Gibt nur Zahlen aus; die Daten selbst bleiben in der Datei.
import { DatabaseSync } from 'node:sqlite';
import { convert, RAW_QUERIES } from '../web/js/import.js';
import { statistics, upcomingAlarms, overdueTodos, fmtHours, itemsBetween } from '../web/js/core.js';

const db = new DatabaseSync(process.argv[2], { readOnly: true });
const raw = Object.fromEntries(Object.entries(RAW_QUERIES).map(([k, q]) => [k, db.prepare(q).all()]));
const now = '2026-12-14';
const { data, report } = convert(raw, now);

console.log('Schichtarten', report.types, '| Tage', report.days, '| Serien', report.series.length,
  '| Geburts-/Todestage', report.persons, '| Einzeltermine', report.oneTime, '| unsicher', report.unsure.length, '| übersprungen', report.skipped);
const by = {};
for (const s of report.series) by[`${s.repeat}${s.active ? '' : ' (beendet)'}`] = (by[`${s.repeat}${s.active ? '' : ' (beendet)'}`] || 0) + 1;
console.log(by);
for (const [a, b] of [['2026-11-01', '2026-11-30'], ['2026-12-01', '2026-12-31']]) {
  const s = statistics(data, a, b);
  console.log(a.slice(0, 7), 'gesamt', fmtHours(s.total), s.count, 'Einträge | Nächte', s.nights);
  console.log('  ' + s.rows.map((r) => `${r.type.short}:${r.count}/${fmtHours(r.minutes)}`).join('  '));
}
console.log('überfällige ToDos nach Import:', overdueTodos(data, now).length);
console.log('ToDos nächste 31 Tage:', itemsBetween(data, now, '2027-01-14').filter((o) => o.item.kind === 'todo').length);
console.log('Wecker nächste 60 Tage:', upcomingAlarms(data, new Date(now + 'T00:00').getTime()).length);
console.log('Größe JSON:', Math.round(JSON.stringify(data).length / 1024), 'KB');
