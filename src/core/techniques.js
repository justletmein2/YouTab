// Reconhece bend, slide, ligados e vibrato ouvindo a altura entre uma nota e outra.
// Só vale em linha melódica: dentro de acorde a altura de cada corda não se separa.
import { trackPitch, attackStrength, median } from './pitch.js';

// O modelo estica um pouco o fim das notas; sobreposição curta não conta como acorde.
const isAlone = (n, notes) => !notes.some((m) => {
  if (m === n) return false;
  const overlap = Math.min(m.end, n.end) - Math.max(m.start, n.start);
  const shorter = Math.min(m.end - m.start, n.end - n.start);
  return overlap > Math.max(0.06, Math.min(0.14, 0.35 * shorter));
});
const PLUCK = 0.5; // acima disso houve palhetada

// Tempo que a altura leva para ir de a até b (20% a 80% do caminho).
export function glideTime(track, a, b) {
  const pts = track.filter((x) => x.p != null);
  const rel = (p) => (p - a) / (b - a);
  let i80 = pts.findIndex((x) => rel(x.p) >= 0.8);
  if (i80 < 0) return null;
  let i20 = i80;
  while (i20 > 0 && rel(pts[i20 - 1].p) > 0.2) i20--;
  return { time: pts[i80].t - pts[i20].t, start: pts[i20].t, end: pts[i80].t };
}

export function findVibrato(track) {
  const p = track.filter((x) => x.p != null);
  if (p.length < 30) return false;
  const tail = p.slice(Math.floor(p.length * 0.2));
  const dt = (tail[tail.length - 1].t - tail[0].t) / (tail.length - 1);
  const half = Math.max(2, Math.round(0.12 / dt));
  const dev = tail.map((x, i) => {
    const w = tail.slice(Math.max(0, i - half), i + half + 1);
    return x.p - w.reduce((s, y) => s + y.p, 0) / w.length;
  }).slice(half, -half);
  if (dev.length < 12) return false;
  const rms = Math.sqrt(dev.reduce((s, x) => s + x * x, 0) / dev.length);
  if (rms < 0.07 || rms > 0.9) return false;
  let crossings = 0, sign = 0;
  for (const x of dev) {
    const s = x > rms * 0.4 ? 1 : x < -rms * 0.4 ? -1 : 0;
    if (s && s !== sign) { if (sign) crossings++; sign = s; }
  }
  const rate = crossings / 2 / (dev.length * dt);
  return crossings >= 4 && rate >= 3 && rate <= 9;
}

const roundBend = (x) => Math.round(x * 2) / 2;

export function detectTechniques(input, audio, sr) {
  const notes = input.map((n, i) => ({ ...n, id: n.id ?? i }))
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const removed = new Set();
  const mono = new Map(notes.map((n) => [n.id, isAlone(n, notes)]));

  // 1. Passagem entre notas vizinhas.
  let prev = null;
  for (const n of notes) {
    if (!mono.get(n.id)) { prev = null; continue; }
    const a = prev;
    prev = n;
    if (!a) continue;
    const delta = n.pitch - a.pitch;
    if (!delta || Math.abs(delta) > 7 || n.start - a.end > 0.07) continue;
    const attack = attackStrength(audio, sr, n.start);
    const from = a.bend ? a.pitch + a.bend : a.pitch;
    const lo = Math.min(a.pitch, n.pitch) - 1.5, hi = Math.max(from, n.pitch) + 1.5;
    const track = trackPitch(audio, sr, Math.max(a.start, n.start - 0.2), Math.min(n.end, n.start + 0.2), lo, hi, 0.005);
    const glide = glideTime(track, a.pitch, n.pitch);
    if (attack > PLUCK) continue; // palhetou de novo
    if (glide && glide.time >= 0.05 && delta > 0 && delta <= 3 && !a.bend) {
      // Subida lenta e contínua: é a mesma nota sendo esticada.
      a.bend = delta;
      a.bendStart = glide.start;
      a.bendEnd = glide.end;
      a.end = n.end;
      removed.add(n.id);
      prev = a;
      continue;
    }
    if (a.bend && Math.abs(n.pitch - a.pitch) < 0.5) {
      a.release = n.start; a.end = n.end; removed.add(n.id); prev = a; continue;
    }
    n.legatoFrom = a.id;
    n.tech = (glide && glide.time >= 0.022) || delta >= 4 ? 's' : delta > 0 ? 'h' : 'p'; // martelar 4 casas à frente é raro
  }
  // Volta de bend: o modelo escreve como nota nova na altura original.
  let kept = notes.filter((n) => !removed.has(n.id));
  kept.forEach((n, i) => {
    const a = kept[i - 1];
    if (a?.bend && n.pitch === a.pitch && n.start - a.end < 0.07 && mono.get(n.id)
        && attackStrength(audio, sr, n.start) < PLUCK) {
      a.release = n.start; a.end = n.end; removed.add(n.id);
    }
  });
  kept = kept.filter((n) => !removed.has(n.id));

  // 2. Dentro de cada nota: bend que o modelo não separou, e vibrato.
  for (const n of kept) {
    if (!mono.get(n.id) || n.end - n.start < 0.12) continue;
    const track = trackPitch(audio, sr, n.start + 0.025, n.end - 0.02, n.pitch - 3.5, n.pitch + (n.bend || 0) + 3.5);
    n.curve = track.filter((x) => x.p != null).map((x) => [x.t - n.start, +(x.p - n.pitch).toFixed(3)]);
    const voiced = track.filter((x) => x.p != null);
    if (voiced.length < 8) continue;
    if (!n.bend) {
      const head = median(voiced.slice(0, 5).map((x) => x.p));
      const sorted = voiced.map((x) => x.p).sort((a, b) => a - b);
      const top = sorted[Math.floor(sorted.length * 0.85)];
      const rise = top - head;
      const held = voiced.filter((x) => x.p > head + rise * 0.7);
      const heldTime = held.length * 0.008;
      const glide = rise > 0.4 ? glideTime(voiced, head, top) : null;
      if (rise >= 0.7 && rise <= 3.3 && heldTime > 0.07 && glide && glide.time >= 0.04) {
        // A nota escrita é a casa apertada, antes de esticar.
        const base = Math.round(head);
        n.bend = roundBend(top - base) || 1;
        n.curve = n.curve.map(([t, v]) => [t, +(v + n.pitch - base).toFixed(3)]);
        n.pitch = base;
        n.bendStart = glide.start;
        n.bendEnd = glide.end;
      }
    }
    n.vibrato = findVibrato(n.bend ? track.filter((x) => x.t > (n.bendEnd ?? n.start)) : track);
  }
  // Ligado que apontava para nota absorvida por bend.
  const ids = new Set(kept.map((n) => n.id));
  for (const n of kept) if (n.legatoFrom != null && !ids.has(n.legatoFrom)) { delete n.legatoFrom; delete n.tech; }
  return kept;
}
