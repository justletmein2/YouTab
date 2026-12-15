import { BasicPitch } from '@spotify/basic-pitch';
import * as tf from '@tensorflow/tfjs';

export const SR = 22050;
let model = null;

export async function decodeFile(file, rate = SR) {
  const ctx = new AudioContext();
  try {
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    const off = new OfflineAudioContext(1, Math.ceil(buf.duration * rate), rate);
    const src = off.createBufferSource();
    src.buffer = buf; src.connect(off.destination); src.start();
    return (await off.startRendering()).getChannelData(0);
  } catch {
    throw new Error('Não achei som que o navegador consiga ler neste arquivo. Tente MP4, WebM, MP3 ou WAV.');
  } finally { ctx.close(); }
}

export async function runModel(samples, onProgress) {
  model ??= new BasicPitch(tf.loadGraphModel('modelo/model.json'));
  const raw = { frames: [], onsets: [], contours: [] };
  await model.evaluateModel(samples, (f, o) => { raw.frames.push(...f); raw.onsets.push(...o); }, onProgress);
  return raw;
}

// Toca só as notas da tab, com amostras de guitarra, presas ao relógio do vídeo.
const SAMPLES = { 40: 'E2', 45: 'A2', 51: 'Ds3', 57: 'A3', 63: 'Ds4', 69: 'A4', 75: 'Ds5', 81: 'A5' };
export class TabSynth {
  constructor() { this.live = []; this.bank = {}; }
  async load() {
    if (this.ready) return this.ready;
    this.ctx = new AudioContext();
    this.out = this.ctx.createGain(); this.out.gain.value = 0.5; this.out.connect(this.ctx.destination);
    this.ready = Promise.all(Object.entries(SAMPLES).map(async ([m, f]) => {
      const r = await fetch(`som/${f}.mp3`);
      this.bank[m] = await this.ctx.decodeAudioData(await r.arrayBuffer());
    }));
    return this.ready;
  }
  play(n, delay, speed) {
    const root = Object.keys(this.bank).map(Number).reduce((a, b) => (Math.abs(b - n.pitch) < Math.abs(a - n.pitch) ? b : a));
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain();
    const t = this.ctx.currentTime + Math.max(0, delay), dur = Math.max(0.08, (n.end - n.start) / speed);
    src.buffer = this.bank[root];
    const rate = 2 ** ((n.pitch - root) / 12);
    src.playbackRate.setValueAtTime(rate, t);
    if ((n.bend || n.vibrato) && n.curve) for (const [c, v] of n.curve) src.playbackRate.setValueAtTime(rate * 2 ** (v / 12), t + c / speed);
    g.gain.setValueAtTime((n.tech ? 0.5 : 0.8) * (0.4 + (n.amp || 0.6)), t);
    g.gain.setTargetAtTime(0, t + dur, 0.03);
    src.connect(g).connect(this.out);
    src.start(t, n.tech ? 0.03 : 0); src.stop(t + dur + 0.25);
    this.live.push(src);
    src.onended = () => { this.live = this.live.filter((x) => x !== src); };
  }
  stop() { for (const s of this.live) try { s.stop(); } catch { /* já parou */ } this.live = []; }
}
