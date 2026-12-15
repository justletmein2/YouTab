// Procura a mão esquerda nos quadros em que há nota. Tudo roda no navegador (MediaPipe Hands).
import { cornersAt, fromNeck, apply, readHand } from './core/neck.js';

let handsReady = null;
function loadHands() {
  handsReady ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'mediapipe/hands.js';
    s.onload = async () => {
      try {
        const hands = new window.Hands({ locateFile: (f) => `mediapipe/${f}` });
        hands.setOptions({ maxNumHands: 2, modelComplexity: 1, staticImageMode: true, minDetectionConfidence: 0.35, minTrackingConfidence: 0.35 });
        await hands.initialize();
        resolve(hands);
      } catch (e) { handsReady = null; reject(e); }
    };
    s.onerror = () => { handsReady = null; reject(new Error('Não deu para carregar o leitor de mãos.')); };
    document.head.append(s);
  });
  return handsReady;
}

// Recorta em volta do braço: a mão fica maior e o detector erra menos.
export function cropFor(corners, w, h) {
  const inv = fromNeck(corners);
  const pts = [...corners, apply(inv, [0.72, 0]), apply(inv, [0.72, 1])].filter((p) => p.every(Number.isFinite));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 1.25;
  const x0 = Math.max(0, cx - size / 2), y0 = Math.max(0, cy - size / 2);
  return { x: x0, y: y0, w: Math.min(w, cx + size / 2) - x0, h: Math.min(h, cy + size / 2) - y0 };
}

export async function detectHands(source, w, h, corners) {
  const hands = await loadHands();
  const c = cropFor(corners, w, h);
  const scale = Math.min(3, 900 / Math.max(c.w, c.h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(c.w * scale); canvas.height = Math.round(c.h * scale);
  canvas.getContext('2d').drawImage(source, c.x, c.y, c.w, c.h, 0, 0, canvas.width, canvas.height);
  const found = await new Promise((resolve, reject) => {
    hands.onResults((r) => resolve(r.multiHandLandmarks || []));
    hands.send({ image: canvas }).catch(reject);
  });
  return found.map((lm) => lm.map((p) => [c.x + p.x * c.w, c.y + p.y * c.h]));
}

const seek = (video, t) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('O vídeo não respondeu.')), 8000);
  const done = () => { clearTimeout(timer); resolve(); };
  if (Math.abs(video.currentTime - t) < 0.001 && video.readyState >= 2) return done();
  video.addEventListener('seeked', done, { once: true });
  video.currentTime = t;
});

export async function scanHands(url, times, marks, { capo, onProgress, signal }) {
  const video = document.createElement('video');
  Object.assign(video, { src: url, muted: true, preload: 'auto', playsInline: true });
  await new Promise((ok, no) => { video.onloadeddata = ok; video.onerror = () => no(new Error('Não deu para ler o vídeo.')); });
  const w = video.videoWidth, h = video.videoHeight, out = [];
  for (let i = 0; i < times.length; i++) {
    if (signal.aborted) throw new DOMException('Cancelado', 'AbortError');
    // Um pouco depois do ataque o dedo já assentou.
    await seek(video, Math.min(video.duration - 0.01, times[i] + 0.04));
    const corners = cornersAt(marks, times[i]);
    const hand = readHand(await detectHands(video, w, h, corners), corners, capo);
    if (hand) out.push({ t: times[i], pos: hand.pos, tips: hand.tips, conf: hand.conf });
    onProgress((i + 1) / times.length);
  }
  video.removeAttribute('src'); video.load();
  return out;
}

export function hintLookup(scan) {
  return (t) => {
    let best = null;
    for (const s of scan) if (!best || Math.abs(s.t - t) < Math.abs(best.t - t)) best = s;
    return best && Math.abs(best.t - t) < 0.12 ? best : null;
  };
}
