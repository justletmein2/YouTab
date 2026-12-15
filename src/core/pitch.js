// Segue a altura dentro de uma nota (YIN restrito à vizinhança da altura esperada).

export const midiToHz = (m) => 440 * 2 ** ((m - 69) / 12);
export const hzToMidi = (f) => 69 + 12 * Math.log2(f / 440);

// Altura em cada instante, entre minMidi e maxMidi. null quando não é confiável.
export function trackPitch(audio, sr, t0, t1, minMidi, maxMidi, hop = 0.008) {
  const tauMin = Math.max(2, Math.floor(sr / midiToHz(maxMidi)));
  const tauMax = Math.ceil(sr / midiToHz(minMidi));
  const win = Math.max(Math.round(sr * 0.02), Math.round(tauMax * 1.6));
  const out = [];
  const d = new Float64Array(tauMax + 2);
  for (let t = t0; t <= t1; t += hop) {
    const i0 = Math.round(t * sr - (win + tauMax) / 2);
    if (i0 < 0 || i0 + win + tauMax + 2 >= audio.length) { out.push({ t, p: null }); continue; }
    let energy = 0;
    for (let i = 0; i < win; i++) energy += audio[i0 + i] ** 2;
    if (energy / win < 1e-7) { out.push({ t, p: null }); continue; }
    let best = -1, bestV = Infinity;
    for (let tau = tauMin - 1; tau <= tauMax + 1; tau++) {
      let diff = 0, e2 = 0;
      for (let i = 0; i < win; i++) {
        const a = audio[i0 + i], b = audio[i0 + i + tau];
        diff += (a - b) ** 2;
        e2 += b * b;
      }
      d[tau] = diff / (energy + e2 + 1e-12);
      if (tau >= tauMin && tau <= tauMax && d[tau] < bestV) { bestV = d[tau]; best = tau; }
    }
    if (best < 0 || bestV > 0.25) { out.push({ t, p: null }); continue; }
    const a = d[best - 1], b = d[best], c = d[best + 1];
    const den = a - 2 * b + c;
    const shift = den > 1e-12 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * den))) : 0;
    out.push({ t, p: hzToMidi(sr / (best + shift)) });
  }
  return out;
}

// Força do ataque em t: quanto a energia aguda sobe. ~0 = sem palhetada.
export function attackStrength(audio, sr, t) {
  const energy = (a, b) => {
    const i0 = Math.max(1, Math.round(a * sr)), i1 = Math.min(audio.length, Math.round(b * sr));
    let e = 0;
    for (let i = i0; i < i1; i++) { const x = audio[i] - 0.95 * audio[i - 1]; e += x * x; }
    return e / Math.max(1, i1 - i0);
  };
  const before = energy(t - 0.05, t - 0.015);
  let peak = 0;
  for (let u = t - 0.015; u <= t + 0.03; u += 0.005) peak = Math.max(peak, energy(u, u + 0.012));
  return Math.log10((peak + 1e-9) / (before + 1e-9));
}

export const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1];
};
