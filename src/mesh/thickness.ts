import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { IndexedMesh } from './types';

export interface Thickness { tooThin: Uint32Array; thin: Uint32Array; min: number; median: number; checked: number; nozzle: number }

/**
 * Wandstärke je Dreieck: Strahl von der Dreiecksmitte nach innen (gegen die Normale),
 * Abstand bis zur gegenüberliegenden Fläche. Beschleunigt mit three-mesh-bvh (MIT).
 */
export async function wallThickness(m: IndexedMesh, nozzle: number, progress?: (f: number) => void): Promise<Thickness> {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
  g.setIndex(new THREE.BufferAttribute(m.indices, 1));
  const bvh = new MeshBVH(g);
  const p = m.positions, ix = m.indices, n = ix.length / 3;
  const ray = new THREE.Ray(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nrm = new THREE.Vector3();
  const tooThin: number[] = [], thin: number[] = [], sample: number[] = [];
  let min = Infinity;
  const lim1 = nozzle * 1.0, lim2 = nozzle * 2.0;
  const CHUNK = 20000;
  for (let s = 0; s < n; s += CHUNK) {
    const e = Math.min(n, s + CHUNK);
    for (let t = s; t < e; t++) {
      a.fromArray(p, ix[t * 3] * 3); b.fromArray(p, ix[t * 3 + 1] * 3); c.fromArray(p, ix[t * 3 + 2] * 3);
      nrm.subVectors(c, b).cross(b.clone().sub(a)).negate();
      const len = nrm.length(); if (len < 1e-12) continue;
      nrm.divideScalar(len);
      ray.origin.copy(a).add(b).add(c).divideScalar(3).addScaledVector(nrm, -1e-4);
      ray.direction.copy(nrm).negate();
      const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 1e-4, 50);
      if (!hit || hit.faceIndex === t) continue;
      const d = hit.distance;
      if (d < min) min = d;
      if (t % 7 === 0) sample.push(d);
      if (d < lim1) tooThin.push(t); else if (d < lim2) thin.push(t);
    }
    progress?.(e / n);
    await new Promise((r) => setTimeout(r, 0));
  }
  sample.sort((x, y) => x - y);
  g.dispose();
  return { tooThin: Uint32Array.from(tooThin), thin: Uint32Array.from(thin), min: Number.isFinite(min) ? min : 0, median: sample[Math.floor(sample.length / 2)] ?? 0, checked: n, nozzle };
}
