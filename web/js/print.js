// Ein Monat als A4-Blatt, für „Drucken“ in der App und im Browser. Bekommt nur einen Plan aus buildShare: Privates ist nie dabei.
import * as C from './core.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const color = (c, f) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : f);

export function printHtml(plan, month) {
  const first = C.parse(month + '-01'), lead = (first.getDay() + 6) % 7;
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((lead + count) / 7) * 7 }, (_, i) => {
    const n = i - lead + 1;
    if (n < 1 || n > count) return '<td class="empty"></td>';
    const date = `${month}-${C.pad(n)}`, hol = C.holiday(date), { shifts, items } = C.planDay(plan, date);
    return `<td class="${i % 7 > 4 || hol ? 'we' : ''}"><b>${n}</b>${hol ? `<small>${esc(hol)}</small>` : ''}${shifts.map((t) => (C.isVacation(t) ? '<div class="pshift vac">🌴 Urlaub</div>'
      : `<div class="pshift" style="background:${color(t.color, '#dddddd')};color:${color(t.textColor, '#000000')}">${esc(t.short || t.name)}${C.shortTimes(t).length ? `<span>${esc(C.fullTimes(t))}</span>` : ''}</div>`)).join('')}${items.map((x) => `<small>${esc(x.time)} ${esc(x.title)}</small>`).join('')}</td>`;
  });
  const rows = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(`<tr>${cells.slice(i, i + 7).join('')}</tr>`);
  return `<h1>${esc(first.toLocaleDateString('de-AT', { month: 'long', year: 'numeric' }))}<span>${esc(plan.owner || 'Dienstplan')}</span></h1>
    <table class="${rows.length > 5 ? 'six' : ''}"><tr>${['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'].map((d) => `<th>${d}</th>`).join('')}</tr>${rows.join('')}</table>
    <p>Stand: ${esc(new Date(plan.updated).toLocaleDateString('de-AT', { day: 'numeric', month: 'long', year: 'numeric' }))}</p>`;
}

// Ein Monat mit Stunden zum Vergleichen mit der Abrechnung, A4 hoch. Nur für die eigenen Daten.
export function reportHtml(data, month, name = '') {
  const first = C.parse(month + '-01'), days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const s = C.statistics(data, month + '-01', `${month}-${C.pad(days)}`), account = C.hoursAccount(data, month), soll = data.settings.soll?.[month];
  const diff = (m) => (m > 0 ? '+' : m < 0 ? '−' : '±') + C.fmtHours(Math.abs(m));
  let extra = 0, early = 0, rows = '';
  for (let n = 1; n <= days; n++) {
    const date = `${month}-${C.pad(n)}`, hol = C.holiday(date), wd = C.parse(date).getDay();
    C.getDay(data, date).entries.forEach((e, i) => {
      const t = C.typeById(data, e.type);
      if (!t) return;
      extra += e.overtime || 0; early += e.early || 0;
      rows += `<tr class="${wd === 0 || wd === 6 || hol ? 'we' : ''}"><td>${i ? '' : esc(C.parse(date).toLocaleDateString('de-AT', { weekday: 'short', day: 'numeric', month: 'numeric' }))}</td><td><b>${esc(t.short)}</b> ${t.name === t.short ? '' : esc(t.name)}${hol && !i ? ` <i>${esc(hol)}</i>` : ''}</td><td>${C.shortTimes(t).length ? esc(C.fullTimes(t)) : ''}</td><td>${[e.overtime && `+${e.overtime} Min.`, e.early && `−${e.early} Min.`].filter(Boolean).join(' ')}</td><td>${C.fmtHours(C.entryMinutes(data, e))}</td></tr>`;
    });
  }
  const line = (label, value) => `<tr><td>${label}</td><td>${value}</td></tr>`;
  return `<div class="report"><h1>${esc(first.toLocaleDateString('de-AT', { month: 'long', year: 'numeric' }))}<span>Stunden${name ? ' · ' + esc(name) : ''}</span></h1>
    <table class="days"><tr><th>Tag</th><th>Dienst</th><th>Zeit</th><th>Mehrzeit</th><th>Stunden</th></tr>${rows || '<tr><td colspan="5">Nichts eingetragen.</td></tr>'}<tr><th colspan="3">Gesamt</th><th>${[extra && `+${extra} Min.`, early && `−${early} Min.`].filter(Boolean).join(' ')}</th><th>${C.fmtHours(s.total)}</th></tr></table>
    <div class="sums"><table><tr><th>Art</th><th>Anzahl, Stunden</th></tr>${s.rows.map((r) => line(esc(r.type.short || r.type.name), `${r.count} × · ${C.fmtHours(r.minutes)}`)).join('')}</table>
    <table><tr><th>Übersicht</th><th></th></tr>${line('Nachtdienste', s.nights)}${line('Wochenendtage mit Dienst', s.weekends)}${line('Feiertage mit Dienst', s.holidayDuty)}${account?.planned ? line('Sollstunden', C.fmtHours(account.target)) + line('Plus oder Minus', diff(account.diff)) + line('Stundenkonto am Monatsende', diff(account.total)) : ''}${soll ? line('Laut ausgedrucktem Plan', C.fmtHours(Math.round(soll * 60))) + line('Unterschied dazu', diff(s.total - Math.round(soll * 60))) : ''}</table></div>
    <p>Eigene Aufzeichnung aus der App Dienstkalender vom ${esc(new Date().toLocaleDateString('de-AT', { day: 'numeric', month: 'long', year: 'numeric' }))}, keine offizielle Abrechnung.</p></div>`;
}
