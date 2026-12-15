import test from 'node:test';
import assert from 'node:assert/strict';
import { rawModel, readWav, truth, match, here } from './lib.mjs';
import { decodeNotes, cleanNotes } from '../src/core/clean.js';
import { detectTechniques } from '../src/core/techniques.js';
import { assignFrets, assignWithHand, positionsFor, TUNINGS } from '../src/core/fingering.js';
import { splitPhrases, estimateBeat, bestScale } from '../src/core/music.js';
import { toAscii, toMidi } from '../src/core/export.js';
import { fromNeck, apply, fretToU, readHand, cornersAt } from '../src/core/neck.js';
import { parseYouTube, parseClock } from '../src/core/link.js';
import { findOffset, placeOn } from '../src/core/align.js';

const SR = 22050, tuning = TUNINGS.padrao.notes;
const run = async (name) => { const a = readWav(`${here}fixtures/${name}.wav`); return detectTechniques(cleanNotes(decodeNotes(await rawModel(a)), a, SR), a, SR); };
const right = (m) => m.pairs.filter(([g, w]) => g.s === w.s && g.f === w.f).length;
const handFrom = (T, off = 0) => (t) => {
  const on = T.filter((v) => v.f > 0 && Math.abs(v.start - t) < 0.06);
  return on.length ? { pos: Math.min(...on.map((v) => v.f)) + off, conf: 1, tips: on.map((v) => ({ fret: v.f - 0.4 + off, string: v.s })) } : null;
};

test('solo: notas, técnicas e casas', async () => {
  const T = truth('solo'), n = await run('solo'), m = match(assignFrets(n).notes, T);
  assert.equal(m.missed.length, 0); assert.equal(m.extra.length, 0);
  for (const [g, w] of m.pairs) {
    assert.equal(g.bend ?? 0, w.bend, `bend em ${w.start}`);
    assert.equal(g.tech ?? null, w.tech, `ligado em ${w.start}`);
    assert.equal(!!g.vibrato, w.vibrato, `vibrato em ${w.start}`);
  }
  assert.ok(right(m) >= 16, `só pelo som: ${right(m)}/23`);
  for (const off of [0, 0.8, -0.8]) {
    const v = match(assignWithHand(n, { hints: handFrom(T, off) }).notes, T);
    assert.ok(right(v) >= 22, `com a mão, desvio ${off}: ${right(v)}/23`);
  }
});
test('acordes: todas as notas, sem oitavas fantasmas', async () => {
  const T = truth('acordes'), m = match(assignFrets(await run('acordes')).notes, T);
  assert.equal(m.missed.length, 0); assert.equal(m.extra.length, 0);
});
test('cada casa escolhida soa a nota certa, com capotraste e escolha travada', () => {
  const notes = [60, 62, 64, 67, 72].map((pitch, i) => ({ id: i, pitch, start: i * 0.3, end: i * 0.3 + 0.28, amp: 0.7 }));
  notes[2].lock = { s: 2, f: 12 };
  for (const n of assignFrets(notes, { tuning, capo: 2 }).notes) assert.equal(tuning[n.s] + 2 + n.f, n.pitch);
  assert.deepEqual(positionsFor(64, tuning, 22, 2).find((p) => p.s === 2), { s: 2, f: 12 });
  assert.equal(assignFrets(notes, { tuning, capo: 2 }).notes[2].s, 2);
  assert.equal(assignFrets([{ id: 0, pitch: 20, start: 0, end: 1 }]).dropped.length, 1);
});
test('régua do braço em perspectiva', () => {
  const C = [[900, 200], [910, 260], [500, 300], [505, 380]], inv = fromNeck(C);
  const hand = Array.from({ length: 21 }, () => [0, 0]);
  [[8, 5, 2], [12, 6, 3], [16, 7, 4], [20, 8, 5]].forEach(([i, f, s]) => { hand[i] = apply(inv, [fretToU(f - 0.4), s / 5]); });
  hand[5] = apply(inv, [fretToU(5), 1.2]);
  const r = readHand([hand], C);
  assert.equal(r.pos, 5); assert.ok(Math.abs(r.tips[3].fret - 7.6) < 1e-6); assert.ok(Math.abs(r.tips[3].string - 5) < 1e-6);
  const mid = cornersAt([{ t: 0, corners: C }, { t: 2, corners: C.map(([x, y]) => [x + 10, y]) }], 1);
  assert.equal(mid[0][0], 905);
});
test('escala, pulso e frases', () => {
  const mk = (ps, T = 0.3) => ps.map((pitch, i) => ({ id: i, pitch, start: i * T, end: i * T + T * 0.9, amp: 0.7, s: 3, f: 5 }));
  assert.equal(bestScale(mk([57, 60, 62, 64, 67, 69, 67, 64, 62, 60, 57])).label, 'A pentatônica menor');
  const b = estimateBeat(mk(Array(24).fill(60), 0.5)).bpm; assert.ok([60, 120].includes(b), `${b}`);
  const n = mk([60, 62, 64, 60, 62, 64]); n.slice(3).forEach((x) => { x.start += 1.5; x.end += 1.5; });
  assert.equal(splitPhrases(n).length, 2); assert.deepEqual(splitPhrases([]), []);
});
test('exportação', () => {
  const notes = [{ id: 0, pitch: 62, s: 3, f: 7, start: 0, end: 0.5, amp: 0.7, bend: 2, curve: [[0.1, 1], [0.2, 2]] }, { id: 1, pitch: 64, s: 5, f: 0, start: 0.6, end: 1, amp: 0.7, unsure: true }];
  const txt = toAscii({ notes, phrases: splitPhrases(notes), tuning });
  assert.match(txt, /G \|.*7b9/); assert.match(txt, /E \|.*0\?/);
  const grid = txt.split('\n').filter((l) => /^..\|/.test(l)); assert.equal(new Set(grid.map((l) => l.length)).size, 1);
  const mid = toMidi({ notes, tuning }); assert.equal(String.fromCharCode(...mid.slice(0, 4)), 'MThd');
  assert.equal((mid[18] << 24) + (mid[19] << 16) + (mid[20] << 8) + mid[21], mid.length - 22);
});
test('links do YouTube e tempos', () => {
  const id = 'aqz-KE-bpKQ';
  for (const u of [`https://www.youtube.com/watch?v=${id}&list=x`, `youtu.be/${id}?si=abc`, `https://m.youtube.com/shorts/${id}`, `https://www.youtube.com/live/${id}`, `music.youtube.com/watch?v=${id}`]) assert.equal(parseYouTube(u)?.id, id, u);
  assert.equal(parseYouTube(`https://youtu.be/${id}?t=1m30s`).start, 90); assert.equal(parseYouTube(`https://youtu.be/${id}?t=75`).start, 75);
  for (const u of ['', 'oi', 'https://vimeo.com/1', 'https://youtube.com/@canal', `https://youtube.com.mal.com/watch?v=${id}`]) assert.equal(parseYouTube(u), null, u);
  assert.equal(parseClock('1:23.5'), 83.5); assert.equal(parseClock('83'), 83); assert.equal(parseClock('1:02:03'), 3723); assert.equal(parseClock('a:1'), null);
});
// Banda sintética: bumbo, caixa, baixo e um acorde de teclado.
export function band(n) {
  const x = new Float32Array(n); let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 1073741823.5) - 1;
  for (let i = 0; i < n; i++) {
    const t = i / SR, b = t % 0.5, hat = t % 0.25, beat = Math.floor(t / 0.5), root = [55, 43.65, 65.41, 49][Math.floor(t / 2) % 4];
    x[i] = (beat % 2 ? 0.35 * rnd() * Math.exp(-b * 25) : 0.6 * Math.sin(2 * Math.PI * 60 * b) * Math.exp(-b * 14)) + 0.08 * rnd() * Math.exp(-hat * 60)
      + 0.25 * Math.sin(2 * Math.PI * root * t) * Math.exp(-b * 3) + 0.05 * [4, 5, 6].reduce((a, h) => a + Math.sin(2 * Math.PI * root * h * t), 0);
  }
  return x;
}
test('guitarra separada: acha o encaixe e recupera as notas', async () => {
  const g = readWav(`${here}fixtures/solo.wav`), T = truth('solo'), b = band(g.length), mix = g.map((v, i) => 0.5 * v + 0.5 * b[i]);
  for (const lead of [0, 0.05, 21.3]) {
    const tail = lead > 1 ? 15 : 0, stem = new Float32Array(g.length + Math.round((lead + tail) * SR)); stem.set(g, Math.round(lead * SR));
    if (lead > 1) { stem.set(g.slice(SR * 2, SR * 11).reverse(), SR); }
    const r = findOffset(mix, stem, SR);
    assert.ok(Math.abs(r.offset - lead) < 0.01, `esperado ${lead}, achou ${r.offset}`); assert.ok(r.score > 0.2, `confiança ${r.score}`);
  }
  const other = readWav(`${here}fixtures/acordes.wav`); const bad = findOffset(mix, other, SR).score, good = findOffset(mix, g, SR).score;
  console.log('confiança certa', good.toFixed(2), 'errada', bad.toFixed(2)); assert.ok(good > 0.2 && bad < 0.2);
  const go = async (a) => match(assignFrets(detectTechniques(cleanNotes(decodeNotes(await rawModel(a)), a, SR), a, SR)).notes, T);
  const dirty = await go(mix), clean = await go(placeOn(g, 0, mix.length, SR));
  console.log('com banda', dirty.pairs.length, 'certas', dirty.extra.length, 'a mais; separada', clean.pairs.length, clean.extra.length);
  assert.equal(clean.missed.length + clean.extra.length, 0);
});
