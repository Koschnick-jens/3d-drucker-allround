/// <reference lib="webworker" />
import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { parseFile } from './io/parse';
import { weld } from './mesh/weld';
import { analyze } from './mesh/analyze';
import { repair } from './mesh/repair';
import { toBinarySTL, to3MF } from './io/export';
import type { IndexedMesh } from './mesh/types';

let wasmP: ReturnType<typeof Module> | null = null;
const getWasm = () => (wasmP ??= Module({ locateFile: () => wasmUrl }).then((w) => { w.setup(); return w; }));

const originals: { name: string; mesh: IndexedMesh }[] = [];
const repaired = new Map<number, IndexedMesh>();

const progress = (msg: string) => postMessage({ type: 'progress', msg });
const copy = (m: IndexedMesh): IndexedMesh => ({ positions: m.positions.slice(), indices: m.indices.slice() });

onmessage = async (ev: MessageEvent) => {
  const d = ev.data;
  try {
    if (d.type === 'load') {
      progress('Datei lesen …');
      originals.length = 0; repaired.clear();
      const objs = parseFile(d.name, d.buffer);
      const out = [];
      for (const o of objs) {
        progress(`Prüfe „${o.name}“ …`);
        const welded = weld(o.mesh);
        originals.push({ name: o.name, mesh: welded });
        const report = analyze(welded);
        const view = copy(welded);
        out.push({ name: o.name, mesh: view, report });
      }
      postMessage({ type: 'loaded', objects: out });
      getWasm(); // schon mal vorladen
    } else if (d.type === 'repair') {
      const wasm = await getWasm();
      const o = originals[d.index];
      const { mesh, log } = repair(o.mesh, wasm, progress);
      repaired.set(d.index, mesh);
      progress('Ergebnis prüfen …');
      const report = analyze(mesh);
      postMessage({ type: 'repaired', index: d.index, mesh: copy(mesh), report, log });
    } else if (d.type === 'export') {
      const m = repaired.get(d.index) ?? originals[d.index].mesh;
      progress('Datei erzeugen …');
      const bytes = d.format === 'stl' ? toBinarySTL(m) : to3MF(m, originals[d.index].name);
      postMessage({ type: 'exported', format: d.format, bytes }, [bytes.buffer]);
    }
  } catch (e) {
    postMessage({ type: 'error', msg: e instanceof Error ? e.message : String(e) });
  }
};
