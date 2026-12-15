// Geometria do braço: quatro cantos marcados no vídeo viram uma régua de casas.
// Cantos: pestana grave, pestana aguda, 12ª casa grave, 12ª casa aguda.

export function homography(src, dst) {
  const A = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const k = A[r][c] / A[c][c];
      for (let j = c; j < 9; j++) A[r][j] -= k * A[c][j];
    }
  }
  return [...A.map((row, i) => row[8] / row[i]), 1];
}

export function apply(H, [x, y]) {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

const UNIT = [[0, 0], [0, 1], [0.5, 0], [0.5, 1]];
export const fretToU = (f) => 1 - 2 ** (-f / 12);
export const uToFret = (u) => (u >= 0.98 ? 60 : -12 * Math.log2(1 - u));

export const toNeck = (corners) => homography(corners, UNIT);
export const fromNeck = (corners) => homography(UNIT, corners);

// Marcas em instantes diferentes: interpola entre elas.
export function cornersAt(marks, t) {
  if (!marks.length) return null;
  const m = [...marks].sort((a, b) => a.t - b.t);
  if (t <= m[0].t) return m[0].corners;
  if (t >= m[m.length - 1].t) return m[m.length - 1].corners;
  const i = m.findIndex((x) => x.t > t);
  const a = m[i - 1], b = m[i], k = (t - a.t) / (b.t - a.t);
  return a.corners.map((p, j) => [p[0] + k * (b.corners[j][0] - p[0]), p[1] + k * (b.corners[j][1] - p[1])]);
}

// hands: listas de 21 pontos [x,y] na mesma medida dos cantos.
export function readHand(hands, corners, capo = 0) {
  const H = corners && toNeck(corners);
  if (!H) return null;
  let best = null;
  for (const pts of hands) {
    const tips = [8, 12, 16, 20].map((i) => {
      const [u, v] = apply(H, pts[i]);
      return { fret: uToFret(u) - capo, string: v * 5, on: u > -0.03 && u < 0.76 && v > -0.35 && v < 1.35 };
    });
    const on = tips.filter((t) => t.on);
    if (on.length < 2) continue;
    const knuckle = uToFret(apply(H, pts[5])[0]) - capo;
    const first = Math.min(...on.map((t) => t.fret));
    const spread = Math.max(...on.map((t) => t.fret)) - first;
    if (spread > 8) continue;
    const conf = (on.length / 4) * (spread > 6 ? 0.5 : 1);
    // Duas mãos no braço: a esquerda é a que está mais perto da pestana.
    const cand = { pos: Math.max(1, Math.round(first + 0.4)), tips: on, conf, knuckle };
    if (!best || cand.conf > best.conf + 0.3 || (cand.conf > best.conf - 0.3 && first < best.first)) best = { ...cand, first };
  }
  return best;
}
