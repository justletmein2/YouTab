// Descobre em que ponto a guitarra separada se encaixa no som do vídeo.
// Serve tanto para o mesmo trecho (atraso de MP3) quanto para a música inteira.
const RATE = 50;

function onsetEnvelope(x, sr) {
  const hop = sr / RATE, n = Math.floor(x.length / hop), e = new Float32Array(n);
  let prev = 0;
  for (let k = 0; k < n; k++) {
    let s = 0;
    for (let i = Math.max(1, Math.floor(k * hop)); i < (k + 1) * hop; i++) { const d = x[i] - 0.9 * x[i - 1]; s += d * d; }
    const v = Math.log(1e-5 + s / hop);
    e[k] = k ? Math.max(0, v - prev) : 0; prev = v;
  }
  const mean = e.reduce((a, b) => a + b, 0) / Math.max(1, n);
  return e.map((v) => v - mean);
}

const corrAt = (a, b, lag) => {
  let s = 0, p = 0, q = 0;
  for (let i = Math.max(0, -lag); i < a.length && i + lag < b.length; i++) { s += a[i] * b[i + lag]; p += a[i] ** 2; q += b[i + lag] ** 2; }
  return p && q ? s / Math.sqrt(p * q) : 0;
};

// Semelhança das formas de onda em janelas de 4 s. A guitarra separada é parte do som
// original, então no ponto certo ela se parece com ele; em outra música, não.
function waveMatch(mix, stem, coarse, sr) {
  const win = sr * 4, reach = Math.round(sr * 0.075), from = Math.max(0, -coarse) + reach;
  const to = Math.min(mix.length, stem.length - coarse - reach) - win;
  if (to <= from) return { d: 0, score: 0 };
  // O deslocamento vale para todas as janelas juntas: numa nota sustentada, uma janela
  // sozinha aceitaria também o ciclo vizinho da onda.
  const at = (d, step) => {
    const c = [];
    for (let k = 0; k < 5; k++) {
      const i0 = Math.round(from + ((to - from) * k) / 4);
      let s = 0, p = 0, q = 0;
      for (let i = i0; i < i0 + win; i += step) { const a = mix[i], b = stem[i + coarse + d]; s += a * b; p += a * a; q += b * b; }
      if (p > 1e-6 && q > 1e-6) c.push(s / Math.sqrt(p * q));
    }
    return c.length ? c.reduce((a, b) => a + b, 0) / c.length : 0;
  };
  let best = { d: 0, score: -1 };
  for (let d = -reach; d <= reach; d += 3) { const c = at(d, 7); if (c > best.score) best = { d, score: c }; }
  const mid = best.d;
  best.score = at(mid, 3);
  for (let d = mid - 2; d <= mid + 2; d++) { const c = at(d, 3); if (c > best.score) best = { d, score: c }; }
  return best;
}

/** Devolve {offset, score}: o instante t do vídeo é t + offset na faixa separada. */
export function findOffset(mix, stem, sr) {
  const a = onsetEnvelope(mix, sr), b = onsetEnvelope(stem, sr);
  const need = Math.min(a.length, b.length) * 0.6, all = [];
  for (let lag = -Math.floor(a.length - need); lag <= b.length - need; lag++) all.push({ lag, c: corrAt(a, b, lag) });
  all.sort((x, y) => y.c - x.c);
  const tries = [0]; // candidatos a 60 ms ou mais; a busca fina cobre 75 ms para cada lado
  for (const { lag } of all) { if (tries.length > 8) break; if (!tries.some((t) => Math.abs(t - lag) < 3)) tries.push(lag); }
  let best = { offset: 0, score: -1 };
  for (const lag of tries) {
    const coarse = Math.round((lag * sr) / RATE), m = waveMatch(mix, stem, coarse, sr);
    if (m.score > best.score) best = { offset: (coarse + m.d) / sr, score: m.score };
  }
  return best;
}

// Reescreve a faixa separada na linha do tempo do vídeo.
export function placeOn(stem, offset, length, sr) {
  const out = new Float32Array(length), shift = Math.round(offset * sr);
  for (let i = Math.max(0, -shift); i < length && i + shift < stem.length; i++) out[i] = stem[i + shift];
  return out;
}
