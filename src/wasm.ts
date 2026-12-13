import Module, { type ManifoldToplevel } from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';

let p: Promise<ManifoldToplevel> | null = null;
/** Manifold im Haupt-Thread (für Generatoren, Infill-Zonen und Stützen-Erzwinger). */
export const manifold = () => (p ??= Module({ locateFile: () => wasmUrl }).then((w) => { w.setup(); return w; }));

import type { IndexedMesh } from './mesh/types';
import type { Manifold } from 'manifold-3d';
export function toIndexed(m: Manifold): IndexedMesh {
  const mesh = m.getMesh();
  const np = mesh.numProp, nv = mesh.numVert;
  const pos = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) { pos[i * 3] = mesh.vertProperties[i * np]; pos[i * 3 + 1] = mesh.vertProperties[i * np + 1]; pos[i * 3 + 2] = mesh.vertProperties[i * np + 2]; }
  return { positions: pos, indices: new Uint32Array(mesh.triVerts) };
}
