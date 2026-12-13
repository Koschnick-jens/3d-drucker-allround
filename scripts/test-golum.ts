import { readFileSync } from 'node:fs';
import Module from 'manifold-3d';
import { parseFile } from '../src/io/parse';
import { weld } from '../src/mesh/weld';
import { analyze, issues } from '../src/mesh/analyze';
import { repair } from '../src/mesh/repair';
import { to3MF } from '../src/io/export';

const file = process.argv[2];
const wasm = await Module();
wasm.setup();
const buf = readFileSync(file);
let t = performance.now();
const objs = parseFile(file, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
console.log('parse', (performance.now() - t).toFixed(0), 'ms', objs.map((o) => `${o.name}: ${o.mesh.indices.length / 3} tris`));
for (const o of objs) {
  t = performance.now();
  const r = analyze(weld(o.mesh));
  console.log(`\n== ${o.name}  analyse ${(performance.now() - t).toFixed(0)} ms`);
  console.log({ ...r, problemLines: r.problemLines.length / 6, flippedTris: r.flippedTris.length });
  console.log(issues(r).map((i) => `[${i.level}] ${i.text}`).join('\n'));
  t = performance.now();
  const { mesh, log } = repair(o.mesh, wasm, (m) => console.log('  ..', m));
  console.log('repair', (performance.now() - t).toFixed(0), 'ms', log);
  const r2 = analyze(mesh);
  console.log('nachher:', issues(r2).map((i) => `[${i.level}] ${i.text}`).join(' | '), 'Volumen', r2.volume.toFixed(0), 'vorher', r.volume.toFixed(0));
  console.log('3mf bytes', to3MF(mesh).length);
}
