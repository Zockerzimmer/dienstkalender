// Plan als Bild per WhatsApp weitergeben. Die Empfänger merkt sich nur dieses Gerät.
// WhatsApp erlaubt kein automatisches Senden: Die App bereitet das Bild vor, Senden tippt man selbst.
import * as C from './core.js';

const KEY = 'dk-wa';
export const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { recipients: [], hash: '' }; } catch { return { recipients: [], hash: '' }; } };
export const save = (wa) => localStorage.setItem(KEY, JSON.stringify(wa));

// Fingerabdruck der Dienste eines Monats, um Änderungen zu bemerken
export function planHash(data, month) {
  const groups = new Set(C.DEFAULT_SHARE_GROUPS);
  const parts = [];
  for (const date of Object.keys(data.days).sort()) {
    if (date.slice(0, 7) !== month) continue;
    const list = data.days[date].entries.map((e) => C.typeById(data, e.type)).filter((t) => t && groups.has(t.group)).map((t) => t.short).sort();
    if (list.length) parts.push(date + ':' + list.join(','));
  }
  let h = 5381;
  const s = parts.join('|');
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return String(h >>> 0);
}

// Wer hat einen Monat bekommen, der sich seither geändert hat? [{ recipient, months }]
export function pending(data, now = C.today(), wa = load()) {
  const current = now.slice(0, 7);
  return wa.recipients.map((r) => ({ recipient: r, months: Object.keys(r.sent || {}).filter((m) => m >= current && r.sent[m] !== planHash(data, m)) })).filter((x) => x.months.length);
}

export function markSent(data, id, month) {
  const wa = load();
  const r = wa.recipients.find((x) => x.id === id);
  if (r) { r.sent = { ...(r.sent || {}), [month]: planHash(data, month) }; save(wa); }
}

// Erinnerung („Plan geändert, senden?“) etwa 5 Minuten nach der letzten Änderung, einmal je Stand
export function reminder(data, now = C.today()) {
  const list = pending(data, now);
  if (!list.length) return null;
  const wa = load();
  const sig = list.map((x) => x.recipient.id + x.months.join()).join('|') + '|' + list.map((x) => x.months.map((m) => planHash(data, m)).join()).join();
  if (wa.alarm?.sig !== sig) { wa.alarm = { sig, at: Date.now() + 5 * 60000 }; save(wa); }
  return wa.alarm.at > Date.now() ? { key: 'wa|' + sig.length + '|' + wa.alarm.at, at: wa.alarm.at, kind: 'reminder', title: 'Dienstplan geändert', note: 'Tippe, um ihn per WhatsApp zu senden' } : null;
}

// Telefonnummer für WhatsApp: nur Ziffern mit Landesvorwahl, 0043… oder 06… werden zu 43…
export function phoneDigits(text, country = '43') {
  let d = String(text || '').replace(/[^\d+]/g, '');
  if (!d) return '';
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = country + d.slice(1);
  d = d.replace(/\D/g, '');
  return d.length >= 8 && d.length <= 15 ? d : '';
}

// Monatsbild (Dienste, Urlaub schraffiert) als PNG-Data-URL
export function monthImage(data, month, owner) {
  const groups = new Set(C.DEFAULT_SHARE_GROUPS);
  const first = C.parse(month + '-01');
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const rows = Math.ceil((lead + days) / 7);
  const W = 1080, pad = 24, head = 150, cw = (W - pad * 2) / 7, ch = 150;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = head + 60 + rows * ch + pad;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#1c1f24';
  g.textAlign = 'center';
  g.font = 'bold 56px sans-serif';
  g.fillText(first.toLocaleDateString('de-AT', { month: 'long', year: 'numeric' }), W / 2, 80);
  g.font = '34px sans-serif';
  g.fillStyle = '#69707d';
  g.fillText(owner || 'Dienstplan', W / 2, 128);
  g.font = 'bold 28px sans-serif';
  ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].forEach((d, i) => g.fillText(d, pad + cw * (i + 0.5), head + 40));
  // schraffierte Fläche für Urlaub
  const hatch = document.createElement('canvas');
  hatch.width = hatch.height = 24;
  const h = hatch.getContext('2d');
  h.fillStyle = '#c9f6ee';
  h.fillRect(0, 0, 24, 24);
  h.strokeStyle = '#6fe0cf';
  h.lineWidth = 8;
  for (const o of [-24, 0, 24]) { h.beginPath(); h.moveTo(o, 24); h.lineTo(o + 24, 0); h.stroke(); }
  const pattern = g.createPattern(hatch, 'repeat');
  for (let d = 1; d <= days; d++) {
    const date = month + '-' + String(d).padStart(2, '0');
    const i = lead + d - 1, x = pad + (i % 7) * cw, y = head + 60 + Math.floor(i / 7) * ch;
    g.fillStyle = i % 7 > 4 ? '#fdeeee' : '#f4f5f7';
    g.fillRect(x + 3, y + 3, cw - 6, ch - 6);
    g.fillStyle = '#1c1f24';
    g.textAlign = 'left';
    g.font = 'bold 26px sans-serif';
    g.fillText(String(d), x + 12, y + 34);
    const shifts = (data.days[date]?.entries || []).map((e) => C.typeById(data, e.type)).filter((t) => t && groups.has(t.group));
    shifts.slice(0, 2).forEach((t, k) => {
      const by = y + 46 + k * 48, vac = C.isVacation(t);
      g.fillStyle = vac ? pattern : /^#[0-9a-f]{6}$/i.test(t.color || '') ? t.color : '#ddd';
      g.fillRect(x + 10, by, cw - 20, 42);
      if (vac) { g.strokeStyle = '#00796b'; g.lineWidth = 3; g.setLineDash([8, 5]); g.strokeRect(x + 10, by, cw - 20, 42); g.setLineDash([]); }
      g.fillStyle = vac ? '#003d36' : /^#[0-9a-f]{6}$/i.test(t.textColor || '') ? t.textColor : '#000';
      g.textAlign = 'center';
      g.font = 'bold 28px sans-serif';
      g.fillText(vac ? '🌴 Urlaub' : t.short, x + cw / 2, by + 31, cw - 28);
    });
  }
  return c.toDataURL('image/png');
}
