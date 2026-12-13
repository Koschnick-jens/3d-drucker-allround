import type { IndexedMesh } from './types';

/**
 * Verschweißt Vertices mit (nahezu) identischer Position.
 * STL speichert jedes Dreieck einzeln, deshalb ist das der erste Schritt jeder Analyse.
 */
export function weld(mesh: IndexedMesh, tolerance = 1e-4): IndexedMesh {
  const { positions, indices } = mesh;
  const nv = positions.length / 3;
  const inv = 1 / tolerance;
  const map = new Map<string, number>();
  const remap = new Uint32Array(nv);
  const out: number[] = [];
  for (let i = 0; i < nv; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    const key = Math.round(x * inv) + ',' + Math.round(y * inv) + ',' + Math.round(z * inv);
    let id = map.get(key);
    if (id === undefined) {
      id = out.length / 3;
      map.set(key, id);
      out.push(x, y, z);
    }
    remap[i] = id;
  }
  const idx = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i++) idx[i] = remap[indices[i]];
  return { positions: new Float32Array(out), indices: idx };
}
