// Escolhe corda e casa para cada nota.
// Viterbi sobre (digitação, posição do indicador), com uma passada de volta
// que mede quanto custaria trocar cada nota de lugar: é daí que sai o "?".

export const TUNINGS = {
  padrao: { name: 'Padrão (E A D G B E)', notes: [40, 45, 50, 55, 59, 64] },
  meio: { name: 'Meio tom abaixo', notes: [39, 44, 49, 54, 58, 63] },
  um: { name: 'Um tom abaixo', notes: [38, 43, 48, 53, 57, 62] },
  dropd: { name: 'Drop D', notes: [38, 45, 50, 55, 59, 64] },
  dadgad: { name: 'DADGAD', notes: [38, 45, 50, 55, 57, 62] },
  openg: { name: 'Open G', notes: [38, 43, 50, 55, 59, 62] },
  opend: { name: 'Open D', notes: [38, 45, 50, 54, 57, 62] },
  quartas: { name: 'Quartas', notes: [40, 45, 50, 55, 60, 65] },
};

const MAX_STATES = 90;
const UNSURE_MARGIN = 0.9;

// Corda 0 = mais grave. Casas contadas a partir do capotraste.
export function positionsFor(pitch, tuning, frets = 22, capo = 0) {
  const out = [];
  tuning.forEach((open, s) => {
    const f = pitch - open - capo;
    if (f >= 0 && f <= frets - capo) out.push({ s, f });
  });
  return out;
}

// Junta as cordas de uma mesma batida. Numa batida lenta cada corda entra logo depois da anterior.
export function groupNotes(notes, gap = 0.028, span = 0.09) {
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const groups = [];
  for (const n of sorted) {
    const g = groups[groups.length - 1];
    if (g && g.length < 6 && n.start - g[g.length - 1].start <= gap && n.start - g[0].start <= span
      && !g.some((m) => m.pitch === n.pitch || m.id === n.legatoFrom)) g.push(n);
    else groups.push([n]);
  }
  return groups;
}

function grips(group, tuning, frets, capo) {
  const pools = group.map((n) => {
    const all = positionsFor(n.pitch, tuning, frets, capo);
    const locked = n.lock && all.find((p) => p.s === n.lock.s && p.f === n.lock.f);
    return locked ? [locked] : all;
  });
  if (pools.some((p) => !p.length)) return [];
  let acc = [[]];
  for (const pool of pools) {
    const next = [];
    for (const g of acc) for (const p of pool) {
      if (g.some((q) => q.s === p.s)) continue;
      const fretted = [...g, p].filter((q) => q.f > 0).map((q) => q.f);
      if (fretted.length && Math.max(...fretted) - Math.min(...fretted) > 5) continue;
      next.push([...g, p]);
    }
    acc = next;
  }
  return acc;
}

// Distância entre onde o vídeo viu os dedos e uma digitação candidata.
function visionCost(grip, pos, hint) {
  if (!hint) return 0;
  let cost = 0.5 * Math.min(4, Math.abs(pos - hint.pos));
  for (const { s, f } of grip) {
    if (!f) continue;
    let best = 4;
    for (const t of hint.tips) {
      best = Math.min(best, Math.hypot(t.fret - (f - 0.4), 0.6 * (t.string - s)));
    }
    cost += 0.9 * Math.max(0, best - 0.6);
  }
  return cost * hint.conf;
}

function statesFor(group, options, hint) {
  const { tuning, frets, capo } = options;
  const states = [];
  for (const grip of grips(group, tuning, frets, capo)) {
    const fretted = grip.filter((p) => p.f > 0).map((p) => p.f);
    const lo = fretted.length ? Math.min(...fretted) : 1;
    const hi = fretted.length ? Math.max(...fretted) : 1;
    const from = fretted.length ? Math.max(1, hi - 4) : 1;
    const to = fretted.length ? lo : 15;
    const list = [];
    for (let pos = from; pos <= to; pos++) list.push(pos);
    if (!list.length) list.push(lo);
    for (const pos of list) {
      let c = 0;
      if (fretted.length) {
        c += 0.35 * Math.max(0, hi - pos - 3) + 0.25 * Math.max(0, hi - lo - 2) ** 2;
        c += 0.035 * hi + (hi > 15 ? 0.15 * (hi - 15) : 0);
        const fingers = new Set(fretted).size + fretted.filter((f) => f !== lo).length;
        c += 0.3 * Math.max(0, fingers - 4);
      }
      for (const p of grip) if (p.f === 0) c += pos > 5 ? 0.9 : 0.1;
      const strings = grip.map((p) => p.s).sort((a, b) => a - b);
      c += 0.12 * (strings[strings.length - 1] - strings[0] + 1 - strings.length);
      grip.forEach((p, j) => {
        // Ninguém faz bend ou vibrato em corda solta, e perto da pestana é raro.
        const n = group[j];
        if (n.bend || n.vibrato) c += p.f === 0 ? 6 : p.f < 5 ? 0.5 * (5 - p.f) : 0;
        if (n.bend >= 2 && p.s < 2) c += 1.2;
      });
      c += visionCost(grip, pos, hint);
      states.push({ grip, pos, c });
    }
  }
  states.sort((a, b) => a.c - b.c);
  return states.slice(0, MAX_STATES);
}

function transition(a, ga, b, gb) {
  const dt = Math.max(0.05, gb[0].start - ga[0].start);
  const shift = Math.abs(a.pos - b.pos);
  let c = shift ? (0.35 + 0.28 * shift) * Math.min(1.6, Math.max(0.35, 0.3 / dt)) : 0;
  b.grip.forEach((p, j) => {
    const n = gb[j];
    a.grip.forEach((q, i) => {
      const m = ga[i];
      // Nota ligada só existe na mesma corda.
      if (n.legatoFrom === m.id) c += q.s === p.s ? (p.f === 0 && n.tech !== 'p' ? 3 : 0) : 8;
      else if (q.s === p.s && q.f !== p.f && m.end - n.start > 0.09) {
        c += Math.min(2.5, 6 * (m.end - n.start));
      }
    });
  });
  if (a.grip.length === 1 && b.grip.length === 1) c += 0.1 * Math.abs(a.grip[0].s - b.grip[0].s);
  return c;
}

/**
 * notes: [{id,start,end,pitch,amp,legatoFrom?,tech?,lock?}]
 * hints: (tempo) => {pos, tips:[{fret,string}], conf} | null
 * Devolve notas novas com s, f, margin e unsure. Nota impossível de tocar sai em `dropped`.
 */
export function assignFrets(notes, opts = {}) {
  const options = { tuning: TUNINGS.padrao.notes, frets: 22, capo: 0, ...opts };
  const dropped = [];
  const layers = [];
  for (let group of groupNotes(notes)) {
    const hint = options.hints ? options.hints(group[0].start) : null;
    group = group.filter((n) => {
      const ok = positionsFor(n.pitch, options.tuning, options.frets, options.capo).length > 0;
      if (!ok) dropped.push(n);
      return ok;
    });
    let states = group.length ? statesFor(group, options, hint) : [];
    while (group.length && !states.length) {
      const weakest = group.reduce((a, b) => ((b.lock ? 9 : b.amp ?? 1) < (a.lock ? 9 : a.amp ?? 1) ? b : a));
      group = group.filter((n) => n !== weakest);
      dropped.push(weakest);
      states = group.length ? statesFor(group, options, hint) : [];
    }
    if (group.length) layers.push({ group, states, hint });
  }
  if (!layers.length) return { notes: [], dropped, cost: 0 };

  const fwd = layers.map((l) => new Float64Array(l.states.length));
  const bwd = layers.map((l) => new Float64Array(l.states.length));
  const back = layers.map((l) => new Int32Array(l.states.length));
  layers[0].states.forEach((s, i) => { fwd[0][i] = s.c; });
  const trans = [];
  for (let k = 1; k < layers.length; k++) {
    const A = layers[k - 1], B = layers[k];
    const t = new Float64Array(A.states.length * B.states.length);
    B.states.forEach((b, j) => {
      let best = Infinity;
      A.states.forEach((a, i) => {
        const c = transition(a, A.group, b, B.group);
        t[i * B.states.length + j] = c;
        if (fwd[k - 1][i] + c < best) { best = fwd[k - 1][i] + c; back[k][j] = i; }
      });
      fwd[k][j] = best + b.c;
    });
    trans[k] = t;
  }
  for (let k = layers.length - 2; k >= 0; k--) {
    const B = layers[k + 1];
    for (let i = 0; i < layers[k].states.length; i++) {
      let best = Infinity;
      for (let j = 0; j < B.states.length; j++) {
        const c = trans[k + 1][i * B.states.length + j] + B.states[j].c + bwd[k + 1][j];
        if (c < best) best = c;
      }
      bwd[k][i] = best;
    }
  }
  const last = layers.length - 1;
  let idx = fwd[last].indexOf(Math.min(...fwd[last]));
  const out = [];
  for (let k = last; k >= 0; k--) {
    const { group, states, hint } = layers[k];
    const chosen = states[idx];
    const total = fwd[k][idx] + bwd[k][idx];
    group.forEach((n, j) => {
      const { s, f } = chosen.grip[j];
      let alt = Infinity;
      states.forEach((st, i) => {
        if (st.grip[j].s !== s) alt = Math.min(alt, fwd[k][i] + bwd[k][i]);
      });
      const margin = alt - total;
      out.push({ ...n, s, f, pos: chosen.pos, margin, seen: !!hint, unsure: !n.lock && margin < UNSURE_MARGIN });
    });
    idx = back[k][idx];
  }
  out.sort((a, b) => a.start - b.start || a.s - b.s);
  // Uma corda só toca uma nota por vez.
  const lastOn = {};
  for (const n of out) {
    const p = lastOn[n.s];
    if (p && p.end > n.start) p.end = Math.max(p.start + 0.03, n.start);
    lastOn[n.s] = n;
  }
  return { notes: out, dropped, cost: Math.min(...fwd[last]) };
}

// As marcas do braço nunca ficam perfeitas e o dedo visto não é o ponto de contato.
// Se tudo estiver deslocado por igual, as próprias alturas denunciam: só o deslocamento
// certo deixa notas e dedos de acordo ao longo da música inteira.
export function assignWithHand(notes, opts) {
  const shifted = (d) => (t) => {
    const h = opts.hints(t);
    return h && { ...h, pos: Math.max(1, h.pos - d), tips: h.tips.map((x) => ({ ...x, fret: x.fret - d })) };
  };
  let best = null;
  for (const d of [0, -0.4, 0.4, -0.8, 0.8, -1.2, 1.2]) {
    const r = assignFrets(notes, { ...opts, hints: shifted(d) });
    if (!best || r.cost < best.cost - 0.02 * notes.length) best = { ...r, shift: d };
  }
  return best;
}
