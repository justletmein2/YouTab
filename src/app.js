import { decodeFile, runModel, TabSynth, SR } from './audio.js';
import { decodeNotes, cleanNotes } from './core/clean.js';
import { detectTechniques } from './core/techniques.js';
import { assignFrets, assignWithHand, positionsFor, groupNotes, TUNINGS } from './core/fingering.js';
import { splitPhrases, estimateBeat } from './core/music.js';
import { toAscii, toMidi, toWav } from './core/export.js';
import { cornersAt, fromNeck, apply, fretToU } from './core/neck.js';
import { scanHands, hintLookup, detectHands } from './vision.js';
import { canCapture, makePlayer, captureSection, captureOtherTab } from './youtube.js';
import { findOffset, placeOn } from './core/align.js';
import { parseYouTube, parseClock } from './core/link.js';
import { drawLane, drawNeck, fit } from './draw.js';

const $ = (id) => document.getElementById(id);
const video = $('video'), synth = new TabSynth();
const S = { file: null, url: null, name: '', audio: null, detected: [], edits: {}, undo: [], redo: [], marks: [], scan: null, beat: null,
  mode: 'som', tabs: {}, notes: [], phrases: [], phrase: null, loop: false, solo: false, selected: null, tuning: 'padrao', capo: 0, zoom: 130, hasVideo: false };
const view = { time: 0, zoom: 130, notes: [], phrases: [], tuning: TUNINGS.padrao.notes };
let job = null, marking = null, played = new Set(), lastTime = 0;

for (const [k, t] of Object.entries(TUNINGS)) $('afinacao').add(new Option(t.name, k));
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const fail = (msg) => { $('erro').textContent = msg || ''; $('erro').hidden = !msg; };
const stage = (s) => { document.body.dataset.stage = s; $('trecho').open = s !== 'pronto'; };

async function work(label, fn) {
  if (job) return;
  fail();
  job = new AbortController();
  $('transcrever').disabled = true; $('ler').disabled = true;
  $('progresso').hidden = false;
  const step = (text, v) => { if (text) $('progresso').firstElementChild.textContent = text; const p = $('progresso').querySelector('progress'); if (v == null) p.removeAttribute('value'); else p.value = v; };
  step(label, null);
  try { await fn(step, job.signal); } catch (e) { if (e.name !== 'AbortError') { console.error(e); fail(e.message || 'Algo deu errado. Tente de novo.'); } }
  job = null; $('progresso').hidden = true; $('transcrever').disabled = false; refreshHand();
}
const check = (signal) => { if (signal.aborted) throw new DOMException('', 'AbortError'); };

// ---------- abrir ----------
async function open(file, captured = false) {
  if (!file) return;
  if (!captured) job?.abort();
  if (/\.json$/i.test(file.name)) return openProject(file);
  closeYouTube();
  document.querySelector('[data-x=video]').hidden = !captured;
  if (S.url) URL.revokeObjectURL(S.url);
  const pending = S.pending; S.pending = null;
  Object.assign(S, { stem: null, file, url: URL.createObjectURL(file), name: file.name.replace(/\.[^.]+$/, ''), audio: null, detected: [], edits: {}, undo: [], redo: [], marks: [], scan: null, mode: 'som', phrase: null, selected: null });
  video.src = S.url; video.playbackRate = +$('vel').value;
  $('banda').open = false; refreshStem(); fail(); stopMarking(); stage('aberto'); $('arquivo').textContent = file.name;
  try {
    await new Promise((ok, no) => { video.onloadedmetadata = ok; video.onerror = () => no(new Error('O navegador não abre este arquivo. Converta para MP4 (H.264) e tente de novo.')); });
  } catch (e) { fail(e.message); stage('vazio'); return; }
  S.hasVideo = video.videoWidth > 0; document.body.classList.toggle('so-som', !S.hasVideo);
  $('de').value = 0; $('ate').value = Math.min(180, video.duration).toFixed(1);
  if (video.duration > 180) fail('O vídeo passa de 3 minutos. Deixei marcado o primeiro trecho; mude "De" e "Até" para escolher outro.');
  if (pending) restore(pending);
}

async function openProject(file) {
  let p;
  try { p = JSON.parse(await file.text()); if (p.app !== 'youtab' || !Array.isArray(p.detected)) throw 0; } catch { return fail('Este arquivo não é um projeto do YouTab.'); }
  if (S.file && S.name === p.name) return restore(p);
  S.pending = p;
  fail(`Projeto lido. Agora abra o vídeo original: ${p.fileName}`);
}
function restore(p) {
  for (const k of ['detected', 'edits', 'marks', 'scan', 'beat', 'tuning', 'capo']) S[k] = p[k];
  $('afinacao').value = S.tuning; $('capo').value = S.capo; S.mode = S.scan?.length ? 'video' : 'som';
  rebuild(); stage('pronto');
}

// ---------- YouTube ----------
let yt = null;
function closeYouTube() { try { yt?.player?.destroy(); } catch { /* já saiu */ } yt = null; $('yt-tela').replaceChildren(); }
async function openLink(text) {
  const link = parseYouTube(text);
  if (!link) return fail('Não reconheci este link. Cole o endereço de um vídeo do YouTube.');
  const phone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
  if (!canCapture()) return phone ? guidePhone(link) : fail('Para usar links do YouTube no computador, abra o app no Chrome ou no Edge. Neste navegador, só arquivos.');
  fail(); video.pause(); closeYouTube(); const mine = yt = { ...link, player: null };
  stage('youtube'); $('arquivo').textContent = ''; $('yt-titulo').textContent = 'Carregando o vídeo…';
  $('yt-outra').hidden = $('yt-cel').hidden = true; $('yt-form').hidden = false; document.body.classList.remove('celular'); $('yt-ir').disabled = true;
  $('yt-abrir').href = `https://www.youtube.com/watch?v=${link.id}&t=${link.start}s`;
  $('yt-de').value = clock(link.start); $('yt-ate').value = clock(link.start + 60);
  try {
    const player = await makePlayer($('yt-tela'), link, (msg) => {
      if (yt !== mine) return;
      job?.abort(); fail(msg ?? 'O dono deste vídeo não deixa tocar fora do YouTube.');
      $('yt-form').hidden = true; $('yt-outra').hidden = !!msg; $('yt-titulo').textContent = msg ? 'Vídeo indisponível' : 'Gravar de outra aba';
    });
    if (yt !== mine) { player.destroy(); return; }
    mine.player = player;
    if ($('yt-form').hidden) return;
    $('yt-titulo').textContent = player.getVideoData?.().title || 'Escolha o trecho'; $('yt-ir').disabled = false;
    const d = player.getDuration?.();
    if (d > 0) $('yt-ate').value = clock(Math.min(link.start + 60, Math.floor(d * 10) / 10));
  } catch (e) { if (yt === mine) { fail(e.message); stage('vazio'); closeYouTube(); } }
}
// Celular: nenhum navegador deixa um site gravar a tela, mas o próprio aparelho grava.
function guidePhone(link) {
  const ios = !/Android/i.test(navigator.userAgent), t = link.start ? ` a partir de ${clock(link.start).replace(/\.0$/, '')}` : '';
  const steps = [
    ios ? 'Abra a Central de Controle, segure o botão de gravar a tela e deixe o microfone desligado.' : 'Nas configurações rápidas, toque em Gravar tela e escolha o som do aparelho (ou "sons de mídia"), sem microfone.',
    `Comece a gravar, abra o vídeo no YouTube e toque o trecho${t} em tela cheia, com o celular deitado.`,
    'Pare a gravação, volte aqui e abra o arquivo. Se sobrar começo ou fim, ajuste em "Trecho e afinação".',
  ];
  fail(); video.pause(); closeYouTube(); stage('youtube'); document.body.classList.add('celular');
  $('arquivo').textContent = ''; $('yt-titulo').textContent = 'No celular, grave a tela';
  $('yt-form').hidden = $('yt-outra').hidden = true; $('yt-cel').hidden = false;
  $('yt-passos').replaceChildren(...steps.map((x) => Object.assign(document.createElement('li'), { textContent: x })));
  $('yt-abrir-cel').href = `https://www.youtube.com/watch?v=${link.id}&t=${link.start}s`;
}
$('yt-gravacao').onclick = () => $('file').click();
async function useCapture(blob) {
  const title = (yt?.player?.getVideoData?.().title || 'Vídeo do YouTube').replace(/[\\/:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  await open(new File([blob], `${title}.webm`, { type: 'video/webm' }), true);
}
async function captureLink() {
  const from = parseClock($('yt-de').value), to = parseClock($('yt-ate').value), len = yt.player.getDuration?.() || Infinity;
  if (from == null || to == null) return fail('Escreva os tempos como 1:23 ou 83.');
  if (from >= len) return fail('O começo passa do fim do vídeo.');
  if (Math.min(to, len) - from < 2) return fail('O trecho precisa ter pelo menos 2 segundos.');
  if (Math.min(to, len) - from > 300) return fail('Escolha um trecho de até 5 minutos.');
  let ok = false; $('yt-ir').disabled = true;
  await work('Pedindo permissão…', async (step, signal) => {
    await useCapture(await captureSection(yt.player, $('yt-tela'), { from, to: Math.min(to, len - 0.15), signal, onProgress: step })); ok = true;
  });
  $('yt-ir').disabled = false;
  if (ok) transcribe();
}
async function captureTab() {
  const stop = new AbortController(); let ok = false;
  $('yt-gravar').hidden = true; $('yt-parar').hidden = false; $('yt-parar').onclick = () => stop.abort();
  await work('Escolha a aba do vídeo…', async (step, signal) => { await useCapture(await captureOtherTab({ signal, stop: stop.signal, onProgress: step })); ok = true; });
  $('yt-gravar').hidden = false; $('yt-parar').hidden = true;
  if (ok) transcribe();
}

// ---------- transcrever ----------
async function transcribe() {
  await work('Lendo o som…', async (step, signal) => {
    S.tuning = $('afinacao').value; S.capo = +$('capo').value || 0;
    const full = S.stem?.audio ?? await decodeFile(S.file); check(signal);
    const a = Math.max(0, +$('de').value || 0), b = Math.min(full.length / SR, +$('ate').value || 1e9);
    if (b - a < 0.5) throw new Error('O trecho é curto demais. Confira "De" e "Até".');
    if (b - a > 300) throw new Error('Escolha um trecho de até 5 minutos.');
    const audio = full.slice(Math.floor(a * SR), Math.floor(b * SR));
    let peak = 0; for (const v of audio) peak = Math.max(peak, Math.abs(v));
    if (peak < 0.003) throw new Error(S.stem ? 'A guitarra separada está em silêncio neste trecho.' : 'Este trecho está em silêncio.');
    for (let i = 0; i < audio.length; i++) audio[i] *= 0.85 / peak;
    step('Ouvindo as notas…', 0);
    const raw = await runModel(audio, (p) => { step(null, p); check(signal); });
    step('Reconhecendo bends, slides e ligados…', null); await new Promise((r) => setTimeout(r, 30));
    const low = TUNINGS[S.tuning].notes[0] + S.capo;
    const found = detectTechniques(cleanNotes(decodeNotes(raw, { sensitivity: +$('sens').value, minPitch: low }), audio, SR), audio, SR);
    if (!found.length) throw new Error('Não encontrei notas. Aumente a sensibilidade ou escolha um trecho com a guitarra mais clara.');
    for (const n of found) for (const k of ['start', 'end', 'bendStart', 'bendEnd', 'release']) if (n[k]) n[k] += a;
    Object.assign(S, { detected: found, edits: {}, undo: [], redo: [], scan: null, mode: 'som' });
    S.beat = { ...estimateBeat(found), per: 4 };
    rebuild(); stage('pronto'); seek(S.notes[0].start - 0.3);
  });
}

function build(hints) {
  const live = S.detected.filter((n) => !S.edits[n.id]?.removed).map((n) => ({ ...n, lock: S.edits[n.id]?.lock }));
  const o = { tuning: TUNINGS[S.tuning].notes, capo: S.capo, hints };
  return hints ? assignWithHand(live, o) : assignFrets(live, o);
}
function rebuild() {
  S.tabs.som = build(null);
  S.tabs.video = S.scan?.length ? build(hintLookup(S.scan)) : null;
  if (!S.tabs.video) S.mode = 'som';
  S.notes = (S.mode === 'som' ? S.tabs.som : S.tabs.video).notes;
  const other = new Map((S.tabs.som.notes).map((n) => [n.id, n]));
  view.diff = S.mode === 'dif' ? new Set(S.notes.filter((n) => { const o = other.get(n.id); return !o || o.s !== n.s || o.f !== n.f; }).map((n) => n.id)) : null;
  S.phrases = splitPhrases(S.notes);
  Object.assign(view, { notes: S.notes, phrases: S.phrases, beat: S.beat, tuning: TUNINGS[S.tuning].notes, capo: S.capo, selected: S.selected });
  listPhrases(); refreshHand();
  document.querySelectorAll('[data-v]').forEach((b) => { b.setAttribute('aria-pressed', b.dataset.v === S.mode); if (b.dataset.v !== 'som') b.disabled = !S.tabs.video; });
  $('desfazer').disabled = !S.undo.length; $('refazer').disabled = !S.redo.length;
  $('bpm').textContent = S.beat ? `${Math.round(S.beat.bpm)} bpm` : '';
}
function listPhrases() {
  $('frases').replaceChildren(...S.phrases.map((p) => {
    const b = document.createElement('button'), s = document.createElement('small');
    b.textContent = `${p.index + 1}. ${p.scale?.label ?? 'Frase'}`;
    s.textContent = [`${clock(p.start)}`, p.hi ? `casas ${p.lo} a ${p.hi}` : 'cordas soltas', ...p.tags].join(' · ');
    b.append(s); b.onclick = () => goPhrase(p.index);
    return b;
  }));
  S.phrase = null;
}

// ---------- guitarra separada (Moises e afins) ----------
function refreshStem() {
  $('banda-texto').textContent = S.stem ? `Usando a guitarra de ${S.stem.name}. O vídeo continua com o som original.`
    : 'Baixe o som, separe a guitarra no Moises ou em outro separador e traga a faixa de volta. Pode ser também a guitarra da música inteira: eu acho o ponto certo.';
  $('tirar-guitarra').hidden = !S.stem;
}
async function useStem(file) {
  if (!file) return;
  let ok = false;
  await work('Encaixando a guitarra no vídeo…', async (step, signal) => {
    const [mix, stem] = [await decodeFile(S.file), await decodeFile(file)]; check(signal);
    await new Promise((r) => setTimeout(r, 30));
    const { offset, score } = findOffset(mix, stem, SR);
    if (score < 0.2) throw new Error('Esta faixa não parece ser do mesmo vídeo. Confira se é a guitarra separada desta música.');
    S.stem = { name: file.name, audio: placeOn(stem, offset, mix.length, SR), offset, score }; refreshStem(); ok = true;
  });
  if (ok) transcribe();
}
$('baixar-som').onclick = () => work('Preparando o som…', async () => save(toWav(await decodeFile(S.file, 44100), 44100), 'wav', 'audio/wav'));
$('usar-guitarra').onclick = () => $('file-guitarra').click();
$('file-guitarra').onchange = (e) => { useStem(e.target.files[0]); e.target.value = ''; };
$('tirar-guitarra').onclick = () => { S.stem = null; refreshStem(); transcribe(); };

// ---------- mão no vídeo ----------
function refreshHand() {
  const has = S.marks.length > 0, el = $('mao-texto');
  $('marcar').hidden = $('ler').hidden = !S.hasVideo;
  if (!S.hasVideo) el.textContent = 'Este arquivo só tem som. Com vídeo, dá para confirmar as casas pela posição da mão.';
  else if (S.scan) {
    const groups = groupNotes(S.notes).length;
    el.textContent = `Vi a mão em ${S.scan.length} de ${groups} ataques. ${S.scan.length < groups * 0.5 ? 'É pouco: confira se as linhas desenhadas caem em cima dos trastes.' : 'Onde não vi, a casa continua estimada pelo som.'}`;
  } else el.textContent = has ? 'Confira se as linhas caem em cima dos trastes. Se a câmera se mexe, marque de novo em outro momento.' : 'A mesma nota existe em vários lugares do braço. Marque quatro pontos e eu uso a mão para decidir.';
  $('marcar').textContent = has ? 'Marcar de novo aqui' : 'Marcar o braço';
  $('ler').disabled = !has || !!job;
}
const CORNERS = ['pestana, na corda mais grave', 'pestana, na corda mais aguda', '12º traste, na corda mais grave', '12º traste, na corda mais aguda'];
function startMarking() {
  video.pause(); marking = []; $('marcas').classList.add('ativa'); $('instrucao').hidden = false; tellCorner();
  $('tela').scrollIntoView({ block: 'nearest' });
}
function tellCorner() { $('instrucao').textContent = `${marking.length + 1} de 4: clique na ${CORNERS[marking.length]}`.replace('na 12º', 'no 12º') + '. Esc cancela.'; }
function stopMarking() { marking = null; $('marcas').classList.remove('ativa'); $('instrucao').hidden = true; }
function videoBox() {
  const r = $('tela').getBoundingClientRect(), k = Math.min(r.width / video.videoWidth, r.height / video.videoHeight);
  return { k, x: (r.width - video.videoWidth * k) / 2, y: (r.height - video.videoHeight * k) / 2 };
}
const marksEl = $('marcas');
marksEl.onpointerdown = (e) => {
  const b = videoBox(), r = marksEl.getBoundingClientRect(), p = [(e.clientX - r.left - b.x) / b.k, (e.clientY - r.top - b.y) / b.k];
  if (!marking) return;
  marking.push(p);
  if (marking.length < 4) return tellCorner();
  const t = video.currentTime;
  S.marks = [...S.marks.filter((m) => Math.abs(m.t - t) > 0.2), { t, corners: marking }];
  S.scan = null; stopMarking(); rebuild();
};
function drawMarks() {
  const { c, w, h } = fit(marksEl); c.clearRect(0, 0, w, h);
  if (!S.hasVideo || !(marking || S.marks.length)) return;
  const b = videoBox(), P = ([x, y]) => [b.x + x * b.k, b.y + y * b.k];
  const dot = (p) => { const [x, y] = P(p); c.beginPath(); c.arc(x, y, 5, 0, 7); c.fillStyle = '#E07A5F'; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke(); };
  if (marking) return marking.forEach(dot);
  if (!video.paused) return;
  const corners = cornersAt(S.marks, video.currentTime), inv = fromNeck(corners);
  if (!inv) return;
  c.lineWidth = 1.5; c.font = '700 12px "Figtree Variable"'; c.textAlign = 'center';
  for (let f = 0; f <= 19; f++) {
    const a = P(apply(inv, [fretToU(f), 0])), d = P(apply(inv, [fretToU(f), 1]));
    c.strokeStyle = f % 12 ? '#ffffffa0' : '#E07A5F'; c.beginPath(); c.moveTo(...a); c.lineTo(...d); c.stroke();
  }
  corners.forEach(dot);
}
async function scan() {
  await work('Procurando a mão…', async (step, signal) => {
    const times = groupNotes(S.notes).map((g) => g[0].start);
    const found = await scanHands(S.url, times, S.marks, { capo: S.capo, signal, onProgress: (v) => step(null, v) });
    if (!found.length) throw new Error('Não consegui ver a mão em nenhum momento. Confira as marcas do braço ou use um vídeo com a mão mais de perto.');
    S.scan = found; S.mode = 'video'; rebuild();
  });
}

// ---------- tocar ----------
function seek(t) { video.currentTime = Math.max(0, Math.min(video.duration || 0, t)); played.clear(); synth.stop(); lastTime = video.currentTime; }
function goPhrase(i) { const p = S.phrases[Math.max(0, Math.min(S.phrases.length - 1, i))]; if (p) { S.loopTo = p; seek(p.start - 0.12); } }
const current = () => S.phrases.findLast((p) => video.currentTime >= p.start - 0.15) ?? S.phrases[0];
const toggle = () => (video.paused ? video.play() : video.pause());
async function setSolo(on) {
  S.solo = on; $('so-tab').setAttribute('aria-pressed', on);
  if (on) { try { await synth.load(); await synth.ctx.resume(); } catch { S.solo = false; $('so-tab').setAttribute('aria-pressed', false); fail('Não deu para carregar o som de guitarra.'); } }
  video.muted = S.solo; if (!S.solo) synth.stop();
}
function frame() {
  requestAnimationFrame(frame);
  const st = document.body.dataset.stage;
  if (st === 'vazio' || st === 'youtube') return;
  drawMarks();
  if (st !== 'pronto') return;
  let t = video.currentTime;
  if (Math.abs(t - lastTime) > 0.5) { played.clear(); synth.stop(); }
  lastTime = t;
  if (S.loop) {
    S.loopTo ??= current();
    if (S.loopTo && !video.paused && t > S.loopTo.end + 0.15) { seek(S.loopTo.start - 0.12); t = video.currentTime; }
  } else S.loopTo = null;
  if (S.solo && !video.paused) for (const n of S.notes) {
    if (n.start < t - 0.03 || n.start > t + 0.12 * video.playbackRate || played.has(n.id)) continue;
    played.add(n.id); synth.play(n, (n.start - t) / video.playbackRate, video.playbackRate);
  }
  const ph = S.loop && S.loopTo ? S.loopTo : current();
  if (ph !== S.phrase) {
    S.phrase = ph; [...$('frases').children].forEach((b, i) => b.setAttribute('aria-current', i === ph?.index));
  }
  Object.assign(view, { time: t, phrase: ph, selected: S.selected, zoom: S.zoom });
  drawLane($('lane'), view); drawNeck($('neck'), view);
  $('relogio').textContent = clock(t);
  if (document.activeElement !== $('tempo')) $('tempo').value = t;
  $('tempo').max = video.duration || 1;
}

// ---------- editar ----------
function edit(id, change) {
  S.undo.push(JSON.stringify(S.edits)); S.redo = [];
  S.edits = { ...S.edits, [id]: { ...S.edits[id], ...change } };
  closeEditor(); rebuild();
}
function step(from, to) { if (!S[from].length) return; S[to].push(JSON.stringify(S.edits)); S.edits = JSON.parse(S[from].pop()); closeEditor(); rebuild(); }
function closeEditor() { $('editor').hidden = true; S.selected = null; }
const STRINGS = ['6ª', '5ª', '4ª', '3ª', '2ª', '1ª'];
function openEditor(hit) {
  const n = S.notes.find((x) => x.id === hit.id), box = $('editor');
  video.pause(); S.selected = n.id;
  const title = document.createElement('p'), row = document.createElement('div'), row2 = document.createElement('div');
  title.textContent = 'Onde esta nota é tocada?'; row.className = row2.className = 'acoes';
  for (const p of positionsFor(n.pitch, TUNINGS[S.tuning].notes, 22, S.capo)) {
    const b = document.createElement('button'); b.textContent = `${STRINGS[p.s]} corda, casa ${p.f}`;
    b.setAttribute('aria-pressed', p.s === n.s && p.f === n.f); b.onclick = () => edit(n.id, { lock: p }); row.append(b);
  }
  const auto = document.createElement('button'), del = document.createElement('button');
  auto.textContent = 'Deixar o app escolher'; auto.disabled = !S.edits[n.id]?.lock; auto.onclick = () => edit(n.id, { lock: undefined });
  del.textContent = 'Apagar nota'; del.onclick = () => edit(n.id, { removed: true });
  row2.append(auto, del); box.replaceChildren(title, row, row2); box.hidden = false;
  box.style.left = `${Math.max(8, Math.min($('faixa').clientWidth - box.offsetWidth - 8, hit.x - 60))}px`; box.style.top = `${hit.y + 18}px`;
  row.querySelector('button')?.focus();
}
const lane = $('lane');
let drag = null;
lane.onpointerdown = (e) => { drag = { x: e.clientX, t: video.currentTime, moved: false }; lane.setPointerCapture(e.pointerId); };
lane.onpointermove = (e) => { if (!drag) return; const dx = e.clientX - drag.x; if (Math.abs(dx) > 5) drag.moved = true; if (drag.moved) seek(drag.t - dx / S.zoom); };
lane.onpointerup = (e) => {
  const moved = drag?.moved; drag = null; if (moved) return;
  const r = lane.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const hit = view.hits?.find((h) => Math.abs(h.x - x) < h.r && Math.abs(h.y - y) < 14);
  if (hit) openEditor(hit); else closeEditor();
};
lane.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); S.zoom = Math.max(50, Math.min(400, S.zoom * (e.deltaY < 0 ? 1.1 : 0.9))); }, { passive: false });

// ---------- exportar ----------
function save(data, ext, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = `${S.name}.${ext}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
document.querySelectorAll('[data-x]').forEach((b) => { b.onclick = () => {
  const o = { notes: S.notes, phrases: S.phrases, tuning: TUNINGS[S.tuning].notes, capo: S.capo, bpm: S.beat?.bpm, title: S.name };
  if (b.dataset.x === 'txt') save(toAscii(o), 'txt', 'text/plain;charset=utf-8');
  if (b.dataset.x === 'mid') save(toMidi(o), 'mid', 'audio/midi');
  if (b.dataset.x === 'video') save(S.file, 'webm', 'video/webm');
  if (b.dataset.x === 'json') save(JSON.stringify({ app: 'youtab', v: 1, name: S.name, fileName: S.file.name, detected: S.detected, edits: S.edits, marks: S.marks, scan: S.scan, beat: S.beat, tuning: S.tuning, capo: S.capo }), 'youtab.json', 'application/json');
  menu(false);
}; });
const menu = (on) => { $('menu-exportar').hidden = !on; $('exportar').setAttribute('aria-expanded', on); };

// ---------- controles ----------
$('abrir').onclick = $('abrir2').onclick = () => $('file').click();
$('file').onchange = (e) => { open(e.target.files[0]); e.target.value = ''; };
$('form-link').onsubmit = (e) => { e.preventDefault(); openLink($('link').value); };
$('yt-form').onsubmit = (e) => { e.preventDefault(); captureLink(); };
$('yt-gravar').onclick = captureTab;
for (const k of ['de', 'ate']) $(`yt-${k}-aqui`).onclick = () => { const t = yt?.player?.getCurrentTime?.(); if (t != null) $(`yt-${k}`).value = clock(t); };
$('inicio').onclick = () => { job?.abort(); video.pause(); closeYouTube(); fail(); stage('vazio'); $('link').select(); };
$('exemplo').onclick = async () => {
  try { const r = await fetch('exemplo.mp3'); if (!r.ok) throw 0; await open(new File([await r.blob()], 'exemplo.mp3', { type: 'audio/mpeg' })); transcribe(); } catch { fail('Não deu para carregar o exemplo.'); }
};
$('ajustes').onsubmit = (e) => { e.preventDefault(); transcribe(); };
$('cancelar').onclick = () => job?.abort();
$('marcar').onclick = startMarking; $('ler').onclick = scan;
$('tocar').onclick = toggle;
video.onplay = () => { $('tocar').textContent = 'Pausar'; closeEditor(); }; video.onpause = () => { $('tocar').textContent = 'Tocar'; synth.stop(); played.clear(); };
const setLoop = (on) => { S.loop = on; S.loopTo = on ? current() : null; $('loop').setAttribute('aria-pressed', on); };
$('loop').onclick = () => setLoop(!S.loop);
$('vel').onchange = (e) => { video.playbackRate = +e.target.value; video.preservesPitch = true; };
$('so-tab').onclick = () => setSolo(!S.solo);
$('tempo').oninput = (e) => seek(+e.target.value);
$('exportar').onclick = () => menu($('menu-exportar').hidden);
document.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => { S.mode = b.dataset.v; rebuild(); }; });
$('meio').onclick = () => { S.beat.bpm /= 2; rebuild(); }; $('dobro').onclick = () => { S.beat.bpm *= 2; rebuild(); };
const setOne = () => { if (S.beat) { S.beat.offset = video.currentTime; rebuild(); } };
$('um').onclick = setOne; $('desfazer').onclick = () => step('undo', 'redo'); $('refazer').onclick = () => step('redo', 'undo');
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.menu-topo')) menu(false); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeEditor(); menu(false); stopMarking(); return; }
  if (document.body.dataset.stage !== 'pronto') return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); step(...(e.shiftKey ? ['redo', 'undo'] : ['undo', 'redo'])); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input,select,textarea') || (e.target.closest('button') && [' ', 'Enter'].includes(e.key))) return;
  const k = { ' ': toggle, ArrowLeft: () => goPhrase(current().index - 1), ArrowRight: () => goPhrase(current().index + 1), l: () => setLoop(!S.loop), g: () => setSolo(!S.solo), t: setOne }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (k) { e.preventDefault(); k(); }
});
for (const ev of ['dragover', 'dragleave', 'drop']) document.addEventListener(ev, (e) => { e.preventDefault(); document.body.classList.toggle('soltar', ev === 'dragover'); if (ev === 'drop') open(e.dataTransfer.files[0]); });
document.fonts?.load('700 19px "Figtree Variable"');
if (location.hash === '#teste') window.vtt = { S, open, transcribe, detectHands, rebuild };
frame();
