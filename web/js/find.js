// Findet im Foto des Dienstplans die eigene Zeile: erst den Namen (Texterkennung),
// dann von dort aus die Tabellenlinien und damit die Tagesspalten.

// Groß/klein, Umlaute (auch als ae/oe/ue geschrieben), Akzente und Sonderzeichen zählen nicht.
export const words = (text) => String(text || '').toLowerCase().replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u')
  .split(/[^a-z0-9]+/).filter(Boolean);

// Unterscheiden sich zwei Wörter um höchstens ein Zeichen? (Lesefehler der Texterkennung)
function close(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 3 || Math.max(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const rest = (x, y) => a.slice(i + x) === b.slice(i + y);
  return rest(1, 1) || rest(1, 0) || rest(0, 1);
}

// lines: [{ text, x, y, w, h }]. Liefert die Zeilen, in denen alle gesuchten Wörter stehen.
// Vor- und Nachname werden manchmal getrennt erkannt, deshalb zählen Nachbarn in gleicher Höhe mit.
export function findName(lines, name) {
  const wanted = words(name);
  if (!wanted.length) return [];
  const hits = [];
  for (const line of [...lines].sort((a, b) => a.x - b.x)) {
    if (hits.some((h) => Math.abs(h.y + h.h / 2 - line.y - line.h / 2) < h.h * 0.6 && line.x <= h.x + h.w + h.h * 2)) continue;
    const row = lines.filter((o) => o.x >= line.x && o.x <= line.x + line.h * 12 && Math.abs(o.y + o.h / 2 - line.y - line.h / 2) < line.h * 0.6).sort((a, b) => a.x - b.x);
    const used = [];
    const all = wanted.every((w) => row.some((o) => (words(o.text).some((t) => close(t, w)) || (w.length >= 4 && words(o.text).join('').includes(w))) && used.push(o)));
    if (!all || !used.includes(line)) continue;
    hits.push({ x: line.x, y: line.y, w: Math.max(...used.map((o) => o.x + o.w)) - line.x, h: line.h, text: used.map((o) => o.text).join(' ') });
  }
  return hits.sort((a, b) => a.y - b.y);
}

// gray: Helligkeit je Bildpunkt (W×H). box: Lage des Namens. Liefert die vier Ecken der
// Zeile (1. bis letzter Tag) oder null.
// Der Name steht nicht immer genau auf Zeilenmitte: auch leicht darunter und darüber versuchen
export function findRow(gray, W, H, box, count) {
  for (const shift of [0, 0.3, -0.3]) {
    const corners = rowAt(gray, W, H, { ...box, y: box.y + shift * box.h }, count);
    if (corners) return corners;
  }
  return null;
}

function rowAt(gray, W, H, box, count) {
  // die Texterkennung liefert Kommazahlen, Bildpunkte brauchen ganze
  box = { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h) };
  const d = Math.max(3, Math.round(box.h / 4));
  const at = (x, y) => gray[Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))];
  // dünne dunkle Linie: dunkler als beide Seiten
  const acrossY = (x, y) => at(x, y) < Math.min(at(x, y - d), at(x, y + d)) - 14;
  const acrossX = (x, y) => at(x, y) < Math.min(at(x - d, y), at(x + d, y)) - 14;

  const segment = Math.round(box.h * 4);
  const lineShare = (x, y) => {
    let n = 0;
    for (let i = x; i < x + segment; i++) if (acrossY(i, y - 1) || acrossY(i, y) || acrossY(i, y + 1)) n++;
    return n / segment;
  };
  // nächste waagrechte Linie ab "from" in Richtung dir
  const seek = (x, from, dir, steps) => {
    for (let k = 0; k <= steps; k++) {
      const y = from + dir * k;
      if (lineShare(x, y) > 0.6) {
        let best = y;
        for (let j = 1; j <= 3; j++) if (lineShare(x, y + dir * j) > lineShare(x, best)) best = y + dir * j;
        return best;
      }
    }
    return null;
  };

  const cy = Math.round(box.y + box.h / 2);
  const start = Math.round(box.x + box.w);
  const tracked = (dir) => {
    const points = [];
    let y = null, lost = 0;
    for (let x = start; x + segment <= W && lost < 3; x += segment) {
      const found = y === null
        ? seek(x, cy + dir * Math.round(box.h * 0.4), dir, Math.round(box.h * 1.5))
        : seek(x, y - dir * d, dir, 2 * d);
      if (found === null) { lost++; continue; }
      lost = 0; y = found;
      points.push({ x: x + segment / 2, y });
    }
    return points;
  };
  const fit = (points) => {
    if (points.length < 2) return null;
    const mx = points.reduce((s, p) => s + p.x, 0) / points.length, my = points.reduce((s, p) => s + p.y, 0) / points.length;
    const slope = points.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / points.reduce((s, p) => s + (p.x - mx) ** 2, 0);
    return (x) => my + slope * (x - mx);
  };
  const top = fit(tracked(-1)), bottom = fit(tracked(1));
  if (!top || !bottom) return null;
  // eine Zeile ist ungefähr so hoch wie die Schrift
  const thickness = bottom(start) - top(start);
  if (thickness < box.h * 0.6 || thickness > box.h * 2) return null;

  // Senkrechte Linien laufen durch die ganze Tabelle: auch die Zeilen darüber und darunter
  // prüfen, damit Farben und Schrift in der eigenen Zeile nicht stören.
  const share = (x) => {
    const y0 = Math.round(top(x)) + 2, y1 = Math.round(bottom(x)) - 2, height = Math.round(bottom(x) - top(x));
    const rows = [0, 1, -1, 2, -2].map((shift) => {
      let n = 0, total = 0;
      for (let y = y0 + shift * height; y <= y1 + shift * height; y++) { total++; if (acrossX(x - 1, y) || acrossX(x, y) || acrossX(x + 1, y)) n++; }
      return total ? n / total : 0;
    }).sort((a, b) => b - a);
    return (rows[0] + rows[1] + rows[2]) / 3; // die drei besten Zeilen zählen
  };
  const peaks = [];
  let run = [];
  for (let x = Math.max(0, start - box.h); x <= W; x++) {
    if (x < W && share(x) >= 0.65) run.push(x);
    else if (run.length) { peaks.push((run[0] + run[run.length - 1]) / 2); run = []; }
  }
  const height = bottom(start) - top(start);
  const gaps = peaks.slice(1).map((p, i) => p - peaks[i]).filter((g) => g > height * 1.3 && g < height * 5).sort((a, b) => a - b);
  if (!gaps.length) return null;
  const typical = gaps[Math.floor(gaps.length / 2)];

  // erste Reihe von count+1 gleich weit entfernten Linien = Tag 1 bis letzter Tag
  for (const first of peaks) {
    const lines = [first];
    let width = typical, missed = 0, found = 0;
    while (lines.length <= count && missed <= 2) {
      const last = lines[lines.length - 1], next = last + width;
      const hit = peaks.filter((p) => Math.abs(p - next) <= width * 0.25).sort((a, b) => Math.abs(a - next) - Math.abs(b - next))[0];
      if (hit === undefined) {
        if (lines.length === 1) break;
        lines.push(next); missed++;
      } else {
        width = 0.7 * width + 0.3 * (hit - last);
        lines.push(hit); missed = 0; found++;
      }
    }
    if (lines.length === count + 1 && found >= count * 0.75) {
      // Neben farbigen Feldern ist die erste Linie oft schwach: links davon nochmal genauer nachsehen
      const cell = (lines[count] - lines[0]) / count;
      while (lines[0] - cell > start) {
        let best = 0, at = 0;
        for (let x = Math.round(lines[0] - 1.2 * cell); x <= lines[0] - 0.8 * cell; x++) if (share(x) > best) { best = share(x); at = x; }
        if (best < 0.35) break;
        lines.unshift(at); lines.pop();
      }
      const a = lines[0], b = lines[count];
      return [{ x: a, y: top(a) }, { x: b, y: top(b) }, { x: b, y: bottom(b) }, { x: a, y: bottom(a) }];
    }
  }
  return null;
}

// Monat und Jahr, wie sie über dem Plan stehen („November 2026 – Soll“). Gibt "2026-11" oder null.
const MONTHS = ['januar', 'februar', 'marz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];
export function findMonth(lines) {
  const found = {};
  for (const line of lines) {
    const w = words(line.text);
    const year = w.find((t) => /^20\d\d$/.test(t));
    const mi = w.findIndex((t) => MONTHS.some((m) => close(t, m)) || t === 'janner');
    if (year && mi >= 0) {
      const index = MONTHS.findIndex((m) => close(w[mi], m) || (w[mi] === 'janner' && m === 'januar'));
      const key = year + '-' + String(index + 1).padStart(2, '0');
      found[key] = (found[key] || 0) + 1;
    }
  }
  return Object.entries(found).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

const grays = new WeakMap();
function grayOf(source) {
  if (!grays.has(source)) {
    const im = source.getContext('2d').getImageData(0, 0, source.width, source.height).data;
    const gray = new Uint8Array(source.width * source.height);
    for (let i = 0; i < gray.length; i++) gray[i] = 0.3 * im[i * 4] + 0.55 * im[i * 4 + 1] + 0.15 * im[i * 4 + 2];
    grays.set(source, gray);
  }
  return grays.get(source);
}

// Das ganze Foto einmal lesen: Textzeilen in den Maßen des Fotos. recognize bekommt ein Bild (data-URL).
export async function pageLines(source, recognize) {
  const scale = Math.min(2.5, Math.max(1, 2400 / source.width));
  const big = document.createElement('canvas');
  big.width = Math.round(source.width * scale);
  big.height = Math.round(source.height * scale);
  big.getContext('2d').drawImage(source, 0, 0, big.width, big.height);
  const lines = await recognize(big.toDataURL('image/jpeg', 0.92));
  return lines && lines.map((l) => ({ text: l.text, x: l.x / scale, y: l.y / scale, w: l.w / scale, h: l.h / scale }));
}

// Zeilen mit dem Namen und deren Tagesspalten (count Tage)
export function locate(source, lines, name, count) {
  const hits = findName(lines, name);
  const gray = grayOf(source);
  return { names: hits.length, rows: hits.map((box) => ({ box, corners: findRow(gray, source.width, source.height, box, count) })).filter((r) => r.corners) };
}
