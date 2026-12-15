// Bildbetrachter: Zwei-Finger-Zoom, Verschieben, Doppeltippen, Vollbild und ziehbare Eckpunkte.
// Das Element bleibt bestehen, auch wenn die Seite darum neu gezeichnet wird.

const MAX_ZOOM = 12; // Bildpunkte je Bildschirmpunkt

export function createViewer({ src, width, height, onTap, onPoint, onPointEnd }) {
  const el = document.createElement('div');
  el.className = 'viewer';
  el.innerHTML = `<div class="stage"><img alt="Foto des Dienstplans" draggable="false"><svg class="ov"></svg></div>
    <div class="vlayer"></div>
    <div class="vstatus" hidden></div>
    <div class="vbar"><button data-v="full" aria-label="Vollbild">⛶ Vollbild</button><button data-v="in" aria-label="Vergrößern">＋</button><button data-v="out" aria-label="Verkleinern">－</button><button data-v="row" hidden>🎯 Zeile</button><button data-v="fit">Alles</button><button data-v="texts" hidden>Aa</button></div>`;
  const stage = el.querySelector('.stage'), img = el.querySelector('img'), ov = el.querySelector('.ov'), layer = el.querySelector('.vlayer'), status = el.querySelector('.vstatus');
  img.src = src;
  stage.style.width = width + 'px';
  stage.style.height = height + 'px';
  ov.setAttribute('viewBox', `0 0 ${width} ${height}`);
  ov.setAttribute('width', width);
  ov.setAttribute('height', height);

  let s = 1, tx = 0, ty = 0, fitted = true;
  let points = [], label = null, rowBox = null, showTexts = false;
  const size = () => ({ w: el.clientWidth || 300, h: el.clientHeight || 300 });
  const fitScale = () => { const { w, h } = size(); return Math.min(w / width, h / height); };

  function clamp() {
    const { w, h } = size();
    const iw = width * s, ih = height * s;
    tx = iw <= w ? (w - iw) / 2 : Math.min(0, Math.max(w - iw, tx));
    ty = ih <= h ? (h - ih) / 2 : Math.min(0, Math.max(h - ih, ty));
  }
  function apply() {
    clamp();
    stage.style.transform = `translate(${tx}px,${ty}px) scale(${s})`;
    layer.innerHTML = points.map((p, i) => `<div class="vh" data-i="${i}" style="left:${p.x * s + tx}px;top:${p.y * s + ty}px"><i></i></div>`).join('')
      + (label ? `<div class="vname" style="left:${label.x * s + tx}px;top:${label.y * s + ty - 6}px">${label.text}</div>` : '');
  }
  function fit() { s = fitScale(); tx = ty = 0; fitted = true; apply(); }
  function zoomAt(cx, cy, factor) {
    const next = Math.min(Math.max(s * factor, fitScale()), Math.max(MAX_ZOOM, fitScale()));
    const ix = (cx - tx) / s, iy = (cy - ty) / s;
    s = next; tx = cx - ix * s; ty = cy - iy * s; fitted = false; apply();
  }
  function focus(box, pad = 1.6) {
    const { w, h } = size();
    const bw = box.w * pad, bh = box.h * pad;
    s = Math.min(Math.max(Math.min(w / bw, h / bh), fitScale()), MAX_ZOOM);
    tx = w / 2 - (box.x + box.w / 2) * s;
    ty = h / 2 - (box.y + box.h / 2) * s;
    fitted = false; apply();
  }

  // ----- Fingereingaben -----
  const ptrs = new Map();
  let handle = null, moved = 0, lastTap = { t: 0, x: 0, y: 0 };
  const pos = (e) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.vbar')) return;
    try { el.setPointerCapture(e.pointerId); } catch { /* künstliche Eingaben */ }
    ptrs.set(e.pointerId, pos(e));
    if (ptrs.size === 1) { moved = 0; handle = e.target.closest('.vh') ? Number(e.target.closest('.vh').dataset.i) : null; } else handle = null;
    e.preventDefault();
  });
  el.addEventListener('pointermove', (e) => {
    const prev = ptrs.get(e.pointerId);
    if (!prev) return;
    const now = pos(e);
    if (ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()];
      const other = [...ptrs.entries()].find(([id]) => id !== e.pointerId)[1];
      const d0 = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const m0 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      ptrs.set(e.pointerId, now);
      const d1 = Math.hypot(now.x - other.x, now.y - other.y) || 1;
      const m1 = { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 };
      const next = Math.min(Math.max(s * (d1 / d0), fitScale()), Math.max(MAX_ZOOM, fitScale()));
      const ix = (m0.x - tx) / s, iy = (m0.y - ty) / s;
      s = next; tx = m1.x - ix * s; ty = m1.y - iy * s; fitted = false; moved = 99;
      apply();
      return;
    }
    ptrs.set(e.pointerId, now);
    moved += Math.abs(now.x - prev.x) + Math.abs(now.y - prev.y);
    if (handle !== null) {
      points[handle] = { x: Math.min(width, Math.max(0, (now.x - tx) / s)), y: Math.min(height, Math.max(0, (now.y - ty) / s)) };
      onPoint?.(handle, points[handle], points);
      apply();
    } else {
      tx += now.x - prev.x; ty += now.y - prev.y; fitted = false; apply();
    }
  });
  const up = (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const wasOnly = ptrs.size === 1, p = ptrs.get(e.pointerId);
    ptrs.delete(e.pointerId);
    if (!wasOnly) return;
    if (handle !== null) { if (moved > 3) onPointEnd?.(handle, points); handle = null; return; }
    if (moved < 10 && e.type === 'pointerup') {
      const now = Date.now();
      if (now - lastTap.t < 320 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30) {
        lastTap.t = 0;
        if (s > fitScale() * 1.5) fit(); else zoomAt(p.x, p.y, 3.5);
        return;
      }
      lastTap = { t: now, x: p.x, y: p.y };
      setTimeout(() => { if (lastTap.t === now) onTap?.({ x: (p.x - tx) / s, y: (p.y - ty) / s }); }, 330);
    }
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', (e) => { e.preventDefault(); const p = pos(e); zoomAt(p.x, p.y, e.deltaY < 0 ? 1.2 : 1 / 1.2); }, { passive: false });

  el.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    const { w, h } = size();
    const v = b.dataset.v;
    if (v === 'in') zoomAt(w / 2, h / 2, 1.6);
    else if (v === 'out') zoomAt(w / 2, h / 2, 1 / 1.6);
    else if (v === 'fit') fit();
    else if (v === 'row' && rowBox) focus(rowBox);
    else if (v === 'texts') { showTexts = !showTexts; api.onTexts?.(showTexts); b.classList.toggle('on', showTexts); }
    else if (v === 'full') api.setFull(!el.classList.contains('full'));
  });

  const api = {
    el,
    get scale() { return s; },
    relayout() { requestAnimationFrame(() => (fitted ? fit() : apply())); },
    fit, focus,
    setFull(on) {
      const { w, h } = size();
      const cx = (w / 2 - tx) / s, cy = (h / 2 - ty) / s;
      el.classList.toggle('full', on);
      el.querySelector('[data-v=full]').textContent = on ? '✕ Schließen' : '⛶ Vollbild';
      document.documentElement.classList.toggle('viewer-open', on);
      requestAnimationFrame(() => {
        if (fitted) return fit();
        const n = size();
        tx = n.w / 2 - cx * s; ty = n.h / 2 - cy * s; apply();
      });
    },
    isFull: () => el.classList.contains('full'),
    setPoints(list) { points = list.map((p) => ({ ...p })); apply(); },
    // poly: vier Punkte, name: { x, y, w, h, text }, texts: [{ x, y, w, h }]
    setOverlay({ poly, name, texts }) {
      const rect = (b, c, w) => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="none" stroke="${c}" stroke-width="${w}" vector-effect="non-scaling-stroke"/>`;
      ov.innerHTML = (texts && showTexts ? texts.map((b) => rect(b, '#2a9df4', 1)).join('') : '')
        + (poly ? `<polygon points="${poly.map((p) => p.x + ',' + p.y).join(' ')}" fill="rgba(224,36,94,.12)" stroke="#e0245e" stroke-width="2.5" vector-effect="non-scaling-stroke"/>` : '')
        + (name ? rect(name, '#ff9f1c', 3) : '');
      label = name?.text ? { x: name.x, y: name.y, text: name.text.replace(/[&<>]/g, '') } : null;
      rowBox = poly ? { x: Math.min(...poly.map((p) => p.x)) - (name ? Math.max(0, poly[0].x - name.x) : 0), y: Math.min(...poly.map((p) => p.y)) - 6, w: Math.max(...poly.map((p) => p.x)) - Math.min(...poly.map((p) => p.x)) + (name ? Math.max(0, poly[0].x - name.x) : 0), h: Math.max(...poly.map((p) => p.y)) - Math.min(...poly.map((p) => p.y)) + 12 } : null;
      el.querySelector('[data-v=row]').hidden = !rowBox;
      el.querySelector('[data-v=texts]').hidden = !texts;
      apply();
    },
    setStatus(text) { status.textContent = text || ''; status.hidden = !text; },
    rowBox: () => rowBox,
    onTexts: null,
  };
  return api;
}

// Zurück-Taste: erst das Vollbild schließen
export function exitFullViewer() {
  const el = document.querySelector('.viewer.full');
  if (!el) return false;
  el.querySelector('[data-v=full]').click();
  return true;
}
