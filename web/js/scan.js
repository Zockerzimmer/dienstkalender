// Liest eine Zeile des ausgedruckten Dienstplans, ganz auf dem Gerät.
// Ablauf: Raster der Zeile (find.js) -> je Tag ein gerade gezogenes Feld -> Farbe und Schrift
// getrennt auswerten. Bestätigte Felder werden als Muster gemerkt.

export const ROSTER_CODES = ['/', 'U', 'ZA', 'NG', 'PN', 'LN', 'BL', 'H1', 'H2', 'H3', 'GD', 'G1', 'HD', 'FBn', 'FBf', 'TS', 'AT', 'NO', 'NA', 'AP', 'ME', 'V2', 'V3', '10', 'C7', 'KD', 'A3', 'A4', 'RN', 'EL', 'SC', 'A'];
export const WFREI = 'WFrei'; // hellgrünes Feld ohne Text
const CW = 96, CH = 40;      // Zelle nach dem Geradeziehen
const W = 24, H = 16;        // Vergleichsraster

const len = (p, q) => Math.hypot(q.x - p.x, q.y - p.y);
const pixels = (source) => source.getContext('2d').getImageData(0, 0, source.width, source.height);

// Zieht ein Viereck [links oben, rechts oben, rechts unten, links unten] gerade; trim lässt links und rechts etwas weg
function warp(src, [a, b, c, d], width, height, trim = 0) {
  const out = new ImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = trim + ((x + 0.5) / width) * (1 - 2 * trim), v = (y + 0.5) / height;
      const px = (a.x + (b.x - a.x) * u) * (1 - v) + (d.x + (c.x - d.x) * u) * v - 0.5;
      const py = (a.y + (b.y - a.y) * u) * (1 - v) + (d.y + (c.y - d.y) * u) * v - 0.5;
      const k = (y * width + x) * 4;
      for (let ch = 0; ch < 3; ch++) out.data[k + ch] = sample(src, px, py, ch);
      out.data[k + 3] = 255;
    }
  }
  return out;
}

// Seitenverhältnis der Felder; sonst wären die Buchstaben verzerrt
const ratioOf = (quads) => {
  const v = quads.map(([a, b, c, d]) => (len(a, b) + len(d, c)) / ((len(a, d) + len(b, c)) || 1)).sort((x, y) => x - y);
  return v[Math.floor(v.length / 2)];
};

// quads: Vierecke aus dem Raster. Je Feld: gray (Vergleich), color (Farbe des Feldes), image (farbiges Bild)
export function cutCells(source, quads) {
  const src = pixels(source), white = paperWhite(src, quads);
  const width = Math.max(30, Math.min(140, Math.round(CH * ratioOf(quads))));
  return quads.map((quad) => {
    const image = warp(src, quad, width, CH);
    const gray = new Float32Array(width * CH), color = cellColor(image, white), d = image.data;
    // auf weißem Grund zählt der dunkelste Farbkanal, damit rote und blaue Schrift kräftig bleibt
    for (let i = 0; i < gray.length; i++) gray[i] = color.name === 'weiss' ? Math.min(255, ...white.map((w, c) => (d[i * 4 + c] / w) * 255)) : lum(d, i * 4);
    gray.width = width;
    return { gray, image, color };
  });
}

const lum = (d, k) => 0.3 * d[k] + 0.55 * d[k + 1] + 0.15 * d[k + 2];

// Papierweiß rund um die Zeile, damit gelbliches Licht die Farben nicht verschiebt
function paperWhite(src, quads) {
  const h = len(quads[0][0], quads[0][3]), x0 = quads[0][0].x, x1 = quads[quads.length - 1][1].x;
  const lists = [[], [], []];
  for (const q of quads) {
    for (let dy = -4; dy <= 5; dy += 0.25) {
      for (const u of [0.2, 0.5, 0.8]) {
        const x = Math.round(q[0].x + (q[1].x - q[0].x) * u), y = Math.round(q[0].y + dy * h);
        if (x < 0 || y < 0 || x >= src.width || y >= src.height || x < x0 || x > x1) continue;
        const k = (y * src.width + x) * 4;
        for (let c = 0; c < 3; c++) lists[c].push(src.data[k + c]);
      }
    }
  }
  return lists.map((l) => l.sort((a, b) => a - b)[Math.floor(l.length * 0.9)] || 255);
}

// Grundfarbe eines Feldes: weiss, gelb (Wochenende/Feiertag), gruen, rot, blau, lila oder dunkel.
export function cellColor(image, white = [255, 255, 255]) {
  const { width, height, data } = image, lists = [[], [], []];
  for (let y = Math.round(height * 0.18); y < height * 0.82; y++) {
    for (let x = Math.round(width * 0.12); x < width * 0.88; x++) for (let c = 0; c < 3; c++) lists[c].push(data[(y * width + x) * 4 + c]);
  }
  // Schrift bedeckt weniger als die Hälfte: der mittlere Wert ist der Grund
  const [r, g, b] = lists.map((l, c) => Math.min(1, l.sort((p, q) => p - q)[l.length >> 1] / white[c]));
  const max = Math.max(r, g, b), min = Math.min(r, g, b), sat = max ? (max - min) / max : 0;
  const hue = max === min ? 0 : (max === r ? ((g - b) / (max - min) + 6) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4) * 60;
  let name = 'weiss';
  if (sat > 0.22) name = hue < 25 || hue >= 320 ? 'rot' : hue < 72 ? 'gelb' : hue < 172 ? 'gruen' : hue < 235 ? 'blau' : 'lila';
  else if (max < 0.5) name = 'dunkel';
  return { name, hue: Math.round(hue), sat: Math.round(sat * 100) / 100, val: Math.round(max * 100) / 100 };
}

function sample(img, x, y, ch) {
  const x0 = Math.max(0, Math.min(img.width - 2, Math.floor(x))), y0 = Math.max(0, Math.min(img.height - 2, Math.floor(y)));
  const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
  const k = (y0 * img.width + x0) * 4 + ch, down = img.width * 4, d = img.data;
  return (d[k] * (1 - fx) + d[k + 4] * fx) * (1 - fy) + (d[k + down] * (1 - fx) + d[k + down + 4] * fx) * fy;
}

// Vergrößerte Einzelzellen mit weißem Rand für die Texterkennung; so wurde sie auch vermessen.
// Farbige Felder werden dafür zu dunkler Schrift auf hellem Grund.
export function ocrImages(source, quads) {
  const src = pixels(source);
  const H = 104, B = 40, TRIM = 0.036; // TRIM: die Trennstriche links und rechts
  const width = Math.max(40, Math.min(360, Math.round(H * ratioOf(quads) * (1 - 2 * TRIM))));
  const canvas = document.createElement('canvas');
  canvas.width = width + 2 * B; canvas.height = H + 2 * B;
  const ctx = canvas.getContext('2d');
  return quads.map((quad) => {
    const img = warp(src, quad, width, H, TRIM);
    const gray = new Float32Array(width * H);
    for (let i = 0; i < gray.length; i++) gray[i] = lum(img.data, i * 4);
    const inner = gray.filter((_, i) => { const x = i % width, y = (i - x) / width; return x > width * 0.1 && x < width * 0.9 && y > H * 0.15 && y < H * 0.85; }).sort();
    const bg = inner[Math.floor(inner.length * 0.6)], lo = inner[Math.floor(inner.length * 0.01)], hi = inner[Math.floor(inner.length * 0.99)];
    const light = hi - bg > bg - lo, contrast = light ? hi - bg : bg - lo; // helle Schrift auf dunklem Grund
    const flat = bg < 150 && contrast > 18;
    for (let i = 0; i < gray.length; i++) {
      const v = flat ? 235 - (Math.max(0, light ? gray[i] - bg : bg - gray[i]) / contrast) * 205 : gray[i];
      img.data.set([v, v, v, 255], i * 4);
    }
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.putImageData(img, B, B);
    return canvas.toDataURL();
  });
}

// Kombination: Nennt die Texterkennung ein bekanntes Kürzel mit mindestens zwei Zeichen, gilt das.
// Einzelne Zeichen ("U", "/") erkennt sie nicht, dort bleibt das eigene Verfahren.
export function combine(res, text, codes) {
  if (text === 'FB') return { code: res.code.startsWith('FB') ? res.code : 'FBn', sure: false };
  if (!text || text.length < 2 || !codes.includes(text)) return res;
  // widersprechen sich zwei sichere Ergebnisse, soll man hinschauen
  return { code: text, sure: !(res.sure && res.code !== text) };
}

// Unterschied zwischen Grund und dunkelsten Stellen in der Feldmitte, in Prozent. Leere Felder liegen unter 9, beschriebene über 12.
export function inkContrast(gray, width = gray.width || CW, height = CH) {
  const v = [];
  for (let y = Math.round(height * 0.2); y < height * 0.8; y++) for (let x = Math.round(width * 0.15); x < width * 0.85; x++) v.push(gray[y * width + x]);
  v.sort((a, b) => a - b);
  const mid = v[v.length >> 1] || 1;
  return (100 * (mid - v[Math.floor(v.length * 0.03)])) / mid;
}
const FAINT = 10.5;
export const hasInk = (cell) => inkContrast(cell.gray) >= FAINT;

// Antwort der Texterkennung auf die Schreibweise der bekannten Kürzel bringen
export function cleanText(text, codes) {
  const s = (text || '').replace(/\s+/g, '');
  return codes.find((c) => c.toLowerCase() === s.toLowerCase()) || s;
}

// Passt die Zeile zum Monat? Samstage und Sonntage sind im Plan gelb. null = am Ausdruck nicht zu erkennen
export function weekendsFit(colors, weekend) {
  if (colors.filter((c) => c === 'gelb').length < 3) return null;
  return colors.filter((c, i) => weekend[i] && c === 'weiss').length < 3;
}

// Auf unscharfen Fotos verschmilzt die Schrift mit den Linien; dann hilft eine strengere Grenze
export function features(gray, width = gray.width || CW, height = CH) {
  const found = inkOf(gray, width, height, 0.45);
  if (found || inkContrast(gray, width, height) < FAINT) return found;
  return inkOf(gray, width, height, 0.6) || inkOf(gray, width, height, 0.75);
}

// Schrift freistellen: dunkler (oder auf dunklem Grund heller) als der Zellhintergrund.
// Zusammenhängende Flecken am Zellrand sind Tabellenlinien und zählen nicht.
// Liefert ein W×H-Muster oder null für eine leere Zelle.
function inkOf(gray, width, height, share) {
  const sorted = [...gray].sort((p, q) => p - q);
  const bg = sorted[Math.floor(sorted.length * 0.6)];
  const light = bg < 100;                                  // heller Text auf dunklem Grund
  const strength = (v) => (light ? v - bg : bg - v);
  let peak = 0;
  const mx = Math.round(width * 0.12), my = Math.round(height * 0.15);
  for (let y = my; y < height - my; y++) for (let x = mx; x < width - mx; x++) peak = Math.max(peak, strength(gray[y * width + x]));
  if (peak < 22) return null;
  const limit = peak * share;
  const seen = new Uint8Array(width * height);
  const keep = new Uint8Array(width * height);
  let x0 = width, x1 = 0, y0 = height, y1 = 0;
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || strength(gray[start]) <= limit) continue;
    const blob = [start];
    seen[start] = 1;
    let edge = false;
    for (let i = 0; i < blob.length; i++) {
      const x = blob[i] % width, y = (blob[i] - x) / width;
      if (x < 2 || y < 2 || x >= width - 2 || y >= height - 2) edge = true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, k = ny * width + nx;
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && !seen[k] && strength(gray[k]) > limit) { seen[k] = 1; blob.push(k); }
      }
    }
    if (edge || blob.length < 12) continue;
    for (const k of blob) {
      const x = k % width, y = (k - x) / width;
      keep[k] = 1;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
    }
  }
  if (x1 <= x0) return null;
  const bits = new Array(W * H).fill(0);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const k = Math.floor(y0 + ((y + 0.5) / H) * (y1 - y0)) * width + Math.floor(x0 + ((x + 0.5) / W) * (x1 - x0));
      bits[y * W + x] = keep[k] ? Math.max(0, Math.min(1, strength(gray[k]) / peak)) : 0;
    }
  }
  return { bits, aspect: (x1 - x0) / (y1 - y0), mid: (x0 + x1) / 2 / width };
}

// Farbe und Schrift zusammen. extra: Zusatzzeile, dort zählen nur Felder mit Text.
export function readCell(cell, list, raw, codes, extra = false) {
  const text = cleanText(raw, codes);
  if (extra && !hasInk(cell)) return { f: null, code: '', sure: true };
  const f = features(cell.gray), color = cell.color.name;
  if (color === 'gruen' && !extra) {
    // Dunkelgrün mit blassem „U“ ist Urlaub, hellgrün ohne Text ist WFrei. Der Farbton trennt beide klar.
    const hue = cell.color.hue;
    if (text.length > 1 && codes.includes(text)) return { f, code: text, sure: false };
    return { f: null, code: hue >= 115 ? 'U' : WFREI, sure: hue >= 122 || (hue <= 108 && text !== 'U') };
  }
  const known = text.length > 1 && codes.includes(text);
  if (!f) {
    // Steht etwas da, das nicht lesbar ist, muss sie es prüfen; sonst ginge ein Dienst still verloren
    if (color === 'rot' && !extra && !known && hasInk(cell)) return { f, code: 'PN', sure: true }; // hellrot mit Schrift ist nur PN
    return { f, code: known ? text : '', sure: !hasInk(cell) };
  }
  // Die Farbe schränkt ein, was dort stehen kann
  const allowed = color === 'rot' ? (c) => c !== '/' && c !== 'U' : (c) => c !== 'U';
  let res = combine(classify(f, list.filter((t) => allowed(t.code))), text, codes);
  // hellrot unterlegt ist nur PN (Bereitschaft)
  if (color === 'rot' && !extra && !known) res = { code: 'PN', sure: true };
  // so schmal ist sonst kein Kürzel; steht es nicht in der Mitte, fehlt ein Buchstabe (unscharfes Foto)
  if (color !== 'rot' && !extra && !known && f.aspect < 0.75) res = { code: '/', sure: Math.abs(f.mid - 0.5) < 0.09 };
  // Zusatzzeile: „/“ heißt nichts; Unlesbares wird zum Prüfen vorgelegt statt weggelassen
  if (extra && res.code === '/') return { f, code: '', sure: res.sure };
  if (extra && !res.sure && (res.score ?? 1) < 0.35) return { f, code: '', sure: false };
  return { f, code: res.code, sure: res.sure, score: res.score };
}

// Vergleichsmuster: gezeichnete Kürzel plus früher bestätigte Zellen
export function templates(codes, learned = []) {
  const canvas = document.createElement('canvas');
  canvas.width = CW; canvas.height = CH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const out = [];
  for (const code of codes) {
    for (const font of ['400 26px Arial, Helvetica, sans-serif', '700 26px Arial, Helvetica, sans-serif']) {
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, CW, CH);
      ctx.fillStyle = '#000'; ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.filter = 'blur(0.6px)';
      ctx.fillText(code, CW / 2, CH / 2);
      const img = ctx.getImageData(0, 0, CW, CH).data;
      const gray = new Float32Array(CW * CH);
      for (let i = 0; i < gray.length; i++) gray[i] = img[i * 4];
      const f = features(gray);
      if (f) out.push({ code, ...f });
    }
  }
  return out.concat(learned);
}

function similarity(a, b) {
  const n = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let top = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; top += x * y; da += x * x; db += y * y; }
  return top / Math.sqrt(da * db || 1);
}

export function classify(f, list) {
  if (!f) return { code: '', score: 1, sure: false };
  const best = new Map();
  for (const t of list) {
    const score = similarity(f.bits, t.bits) - 0.35 * Math.abs(Math.log(f.aspect / t.aspect)) + (t.learned ? 0.05 : 0);
    if (score > (best.get(t.code) ?? -9)) best.set(t.code, score);
  }
  const ranked = [...best].sort((a, b) => b[1] - a[1]);
  const [code, score] = ranked[0] || ['', 0];
  return { code, score, sure: score > 0.6 && score - (ranked[1]?.[1] ?? 0) > 0.08 };
}

export const compact = (f, code) => ({ code, aspect: Math.round(f.aspect * 100) / 100, bits: f.bits.map((v) => Math.round(v * 9) / 9), learned: true });

// Farbiges Bild eines Feldes
export function cellCanvas(cell) {
  const c = document.createElement('canvas');
  c.width = cell.image.width; c.height = cell.image.height;
  c.getContext('2d').putImageData(cell.image, 0, 0);
  return c;
}

// Welche Schichtart meint ein Kürzel aus dem Plan?
export function defaultType(code, types) {
  if (!code || code === '/') return '';
  const by = (fn) => types.find(fn)?.id;
  return by((t) => t.short.toLowerCase() === code.toLowerCase())
    || (code.startsWith('FB') && by((t) => t.group === 'fortbildung'))
    || (code === 'TS' && by((t) => t.group === 'team'))
    || (code === 'U' && by((t) => t.group === 'urlaub'))
    || (code === 'ZA' && by((t) => t.group === 'za'))
    || (code === WFREI && by((t) => t.group === 'wunschfrei'))
    || '';
}
