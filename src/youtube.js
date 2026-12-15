// Vídeo do YouTube: toca no player oficial e grava a própria aba, cortada no player.
// Nada é baixado do YouTube; a gravação fica na memória do navegador.
import { Input, Output, Conversion, BlobSource, BufferTarget, WebMOutputFormat, WEBM } from 'mediabunny';

export const canCapture = () => !!navigator.mediaDevices?.getDisplayMedia && typeof MediaRecorder !== 'undefined' && 'CropTarget' in window;

let api = null;
function loadApi() {
  api ??= new Promise((ok, no) => {
    const fail = () => { api = null; no(new Error('Não deu para falar com o YouTube. Confira a conexão ou um bloqueador de anúncios.')); };
    const timer = setTimeout(fail, 15000);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); ok(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api'; s.onerror = () => { clearTimeout(timer); fail(); };
    document.head.append(s);
  });
  return api;
}

const ERRORS = { 2: 'Este link parece incompleto.', 5: 'O YouTube não conseguiu tocar este vídeo aqui.', 100: 'Este vídeo foi removido ou é privado.' };
export async function makePlayer(box, { id, start }, onError) {
  const YT = await loadApi();
  const slot = document.createElement('div');
  box.replaceChildren(slot);
  return new Promise((ok) => {
    const player = new YT.Player(slot, {
      host: 'https://www.youtube-nocookie.com', videoId: id, width: '100%', height: '100%',
      playerVars: { start: Math.floor(start), rel: 0, playsinline: 1, fs: 0, iv_load_policy: 3, origin: location.origin },
      events: {
        onReady: () => ok(player),
        // 101, 150 e 153: o dono não deixa tocar fora do YouTube.
        onError: (e) => { ok(player); onError(ERRORS[e.data] ?? null); },
      },
    });
  });
}

const AUDIO = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false };
async function share(own) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30 } }, audio: AUDIO,
      ...(own ? { preferCurrentTab: true, selfBrowserSurface: 'include' } : { selfBrowserSurface: 'exclude', surfaceSwitching: 'exclude' }),
    });
  } catch (e) {
    if (e.name === 'NotAllowedError') throw new Error('A captura não foi autorizada. Clique de novo e escolha "Permitir" (ou "Compartilhar").');
    throw e;
  }
  if (!stream.getAudioTracks().length) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('A captura veio sem som. Escolha uma aba e deixe ligada a opção de compartilhar o áudio dela.');
  }
  return stream;
}

function recorder(stream) {
  const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'].find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6, audioBitsPerSecond: 256e3 });
  const parts = [];
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const stopped = new Promise((ok) => { rec.onstop = ok; });
  return { start: () => rec.start(1000), stop: async () => { if (rec.state !== 'inactive') rec.stop(); await stopped; return new Blob(parts, { type: 'video/webm' }); } };
}

// A gravação do navegador sai sem duração nem índice. Reescreve o arquivo sem recodificar.
async function finish(blob) {
  const output = new Output({ format: new WebMOutputFormat(), target: new BufferTarget() });
  const conv = await Conversion.init({ input: new Input({ source: new BlobSource(blob), formats: [WEBM] }), output });
  await conv.execute();
  return new Blob([output.target.buffer], { type: 'video/webm' });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function captureSection(player, box, { from, to, signal, onProgress }) {
  const stream = await share(true);
  const track = stream.getVideoTracks()[0];
  let rec = null, hidden = false;
  const onHide = () => { if (document.hidden) hidden = true; };
  document.addEventListener('visibilitychange', onHide);
  const guard = () => {
    if (signal.aborted) throw new DOMException('', 'AbortError');
    if (hidden) throw new Error('A aba saiu da frente e a imagem parou. Deixe o app visível até a captura terminar.');
    if (track.readyState === 'ended') throw new Error('O compartilhamento foi interrompido antes do fim do trecho.');
  };
  try {
    box.scrollIntoView({ block: 'center' });
    if (track.getSettings().displaySurface && track.getSettings().displaySurface !== 'browser') throw new Error('Escolha esta aba, e não a janela ou a tela inteira.');
    try { await track.cropTo(await window.CropTarget.fromElement(box)); } catch { throw new Error('Escolha esta aba do app na hora de compartilhar.'); }
    player.setPlaybackRate(1); player.unMute(); player.setVolume(100);
    player.seekTo(from, true); player.playVideo();
    // Espera o vídeo andar de verdade: antes dele pode haver anúncio ou carregamento.
    let still = 0;
    for (;;) {
      guard();
      const t = player.getCurrentTime();
      if (player.getPlayerState() === 1 && t >= from - 1 && t > still && still >= from - 1 && still > 0) break;
      still = t >= from - 1 ? Math.max(t, 0.001) : 0;
      onProgress('Esperando o vídeo começar…', null);
      await wait(60);
    }
    rec = recorder(stream); rec.start();
    let last = player.getCurrentTime(), moved = performance.now();
    while (last < to) {
      await wait(80); guard();
      const t = player.getCurrentTime(), st = player.getPlayerState();
      if (st === 0) break;
      if (t !== last) { last = t; moved = performance.now(); }
      if (st === 2) throw new Error('O vídeo foi pausado no meio da captura. Comece de novo.');
      if (performance.now() - moved > 6000) throw new Error('O vídeo travou no meio da captura. Tente de novo ou escolha um trecho menor.');
      onProgress(`Gravando, faltam ${Math.max(0, Math.ceil(to - t))} s. Deixe esta aba na frente.`, Math.min(1, (t - from) / (to - from)));
    }
    player.pauseVideo();
    onProgress('Preparando o vídeo…', null);
    const blob = await rec.stop(); rec = null;
    return await finish(blob);
  } finally {
    document.removeEventListener('visibilitychange', onHide);
    if (rec) await rec.stop();
    try { player.pauseVideo(); } catch { /* player já removido */ }
    stream.getTracks().forEach((t) => t.stop());
  }
}

// Para vídeos que não tocam fora do YouTube: grava outra aba até a pessoa parar.
export async function captureOtherTab({ signal, stop, onProgress, max = 300 }) {
  const stream = await share(false), track = stream.getVideoTracks()[0], rec = recorder(stream);
  try {
    rec.start();
    const t0 = performance.now();
    while (track.readyState === 'live' && !stop.aborted && performance.now() - t0 < max * 1000) {
      if (signal.aborted) throw new DOMException('', 'AbortError');
      onProgress(`Gravando a outra aba: ${Math.floor((performance.now() - t0) / 1000)} s. Para terminar, volte aqui e clique em "Parar e transcrever".`, null);
      await wait(200);
    }
    onProgress('Preparando o vídeo…', null);
    return await finish(await rec.stop());
  } finally { await rec.stop(); stream.getTracks().forEach((t) => t.stop()); }
}
