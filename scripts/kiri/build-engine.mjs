import { build } from 'esbuild';
import fs from 'fs/promises'; import path from 'path';
process.chdir('/tmp/grid-apps');
// Geräteliste wie im Original-Build erzeugen
const root = 'src/kiri/dev'; const devs = {};
for (const type of await fs.readdir(root)) { devs[type] = {}; for (const d of await fs.readdir(path.join(root, type))) devs[type][d.replace(/\.json$/, '')] = JSON.parse(await fs.readFile(path.join(root, type, d))); }
await fs.mkdir('src/pack', { recursive: true });
await fs.writeFile('src/pack/kiri-devs.js', `export const devices = ${JSON.stringify(devs)};`);
const rec = { bundle: true, define: { 'process.env.NODE_ENV': '"prod"' }, external: ['module','node:module','./constants','./voronoi_structures','./voronoi_ctypes','../thirdparty/jsbn','./collections','./voronoi_predicates','./voronoi_builder','./point_data','./segment_data','./cppgen','./voronoi_diagram','./voronoi'], format: 'esm', logOverride: { 'duplicate-class-member': 'silent', 'duplicate-object-key': 'silent', 'direct-eval': 'silent' }, minify: true, platform: 'browser', target: 'es2022', banner: { js: 'var process = globalThis.process || { env: {} };' } };
for (const [e, o] of [['src/kiri/run/engine.js','out/kiri-engine.js'],['src/kiri/run/worker.js','out/kiri-worker.js'],['src/kiri/run/minion.js','out/kiri-minion.js']]) { await build({ ...rec, entryPoints: [e], outfile: o }); }
console.log('ok');
