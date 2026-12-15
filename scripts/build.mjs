import { build } from 'esbuild';
import fs from 'node:fs';
// node scripts/build.mjs         -> docs/  (site próprio, abas apontam para o Lume)
// node scripts/build.mjs --lume  -> lume/youtab/  (pasta para dentro do site do Lume)
const lume = process.argv.includes('--lume');
const out = lume ? 'lume/youtab' : 'docs', nm = 'node_modules';
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync('public', out, { recursive: true });
fs.cpSync(`${nm}/@spotify/basic-pitch/model`, `${out}/modelo`, { recursive: true });
fs.mkdirSync(`${out}/mediapipe`);
for (const f of fs.readdirSync(`${nm}/@mediapipe/hands`)) if (/^(hands|hand_landmark_full)/.test(f)) fs.copyFileSync(`${nm}/@mediapipe/hands/${f}`, `${out}/mediapipe/${f}`);
for (const f of fs.readdirSync(`${out}/mediapipe`)) fs.chmodSync(`${out}/mediapipe/${f}`, 0o644);
if (!lume) fs.writeFileSync(`${out}/.nojekyll`, '');
const page = `${out}/index.html`;
fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replaceAll('%LUME%', lume ? '../' : 'https://lumeguitar.pages.dev/'));
await build({
  entryPoints: ['src/app.js', 'src/app.css'], outdir: out, bundle: true, minify: true, format: 'esm', target: 'es2022',
  loader: { '.woff2': 'file', '.woff': 'empty' }, assetNames: 'fontes/[name]', logLevel: 'info',
  define: { global: 'globalThis', 'process.env.NODE_ENV': '"production"' }, external: ['util', 'crypto', 'fs', 'node-fetch', 'string_decoder'], legalComments: 'linked',
});
