import { build } from 'esbuild';
import fs from 'node:fs';
const out = 'docs', nm = 'node_modules';
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync('public', out, { recursive: true });
fs.cpSync(`${nm}/@spotify/basic-pitch/model`, `${out}/modelo`, { recursive: true });
fs.mkdirSync(`${out}/mediapipe`);
for (const f of fs.readdirSync(`${nm}/@mediapipe/hands`)) if (/^(hands|hand_landmark_full)/.test(f)) fs.copyFileSync(`${nm}/@mediapipe/hands/${f}`, `${out}/mediapipe/${f}`);
for (const f of fs.readdirSync(`${out}/mediapipe`)) fs.chmodSync(`${out}/mediapipe/${f}`, 0o644);
fs.writeFileSync(`${out}/.nojekyll`, '');
await build({
  entryPoints: ['src/app.js', 'src/app.css'], outdir: out, bundle: true, minify: true, format: 'esm', target: 'es2022',
  loader: { '.woff2': 'file', '.woff': 'empty' }, assetNames: 'fontes/[name]', logLevel: 'info',
  define: { global: 'globalThis', 'process.env.NODE_ENV': '"production"' }, external: ['util', 'crypto', 'fs', 'node-fetch', 'string_decoder'], legalComments: 'linked',
});
