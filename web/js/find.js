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

  const cols = columns(uprights(gray, W, H, (x) => (top(x) + bottom(x)) / 2, bottom(start) - top(start), start), count, bottom(start) - top(start));
  if (!cols || cols.strength < 0.45) return null;
  const a = cols.xs[0], b = cols.xs[count];
  return [{ x: a, y: top(a) }, { x: b, y: top(b) }, { x: b, y: bottom(b) }, { x: a, y: bottom(a) }];
}

// Stärke (0..1) einer senkrechten Linie je x. Die Linien laufen durch die ganze Tabelle, deshalb zählen
// die Zeilen darüber und darunter mit. Schräg fotografiert stehen sie schief: mehrere Neigungen versuchen.
function uprights(gray, W, H, mid, h, from) {
  const at = (x, y) => gray[Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))];
  const d = Math.max(3, Math.round(h * 0.18)), line = new Float32Array(W);
  for (let x = Math.max(d, Math.round(from)); x < W - d; x++) {
    const my = mid(x);
    for (let lean = -0.2; lean <= 0.201; lean += 0.04) {
      let n = 0;
      for (let k = -14; k <= 18; k++) {
        const dy = (k / 8) * h, cx = Math.round(x + lean * dy), cy = Math.round(my + dy);
        if (at(cx, cy) < Math.min(at(cx - d, cy), at(cx + d, cy)) - 10) n++;
      }
      line[x] = Math.max(line[x], n / 33);
    }
  }
  return line;
}

// Die count+1 Tagesstriche: möglichst starke Linien mit fast gleichem Abstand, der sich nur langsam
// ändern darf (Perspektive). Links davon steht der Name, rechts eine breitere Spalte.
function columns(line, count, h, first = [0, line.length], last = [0, line.length]) {
  const W = line.length, step = Math.max(0.5, h / 40), widths = [];
  for (let w = h * 1.2; w <= h * 4; w += step) widths.push(w);
  const near = new Float32Array(W), r = Math.max(1, Math.round(h / 20));
  for (let x = 0; x < W; x++) for (let i = -r; i <= r; i++) near[x] = Math.max(near[x], (line[x + i] || 0) - Math.abs(i) * 0.01);
  const n = widths.length, NO = -1e9;
  let prev = new Float32Array(n * W).fill(NO);
  widths.forEach((w, k) => { for (let x = Math.max(0, Math.ceil(first[0])); x < Math.min(W, first[1]); x++) if (near[x] > 0.15) prev[k * W + x] = near[x] - (near[Math.round(x - w)] || 0); });
  const back = [];
  for (let i = 1; i <= count; i++) {
    const next = new Float32Array(n * W).fill(NO), from = new Int8Array(n * W);
    for (let k = 0; k < n; k++) {
      const w = Math.round(widths[k]);
      for (let x = w; x < W; x++) {
        let best = NO, dir = 0;
        for (let q = -1; q <= 1; q++) {
          if (k + q < 0 || k + q >= n) continue;
          const v = prev[(k + q) * W + x - w] - (q ? 0.06 : 0);
          if (v > best) { best = v; dir = q; }
        }
        if (best > NO / 2) { next[k * W + x] = best + near[x]; from[k * W + x] = dir; }
      }
    }
    back.push(from); prev = next;
  }
  let score = NO, k = 0, x = 0;
  for (let q = 0; q < n; q++) for (let p = Math.max(0, Math.ceil(last[0])); p < Math.min(W, last[1]); p++) { const v = prev[q * W + p] - 0.5 * (near[Math.round(p + widths[q])] || 0); if (v > score) { score = v; k = q; x = p; } }
  if (score < NO / 2) return null;
  const xs = [x];
  for (let i = count - 1; i >= 0; i--) { const q = back[i][k * W + x]; x -= Math.round(widths[k]); k += q; xs.unshift(x); }
  return { xs, strength: xs.reduce((s, p) => s + near[p], 0) / xs.length };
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

// Zeilen mit dem Namen und deren Tagesspalten (count Tage). Sind die Linien nicht eindeutig,
// gilt die Höhe, auf der der Name steht (rough: bitte prüfen).
export function locate(source, lines, name, count) {
  const hits = findName(lines, name);
  const gray = grayOf(source), W = source.width, H = source.height;
  const rows = hits.map((box) => ({ box, corners: findRow(gray, W, H, box, count) }));
  const exact = rows.filter((r) => r.corners);
  return { names: hits.length, rows: exact.length ? exact : rows.map(({ box }) => ({ box, corners: roughRow(gray, W, H, box, count), rough: true })) };
}

// Ersatzweg, wenn die waagrechten Linien nicht zu finden sind: Zeile auf Höhe des Namens.
export function roughRow(gray, W, H, box, count) {
  const at = (x, y) => gray[Math.max(0, Math.min(H - 1, Math.round(y))) * W + Math.max(0, Math.min(W - 1, Math.round(x)))];
  const h = box.h * 1.25, cy = box.y + box.h / 2, start = Math.round(box.x + box.w), d = Math.max(3, Math.round(box.h / 4));
  // Neigung des Blatts: dort liegen ober- und unterhalb der Schrift die meisten dunklen Striche
  let tilt = 0, most = -1;
  for (let k = -0.08; k <= 0.0801; k += 0.0025) {
    let sum = 0;
    for (const side of [-1, 1]) {
      let peak = 0;
      for (let off = box.h * 0.4; off <= box.h * 1.1; off += 0.5) {
        let n = 0;
        for (let x = start; x < W * 0.9; x += 4) { const y = cy + side * off + k * (x - start); n += Math.max(0, Math.min(30, Math.min(at(x, y - d), at(x, y + d)) - at(x, y))); }
        peak = Math.max(peak, n);
      }
      sum += peak;
    }
    if (sum > most) { most = sum; tilt = k; }
  }
  const mid = (x) => cy + tilt * (x - start);
  const cols = columns(uprights(gray, W, H, mid, h, start), count, h);
  const x0 = cols ? cols.xs[0] : start + h, x1 = cols ? cols.xs[count] : x0 + (W - x0) * 0.85;
  return [{ x: x0, y: mid(x0) - h / 2 }, { x: x1, y: mid(x1) - h / 2 }, { x: x1, y: mid(x1) + h / 2 }, { x: x0, y: mid(x0) + h / 2 }];
}

// Glatte Kurve (Grad 2) durch Messpunkte [i, wert, gewicht]; Ausreißer fallen heraus
function curve(points, limit) {
  let use = points.filter((p) => p[2] > 0);
  let f = () => 0;
  for (let round = 0; round < 4 && use.length >= 4; round++) {
    const m = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    for (const [i, v, w] of use) { const b = [1, i, i * i]; for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) m[r][c] += w * b[r] * b[c]; m[r][3] += w * b[r] * v; } }
    for (let r = 0; r < 3; r++) {
      let p = r; for (let q = r + 1; q < 3; q++) if (Math.abs(m[q][r]) > Math.abs(m[p][r])) p = q;
      [m[r], m[p]] = [m[p], m[r]];
      if (Math.abs(m[r][r]) < 1e-9) return f;
      for (let q = 0; q < 3; q++) if (q !== r) { const k = m[q][r] / m[r][r]; for (let c = r; c < 4; c++) m[q][c] -= k * m[r][c]; }
    }
    const [a, b, c] = [0, 1, 2].map((r) => m[r][3] / m[r][r]);
    f = (i) => a + b * i + c * i * i;
    const kept = points.filter((p) => p[2] > 0 && Math.abs(p[1] - f(p[0])) <= limit);
    if (kept.length === use.length) break;
    use = kept;
  }
  return f;
}

// Zerlegt die Zeile (vier Ecken) in einzelne Felder, die an den schwarzen Linien einrasten.
// Liefert { cells, subs }: je Tag ein Viereck; subs ist die Zeile direkt darunter oder null.
export function cellGrid(gray, W, H, corners, count) {
  const [a, b, c, d] = corners;
  const px = (x, y) => gray[Math.max(0, Math.min(H - 1, Math.round(y))) * W + Math.max(0, Math.min(W - 1, Math.round(x)))];
  const mix = (p, q, u) => ({ x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u });
  const height = (Math.hypot(d.x - a.x, d.y - a.y) + Math.hypot(c.x - b.x, c.y - b.y)) / 2;
  const cell = Math.hypot(b.x - a.x, b.y - a.y) / count;
  const s = Math.max(2, Math.round(Math.min(height, cell) * 0.13));
  const darkX = (x, y) => Math.max(0, Math.min(40, Math.min(px(x - s, y), px(x + s, y)) - px(x, y)));
  const darkY = (x, y) => Math.max(0, Math.min(40, Math.min(px(x, y - s), px(x, y + s)) - px(x, y)));

  // senkrechte Linien: Versatz und Neigung je Spalte
  const middle = (x) => { const u = (x - (a.x + d.x) / 2) / ((b.x + c.x) / 2 - (a.x + d.x) / 2); return mix(mix(a, b, u), mix(d, c, u), 0.5).y; };
  const left = (a.x + d.x) / 2, right = (b.x + c.x) / 2, reach = cell * 0.55;
  const cols = columns(uprights(gray, W, H, middle, height, left - 2 * cell), count, height, [left - reach, left + reach], [right - reach, right + reach]);
  const range = cols && cols.strength > 0.3 ? 0.15 : 0.35;
  const found = [];
  for (let i = 0; i <= count; i++) {
    const x = range < 0.2 ? cols.xs[i] : left + (right - left) * (i / count), p = { x, y: middle(x) };
    let best = { score: 0, dx: 0, lean: 0 };
    for (let lean = -0.2; lean <= 0.201; lean += 0.02) {
      for (let dx = -cell * range; dx <= cell * range; dx += 0.5) {
        let n = 0;
        for (let k = -10; k <= 14; k++) { const dy = (k / 8) * height; n += darkX(p.x + dx + lean * dy, p.y + dy); }
        const score = (n / 25) * (1 - 0.4 * Math.abs(dx) / cell);
        if (score > best.score) best = { score, dx, lean };
      }
    }
    found.push({ p, ...best });
  }
  const strong = (list) => { const v = list.map((q) => q.score).sort((x, y) => x - y); return Math.max(3, v[Math.floor(v.length / 2)] * 0.5); };
  const min = strong(found);
  const weight = (q) => (q.score >= min ? q.score : 0);
  const dxAt = curve(found.map((q, i) => [i, q.dx, weight(q)]), cell * 0.1);
  const leanAt = curve(found.map((q, i) => [i, q.lean, weight(q)]), 0.05);
  const xAt = found.map((q, i) => {
    const smooth = dxAt(i);
    return { x: q.p.x + (weight(q) && Math.abs(q.dx - smooth) <= cell * 0.08 ? q.dx : smooth), y: q.p.y, lean: leanAt(i) };
  });

  // waagrechte Linien: ein Zug von Strich zu Strich, der auch Knicke im Papier mitmacht
  const horizontal = (yOf, from, to, wish) => {
    const step = Math.max(0.5, height / 32), n = Math.floor((to - from) / step) + 1, dyOf = (k) => from + k * step;
    const cost = (k) => 6 * Math.abs(dyOf(k) - wish) / height;
    let prev = Array.from({ length: n }, (_, k) => -cost(k));
    const back = [], bow = Math.ceil((height * 0.3) / step);
    for (let i = 0; i < count; i++) {
      const next = new Array(n).fill(-1e9), dir = new Array(n).fill(0);
      for (let k = 0; k < n; k++) {
        for (let q = Math.max(0, k - bow); q <= Math.min(n - 1, k + bow); q++) {
          const y0 = yOf(i) + dyOf(q), y1 = yOf(i + 1) + dyOf(k);
          let sum = 0;
          for (let j = 1; j < 12; j++) { const u = j / 12; sum += darkY(xAt[i].x + (xAt[i + 1].x - xAt[i].x) * u, y0 + (y1 - y0) * u); }
          const v = prev[q] + sum / 11 - 15 * Math.abs(dyOf(k) - dyOf(q)) / height - cost(k);
          if (v > next[k]) { next[k] = v; dir[k] = q; }
        }
      }
      back.push(dir); prev = next;
    }
    let k = prev.indexOf(Math.max(...prev));
    const dys = [dyOf(k)];
    for (let i = count - 1; i >= 0; i--) { k = back[i][k]; dys.unshift(dyOf(k)); }
    // Anteil der Felder, an denen wirklich eine Linie liegt
    let good = 0;
    for (let i = 0; i < count; i++) {
      let n = 0;
      for (let j = 1; j < 12; j++) { const u = j / 12, y = yOf(i) + dys[i] + (yOf(i + 1) + dys[i + 1] - yOf(i) - dys[i]) * u, x = xAt[i].x + (xAt[i + 1].x - xAt[i].x) * u; if (Math.max(darkY(x, y - 1), darkY(x, y), darkY(x, y + 1)) > 7) n++; }
      if (n >= 7) good++;
    }
    good /= count;
    return { y: (i) => yOf(i) + (good >= 0.3 ? dys[i] : wish), good };
  };
  const top = horizontal((i) => mix(a, b, i / count).y, -height * 0.45, height * 0.45, 0).y;
  const bottom = horizontal((i) => mix(d, c, i / count).y, -height * 0.45, height * 0.45, 0).y;
  const below = horizontal((i) => bottom(i), height * 0.6, height * 1.5, height);
  const point = (i, y) => ({ x: xAt[i].x + xAt[i].lean * (y - xAt[i].y), y });
  const row = (up, down) => Array.from({ length: count }, (_, i) => [point(i, up(i)), point(i + 1, up(i + 1)), point(i + 1, down(i + 1)), point(i, down(i))]);
  return { cells: row(top, bottom), subs: below.good >= 0.5 ? row(bottom, below.y) : null };
}

// Felder der eigenen Zeile und der Zusatzzeile darunter. Steht dort schon der nächste Name, gibt es keine.
export function grid(source, corners, count, lines) {
  const g = cellGrid(grayOf(source), source.width, source.height, corners, count);
  if (g.subs && lines) {
    const [p, , , q] = g.subs[0], y = (p.y + q.y) / 2, h = q.y - p.y;
    if (lines.some((l) => l.x + l.w / 2 < p.x && /\p{L}{3}/u.test(l.text) && Math.abs(l.y + l.h / 2 - y) < h * 0.4)) g.subs = null;
  }
  return g;
}
