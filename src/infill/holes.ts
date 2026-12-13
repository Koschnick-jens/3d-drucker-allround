import type { ManifoldToplevel } from 'manifold-3d';
import type { IndexedMesh } from '../mesh/types';

export interface Hole { center: [number, number]; r: number; z0: number; z1: number }

/**
 * Findet senkrechte Bohrungen (Schraubenlöcher, Lagersitze) in Druckrichtung:
 * schneidet das Modell in Scheiben, sucht runde Innenkonturen und verfolgt sie über die Höhe.
 */
export function findHoles(w: ManifoldToplevel, m: IndexedMesh, opts = { rMin: 0.8, rMax: 15 }): { holes: Hole[]; zMin: number; zMax: number; bbox: [number, number, number, number] } {
  const mesh = new w.Mesh({ numProp: 3, vertProperties: m.positions, triVerts: m.indices });
  mesh.merge();
  const solid = new w.Manifold(mesh);
  const bb = solid.boundingBox();
  const zMin = bb.min[2], zMax = bb.max[2];
  const h = zMax - zMin;
  const step = Math.max(0.5, h / 80);
  type Chain = Hole & { n: number; last: number; sr: number; sx: number; sy: number };
  const open: Chain[] = [];
  const done: Chain[] = [];
  for (let z = zMin + step / 2; z < zMax; z += step) {
    const cs = solid.slice(z);
    const polys = cs.toPolygons();
    cs.delete();
    const found: { x: number; y: number; r: number }[] = [];
    for (const poly of polys) {
      let A = 0, cx = 0, cy = 0, P = 0;
      for (let i = 0; i < poly.length; i++) {
        const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length];
        const c = x0 * y1 - x1 * y0;
        A += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c; P += Math.hypot(x1 - x0, y1 - y0);
      }
      A /= 2;
      if (A >= 0) continue; // Außenkontur
      const area = -A;
      cx /= 6 * A; cy /= 6 * A;
      const circ = (4 * Math.PI * area) / (P * P);
      const r = Math.sqrt(area / Math.PI);
      if (circ > 0.8 && r >= opts.rMin && r <= opts.rMax) found.push({ x: cx, y: cy, r });
    }
    for (const f of found) {
      const c = open.find((o) => o.last < z && Math.hypot(o.sx / o.n - f.x, o.sy / o.n - f.y) < Math.max(0.5, f.r * 0.4) && Math.abs(o.sr / o.n - f.r) < Math.max(0.4, f.r * 0.25));
      if (c) { c.n++; c.sx += f.x; c.sy += f.y; c.sr += f.r; c.last = z; c.z1 = z + step / 2; }
      else open.push({ center: [f.x, f.y], r: f.r, z0: z - step / 2, z1: z + step / 2, n: 1, last: z, sr: f.r, sx: f.x, sy: f.y });
    }
    // Ketten schließen, die in dieser Scheibe nicht fortgesetzt wurden
    for (let i = open.length - 1; i >= 0; i--) if (open[i].last < z) { done.push(open[i]); open.splice(i, 1); }
  }
  done.push(...open);
  solid.delete();
  const holes = done
    .filter((c) => c.z1 - c.z0 >= Math.max(1.5, step * 2))
    .map((c) => ({ center: [c.sx / c.n, c.sy / c.n] as [number, number], r: c.sr / c.n, z0: c.z0, z1: c.z1 }));
  return { holes, zMin, zMax, bbox: [bb.min[0], bb.min[1], bb.max[0], bb.max[1]] };
}
