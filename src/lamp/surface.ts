import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { IndexedMesh } from '../mesh/types';

type V3 = [number, number, number];
export interface SurfPt { pos: V3; n: V3 }

let cacheFor: IndexedMesh | null = null, bvh: MeshBVH | null = null;
function getBvh(m: IndexedMesh) {
  if (cacheFor !== m || !bvh) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
    g.setIndex(new THREE.BufferAttribute(m.indices, 1));
    bvh = new MeshBVH(g); cacheFor = m;
  }
  return bvh;
}
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
/** Nächster Punkt auf der Oberfläche + Außennormale der Fläche dort. */
export function closestSurface(m: IndexedMesh, p: V3): SurfPt | null {
  const t = getBvh(m);
  const hit = t.closestPointToPoint(new THREE.Vector3(...p));
  if (!hit) return null;
  const ix = m.indices, f = hit.faceIndex;
  a.fromArray(m.positions, ix[f * 3] * 3); b.fromArray(m.positions, ix[f * 3 + 1] * 3); c.fromArray(m.positions, ix[f * 3 + 2] * 3);
  const n = c.clone().sub(b).cross(a.clone().sub(b)).negate().normalize();
  return { pos: [hit.point.x, hit.point.y, hit.point.z], n: [n.x, n.y, n.z] };
}
/** Weg von a nach b, alle `step` mm auf die Oberfläche gezogen (folgt der Figur, auch wo die Gerade außen verläuft). */
export function surfacePath(m: IndexedMesh, A: V3, B: V3, step = 3): SurfPt[] {
  const L = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]);
  const k = Math.max(1, Math.ceil(L / step));
  const out: SurfPt[] = [];
  for (let i = 0; i <= k; i++) {
    const t = i / k;
    const s = closestSurface(m, [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
    if (s) out.push(s);
  }
  // Normalen leicht glätten (einzelne schräge Dreiecke)
  return out.map((p, i) => {
    const q = [out[i - 1], p, out[i + 1]].filter(Boolean);
    const n = q.reduce((acc, x) => [acc[0] + x.n[0], acc[1] + x.n[1], acc[2] + x.n[2]] as V3, [0, 0, 0] as V3);
    const l = Math.hypot(...n) || 1;
    return { pos: p.pos, n: [n[0] / l, n[1] / l, n[2] / l] as V3 };
  });
}
