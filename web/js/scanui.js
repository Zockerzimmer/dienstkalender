// Oberfläche zum Fotografieren: Foto wählen, Monat und eigene Zeile werden vom Blatt gelesen,
// die Zeile erscheint vergrößert mit den erkannten Diensten. Ein Tipp auf einen Tag öffnet die Korrektur.
let app;
let st = null; // { month, image, viewer, points, matches, match, lines, rows, strip, sel, ... }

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
  // Die Zeile bleibt beim Neuzeichnen dort stehen, wo man war; der gewählte Tag kommt ins Bild
  app.mounts.strip = (el) => {
    el.scrollLeft = st.stripX || 0;
    el.addEventListener('scroll', () => { st.stripX = el.scrollLeft; });
    if (st.sel === null || !st.showSel) return;
    st.showSel = false;
    const w = el.scrollWidth / st.strip.w, x = (st.strip.left + (st.sel + 0.5) * st.strip.cell) * w;
    if (x < el.scrollLeft + 60 || x > el.scrollLeft + el.clientWidth - 60) el.scrollLeft = st.stripX = x - el.clientWidth / 2;
    // erst nach dem Neuzeichnen, das die alte Höhe wiederherstellt
    requestAnimationFrame(() => {
      const box = el.getBoundingClientRect(), panel = document.querySelector('.fixday')?.getBoundingClientRect().top;
      if (el.isConnected && panel !== undefined && (box.bottom > panel - 8 || box.top < 0)) document.querySelector('#sheet').scrollTop += box.bottom - panel + 16;
    });
  };
};

const CORNERS = ['links oben', 'rechts oben', 'rechts unten', 'links unten'];
const IGNORE = '-'; // scanMap: dieses Kürzel bewusst nicht übernehmen

// Kürzel ohne passende Schichtart: erst nachfragen, nichts raten
const isUnknown = (c) => !!c?.code && c.code !== '/' && !c.type && !c.ignored && !c.chosen;
// Dazu Felder, in denen etwas steht, das nicht lesbar war
const isOpen = (c) => isUnknown(c) || (!c.sure && !c.type && !c.ignored);
const unsure = (r) => !r.main.sure || !r.extra.sure || isUnknown(r.main) || isUnknown(r.extra);
const cellsOfRow = (r) => [r.main, r.extra];

// Was ändert „Übernehmen“ an diesem Tag? Ist etwas offen oder bewusst weggelassen, wird nichts Vorhandenes entfernt.
// Bei unscharfem Foto oder unpassender Zeile (st.guess) zählt nur, was sicher ist oder bestätigt wurde.
function diff(r) {
  const cells = cellsOfRow(r), trusted = cells.filter((c) => c.sure || !st.guess);
  const d = app.C.rosterDiff(app.data, r.date, trusted.map((c) => c.type));
  if (d?.remove.length && (trusted.length < cells.length || cells.some((c) => isOpen(c) || c.ignored))) return null;
  return d;
}

const short = (id) => app.C.typeById(app.data, id)?.short || '';
function diffText(r) {
  const d = diff(r);
  if (!d?.remove.length) return '';
  return `${d.remove.map((e) => short(e.type)).join(' + ')} → ${d.add.map(short).join(' + ') || (d.remove.length ? 'entfällt' : '')}`;
}

// Vor dem Übernehmen: nur die Tage, an denen sich etwas ändert, alt und neu nebeneinander
function changeList() {
  const { C, data, badge, esc } = app;
  const days = st.rows.map((r, i) => ({ r, i, d: diff(r), old: C.movable(data, r.date) })).filter((x) => x.d && (x.d.add.length || x.d.remove.length));
  const planned = st.rows.some((r) => C.movable(data, r.date).length);
  // Was nicht sicher gelesen oder weggelassen wurde, darf nicht als „stimmt überein“ gelten
  const unclear = st.rows.filter((r) => unsure(r) || cellsOfRow(r).some((c) => isOpen(c) || c.ignored)).length;
  const hint = unclear ? `<div class="warn">${unclear === 1 ? 'Ein Tag ist' : `${unclear} Tage sind`} nicht sicher gelesen oder ausgelassen. Dort kann sich noch etwas geändert haben: bitte mit dem Ausdruck vergleichen.</div>` : '';
  if (!planned) return days.length ? `<div class="card">${days.length === 1 ? 'Ein Tag wird' : `${days.length} Tage werden`} neu eingetragen. In diesem Monat stand noch kein Dienst im Kalender.${hint}</div>` : '';
  if (!days.length) return hint ? `<div class="card"><b>Bei den sicher gelesenen Tagen ändert sich nichts.</b>${hint}</div>` : '<div class="card">Keine Änderungen: Der Kalender stimmt schon mit dem Foto überein.</div>';
  const none = '<span class="muted">frei</span>', show = (types) => types.filter(Boolean).map(badge).join(' ') || none;
  return `<h2>${days.length === 1 ? 'Ein Tag ändert sich' : `${days.length} Tage ändern sich`}</h2><div class="card changes"><div class="chg-row muted"><span></span><span>bisher</span><span></span><span>neu</span></div>${days.map(({ r, i, d, old }) => {
    const lost = d.remove.some((e) => e.tasks?.length || e.overtime || e.early);
    return `<div class="chg-row" data-a="scanday" data-v="${i}" role="button" tabindex="0"><b>${esc(app.dfmt(r.date))}</b><span>${show(old.map((e) => C.typeById(data, e.type)))}</span><span aria-label="wird zu">→</span><span>${show([...old.filter((e) => !d.remove.includes(e)).map((e) => C.typeById(data, e.type)), ...d.add.map((id) => C.typeById(data, id))])}</span>${lost ? '<div class="detail">Eingetragene Aufgaben oder Mehrzeit an diesem Tag fallen weg.</div>' : ''}</div>`;
  }).join('')}${hint}<div class="muted">Alle anderen Tage bleiben, wie sie sind. Stimmt etwas nicht, tippe auf den Tag.</div></div>`;
}

// Kürzel -> Schichtart: gemerkte Zuordnung, sonst gleiches Kürzel
function setType(c) {
  const map = app.data.settings.scanMap || {}, id = Object.hasOwn(map, c.code) ? map[c.code] : '';
  c.ignored = id === IGNORE;
  const own = app.X.defaultType(c.code, app.data.types);
  if (own && app.C.typeById(app.data, own).short.toLowerCase() === c.code.toLowerCase()) c.ignored = false; // inzwischen angelegt
  c.type = c.ignored ? '' : (id && app.C.typeById(app.data, id) ? id : own);
  return Object.assign(c, { first: { sure: c.sure, open: !!c.code && c.code !== '/' && !c.type } }); // so wurde es gelesen
}

const dayCount = () => { const [y, m] = st.month.split('-').map(Number); return new Date(y, m, 0).getDate(); };

// ---------- vergrößerte Zeile mit Tagen und erkannten Diensten ----------
// cells/subs: gerade gezogene Felder in Farbe, dadurch stehen Tage und Felder genau übereinander
function buildStrip(cells, subs) {
  const W = 104, first = cells[0].image, h = Math.round((W * first.height) / first.width);
  const showSubs = subs && st.rows.some((r) => r.extra.code || !r.extra.sure);
  const box = st.matches?.[st.match]?.box, src = st.image;
  const nameH = h, nameW = box ? Math.min(W * 4, Math.round(((box.w + 12) / (box.h * 1.4)) * nameH)) : 0, left = box ? nameW + 12 : 0;
  const c = document.createElement('canvas');
  c.width = left + W * cells.length; c.height = h * (showSubs ? 2 : 1);
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  if (box) g.drawImage(src, Math.max(0, box.x - 6), box.y - box.h * 0.2, box.w + 12, box.h * 1.4, 0, 0, nameW, nameH);
  cells.forEach((cell, i) => g.drawImage(app.X.cellCanvas(cell), left + i * W, 0, W, h));
  if (showSubs) subs.forEach((cell, i) => g.drawImage(app.X.cellCanvas(cell), left + i * W, h, W, h));
  st.strip = { url: c.toDataURL('image/jpeg', 0.92), w: c.width, h: c.height, cell: W, left, subs: showSubs };
}

function stripSvg() {
  const { C, esc, data, color } = app;
  const s = st.strip, bandT = 66, line = 54, bandB = s.subs ? line * 2 + 6 : line + 6, H = s.h + bandT + bandB;
  let out = `<svg viewBox="0 0 ${s.w} ${H}" style="width:${(s.w / s.cell) * 2.9}rem" role="group" aria-label="Vergrößerte Zeile mit den erkannten Diensten">
    <defs><pattern id="vacp" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="16" fill="#6fe0cf"/><rect x="8" width="8" height="16" fill="#c9f6ee"/></pattern></defs>
    <rect width="${s.w}" height="${H}" fill="#fff"/><image href="${s.url}" x="0" y="${bandT}" width="${s.w}" height="${s.h}"/>`;
  const tag = (c, cx, y) => {
    const t = c.type ? C.typeById(data, c.type) : null, vac = C.isVacation(t), ok = c.sure && !isUnknown(c);
    const label = t ? (vac ? '🌴' : t.short) : c.chosen ? '–' : c.code || (c.sure ? '–' : '?');
    return `<rect x="${cx - s.cell / 2 + 4}" y="${y}" width="${s.cell - 8}" height="46" rx="8" fill="${t ? (vac ? 'url(#vacp)' : color(t.color, '#dddddd')) : '#fff'}" stroke="${ok ? (vac ? '#00796b' : t ? 'rgba(0,0,0,.25)' : '#c4c9d2') : '#e0245e'}" stroke-width="${ok ? (vac ? 3 : 2) : 5}" ${vac && ok ? 'stroke-dasharray="8 5"' : ''}/>
      <text x="${cx}" y="${y + 33}" text-anchor="middle" font-size="${label.length > 5 ? 17 : label.length > 3 ? 22 : 28}" font-weight="700" fill="${t && !vac ? color(t.textColor, '#000000') : vac ? '#003d36' : '#69707d'}">${esc(label)}</text>`;
  };
  st.rows.forEach((r, i) => {
    const cx = s.left + (i + 0.5) * s.cell, x = cx - s.cell / 2, wd = C.parse(r.date).getDay(), by = bandT + s.h + 6;
    out += `<g data-a="scanday" data-v="${i}" role="button" aria-label="${esc(app.dfmt(r.date))}" style="cursor:pointer"><rect x="${x}" y="0" width="${s.cell}" height="${bandT}" fill="${wd === 0 || wd === 6 ? '#fde8e8' : '#f1f3f6'}" stroke="#fff" stroke-width="2"/>
      <text x="${cx}" y="25" text-anchor="middle" font-size="21" fill="#69707d">${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][wd]}</text>
      <text x="${cx}" y="56" text-anchor="middle" font-size="34" font-weight="700" fill="#1c1f24">${i + 1}</text>
      ${tag(r.main, cx, by)}${s.subs && (r.extra.code || r.extra.type || !r.extra.sure) ? tag(r.extra, cx, by + line) : ''}
      <rect x="${x + 2}" y="2" width="${s.cell - 4}" height="${H - 4}" rx="10" fill="transparent" stroke="${st.sel === i ? '#1a73e8' : 'none'}" stroke-width="6"/></g>`;
  });
  return out + '</svg>';
}

// ---------- Korrektur eines Tages, unten fest eingeblendet ----------
const createButton = (code) => `<button class="small primary" data-a="scancreate" data-v="${app.esc(code)}">„${app.esc(code)}“ als neue Schichtart anlegen</button>`;
function dayPanel() {
  const { esc } = app, r = st.rows[st.sel], c = st.part === 'extra' ? r.extra : r.main;
  const next = nextUnsure(st.sel), change = diffText(r), read = c.code && c.code !== '/' ? `Gelesen: ${esc(c.code)}` : c.first.sure ? (st.part === 'extra' ? 'Keine Zusatzzeile gelesen' : 'Kein Dienst gelesen') : 'Nicht lesbar';
  const info = isUnknown(c) ? `<div class="warn">Für „${esc(c.code)}“ gibt es noch keine Schichtart.</div><div class="row">${createButton(c.code)}</div>`
    : `<div class="muted">${read}${c.ignored ? ' · wird nicht übernommen' : ''}${c.sure ? '' : ' · <span class="warn">unsicher, bitte vergleichen</span>'}${change ? ` · ändert im Kalender: ${esc(change)}` : ''}</div>`;
  return `<div class="fixday"><div class="row nowrap"><button data-a="scanstep" data-v="-1" aria-label="Tag davor" ${st.sel ? '' : 'disabled'}>◀</button><b class="grow" style="text-align:center">${esc(app.dfmt(r.date, { weekday: 'long', day: 'numeric', month: 'long' }))}</b><button data-a="scanstep" data-v="1" aria-label="Tag danach" ${st.sel < st.rows.length - 1 ? '' : 'disabled'}>▶</button><button data-a="scanclose" aria-label="Schließen">✕</button></div>
    <div class="row nowrap fixhead"><img src="${r.img}" alt="Ausschnitt aus dem Plan"><div class="grow">${info}</div></div>
    <div class="chips"><button class="small ${st.part === 'extra' ? '' : 'on'}" data-a="scanpart" data-v="main">Dienst: ${esc(short(r.main.type) || (!r.main.chosen && r.main.code) || '–')}</button><button class="small ${st.part === 'extra' ? 'on' : ''}" data-a="scanpart" data-v="extra">Zusatz: ${esc(short(r.extra.type) || (!r.extra.chosen && r.extra.code) || '–')}</button></div>
    <div class="fixlist">${app.shiftPalette('scanpick', c.type, `<button data-a="scanpick" data-v="" class="none ${c.type || isOpen(c) || c.ignored ? '' : 'on'}">${st.part === 'extra' ? 'nichts' : 'kein Dienst'}</button>`)}</div>
    ${next === null ? '' : `<button class="primary" data-a="scanday" data-v="${next}">Nächster unsicherer Tag: ${esc(app.dfmt(st.rows[next].date))} ›</button>`}</div>`;
}
// ---------- Liste der unklaren Tage unter der Zeile ----------
const partOf = (el) => st.rows[Number(el.dataset.v)][el.dataset.p];
function checkList() {
  const { esc } = app;
  // Passt die ganze Zeile nicht, hilft kein Bestätigen einzelner Tage
  const list = st.misfit ? [] : st.rows.flatMap((r, i) => ['main', 'extra'].filter((p) => !r[p].sure).map((p) => [r, i, p]));
  if (!list.length) return '';
  const days = new Set(list.map((x) => x[1])).size;
  return `<h2>${days} Tag${days > 1 ? 'e' : ''} bitte prüfen</h2>${list.map(([r, i, p]) => {
    const c = r[p], none = c.code === '/', ref = `data-v="${i}" data-p="${p}"`, name = short(c.type);
    const read = c.type || (c.code && !none) ? `Gelesen: ${esc(name || c.code)}` : none ? 'Gelesen: kein Dienst' : 'Nicht lesbar';
    const yes = c.type ? `${esc(name)} stimmt` : none ? 'Kein Dienst stimmt' : '';
    return `<div class="card checkday"><div class="row nowrap"><img src="${r.img}" alt="Ausschnitt aus dem Plan"><div class="grow"><b>${esc(app.dfmt(r.date, { weekday: 'long', day: 'numeric', month: 'long' }))}</b><div class="muted">${p === 'extra' ? 'Zusatzzeile · ' : ''}${read}</div></div></div>
      <div class="row">${yes ? `<button class="grow" data-a="scanok" ${ref}>✓ ${yes}</button>` : ''}<button class="grow" data-a="scanfix" ${ref}>${yes ? 'Ändern' : 'Schicht wählen'}</button></div></div>`;
  }).join('')}`;
}

// nächster unsicherer Tag nach i (von vorn weiter), sonst null
function nextUnsure(i) {
  for (let k = 1; k <= st.rows.length; k++) { const j = (i + k) % st.rows.length; if (j !== i && unsure(st.rows[j])) return j; }
  return null;
}

// ---------- Anzeige ----------
export function scanSheet() {
  st = { month: app.shiftMonth(app.C.today().slice(0, 7), 1), image: null, viewer: null, points: [], rows: null, matches: null, lines: null, monthNote: '', sel: null, part: 'main' };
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
    else if (hit?.rough) status = `<div class="card"><b class="warn">Zeile nach deinem Namen geschätzt:</b> ${esc(hit.box.text)}. Die Linien waren nicht gut zu erkennen. Vergleiche die Felder unten mit dem Plan. Wenn sie nicht passen, ziehe die roten Punkte auf die Ecken deiner Zeile.</div>`;
    else if (hit) status = `<div class="card"><b>✓ Zeile gefunden:</b> ${esc(hit.box.text)} · ${dayCount()} Tage. Der orange Rahmen zeigt den Namen, der rote deine Zeile. Mit zwei Fingern zoomen, die roten Punkte lassen sich ziehen.</div>`;
    else status = (st.notFound ? `<div class="card warn">${esc(st.notFound)}</div>` : '') + (st.points.length < 4 ? `<div class="card"><b>Tippe die Ecke ${CORNERS[st.points.length]} an.</b><div class="muted">Die vier Ecken deiner Zeile, von der Zelle für den 1. bis zur Zelle für den letzten Tag. Ohne Namen und ohne Soll/Ist.</div></div>` : '<div class="card">Ziehe die roten Punkte auf die Ecken deiner Zeile.</div>');
    const buttons = `<div class="row"><button data-a="scanturn" data-v="-1">⟲ Links drehen</button><button data-a="scanturn" data-v="1">⟳ Rechts drehen</button><button data-a="scanfile">Anderes Foto</button>${st.points.length ? '<button data-a="scanreset">Ecken neu setzen</button>' : ''}${st.matches?.length > 1 ? `<button data-a="scannext">Anderer Treffer (${st.match + 1}/${st.matches.length})</button>` : ''}</div>`;
    let result = '';
    if (st.rows && st.strip) {
      const open = st.rows.filter(unsure).length;
      const missing = [...new Set(st.rows.flatMap((r) => [r.main, r.extra]).filter(isUnknown).map((c) => c.code))];
      result = `<h2>Deine Zeile, vergrößert</h2>
        <div class="card">${st.busy ? '<div class="muted">Wird neu gelesen …</div>' : st.guess ? `<div class="warn">${st.empty ? 'In dieser Zeile steht fast nichts. Bitte prüfen, ob es deine ist.' : st.misfit ? 'Die gelben Wochenenden passen nicht zum gewählten Monat. Bitte Monat und Zeile prüfen.' : 'Das Foto ist zu unscharf zum sicheren Lesen. Am besten nochmal fotografieren: näher heran, ruhig halten, gutes Licht.'} Übernommen wird nur, was du selbst bestätigst${st.misfit ? '' : ' oder was sicher gelesen ist'}.</div>` : open ? `<div class="warn">${open} Tag${open > 1 ? 'e' : ''} bitte prüfen (rot umrandet).</div>` : '<div class="muted">Alle Tage gelesen. Trotzdem kurz mit dem Ausdruck vergleichen.</div>'}
          <div class="strip" data-mount="strip" style="margin:.5rem 0">${stripSvg()}</div><div class="muted">Tippe auf einen Tag, um ihn zu ändern.</div></div>${checkList()}
        ${missing.length ? `<div class="card"><b>Noch keine Schichtart für:</b> ${missing.map(esc).join(', ')}<div class="stack" style="margin-top:.5rem">${missing.map((code) => `<div class="row">${createButton(code)}<button class="small" data-a="scanignore" data-v="${esc(code)}">nicht übernehmen</button></div>`).join('')}</div><div class="muted">Die App merkt sich deine Wahl. Ohne Auswahl wird an diesen Tagen nichts Vorhandenes entfernt.</div></div>` : ''}
        ${changeList()}
        <div class="row"><button class="primary grow" data-a="scanapply">Übernehmen</button></div>${st.sel === null ? '' : '<div class="fixspace"></div>' + dayPanel()}`;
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
  await setImage(canvas, url);
}

// Um eine Vierteldrehung drehen und neu lesen
async function turn(dir) {
  const old = st.image, sheet = st;
  if (!old) return;
  if (sheet.turning) { sheet.turnMore = (sheet.turnMore || 0) + dir; return; } // schnelles mehrfaches Tippen zählt mit
  sheet.turning = true;
  const canvas = document.createElement('canvas');
  const flat = dir % 2 === 0;
  canvas.width = flat ? old.width : old.height; canvas.height = flat ? old.height : old.width;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.translate(canvas.width / 2, canvas.height / 2);
  g.rotate((dir * Math.PI) / 2);
  g.drawImage(old, -old.width / 2, -old.height / 2);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
  sheet.turning = false;
  if (st !== sheet || sheet.image !== old) return;
  const more = (sheet.turnMore || 0) % 4;
  sheet.turnMore = 0;
  const done = setImage(canvas, URL.createObjectURL(blob));
  if (more) await turn(more);
  await done;
}

async function setImage(canvas, url) {
  if (st.url) URL.revokeObjectURL(st.url);
  clearTimeout(readTimer);
  Object.assign(st, { image: canvas, url, points: [], rows: null, strip: null, matches: null, lines: null, sel: null, stripX: 0 });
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
  const sheet = st, image = st.image;
  Object.assign(sheet, { lines: null, monthFound: false, monthNote: '', searching: app.P.isAndroid });
  syncViewer();
  app.redraw();
  if (app.P.isAndroid) { try { sheet.lines = await app.F.pageLines(sheet.image, app.P.recognizePage); } catch (e) { console.warn(e); } }
  if (st !== sheet || sheet.image !== image) return;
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
  Object.assign(sheet, { matches: null, notFound: '', points: [], rows: null, strip: null, sel: null });
  if (!sheet.lines) sheet.notFound = app.P.isAndroid ? 'Das Foto konnte nicht gelesen werden.' : 'Die automatische Suche gibt es nur in der Android-App.';
  else if (!name) sheet.notFound = 'Trag oben deinen Namen ein, dann sucht die App deine Zeile selbst.';
  else {
    const found = app.F.locate(sheet.image, sheet.lines, name, dayCount());
    if (found.rows.length) { sheet.matches = found.rows; show(0); } else {
      sheet.notFound = `„${name}“ steht nicht auf dem Foto. Liegt das Bild richtig herum? Sonst drehe es, prüfe die Schreibweise oder setze die vier Ecken selbst.`;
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
  const image = sheet.image, count = dayCount();
  const codes = [...new Set([...X.ROSTER_CODES, ...data.types.map((t) => t.short).filter((s) => s && s.length <= 5)])];
  const list = X.templates(codes, data.settings.scanTemplates || []);
  sheet.busy = true;
  app.redraw();
  try { await readRow(sheet, image, count, codes, list); } finally { sheet.busy = false; }
}

async function readRow(sheet, image, count, codes, list) {
  const { X, C } = app;
  const grid = app.F.grid(image, sheet.points.map((p) => ({ ...p })), count, sheet.lines);
  const cells = X.cutCells(image, grid.cells), subs = grid.subs && X.cutCells(image, grid.subs);
  const texts = app.P.isAndroid ? await app.P.recognize(X.ocrImages(image, grid.cells)) : null;
  // aus der Zusatzzeile nur Felder mit Schrift lesen lassen
  const inked = subs ? subs.map((c, i) => (X.hasInk(c) ? i : -1)).filter((i) => i >= 0) : [];
  const more = app.P.isAndroid && inked.length ? await app.P.recognize(X.ocrImages(image, inked.map((i) => grid.subs[i]))) : null;
  sheet.busy = false;
  if (st !== sheet || sheet.image !== image) return;
  sheet.rows = cells.map((cell, i) => {
    const picture = X.cellCanvas(cell), sub = subs?.[i];
    const extra = sub ? X.readCell(sub, list, more?.[inked.indexOf(i)], codes, true) : { code: '', sure: true };
    if (extra.code || !extra.sure) {
      const both = document.createElement('canvas');
      both.width = picture.width; both.height = picture.height * 2;
      both.getContext('2d').drawImage(picture, 0, 0);
      both.getContext('2d').drawImage(X.cellCanvas(sub), 0, picture.height);
      picture.both = both;
    }
    return { date: C.addDays(sheet.month + '-01', i), img: (picture.both || picture).toDataURL(), main: setType(X.readCell(cell, list, texts?.[i], codes)), extra: setType(extra) };
  });
  // Bei geschätzter Zeile oder unscharfem Foto ist nichts sicher
  const bad = sheet.rows.filter((r) => !r.main.sure).length;
  const fit = X.weekendsFit(cells.map((c) => c.color.name), sheet.rows.map((r) => [0, 6].includes(C.parse(r.date).getDay())));
  // Steht in der Zeile fast nichts, ist es vermutlich nicht ihre
  sheet.empty = sheet.rows.filter((r) => !r.main.code).length > count * 0.7;
  sheet.misfit = sheet.empty || fit === false || (fit === null && !!sheet.matches?.[sheet.match]?.rough);
  sheet.guess = sheet.misfit || bad > count / 2;
  if (sheet.misfit) for (const r of sheet.rows) r.main.sure = r.extra.sure = false;
  sheet.sel = null;
  buildStrip(cells, subs);
  app.redraw();
}

// Erst beim Übernehmen merken, was sie bestätigt hat: so zählt die letzte Wahl und kein Fehltipp
function learn() {
  const s = app.data.settings, { C, X } = app;
  for (const c of st.rows.flatMap(cellsOfRow)) {
    const t = c.chosen && C.typeById(app.data, c.type);
    if (!t) continue;
    const known = X.ROSTER_CODES.find((x) => x.toLowerCase() === t.short.toLowerCase());
    if (!c.first.sure && known && c.f && !st.misfit) (s.scanTemplates ||= []).push(X.compact(c.f, known));
    // sicher gelesen, aber ohne Schichtart: dieses Kürzel meint ab jetzt die gewählte
    if (c.first.sure && c.first.open) (s.scanMap ||= {})[c.code] = t.id;
  }
  if (s.scanTemplates) s.scanTemplates = s.scanTemplates.slice(-400);
}

function apply() {
  const { C } = app;
  const left = st.rows.filter((r) => cellsOfRow(r).some((c) => isOpen(c) || (st.guess && !c.sure))).length;
  app.change(() => {
    learn();
    for (const r of st.rows) {
      const d = diff(r);
      if (!d) continue; // unverändert: Aufgaben und Wecker bleiben
      for (const e of d.remove) C.removeEntry(app.data, r.date, e.id);
      for (const id of d.add) C.addEntry(app.data, r.date, id);
    }
  });
  app.toast(left ? `Übernommen. ${left} Tag${left > 1 ? 'e' : ''} noch offen, bitte im Kalender prüfen.` : 'Übernommen.');
  app.done(st.month);
}

const cellsOf = (code) => st.rows.flatMap((r) => [r.main, r.extra]).filter((c) => c.code === code);
function select(i, part = 'main') { st.sel = i; st.part = part; st.showSel = true; app.redraw(); }

// Zurück-Taste: erst die Korrektur schließen, nicht gleich die ganze Seite
export function closeDayPanel() {
  if (st?.sel == null || !document.querySelector('.fixday')) return false;
  st.sel = null;
  app.redraw();
  return true;
}

export const scanActions = {
  scanfile: async () => { const file = await app.P.pickFile('image/*'); if (file) await useFile(file); },
  scanreset: () => { st.points = []; st.matches = null; st.rows = null; st.strip = null; syncViewer(); app.redraw(); },
  scannext: () => { show((st.match + 1) % st.matches.length); st.rows = null; st.strip = null; st.focusPending = true; syncViewer(); app.redraw(); scheduleRead(0); },
  scanapply: apply,
  scanturn: (el) => turn(Number(el.dataset.v)),
  scanday: (el) => { const i = Number(el.dataset.v), r = st.rows[i]; select(i, r.main.sure && !isUnknown(r.main) && (!r.extra.sure || isUnknown(r.extra)) ? 'extra' : 'main'); },
  scanstep: (el) => select(Math.max(0, Math.min(st.rows.length - 1, st.sel + Number(el.dataset.v)))),
  scanpart: (el) => select(st.sel, el.dataset.v),
  scanclose: closeDayPanel,
  scanok: (el) => { Object.assign(partOf(el), { sure: true, chosen: true }); app.redraw(); },
  scanfix: (el) => { st.sel = Number(el.dataset.v); st.part = el.dataset.p; app.redraw(); },
  // Schicht für den gewählten Tag; danach bleibt man bei diesem Tag
  scanpick: (el) => {
    const c = st.part === 'extra' ? st.rows[st.sel].extra : st.rows[st.sel].main;
    const type = app.C.typeById(app.data, el.dataset.v)?.id || '';
    Object.assign(c, { type, sure: true, chosen: true, ignored: false });
    // gleiches unbekanntes Kürzel an anderen Tagen zieht mit, solange dort nichts gewählt wurde
    if (c.first.sure && c.first.open) for (const o of cellsOf(c.code)) if (o.first.open && !o.chosen) Object.assign(o, { type, ignored: false });
    select(st.sel, st.part);
  },
  scancreate: (el) => {
    const { C, X } = app, code = el.dataset.v, wish = code === X.WFREI;
    const id = C.uid();
    app.change(() => {
      app.data.types.push({ id, name: code === 'PN' ? 'Bereitschaftsdienst' : code, short: code, group: wish ? 'wunschfrei' : code === 'U' ? 'urlaub' : 'dienst', wg: true, start: '', end: '', start2: '', end2: '', breakMin: 0, breaks: [], hours: 0, color: wish ? '#b7e4a0' : '#cfd8e3', textColor: '#000000', alarms: [], extras: [], taskTemplate: [] });
      if (app.data.settings.scanMap) delete app.data.settings.scanMap[code];
    });
    for (const c of cellsOf(code)) if (!c.type && !c.chosen) Object.assign(c, { type: id, ignored: false });
    app.toast(wish ? 'WFrei angelegt.' : `„${code}“ angelegt. Uhrzeiten und Wecker trägst du unter Mehr → Schichtarten ein.`);
    app.redraw();
  },
  scanignore: (el) => {
    const code = el.dataset.v;
    app.change(() => ((app.data.settings.scanMap ||= {})[code] = IGNORE));
    for (const c of cellsOf(code)) if (!c.chosen) Object.assign(c, { ignored: true, type: '' });
    app.redraw();
  },
};

export const scanChanges = {
  scanmonth: async (el) => { if (!el.value) return; st.month = el.value; st.monthFound = false; st.monthNote = 'von Hand gewählt'; if (st.image) await locate(false); else app.redraw(); },
  scanname: async (el) => { app.change(() => (app.data.settings.scanName = el.value.trim())); if (st.image) await locate(true); },
};
