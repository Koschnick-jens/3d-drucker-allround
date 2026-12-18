// Legt für Testteile und eigene STL-Dateien Auftragsordner mit dem automatischen Vorschlag an (lokale Rechnung mit server/topo/pipeline.py).
// Aufruf: node --import tsx scripts/topo-auto-jobs.ts <Zielordner> [Vorschlag-Nr. 0…] [STL …]
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { makeParts } from './make-topo-parts';
import { propose } from '../src/topo/auto';
import { toBinarySTL } from '../src/io/export';
import { parseSTL } from '../src/io/parse';
import { weld } from '../src/mesh/weld';
const out = process.argv[2], which = +(process.argv[3] ?? 0);
const V: Record<string, number[]> = { '-z': [0, 0, -1], '+z': [0, 0, 1], '-x': [-1, 0, 0], '+x': [1, 0, 0], '-y': [0, -1, 0], '+y': [0, 1, 0] };
const list = (await makeParts()).map((p) => ({ name: p.name, mesh: p.mesh }));
for (const f of process.argv.slice(4)) { const b = readFileSync(f); list.push({ name: f.split('/').pop()!.replace('.stl', ''), mesh: weld(parseSTL(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))) }); }
for (const p of list) {
  const pr = propose(p.mesh)[which];
  if (!pr) continue;
  const d = `${out}/${p.name}`; mkdirSync(d, { recursive: true });
  writeFileSync(`${d}/input.stl`, toBinarySTL(p.mesh));
  writeFileSync(`${d}/marks.json`, JSON.stringify({ keep: pr.keep, fixed: pr.fixed, fixedRings: pr.fixedRings, loads: [{ tris: pr.load, force: V[pr.dir].map((x) => x * 100), rings: pr.loadRings }] }));
  writeFileSync(`${d}/params.json`, JSON.stringify({ material: 'pla', resolution: 'grob', massRatio: 0.4, smooth: 20 }));
  writeFileSync(`${d}/label.txt`, pr.label);
  console.log(p.name.padEnd(14), pr.label);
}
