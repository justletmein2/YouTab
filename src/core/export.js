const LABELS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const bendText = (b) => ({ 0.5: '1/4', 1: '1/2', 1.5: '3/4', 2: 'full', 3: '1.1/2' }[b] ?? `${b / 2}`);
export { bendText };

export function cellText(n) {
  let t = `${n.f}`;
  if (n.bend) t += `b${n.f + Math.round(n.bend)}`;
  if (n.release) t += `r${n.f}`;
  if (n.vibrato) t += '~';
  if (n.unsure) t += '?';
  return t;
}

export function toAscii({ notes, phrases, tuning, title = 'Tablatura', capo = 0, bpm }, width = 76) {
  const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  const lines = [title, `Afinação: ${tuning.map((m) => LABELS[m % 12]).join(' ')}${capo ? ` · capotraste na ${capo}ª` : ''}${bpm ? ` · ~${Math.round(bpm)} bpm` : ''}`,
    'b = bend (7b9: aperta a 7 e estica até soar a 9) · r = volta · s = slide · h/p = ligados · ~ = vibrato · ? = posição incerta', ''];
  const byId = new Map(notes.map((n) => [n.id, n]));
  for (const ph of phrases) {
    const list = ph.ids.map((i) => byId.get(i)).filter(Boolean);
    if (!list.length) continue;
    lines.push(`[${ph.index + 1}] ${fmt(ph.start)} – ${fmt(ph.end)}  ${ph.scale?.label ?? ''}  casas ${ph.lo}–${ph.hi}`);
    const cols = [];
    for (const n of list) {
      const c = cols[cols.length - 1];
      if (c && n.start - c.t <= 0.035 && !c.cells[n.s]) c.cells[n.s] = n;
      else cols.push({ t: n.start, cells: { [n.s]: n } });
    }
    const gaps = cols.slice(1).map((c, i) => c.t - cols[i].t).sort((a, b) => a - b);
    const unit = Math.max(0.06, (gaps[gaps.length >> 2] || 0.2) / 2);
    let rows = tuning.map(() => '');
    const flush = () => {
      for (let s = tuning.length - 1; s >= 0; s--) lines.push(`${LABELS[tuning[s] % 12].padEnd(2)}|${rows[s]}|`);
      lines.push('');
      rows = tuning.map(() => '');
    };
    cols.forEach((c, i) => {
      const cells = tuning.map((_, s) => {
        const n = c.cells[s];
        return n ? `${n.tech && n.legatoFrom != null ? n.tech : '-'}${cellText(n)}` : '';
      });
      const w = Math.max(...cells.map((x) => x.length));
      const next = cols[i + 1];
      const pad = next ? Math.max(0, Math.min(10, Math.round((next.t - c.t) / unit) - 1)) : 2;
      if (rows[0].length + w + pad > width && rows[0].length) flush();
      rows = rows.map((r, s) => r + cells[s].padEnd(w, '-') + '-'.repeat(pad));
    });
    if (rows[0].length) flush();
  }
  return lines.join('\n');
}

// MIDI com um canal por corda (1 = mais aguda) e bend de ±12 semitons.
export function toMidi({ notes, tuning, bpm = 120 }) {
  const PPQ = 480, RANGE = 12;
  const tick = (t) => Math.max(0, Math.round(t * (bpm / 60) * PPQ));
  const ev = [];
  const push = (t, order, ...bytes) => ev.push({ t, order, bytes });
  const us = Math.round(6e7 / bpm);
  push(0, 0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255);
  const S = tuning.length;
  for (let ch = 0; ch < S; ch++) {
    push(0, 1, 0xc0 | ch, 27);
    for (const [c, v] of [[101, 0], [100, 0], [6, RANGE], [38, 0], [101, 127], [100, 127]]) push(0, 2, 0xb0 | ch, c, v);
  }
  const wheel = (ch, t, semis) => {
    const v = Math.max(0, Math.min(16383, Math.round(8192 + (semis / RANGE) * 8192)));
    push(t, 4, 0xe0 | ch, v & 127, v >> 7);
  };
  for (const n of notes) {
    const ch = S - 1 - n.s, a = tick(n.start), b = Math.max(a + 10, tick(n.end));
    const bent = (n.bend || n.vibrato) && n.curve?.length;
    wheel(ch, a, 0);
    push(a, 5, 0x90 | ch, n.pitch, Math.max(30, Math.min(127, Math.round(45 + 90 * (n.amp ?? 0.6)))));
    if (bent) {
      let last = 0;
      for (const [t, v] of n.curve) {
        const k = tick(n.start + t);
        if (k > a && k < b && Math.abs(v - last) > 0.04) { wheel(ch, k, v); last = v; }
      }
    }
    push(b, 3, 0x80 | ch, n.pitch, 0);
  }
  ev.sort((x, y) => x.t - y.t || x.order - y.order);
  const body = [];
  const vlq = (n) => { const o = [n & 127]; while ((n >>= 7)) o.unshift((n & 127) | 128); return o; };
  let at = 0;
  for (const e of ev) { body.push(...vlq(e.t - at), ...e.bytes); at = e.t; }
  body.push(0, 0xff, 0x2f, 0);
  const u32 = (n) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  return new Uint8Array([0x4d, 0x54, 0x68, 0x64, ...u32(6), 0, 0, 0, 1, PPQ >> 8, PPQ & 255,
    0x4d, 0x54, 0x72, 0x6b, ...u32(body.length), ...body]);
}

export function toWav(samples, sr) {
  const b = new DataView(new ArrayBuffer(44 + samples.length * 2)), txt = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  txt(0, 'RIFF'); b.setUint32(4, 36 + samples.length * 2, true); txt(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, sr, true); b.setUint32(28, sr * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); txt(36, 'data'); b.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  return b.buffer;
}
