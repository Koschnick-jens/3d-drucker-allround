/** Lampenbau: Körper entlang von Wegen (LED-Streifen, Einführschacht) – reine Geometrie ohne Zustand. */
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { SurfPt } from './surface';
import type { V3 } from './model';

/** Band entlang des Weges: Breite quer zum Weg (Mitte offW), Tiefe d0..d1 nach innen (gegen die Außennormale). */
export function band(w: ManifoldToplevel, pts: SurfPt[], width: number, d0: number, d1: number, offW = 0) {
  const segs: Manifold[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const P = pts[i], Q = pts[i + 1];
    const dir = [Q.pos[0] - P.pos[0], Q.pos[1] - P.pos[1], Q.pos[2] - P.pos[2]];
    if (Math.hypot(dir[0], dir[1], dir[2]) < 0.05) continue;
    const corners: V3[] = [];
    for (const R of [P, Q]) {
      const n = R.n, dn = dir[0] * n[0] + dir[1] * n[1] + dir[2] * n[2];
      let t = [dir[0] - dn * n[0], dir[1] - dn * n[1], dir[2] - dn * n[2]]; const tl = Math.hypot(t[0], t[1], t[2]) || 1; t = t.map((v) => v / tl);
      const bv = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
      for (const wo of [offW - width / 2, offW + width / 2]) for (const d of [d0, d1]) corners.push([R.pos[0] + bv[0] * wo - n[0] * d, R.pos[1] + bv[1] * wo - n[1] * d, R.pos[2] + bv[2] * wo - n[2] * d]);
    }
    segs.push(w.Manifold.hull(corners));
  }
  return segs.length ? w.Manifold.union(segs) : w.Manifold.sphere(0.01, 4);
}

export interface Chain { pts: V3[]; tans: V3[]; b: V3; s: number }

/** Rechteck [b0..b1] × [v0..v1] entlang des Kanals; v zeigt zur Rückseite des Streifens (zur Figurwand). */
export function rectChain(w: ManifoldToplevel, c: Chain, b0: number, b1: number, v0: number, v1: number) {
  const segs: Manifold[] = [];
  const ring = (i: number) => {
    const t = c.tans[i], b = c.b, p = c.pts[i];
    let u = [b[1] * t[2] - b[2] * t[1], b[2] * t[0] - b[0] * t[2], b[0] * t[1] - b[1] * t[0]]; const ul = (Math.hypot(u[0], u[1], u[2]) || 1) * c.s; u = u.map((v) => v / ul);
    const out: V3[] = [];
    for (const sw of [b0, b1]) for (const su of [v0, v1]) out.push([p[0] + b[0] * sw + u[0] * su, p[1] + b[1] * sw + u[1] * su, p[2] + b[2] * sw + u[2] * su]);
    return out;
  };
  for (let i = 0; i + 1 < c.pts.length; i++) segs.push(w.Manifold.hull([...ring(i), ...ring(i + 1)]));
  return w.Manifold.union(segs);
}

/** Rohr mit Rechteckquerschnitt W × T mittig um den Kanal. */
export function tubeChain(w: ManifoldToplevel, c: Omit<Chain, 's'>, W: number, T: number) { return rectChain(w, { ...c, s: 1 }, -W / 2, W / 2, -T / 2, T / 2); }
