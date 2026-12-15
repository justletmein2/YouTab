import fs from 'node:fs';
import { BasicPitch, outputToNotesPoly, noteFramesToTime } from '@spotify/basic-pitch';
import * as tf from '@tensorflow/tfjs';
export const here = new URL('.', import.meta.url).pathname;
export function readWav(path) {
  const b = fs.readFileSync(path); const i = b.indexOf('data') + 8;
  const x = new Int16Array(b.buffer.slice(b.byteOffset + i, b.byteOffset + b.length)); return Float32Array.from(x, (v) => v / 32768);
}
export const truth = (n) => JSON.parse(fs.readFileSync(`${here}fixtures/${n}.json`));
const dir = `${here}../node_modules/@spotify/basic-pitch/model/`;
export async function rawModel(audio) {
  const json = JSON.parse(fs.readFileSync(dir + 'model.json')); const bin = fs.readFileSync(dir + 'group1-shard1of1.bin');
  const model = tf.loadGraphModel(tf.io.fromMemory({ modelTopology: json.modelTopology, weightSpecs: json.weightsManifest[0].weights, weightData: bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length), format: json.format }));
  const frames = [], onsets = [], contours = [];
  await new BasicPitch(model).evaluateModel(audio, (f, o, c) => { frames.push(...f); onsets.push(...o); contours.push(...c); }, () => {});
  return { frames, onsets, contours };
}
export function decode(r, on = 0.5, fr = 0.3, len = 11) {
  return noteFramesToTime(outputToNotesPoly(r.frames, r.onsets, on, fr, len, true, 1400, 75, true))
    .map((n) => ({ start: n.startTimeSeconds, end: n.startTimeSeconds + n.durationSeconds, pitch: n.pitchMidi, amp: n.amplitude })).sort((a, b) => a.start - b.start);
}
export function match(got, want, tol = 0.06) {
  const used = new Set(); const pairs = [];
  for (const w of want) {
    let best = null;
    got.forEach((g, i) => { if (!used.has(i) && g.pitch === w.pitch && Math.abs(g.start - w.start) <= tol && (!best || Math.abs(g.start - w.start) < Math.abs(got[best.i].start - w.start))) best = { i }; });
    if (best) { used.add(best.i); pairs.push([got[best.i], w]); }
  }
  return { pairs, missed: want.filter((w) => !pairs.some((p) => p[1] === w)), extra: got.filter((_, i) => !used.has(i)) };
}
