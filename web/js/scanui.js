// Oberfläche zum Fotografieren: Foto wählen, Zeile markieren, prüfen, übernehmen.
let app;
let st = null; // { month, image, points, rows }

export const setupScan = (a) => (app = a);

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

export function scanSheet() {
  st = { month: app.shiftMonth(app.C.today().slice(0, 7), 1), image: null, points: [], rows: null };
  return () => {
    const { esc, data } = app;
    if (!data.types.length) return ['Dienstplan fotografieren', '<div class="card">Zuerst Schichtarten anlegen oder aus Shifter übernehmen.</div>'];
    if (!st.rows) {
      const hit = st.matches?.[st.match];
      const step = !st.image ? '' : st.searching ? '<div class="card">Suche deinen Namen …</div>'
        : hit ? `<div class="card"><b>Zeile gefunden.</b> Stimmt der Name, und reicht der Rahmen genau vom 1. bis zum letzten Tag? Dann „Lesen“.<div style="overflow-x:auto;margin-top:.4rem"><img src="${hit.strip}" alt="Gefundene Zeile" style="height:2.4rem"></div>${st.matches.length > 1 ? `<button class="small" data-a="scannext">Anderer Treffer (${st.match + 1}/${st.matches.length})</button>` : ''}</div>`
        : (st.notFound ? `<div class="card warn">${esc(st.notFound)}</div>` : '') + (st.points.length < 4
        ? `<div class="card"><b>Tippe die Ecke ${CORNERS[st.points.length]} an</b><div class="muted">Die vier Ecken deiner Zeile, von der Zelle für den 1. bis zur Zelle für den letzten Tag. Ohne Namen und ohne Soll/Ist. Zum Zoomen den Regler benutzen.</div></div>` : '');
      return ['Dienstplan fotografieren', `<label class="field">Dein Name im Dienstplan<input data-c="scanname" value="${esc(data.settings.scanName || '')}" placeholder="z. B. Nachname" autocomplete="off"></label>
        <label class="field">Monat des Plans<input type="month" data-c="scanmonth" value="${st.month}"></label>
        <div class="row"><button class="primary" data-a="scanfile">${st.image ? 'Anderes Foto' : 'Foto aufnehmen oder wählen'}</button>${st.points.length ? '<button data-a="scanreset">Ecken neu</button>' : ''}${st.points.length === 4 ? '<button class="primary" data-a="scanread">Lesen</button>' : ''}</div>
        ${step}${st.image ? `<label class="field">Zoom<input type="range" min="1" max="5" step="0.5" data-c="scanzoom" value="${st.zoom || 1}"></label><div id="scanbox" style="overflow:auto;max-height:60vh;position:relative;border:1px solid var(--line)"><div style="position:relative;width:${(st.zoom || 1) * 100}%"><img src="${st.url}" data-a="scanpoint" alt="Foto des Dienstplans" style="width:100%;display:block">${st.points.length === 4 ? `<svg viewBox="0 0 ${st.image.width} ${st.image.height}" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"><polygon points="${st.points.map((p) => p.x + ',' + p.y).join(' ')}" fill="none" stroke="#e0245e" stroke-width="${st.image.width / 500}"/></svg>` : ''}${st.points.map((p) => `<span style="position:absolute;left:${(p.x / st.image.width) * 100}%;top:${(p.y / st.image.height) * 100}%;width:10px;height:10px;margin:-5px;border-radius:50%;background:#e0245e;pointer-events:none"></span>`).join('')}</div></div>` : ''}`];
    }
    const codes = [...new Set([...app.X.ROSTER_CODES, ...data.types.map((t) => t.short)])];
    return ['Prüfen', `<div class="card">Bitte jede Zeile mit dem Ausdruck vergleichen. <span class="warn">Rot</span> = unsicher gelesen. Erst „Übernehmen“ ändert den Kalender.</div>
      <div class="card">${st.rows.map((r, i) => {
        return `<div class="scanrow"><b class="${r.sure ? '' : 'warn'}">${esc(app.dfmt(r.date))}</b><img src="${r.img}" alt="Ausschnitt">
          <select data-c="scancode" data-v="${i}" aria-label="Kürzel"><option value="">leer</option>${codes.map((c) => `<option ${c === r.code ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
          <select class="wide" data-c="scantype" data-v="${i}" aria-label="Eintrag"><option value="">kein Dienst</option>${data.types.map((t) => `<option value="${t.id}" ${t.id === r.type ? 'selected' : ''}>${esc(t.short)} – ${esc(t.name)}</option>`).join('')}</select>${diffText(r)}</div>`;
      }).join('')}</div>
      <div class="row"><button class="primary" data-a="scanapply">Übernehmen</button><button data-a="scanback">Zurück zum Foto</button></div>`];
  };
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 3200 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve({ canvas, url });
    };
    img.onerror = () => reject(new Error('Das Bild kann nicht gelesen werden.'));
    img.src = url;
  });
}

export async function useFile(file) {
  const { canvas, url } = await loadImage(file);
  Object.assign(st, { image: canvas, url, points: [], rows: null, zoom: 1 });
  await search();
}

const dayCount = () => { const [y, m] = st.month.split('-').map(Number); return new Date(y, m, 0).getDate(); };

// Ausschnitt vom Namen bis zum Ende der Zeile, damit man die richtige Person erkennt
function strip(source, { box, corners }) {
  const x = Math.max(0, box.x - box.h), y = Math.max(0, Math.min(corners[0].y, corners[1].y) - box.h / 2);
  const w = Math.min(source.width, corners[1].x + box.h) - x, h = Math.max(corners[2].y, corners[3].y) - y + box.h / 2;
  const c = document.createElement('canvas');
  c.width = Math.round(w); c.height = Math.round(h);
  c.getContext('2d').drawImage(source, x, y, w, h, 0, 0, c.width, c.height);
  return c.toDataURL();
}

function show(i) {
  st.match = i;
  st.points = st.matches[i].corners.map((p) => ({ ...p }));
}

async function search() {
  const sheet = st;
  const name = (app.data.settings.scanName || '').trim();
  Object.assign(sheet, { matches: null, notFound: '', searching: false, points: [] });
  if (!sheet.image || !app.P.isAndroid) return app.redraw();
  if (!name) { sheet.notFound = 'Trag oben deinen Namen ein, dann sucht die App deine Zeile selbst.'; return app.redraw(); }
  sheet.searching = true;
  app.redraw();
  const run = (sheet.run = (sheet.run || 0) + 1);
  let found = null;
  try { found = await app.F.findRows(sheet.image, name, dayCount(), app.P.recognizePage); } catch (e) { console.warn(e); }
  if (st !== sheet || sheet.run !== run) return;
  sheet.searching = false;
  if (found?.rows.length) {
    sheet.matches = found.rows.map((r) => ({ ...r, strip: strip(sheet.image, r) }));
    show(0);
  } else {
    sheet.notFound = found?.names
      ? 'Name gefunden, aber die Linien der Zeile nicht. Tippe die vier Ecken selbst an oder mach ein geraderes Foto.'
      : `„${name}“ wurde auf dem Foto nicht gefunden. Prüfe die Schreibweise oder tippe die vier Ecken selbst an.`;
  }
  app.redraw();
}

async function read() {
  const { X, C, data } = app;
  if (st.busy) return;
  const [y, m] = st.month.split('-').map(Number);
  const count = new Date(y, m, 0).getDate();
  const learned = data.settings.scanTemplates || [];
  const codes = [...new Set([...X.ROSTER_CODES, ...data.types.map((t) => t.short)])];
  const list = X.templates(codes, learned);
  const map = data.settings.scanMap || {};
  const sheet = st;
  sheet.busy = true;
  let texts = null;
  if (app.P.isAndroid) {
    app.toast('Lese die Zeile …');
    texts = await app.P.recognize(X.ocrImages(sheet.image, sheet.points, count));
  }
  sheet.busy = false;
  if (st !== sheet) return;
  st.rows = X.cutCells(st.image, st.points, count).map((gray, i) => {
    const f = X.features(gray);
    const res = X.combine(X.classify(f, list), texts?.[i], codes);
    return { date: C.addDays(st.month + '-01', i), img: X.cellImage(gray), f, code: res.code, sure: res.sure, type: res.code in map ? map[res.code] : X.defaultType(res.code, data.types), confirmed: res.sure };
  });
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
  scanpoint: (el) => {
    if (st.points.length >= 4) return;
    const box = el.getBoundingClientRect();
    const ev = window.event;
    const keep = document.querySelector('#scanbox');
    const scroll = [keep.scrollLeft, keep.scrollTop];
    st.points.push({ x: ((ev.clientX - box.left) / box.width) * st.image.width, y: ((ev.clientY - box.top) / box.height) * st.image.height });
    app.redraw();
    const after = document.querySelector('#scanbox');
    [after.scrollLeft, after.scrollTop] = scroll;
  },
  scanreset: () => { st.points = []; st.matches = null; app.redraw(); },
  scannext: () => { show((st.match + 1) % st.matches.length); app.redraw(); },
  scanread: async () => { await read(); app.redraw(); },
  scanback: () => { st.rows = null; app.redraw(); },
  scanapply: apply,
};

export const scanChanges = {
  scanmonth: async (el) => { if (!el.value) return; st.month = el.value; if (st.image) await search(); },
  scanname: async (el) => { app.change(() => (app.data.settings.scanName = el.value.trim())); if (st.image) await search(); },
  scanzoom: (el) => { st.zoom = Number(el.value); app.redraw(); },
  scancode: (el) => {
    const r = st.rows[Number(el.dataset.v)];
    r.code = el.value;
    r.corrected = true;
    r.sure = true;
    const map = app.data.settings.scanMap || {};
    r.type = r.code in map ? map[r.code] : app.X.defaultType(r.code, app.data.types);
    app.redraw();
  },
  scantype: (el) => { st.rows[Number(el.dataset.v)].type = el.value; app.redraw(); },
};
