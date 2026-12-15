import { bendText } from './core/export.js';
const FONT = '"Figtree Variable", "Segoe UI", system-ui, sans-serif';
// As cores vêm do tema da página (claro ou escuro) e são relidas quando ele muda.
let C = null;
const names = { ink: '--ink', paper: '--surface', soft: '--surface-2', line: '--line', muted: '--muted', rust: '--rust', gold: '--mustard', acc: '--acc-deep', onAcc: '--on-acc', tint: '--acc-soft' };
function colors() {
  if (C) return C;
  const st = getComputedStyle(document.documentElement); C = {};
  for (const k in names) C[k] = st.getPropertyValue(names[k]).trim();
  return C;
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { C = null; });

export function fit(canvas) {
  const r = canvas.getBoundingClientRect(), d = window.devicePixelRatio || 1;
  const w = Math.round(r.width * d), h = Math.round(r.height * d);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const c = canvas.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0);
  return { c, w: r.width, h: r.height };
}

export const laneY = (h, s) => 62 + ((5 - s) * (h - 90)) / 5;

export function drawLane(canvas, v) {
  const { c, w, h } = fit(canvas), K = colors();
  const head = v.head = Math.min(260, w * 0.28), x = (t) => head + (t - v.time) * v.zoom;
  v.hits = [];
  c.fillStyle = K.paper; c.fillRect(0, 0, w, h);
  const from = v.time - head / v.zoom - 1, to = v.time + (w - head) / v.zoom + 1;
  for (const p of v.phrases) {
    if (p.end < from || p.start > to) continue;
    const x0 = x(p.start) - 14, x1 = x(p.end) + 10;
    if (p === v.phrase) { c.fillStyle = K.tint; c.fillRect(x0, 0, x1 - x0, h); }
    c.fillStyle = K.ink; c.font = `700 11px ${FONT}`; c.textAlign = 'left';
    c.fillText(`${p.index + 1}  ${p.scale?.label ?? ''}`, Math.max(x0 + 6, p === v.phrase ? 8 : -999), 15);
  }
  if (v.beat) {
    const T = 60 / v.beat.bpm, n0 = Math.floor((from - v.beat.offset) / T);
    for (let k = n0; v.beat.offset + k * T < to; k++) {
      const bar = ((k % v.beat.per) + v.beat.per) % v.beat.per === 0, X = x(v.beat.offset + k * T);
      c.strokeStyle = bar ? K.muted : K.line; c.lineWidth = 1;
      c.beginPath(); c.moveTo(X, laneY(h, 5)); c.lineTo(X, laneY(h, 0)); c.stroke();
    }
  }
  for (let s = 0; s < 6; s++) {
    c.strokeStyle = K.muted; c.globalAlpha = 0.6; c.lineWidth = 1 + (5 - s) * 0.22;
    c.beginPath(); c.moveTo(0, laneY(h, s)); c.lineTo(w, laneY(h, s)); c.stroke(); c.globalAlpha = 1;
  }
  const byId = new Map(v.notes.map((n) => [n.id, n]));
  c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const n of v.notes) {
    if (n.end < from || n.start > to) continue;
    const X = x(n.start), Y = laneY(h, n.s), on = v.time >= n.start && v.time < n.end;
    c.font = `700 19px ${FONT}`;
    const label = n.unsure ? `${n.f}?` : `${n.f}`, tw = c.measureText(label).width + 8;
    c.strokeStyle = on ? K.rust : K.muted; c.lineWidth = on ? 3 : 2;
    const x1 = Math.max(X + tw / 2, x(n.end) - 4);
    if (n.vibrato) {
      c.beginPath();
      for (let q = X + tw / 2 + 2; q < x1; q += 2) c.lineTo(q, Y - 13 + 2.4 * Math.sin(q / 2.4));
      c.stroke();
    } else if (n.end - n.start > 0.3) { c.globalAlpha = 0.35; c.beginPath(); c.moveTo(X, Y); c.lineTo(x1, Y); c.stroke(); c.globalAlpha = 1; }
    const prev = n.legatoFrom != null && byId.get(n.legatoFrom);
    if (prev) {
      const px = x(prev.start);
      c.lineWidth = 1.6; c.beginPath();
      if (n.tech === 's') { c.moveTo(px + 13, Y + (n.f > prev.f ? 5 : -5)); c.lineTo(X - 13, Y + (n.f > prev.f ? -5 : 5)); }
      else c.ellipse((px + X) / 2, Y - 11, Math.max(4, (X - px) / 2 - 5), 7, 0, Math.PI, 0);
      c.stroke();
      c.font = `700 11px ${FONT}`; c.fillStyle = K.ink; c.fillText(n.tech, (px + X) / 2, Y - (n.tech === 's' ? 12 : 24));
    }
    if (n.bend) {
      const bx = Math.max(X + 24, n.bendEnd ? x(n.bendEnd) : 0), top = Y - 22;
      c.lineWidth = 1.8; c.beginPath(); c.moveTo(X + tw / 2, Y - 2); c.quadraticCurveTo(bx, Y - 2, bx, top); c.stroke();
      c.beginPath(); c.moveTo(bx - 4, top + 5); c.lineTo(bx, top - 1); c.lineTo(bx + 4, top + 5); c.stroke();
      c.font = `700 11px ${FONT}`; c.fillStyle = K.ink; c.fillText({ full: '1 tom', '1/2': '½', '1/4': '¼', '3/4': '¾', '1.1/2': '1½' }[bendText(n.bend)] ?? bendText(n.bend), bx, top - 9);
      if (n.release) { const rx = x(n.release); c.beginPath(); c.moveTo(bx + 6, top); c.quadraticCurveTo(rx, top, rx, Y - 8); c.stroke(); }
    }
    c.fillStyle = on ? K.rust : v.selected === n.id ? K.ink : K.paper;
    if (p2(n, v)) c.fillStyle = on ? K.rust : v.selected === n.id ? K.ink : K.tint;
    c.beginPath(); c.roundRect(X - tw / 2, Y - 12, tw, 24, 5); c.fill();
    c.font = `700 19px ${FONT}`;
    c.fillStyle = on || v.selected === n.id ? K.paper : n.unsure ? K.gold : K.ink; c.fillText(label, X, Y + 1);
    if (v.diff?.has(n.id)) { c.fillStyle = K.rust; c.fillRect(X - tw / 2 + 2, Y + 12, tw - 4, 3); }
    v.hits.push({ id: n.id, x: X, y: Y, r: Math.max(15, tw / 2 + 3) });
  }
  c.strokeStyle = K.rust; c.lineWidth = 2; c.beginPath(); c.moveTo(head, 22); c.lineTo(head, h); c.stroke();
}
const p2 = (n, v) => v.phrase?.ids.includes(n.id);

export function drawNeck(canvas, v) {
  const { c, w, h } = fit(canvas), K = colors();
  c.clearRect(0, 0, w, h);
  const left = 34, right = w - 10, top = 14, bottom = h - 24, N = 22;
  const fx = (f) => left + (right - left) * ((1 - 2 ** (-f / 12)) / (1 - 2 ** (-N / 12)));
  const mid = (f) => (f ? (fx(f - 1) + fx(f)) / 2 : left - 16), sy = (s) => top + ((5 - s) * (bottom - top)) / 5;
  c.fillStyle = K.soft; c.fillRect(left, top - 8, right - left, bottom - top + 16);
  c.fillStyle = K.line;
  for (const f of [3, 5, 7, 9, 15, 17, 19, 21]) { c.beginPath(); c.arc(mid(f), (top + bottom) / 2, 5, 0, 7); c.fill(); }
  for (const y of [sy(3.5), sy(1.5)]) { c.beginPath(); c.arc(mid(12), y, 5, 0, 7); c.fill(); }
  for (let f = 0; f <= N; f++) { c.fillStyle = f ? K.muted : K.ink; c.globalAlpha = f ? 0.45 : 1; c.fillRect(fx(f) - (f ? 1 : 4), top - 8, f ? 2 : 5, bottom - top + 16); }
  c.globalAlpha = 1;
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `600 11px ${FONT}`; c.fillStyle = K.muted;
  for (const f of [3, 5, 7, 9, 12, 15, 17, 19, 21]) c.fillText(f + (v.capo || 0), mid(f), h - 8);
  const ph = v.phrase;
  if (ph?.scale) {
    const lo = Math.max(0, ph.lo - 1), hi = Math.min(N, Math.max(ph.hi + 1, lo + 4));
    for (let s = 0; s < 6; s++) for (let f = lo; f <= hi; f++) {
      const pc = (v.tuning[s] + (v.capo || 0) + f) % 12;
      if (!ph.scale.pcs.includes(pc)) continue;
      c.beginPath(); c.arc(mid(f), sy(s), 6, 0, 7);
      if (pc === ph.scale.root) { c.fillStyle = K.gold; c.fill(); } else { c.strokeStyle = K.ink; c.lineWidth = 1.5; c.stroke(); }
    }
  }
  const active = v.notes.filter((n) => v.time >= n.start && v.time < n.end);
  for (let s = 0; s < 6; s++) {
    const n = active.find((q) => q.s === s);
    let dev = 0;
    if (n?.curve && (n.bend || n.vibrato)) { const t = v.time - n.start; for (const [a, b] of n.curve) { if (a > t) break; dev = b; } }
    c.strokeStyle = n ? K.rust : K.muted; c.lineWidth = 1 + (5 - s) * 0.35;
    c.beginPath(); c.moveTo(left, sy(s));
    if (n) { const Y = sy(s) + (s > 2 ? 1 : -1) * dev * 6; c.lineTo(mid(n.f), n.f ? Y : sy(s)); }
    c.lineTo(right, sy(s)); c.stroke();
    if (n) {
      const Y = sy(s) + (n.f ? (s > 2 ? 1 : -1) * dev * 6 : 0);
      c.fillStyle = K.rust; c.beginPath(); c.arc(mid(n.f), Y, 11, 0, 7); c.fill();
      c.fillStyle = K.paper; c.font = `700 12px ${FONT}`; c.fillText(n.f, mid(n.f), Y + 1);
    }
  }
}
