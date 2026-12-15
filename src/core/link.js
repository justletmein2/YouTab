// Aceita os formatos de link do YouTube e o tempo inicial (?t=1m30s, ?t=90).
export function parseYouTube(text) {
  let u;
  const raw = text.trim();
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') id = u.searchParams.get('v') ?? u.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/]+)/)?.[1];
  if (!/^[\w-]{11}$/.test(id ?? '')) return null;
  const t = u.searchParams.get('t') ?? u.searchParams.get('start') ?? u.hash.match(/t=([^&]+)/)?.[1] ?? '';
  const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  return { id, start: m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0 };
}
// "1:23.5" ou "83.5" -> segundos
export function parseClock(text) {
  const p = String(text).trim().replace(',', '.').split(':');
  if (!p.length || p.length > 3 || p.some((x) => !/^\d+(\.\d+)?$/.test(x))) return null;
  return p.reduce((a, x) => a * 60 + +x, 0);
}
