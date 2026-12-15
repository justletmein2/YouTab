// Frases, escala e pulso.
export const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

export const SCALES = [
  { name: 'pentatônica menor', pcs: [0, 3, 5, 7, 10], bias: 0.05 },
  { name: 'pentatônica maior', pcs: [0, 2, 4, 7, 9], bias: 0.04 },
  { name: 'blues', pcs: [0, 3, 5, 6, 7, 10], bias: 0.01 },
  { name: 'maior', pcs: [0, 2, 4, 5, 7, 9, 11], bias: 0 },
  { name: 'menor natural', pcs: [0, 2, 3, 5, 7, 8, 10], bias: 0 },
  { name: 'dórica', pcs: [0, 2, 3, 5, 7, 9, 10], bias: -0.02 },
  { name: 'mixolídia', pcs: [0, 2, 4, 5, 7, 9, 10], bias: -0.02 },
  { name: 'menor harmônica', pcs: [0, 2, 3, 5, 7, 8, 11], bias: -0.03 },
];

function pcWeights(notes) {
  const w = new Array(12).fill(0);
  for (const n of notes) {
    const d = Math.min(1.2, n.end - n.start) + 0.1;
    w[((n.pitch % 12) + 12) % 12] += n.bend ? d * 0.3 : d;
    if (n.bend && Number.isInteger(n.bend)) w[(n.pitch + n.bend) % 12] += d;
  }
  const sum = w.reduce((a, b) => a + b, 0) || 1;
  return w.map((x) => x / sum);
}

// globalW puxa frases curtas para o tom da música inteira.
export function bestScale(notes, globalW = null) {
  if (!notes.length) return null;
  const own = pcWeights(notes);
  const w = globalW ? own.map((x, i) => 0.6 * x + 0.4 * globalW[i]) : own;
  const lastPc = notes[notes.length - 1].pitch % 12;
  let best = null;
  for (let root = 0; root < 12; root++) for (const sc of SCALES) {
    let inside = 0;
    for (const p of sc.pcs) inside += w[(root + p) % 12];
    const used = sc.pcs.filter((p) => w[(root + p) % 12] > 0.02).length / sc.pcs.length;
    const score = inside + 0.22 * used + 0.45 * w[root] + 0.15 * w[(root + 7) % 12]
      + (lastPc === root ? 0.06 : 0) + sc.bias;
    if (!best || score > best.score) best = { root, scale: sc, score, inside };
  }
  return { ...best, label: `${NOTE_NAMES[best.root]} ${best.scale.name}`, pcs: best.scale.pcs.map((p) => (p + best.root) % 12) };
}

export function splitPhrases(notes, { minGap = 0.45, maxLen = 9 } = {}) {
  if (!notes.length) return [];
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  const iois = sorted.slice(1).map((n, i) => n.start - sorted[i].start).filter((x) => x > 0.04).sort((a, b) => a - b);
  const typical = iois[iois.length >> 1] || 0.25;
  const cuts = [0];
  let ringing = sorted[0].end;
  for (let i = 1; i < sorted.length; i++) {
    const n = sorted[i], p = sorted[i - 1];
    const silence = n.start - ringing, ioi = n.start - p.start;
    const count = i - cuts[cuts.length - 1];
    const length = n.start - sorted[cuts[cuts.length - 1]].start;
    const breath = silence > minGap || ioi > Math.max(0.9, typical * 4);
    const long = length > maxLen && ioi > typical * 1.4;
    if ((breath && count >= 3) || long || silence > 2) cuts.push(i);
    ringing = Math.max(ringing, n.end);
  }
  const global = pcWeights(sorted);
  return cuts.map((from, k) => {
    const list = sorted.slice(from, cuts[k + 1] ?? sorted.length);
    const fretted = list.filter((n) => n.f > 0).map((n) => n.f);
    const tags = [];
    if (list.some((n) => n.bend)) tags.push('bend');
    if (list.some((n) => n.tech === 's')) tags.push('slide');
    if (list.some((n) => n.tech === 'h' || n.tech === 'p')) tags.push('ligado');
    if (list.some((n) => n.vibrato)) tags.push('vibrato');
    return {
      index: k,
      start: list[0].start,
      end: Math.max(...list.map((n) => n.end)),
      ids: list.map((n) => n.id),
      scale: bestScale(list, global),
      lo: fretted.length ? Math.min(...fretted) : 0,
      hi: fretted.length ? Math.max(...fretted) : 0,
      tags,
    };
  });
}

// Pulso: pente de ataques, com preferência por andamentos comuns.
export function estimateBeat(notes) {
  const on = notes.map((n) => ({ t: n.start, w: 0.4 + (n.amp ?? 0.5) }));
  if (on.length < 8) return { bpm: 100, offset: on[0]?.t ?? 0, weak: true };
  let best = null;
  for (let bpm = 60; bpm <= 180; bpm += 0.5) {
    const T = 60 / bpm;
    const vec = (period) => {
      let x = 0, y = 0, s = 0;
      for (const { t, w } of on) { const a = (2 * Math.PI * t) / period; x += w * Math.cos(a); y += w * Math.sin(a); s += w; }
      return { r: Math.hypot(x, y) / s, ph: Math.atan2(y, x) };
    };
    const b = vec(T), h = vec(T / 2), q = vec(T / 4), tr = vec(T / 3);
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 105) / 0.6) ** 2);
    const score = (b.r + 0.8 * h.r + 0.6 * Math.max(q.r, tr.r)) * (0.6 + 0.4 * prior);
    if (!best || score > best.score) best = { score, bpm, offset: ((b.ph / (2 * Math.PI)) * T + T) % T };
  }
  return { bpm: best.bpm, offset: best.offset, weak: best.score < 0.7 };
}

export { pcWeights };
