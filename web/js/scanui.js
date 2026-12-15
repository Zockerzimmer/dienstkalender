// Oberfläche zum Fotografieren: Foto wählen, Monat und eigene Zeile werden vom Blatt gelesen,
// die Zeile erscheint vergrößert mit den erkannten Diensten, dann übernehmen.
let app;
let st = null; // { month, image, viewer, points, matches, match, lines, rows, strip, ... }

export const setupScan = (a) => {
  app = a;
  app.mounts.scanview = (el) => {
    if (!st?.viewer) return;
    el.replaceWith(st.viewer.el);
    st.viewer.relayout();
    if (st.focusPending && st.viewer.rowBox()) {
      st.focusPending = false;
      requestAnimationFrame(() => requestAnimationFrame(() => st.viewer.focus(st.viewer.rowBox())));
    }
  };
};

const CORNERS = ['links oben', 'rechts oben', 'rechts unten', 'links unten'];
// Nur diese Gruppen stehen im Dienstplan; Termine, Arzt usw. bleiben unangetastet.
const ROSTER_GROUPS = ['dienst', 'urlaub', 'fortbildung', 'team', 'za', 'krank'];

const KEEP_GROUPS = ['urlaub', 'fortbildung', 'team', 'za'];

// Was ändert „Übernehmen“ an diesem Tag?
function diff(r) {
  const { C, data } = app;
  const entries = C.getDay(data, r.date).entries;
  const type = (e) => C.typeById(data, e.type);
  const has = entries.filter((e) => !e.auto && ROSTER_GROUPS.includes(type(e)?.group) && !/nachtdienstguthaben/i.test(type(e).name));
  const next = r.type ? C.typeById(data, r.type) : null;
  const same = has.length === 1 && next && (has[0].type === r.type || (KEEP_GROUPS.includes(next.group) && type(has[0]).group === next.group));
  if (same || (!has.length && (!next || entries.some((e) => e.type === r.type)))) return null;
  // mit einem Nachtdienst fällt auch dessen Gutschrift (NG) weg
  const extras = has.flatMap((e) => type(e).extras || []);
  const remove = [...has, ...entries.filter((e) => !has.includes(e) && extras.includes(e.type) && !e.auto)];
  return { remove, add: entries.some((e) => e.type === r.type && !remove.includes(e)) ? '' : r.type };
}

function diffText(r) {
  const d = diff(r);
  if (!d) return '';
  const name = (id) => app.C.typeById(app.data, id)?.short;
  const from = d.remove.map((e) => name(e.type)).join(', ') || 'nichts';
  return `<div class="detail warn">ändert: ${app.esc(from)} → ${app.esc(d.add ? name(d.add) : 'nichts')}</div>`;
}

const dayCount = () => { const [y, m] = st.month.split('-').map(Number); return new Date(y, m, 0).getDate(); };

// ---------- vergrößerte Zeile mit Tagen und erkannten Diensten ----------
function buildStrip() {
  const hit = st.matches?.[st.match]?.box;
  const [p0, p1, p2, p3] = st.points;
  const count = st.rows.length, k = 3;
  const cell = Math.hypot(p1.x - p0.x, p1.y - p0.y) / count;
  const top = Math.min(p0.y, p1.y) - 3, bottom = Math.max(p2.y, p3.y) + 3, h = bottom - top;
  const nameX = hit ? Math.max(0, hit.x - 6) : 0, nameW = hit ? Math.min(hit.w + 14, cell * 6) : 0, gap = hit ? 8 : 0;
  const daysX = Math.min(p0.x, p3.x), daysW = Math.max(p1.x, p2.x) - daysX;
  const c = document.createElement('canvas');
  c.width = Math.round((nameW + gap + daysW) * k);
  c.height = Math.round(h * k);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  if (hit) g.drawImage(st.image, nameX, top, nameW, h, 0, 0, nameW * k, h * k);
  g.drawImage(st.image, daysX, top, daysW, h, (nameW + gap) * k, 0, daysW * k, h * k);
  st.strip = {
    url: c.toDataURL('image/jpeg', 0.9), w: c.width, h: c.height, cell: cell * k,
    centers: st.rows.map((_, i) => (nameW + gap + (p0.x + ((p1.x - p0.x) * (i + 0.5)) / count - daysX)) * k),
  };
}

function stripSvg() {
  const { C, esc, data } = app;
  const s = st.strip, bandT = 66, bandB = 62, H = s.h + bandT + bandB;
  const col = (c, f) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : f);
  let out = `<svg viewBox="0 0 ${s.w} ${H}" style="width:${(s.w / s.cell) * 2.5}rem" role="img" aria-label="Vergrößerte Zeile mit den erkannten Diensten">
    <defs><pattern id="vacp" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="16" fill="#6fe0cf"/><rect x="8" width="8" height="16" fill="#c9f6ee"/></pattern></defs>
    <rect width="${s.w}" height="${H}" fill="#fff"/><image href="${s.url}" x="0" y="${bandT}" width="${s.w}" height="${s.h}"/>`;
  st.rows.forEach((r, i) => {
    const cx = s.centers[i], x = cx - s.cell / 2;
    const date = C.addDays(st.month + '-01', i), wd = C.parse(date).getDay();
    const weekend = wd === 0 || wd === 6;
    out += `<rect x="${x}" y="0" width="${s.cell}" height="${bandT}" fill="${weekend ? '#fde8e8' : '#f1f3f6'}" stroke="#fff" stroke-width="2"/>
      <text x="${cx}" y="25" text-anchor="middle" font-size="21" fill="#69707d">${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][wd]}</text>
      <text x="${cx}" y="56" text-anchor="middle" font-size="34" font-weight="700" fill="#1c1f24">${i + 1}</text>
      <line x1="${x}" x2="${x}" y1="${bandT}" y2="${bandT + s.h}" stroke="rgba(0,0,0,.18)" stroke-width="1"/>`;
    const t = r.type ? C.typeById(data, r.type) : null;
    const vac = C.isVacation(t);
    const by = bandT + s.h + 8, label = t ? (vac ? '🌴' : t.short) : (r.code || '–');
    out += `<rect x="${x + 3}" y="${by}" width="${s.cell - 6}" height="46" rx="8" fill="${t ? (vac ? 'url(#vacp)' : col(t.color, '#ddd')) : '#fff'}" stroke="${r.sure ? (vac ? '#00796b' : t ? 'rgba(0,0,0,.25)' : '#c4c9d2') : '#e0245e'}" stroke-width="${r.sure ? (vac ? 3 : 2) : 5}" ${vac ? 'stroke-dasharray="8 5"' : ''}/>
      <text x="${cx}" y="${by + 33}" text-anchor="middle" font-size="${label.length > 3 ? 20 : 27}" font-weight="700" fill="${t && !vac ? col(t.textColor, '#000000') : vac ? '#003d36' : '#69707d'}">${esc(label)}</text>`;
  });
  return out + '</svg>';
}

// ---------- Anzeige ----------
export function scanSheet() {
  st = { month: app.shiftMonth(app.C.today().slice(0, 7), 1), image: null, viewer: null, points: [], rows: null, matches: null, lines: null, monthNote: '' };
  return () => {
    const { esc, data } = app;
    if (!data.types.length) return ['Dienstplan fotografieren', '<div class="card">Zuerst Schichtarten anlegen oder aus Shifter übernehmen.</div>'];
    const fields = `<div class="row nowrap"><label class="field grow">Dein Name im Plan<input data-c="scanname" value="${esc(data.settings.scanName || '')}" placeholder="z. B. Nachname" autocomplete="off"></label>
      <label class="field grow">Monat${st.monthNote ? ` <span class="${st.monthFound ? '' : 'warn'}">· ${esc(st.monthNote)}</span>` : ''}<input type="month" data-c="scanmonth" value="${st.month}"></label></div>`;
    if (!st.image) {
      return ['Dienstplan fotografieren', `<div class="card">Fotografiere den Ausdruck möglichst gerade, scharf und gut beleuchtet. Die App liest den Monat und findet deine Zeile über deinen Namen. Kontrolliere das Ergebnis, dann übernimm es.</div>${fields}<button class="primary" data-a="scanfile">📷 Foto aufnehmen oder wählen</button>`];
    }
    const hit = st.matches?.[st.match];
    let status;
    if (st.searching) status = '<div class="card">Das Foto wird gelesen …</div>';
    else if (hit) status = `<div class="card"><b>✓ Zeile gefunden:</b> ${esc(hit.box.text)} · ${dayCount()} Tage. Der orange Rahmen zeigt den Namen, der rote deine Zeile. Mit zwei Fingern zoomen, die roten Punkte lassen sich ziehen.</div>`;
    else status = (st.notFound ? `<div class="card warn">${esc(st.notFound)}</div>` : '') + (st.points.length < 4 ? `<div class="card"><b>Tippe die Ecke ${CORNERS[st.points.length]} an.</b><div class="muted">Die vier Ecken deiner Zeile, von der Zelle für den 1. bis zur Zelle für den letzten Tag. Ohne Namen und ohne Soll/Ist.</div></div>` : '<div class="card">Ziehe die roten Punkte auf die Ecken deiner Zeile.</div>');
    const buttons = `<div class="row"><button data-a="scanfile">Anderes Foto</button>${st.points.length ? '<button data-a="scanreset">Ecken neu setzen</button>' : ''}${st.matches?.length > 1 ? `<button data-a="scannext">Anderer Treffer (${st.match + 1}/${st.matches.length})</button>` : ''}</div>`;
    let result = '';
    if (st.rows && st.strip) {
      const codes = [...new Set([...app.X.ROSTER_CODES, ...data.types.map((t) => t.short)])];
      const unsure = st.rows.filter((r) => !r.sure).length;
      result = `<h2>Deine Zeile, vergrößert</h2>
        <div class="card">${st.busy ? '<div class="muted">Wird neu gelesen …</div>' : unsure ? `<div class="warn">${unsure} Tag${unsure > 1 ? 'e' : ''} unsicher gelesen (rot umrandet). Bitte mit dem Ausdruck vergleichen.</div>` : '<div class="muted">Alle Tage sicher gelesen. Trotzdem kurz mit dem Ausdruck vergleichen.</div>'}
          <div class="strip" style="margin-top:.5rem">${stripSvg()}</div></div>
        <div class="row"><button class="primary grow" data-a="scanapply">Übernehmen</button></div>
        <details style="margin-top:.8rem"><summary>Einzelne Tage ansehen oder ändern</summary><div class="card">${st.rows.map((r, i) => `<div class="scanrow"><b class="${r.sure ? '' : 'warn'}">${esc(app.dfmt(r.date))}</b><img src="${r.img}" alt="Ausschnitt">
          <select data-c="scancode" data-v="${i}" aria-label="Kürzel"><option value="">leer</option>${codes.map((c) => `<option ${c === r.code ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
          <select class="wide" data-c="scantype" data-v="${i}" aria-label="Eintrag"><option value="">kein Dienst</option>${data.types.map((t) => `<option value="${t.id}" ${t.id === r.type ? 'selected' : ''}>${esc(t.short)} – ${esc(t.name)}</option>`).join('')}</select>${diffText(r)}</div>`).join('')}</div></details>`;
    }
    return ['Dienstplan fotografieren', `${fields}<div data-mount="scanview"></div>${status}${buttons}${result}`];
  };
}

// ---------- Foto laden und lesen ----------
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 3200 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve({ canvas, url });
    };
    img.onerror = () => reject(new Error('Das Bild kann nicht gelesen werden.'));
    img.src = url;
  });
}

function syncViewer() {
  const v = st.viewer;
  if (!v) return;
  const hit = st.matches?.[st.match];
  v.setPoints(st.points);
  v.setOverlay({ poly: st.points.length === 4 ? st.points : null, name: hit ? { ...hit.box } : null, texts: st.lines });
  v.setStatus(st.searching ? 'Das Foto wird gelesen …' : hit ? `${hit.box.text} · ${app.monthName(st.month)} · ${dayCount()} Tage` : st.points.length < 4 ? `Tippe die Ecke ${CORNERS[st.points.length]} an` : 'Ziehe die roten Punkte auf die Ecken');
}

export async function useFile(file) {
  const { canvas, url } = await loadImage(file);
  Object.assign(st, { image: canvas, url, points: [], rows: null, strip: null, matches: null, lines: null });
  st.viewer = app.createViewer({
    src: url, width: canvas.width, height: canvas.height,
    onTap: (p) => { if (st.points.length >= 4) return; st.points.push(p); syncViewer(); if (st.points.length === 4) scheduleRead(0); app.redraw(); },
    onPoint: (i, p, pts) => { st.points = pts.map((q) => ({ ...q })); st.viewer.setOverlay({ poly: st.points.length === 4 ? st.points : null, name: st.matches?.[st.match]?.box || null, texts: st.lines }); },
    onPointEnd: () => scheduleRead(450),
  });
  st.viewer.onTexts = syncViewer;
  await analyze();
}

async function analyze() {
  const sheet = st;
  Object.assign(sheet, { lines: null, monthFound: false, monthNote: '', searching: app.P.isAndroid });
  syncViewer();
  app.redraw();
  if (app.P.isAndroid) { try { sheet.lines = await app.F.pageLines(sheet.image, app.P.recognizePage); } catch (e) { console.warn(e); } }
  if (st !== sheet) return;
  sheet.searching = false;
  const month = sheet.lines && app.F.findMonth(sheet.lines);
  if (month) Object.assign(sheet, { month, monthFound: true, monthNote: 'vom Blatt gelesen ✓' });
  else if (sheet.lines) sheet.monthNote = 'nicht gefunden, bitte wählen';
  await locate(true);
}

// Zeile über den Namen suchen (mit schon gelesenem Text), dann einlesen
async function locate(first) {
  const sheet = st;
  const name = (app.data.settings.scanName || '').trim();
  Object.assign(sheet, { matches: null, notFound: '', points: [], rows: null, strip: null });
  if (!sheet.lines) sheet.notFound = app.P.isAndroid ? 'Das Foto konnte nicht gelesen werden.' : 'Die automatische Suche gibt es nur in der Android-App.';
  else if (!name) sheet.notFound = 'Trag oben deinen Namen ein, dann sucht die App deine Zeile selbst.';
  else {
    const found = app.F.locate(sheet.image, sheet.lines, name, dayCount());
    if (found.rows.length) { sheet.matches = found.rows; show(0); } else {
      sheet.notFound = found.names
        ? 'Name gefunden, aber die Linien der Zeile nicht. Setze die vier Ecken selbst oder mach ein geraderes Foto.'
        : `„${name}“ steht nicht auf dem Foto. Prüfe die Schreibweise oder setze die vier Ecken selbst.`;
    }
  }
  syncViewer();
  if (first && sheet.points.length === 4) sheet.focusPending = true;
  app.redraw();
  if (sheet.points.length === 4) await read();
}

function show(i) {
  st.match = i;
  st.points = st.matches[i].corners.map((p) => ({ ...p }));
}

let readTimer = 0;
function scheduleRead(delay) {
  clearTimeout(readTimer);
  readTimer = setTimeout(() => read(), delay);
}

async function read() {
  const { X, C, data } = app;
  const sheet = st;
  if (!sheet || sheet.points.length < 4) return;
  if (sheet.busy) { scheduleRead(400); return; }
  const count = dayCount();
  const codes = [...new Set([...X.ROSTER_CODES, ...data.types.map((t) => t.short)])];
  const list = X.templates(codes, data.settings.scanTemplates || []);
  const map = data.settings.scanMap || {};
  sheet.busy = true;
  app.redraw();
  const points = sheet.points.map((p) => ({ ...p }));
  const texts = app.P.isAndroid ? await app.P.recognize(X.ocrImages(sheet.image, points, count)) : null;
  sheet.busy = false;
  if (st !== sheet) return;
  sheet.rows = X.cutCells(sheet.image, points, count).map((gray, i) => {
    const f = X.features(gray);
    const res = X.combine(X.classify(f, list), texts?.[i], codes);
    return { date: C.addDays(sheet.month + '-01', i), img: X.cellImage(gray), f, code: res.code, sure: res.sure, type: res.code in map ? map[res.code] : X.defaultType(res.code, data.types), confirmed: res.sure };
  });
  buildStrip();
  app.redraw();
}

function apply() {
  const { C, X } = app;
  app.change(() => {
    const data = app.data;
    data.settings.scanMap ||= {};
    for (const r of st.rows) {
      if (r.code) data.settings.scanMap[r.code] = r.type;
      // von Hand korrigierte Zellen merken, damit sie nächstes Mal erkannt werden
      if (r.corrected && r.f && r.code) (data.settings.scanTemplates ||= []).push(X.compact(r.f, r.code));
      const d = diff(r);
      if (!d) continue; // unverändert: Aufgaben und Wecker bleiben
      for (const e of d.remove) C.removeEntry(data, r.date, e.id);
      if (d.add) C.addEntry(data, r.date, d.add);
    }
    if (data.settings.scanTemplates?.length > 400) data.settings.scanTemplates = data.settings.scanTemplates.slice(-400);
  });
  app.toast('Übernommen.');
  app.done(st.month);
}

export const scanActions = {
  scanfile: async () => { const file = await app.P.pickFile('image/*'); if (file) await useFile(file); },
  scanreset: () => { st.points = []; st.matches = null; st.rows = null; st.strip = null; syncViewer(); app.redraw(); },
  scannext: () => { show((st.match + 1) % st.matches.length); st.rows = null; st.strip = null; st.focusPending = true; syncViewer(); app.redraw(); scheduleRead(0); },
  scanapply: apply,
};

export const scanChanges = {
  scanmonth: async (el) => { if (!el.value) return; st.month = el.value; st.monthFound = false; st.monthNote = 'von Hand gewählt'; if (st.image) await locate(false); else app.redraw(); },
  scanname: async (el) => { app.change(() => (app.data.settings.scanName = el.value.trim())); if (st.image) await locate(true); },
  scancode: (el) => {
    const r = st.rows[Number(el.dataset.v)];
    r.code = el.value;
    r.corrected = true;
    r.sure = true;
    const map = app.data.settings.scanMap || {};
    r.type = r.code in map ? map[r.code] : app.X.defaultType(r.code, app.data.types);
    app.redraw();
  },
  scantype: (el) => { st.rows[Number(el.dataset.v)].type = el.value; st.rows[Number(el.dataset.v)].sure = true; app.redraw(); },
};
