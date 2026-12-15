// Limpa a saída do modelo de notas: oitavas fantasmas e notas sustentadas cortadas em pedaços.
import { outputToNotesPoly, noteFramesToTime } from '@spotify/basic-pitch';
import { midiToHz } from './pitch.js';

const HARMONICS = new Set([12, 19, 24, 28, 31]);

// Energia em torno da altura p (fundamental + 2º harmônico) no instante t.
function bandEnergy(audio, sr, p, t, width = 0.05) {
  const n = Math.round(width * sr), i0 = Math.round((t - width / 2) * sr);
  let total = 0;
  for (const h of [1, 2]) {
    const w = (2 * Math.PI * midiToHz(p) * h) / sr;
    const c = 2 * Math.cos(w);
    let s1 = 0, s2 = 0;
    for (let i = 0; i < n; i++) {
      const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
      const s0 = (audio[i0 + i] || 0) * win + c * s1 - s2;
      s2 = s1; s1 = s0;
    }
    total += s1 * s1 + s2 * s2 - c * s1 * s2;
  }
  return total;
}

export function energyRise(audio, sr, p, t) {
  const after = Math.max(bandEnergy(audio, sr, p, t + 0.04), bandEnergy(audio, sr, p, t + 0.06));
  return Math.log10((after + 1e-6) / (bandEnergy(audio, sr, p, t - 0.035) + 1e-6));
}

export function decodeNotes(raw, { sensitivity = 0.5, minPitch = 38, maxPitch = 88 } = {}) {
  const onsetT = 0.75 - 0.5 * sensitivity, frameT = 0.4 - 0.2 * sensitivity;
  const copy = (m) => m.map((r) => Array.from(r)); // a função da biblioteca altera a entrada
  const events = outputToNotesPoly(copy(raw.frames), copy(raw.onsets), onsetT, frameT, 10, true,
    midiToHz(maxPitch + 0.5), midiToHz(minPitch - 0.5), true);
  const times = noteFramesToTime(events);
  return events.map((e, i) => {
    let on = 0;
    for (let k = e.startFrame - 2; k <= e.startFrame + 3; k++) on = Math.max(on, raw.onsets[k]?.[e.pitchMidi - 21] ?? 0);
    return { start: times[i].startTimeSeconds, end: times[i].startTimeSeconds + times[i].durationSeconds, pitch: e.pitchMidi, amp: e.amplitude, on };
  }).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}

export function cleanNotes(input, audio, sr) {
  let notes = input.map((n) => ({ ...n }));
  const loud = [...notes].map((n) => n.amp).sort((a, b) => a - b)[Math.floor(notes.length * 0.75)] || 0.6;

  // Oitava (ou outro harmônico) fraca nascendo junto com uma nota mais grave.
  notes = notes.filter((n) => !notes.some((p) => p !== n && HARMONICS.has(n.pitch - p.pitch)
    && p.start <= n.start + 0.05 && p.end > n.start + 0.02 && n.amp < 0.6 * p.amp));
  notes = notes.filter((n) => !(n.amp < 0.62 * loud && n.on < 0.55));

  // Mesma altura recomeçando sem que a energia dela suba: ninguém palhetou.
  const last = new Map();
  const out = [];
  for (const n of notes) {
    const p = last.get(n.pitch);
    if (p && n.start - p.end < 0.08) {
      const rise = energyRise(audio, sr, n.pitch, n.start);
      if (rise < 0.25 || (rise < 0.6 && n.on < 0.8)) {
        p.end = Math.max(p.end, n.end);
        p.amp = Math.max(p.amp, n.amp);
        continue;
      }
      p.end = Math.min(p.end, n.start);
    }
    last.set(n.pitch, n);
    out.push(n);
  }
  return out.map((n, id) => ({ ...n, id }));
}
