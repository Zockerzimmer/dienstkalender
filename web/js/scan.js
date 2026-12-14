// Liest eine Zeile des ausgedruckten Dienstplans, ganz auf dem Gerät.
// Ablauf: vier Ecken der Zeile antippen -> gerade ziehen -> je Tag eine Zelle ->
// mit bekannten Kürzeln vergleichen. Bestätigte Zellen werden als Muster gemerkt.

export const ROSTER_CODES = ['/', 'U', 'ZA', 'NG', 'PN', 'LN', 'BL', 'H1', 'H2', 'H3', 'GD', 'G1', 'HD', 'FBn', 'FBf', 'TS', 'AT', 'NO', 'NA', 'AP', 'ME', 'V2', 'V3', '10', 'C7', 'KD', 'A3', 'A4'];
const CW = 96, CH = 40;      // Zelle nach dem Geradeziehen
const W = 24, H = 16;        // Vergleichsraster

// corners: links oben, rechts oben, rechts unten, links unten (Bildkoordinaten).
// Die Zellen behalten ihr Seitenverhältnis, sonst wären die Buchstaben verzerrt.
export function cutCells(source, corners, count) {
  const src = source.getContext('2d').getImageData(0, 0, source.width, source.height);
  const [a, b, c, d] = corners;
  const len = (p, q) => Math.hypot(q.x - p.x, q.y - p.y);
  const ratio = (len(a, b) + len(d, c)) / 2 / count / ((len(a, d) + len(b, c)) / 2 || 1);
  const width = Math.max(30, Math.min(140, Math.round(CH * ratio)));
  const cells = [];
  for (let n = 0; n < count; n++) {
    const gray = new Float32Array(width * CH);
    for (let y = 0; y < CH; y++) {
      for (let x = 0; x < width; x++) {
        const u = (n + (x + 0.5) / width) / count, v = (y + 0.5) / CH;
        const px = (a.x + (b.x - a.x) * u) * (1 - v) + (d.x + (c.x - d.x) * u) * v;
        const py = (a.y + (b.y - a.y) * u) * (1 - v) + (d.y + (c.y - d.y) * u) * v;
        gray[y * width + x] = sample(src, px, py);
      }
    }
    gray.width = width;
    cells.push(gray);
  }
  return cells;
}

function sample(img, x, y) {
  const x0 = Math.max(0, Math.min(img.width - 2, Math.floor(x))), y0 = Math.max(0, Math.min(img.height - 2, Math.floor(y)));
  const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
  const lum = (i, j) => { const k = (j * img.width + i) * 4; return 0.3 * img.data[k] + 0.55 * img.data[k + 1] + 0.15 * img.data[k + 2]; };
  return (lum(x0, y0) * (1 - fx) + lum(x0 + 1, y0) * fx) * (1 - fy) + (lum(x0, y0 + 1) * (1 - fx) + lum(x0 + 1, y0 + 1) * fx) * fy;
}

// Vergrößerte Einzelzellen mit weißem Rand für die Texterkennung; so wurde sie auch vermessen.
export function ocrImages(source, corners, count) {
  const src = source.getContext('2d').getImageData(0, 0, source.width, source.height);
  const [a, b, c, d] = corners;
  const len = (p, q) => Math.hypot(q.x - p.x, q.y - p.y);
  const ratio = (len(a, b) + len(d, c)) / 2 / count / ((len(a, d) + len(b, c)) / 2 || 1);
  const H = 104, B = 40, TRIM = 0.036; // TRIM: die Trennstriche links und rechts
  const width = Math.max(40, Math.min(360, Math.round(H * ratio * (1 - 2 * TRIM))));
  const canvas = document.createElement('canvas');
  canvas.width = width + 2 * B; canvas.height = H + 2 * B;
  const ctx = canvas.getContext('2d');
  return Array.from({ length: count }, (_, n) => {
    const img = ctx.createImageData(width, H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < width; x++) {
        const u = (n + TRIM + ((x + 0.5) / width) * (1 - 2 * TRIM)) / count, v = (y + 0.5) / H;
        const px = (a.x + (b.x - a.x) * u) * (1 - v) + (d.x + (c.x - d.x) * u) * v;
        const py = (a.y + (b.y - a.y) * u) * (1 - v) + (d.y + (c.y - d.y) * u) * v;
        const l = sample(src, px - 0.5, py - 0.5);
        img.data.set([l, l, l, 255], (y * width + x) * 4);
      }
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

// Schrift freistellen: dunkler (oder auf dunklem Grund heller) als der Zellhintergrund.
// Zusammenhängende Flecken am Zellrand sind Tabellenlinien und zählen nicht.
// Liefert ein W×H-Muster oder null für eine leere Zelle.
export function features(gray, width = gray.width || CW, height = CH) {
  const sorted = [...gray].sort((p, q) => p - q);
  const bg = sorted[Math.floor(sorted.length * 0.6)];
  const light = bg < 100;                                  // heller Text auf dunklem Grund
  const strength = (v) => (light ? v - bg : bg - v);
  let peak = 0;
  const mx = Math.round(width * 0.12), my = Math.round(height * 0.15);
  for (let y = my; y < height - my; y++) for (let x = mx; x < width - mx; x++) peak = Math.max(peak, strength(gray[y * width + x]));
  if (peak < 22) return null;
  const limit = peak * 0.45;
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
  return { bits, aspect: (x1 - x0) / (y1 - y0) };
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

export function cellImage(gray) {
  const c = document.createElement('canvas');
  c.width = gray.width; c.height = CH;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(gray.width, CH);
  gray.forEach((v, i) => img.data.set([v, v, v, 255], i * 4));
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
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
    || '';
}
