import type { IndexedMesh } from '../mesh/types';
import { triNeighbors, triNormals } from '../edit/ops';

export type V3 = [number, number, number];
export type Kind = 'plane' | 'cylinder' | 'cone' | 'sphere' | 'free';

/** Eine erkannte Grundform: Dreiecke der Fläche plus die gefundenen Maße. */
export interface Prim {
  id: number;
  kind: Kind;
  tris: Uint32Array;
  /** Oberfläche in mm² */
  area: number;
  /** mittlere Abweichung der Punkte von der Idealform (mm) */
  rms: number;
  /** Ebene: Normale (nach außen) und ein Punkt */
  normal?: V3;
  /** Ebene: Schwerpunkt; Zylinder/Kegel: Achsmitte; Kugel: Mittelpunkt */
  center?: V3;
  /** Zylinder/Kegel: Achsrichtung (Einheitsvektor) */
  axis?: V3;
  /** Zylinder/Kugel: Radius; Kegel: Radius am Anfang der Achse */
  radius?: number;
  /** Kegel: Radius am Ende der Achse */
  radius2?: number;
  /** Zylinder/Kegel: Länge entlang der Achse */
  length?: number;
  /** Zylinder/Kegel/Kugel: Normalen zeigen zur Achse/zum Mittelpunkt → Bohrung, Senkung, Kugelpfanne */
  hole?: boolean;
  /** Zylinder/Kegel: überstrichener Winkel in Grad (360 = rundum) */
  arc?: number;
  /** Kegel: halber Öffnungswinkel in Grad */
  angle?: number;
}

export interface Segmentation {
  prims: Prim[];
  /** Dreieck → Index in prims */
  triPrim: Int32Array;
  /** Anteil der Oberfläche, der als Grundform erkannt wurde (0..1) */
  coverage: number;
  area: number;
  /** verwendete Toleranz in mm */
  tol: number;
}

export interface SegmentOpts {
  /** Knickwinkel, ab dem eine Kante zwei Flächen trennt (Grad) */
  edgeDeg?: number;
  /** Toleranz in mm (sonst aus der Modellgröße) */
  tol?: number;
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Eigenwerte/-vektoren einer symmetrischen 3×3-Matrix (Jacobi), aufsteigend sortiert. */
export function eigen3(m: number[]): { values: number[]; vectors: V3[] } {
  const a = [[m[0], m[1], m[2]], [m[1], m[4], m[5]], [m[2], m[5], m[8]]];
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let it = 0; it < 50; it++) {
    let p = 0, q = 1, big = Math.abs(a[0][1]);
    if (Math.abs(a[0][2]) > big) { p = 0; q = 2; big = Math.abs(a[0][2]); }
    if (Math.abs(a[1][2]) > big) { p = 1; q = 2; big = Math.abs(a[1][2]); }
    if (big < 1e-15) break;
    const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
    const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
    const c = 1 / Math.sqrt(t * t + 1), s = t * c;
    for (let k = 0; k < 3; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
    for (let k = 0; k < 3; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
    for (let k = 0; k < 3; k++) { const vkp = v[k][p], vkq = v[k][q]; v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq; }
  }
  const idx = [0, 1, 2].sort((i, j) => a[i][i] - a[j][j]);
  return { values: idx.map((i) => a[i][i]), vectors: idx.map((i) => [v[0][i], v[1][i], v[2][i]] as V3) };
}

/** Kleines lineares Gleichungssystem (Gauß mit Pivotsuche). null, wenn singulär. */
export function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}

/** Kreis durch 2D-Punkte (algebraisch, Kåsa). */
function fitCircle(xs: number[], ys: number[], k = 0, hs?: number[]): { cx: number; cy: number; r0: number; rms: number } | null {
  // (x-cx)² + (y-cy)² = (r0 + k·h)²  →  linear in A=2cx, B=2cy, C=2·r0·k, D=r0²-cx²-cy²
  const withH = !!hs && k !== 0, n = withH ? 4 : 3;
  const AtA = Array.from({ length: n }, () => new Array(n).fill(0)), Atb = new Array(n).fill(0);
  for (let i = 0; i < xs.length; i++) {
    const h = withH ? hs![i] : 0;
    const row = withH ? [xs[i], ys[i], h, 1] : [xs[i], ys[i], 1];
    const rhs = xs[i] * xs[i] + ys[i] * ys[i] - k * k * h * h;
    for (let r = 0; r < n; r++) { Atb[r] += row[r] * rhs; for (let c = 0; c < n; c++) AtA[r][c] += row[r] * row[c]; }
  }
  const s = solve(AtA, Atb);
  if (!s) return null;
  const cx = s[0] / 2, cy = s[1] / 2;
  const D = s[n - 1];
  let r0: number;
  if (withH) r0 = s[2] / (2 * k); else { const r2 = D + cx * cx + cy * cy; if (r2 <= 0) return null; r0 = Math.sqrt(r2); }
  let e = 0;
  for (let i = 0; i < xs.length; i++) { const d = Math.hypot(xs[i] - cx, ys[i] - cy) - (r0 + (withH ? k * hs![i] : 0)); e += d * d; }
  return { cx, cy, r0, rms: Math.sqrt(e / xs.length) };
}

/** Größte Winkellücke → überstrichener Winkel in Grad. */
function arcSpan(angles: number[]) {
  if (angles.length < 2) return 0;
  angles.sort((a, b) => a - b);
  let gap = angles[0] + 2 * Math.PI - angles[angles.length - 1];
  for (let i = 1; i < angles.length; i++) gap = Math.max(gap, angles[i] - angles[i - 1]);
  return Math.max(0, 360 - (gap * 180) / Math.PI);
}

interface Ctx { m: IndexedMesh; nrm: Float32Array; area: Float32Array; nb: Int32Array; tol: number }

const vtx = (m: IndexedMesh, v: number): V3 => [m.positions[v * 3], m.positions[v * 3 + 1], m.positions[v * 3 + 2]];
function uniqueVerts(m: IndexedMesh, tris: ArrayLike<number>) {
  const seen = new Set<number>();
  for (let i = 0; i < tris.length; i++) for (let k = 0; k < 3; k++) seen.add(m.indices[tris[i] * 3 + k]);
  return [...seen];
}

/** Versucht eine Fläche als Ebene, Zylinder, Kegel oder Kugel zu erkennen. */
export function classify(c: Ctx, tris: ArrayLike<number>, id = 0): Prim | null {
  const { m, nrm, area, tol } = c;
  if (!tris.length) return null;
  let A = 0;
  const nm: V3 = [0, 0, 0], cen: V3 = [0, 0, 0];
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i], a = area[t];
    A += a;
    nm[0] += nrm[t * 3] * a; nm[1] += nrm[t * 3 + 1] * a; nm[2] += nrm[t * 3 + 2] * a;
    for (let k = 0; k < 3; k++) { const v = m.indices[t * 3 + k] * 3; cen[0] += m.positions[v] * a / 3; cen[1] += m.positions[v + 1] * a / 3; cen[2] += m.positions[v + 2] * a / 3; }
  }
  if (A <= 0) return null;
  cen[0] /= A; cen[1] /= A; cen[2] /= A;
  const T = Uint32Array.from(tris as ArrayLike<number>);
  const verts = uniqueVerts(m, tris);
  const pts = verts.map((v) => vtx(m, v));

  // Ebene
  const n0 = norm(nm);
  if (Math.hypot(nm[0], nm[1], nm[2]) / A > 0.995) {
    let e = 0, mx = 0;
    for (const p of pts) { const d = Math.abs(dot(sub(p, cen), n0)); e += d * d; mx = Math.max(mx, d); }
    if (mx <= tol * 2) return { id, kind: 'plane', tris: T, area: A, rms: Math.sqrt(e / pts.length), normal: n0, center: cen };
  }
  if (pts.length < 8) return null;

  let round: Prim | null = null;
  // Achse: Richtung, in der die Normalen am wenigsten streuen (zentrierte Kovarianz)
  const C = new Array(9).fill(0);
  const mn: V3 = [nm[0] / A, nm[1] / A, nm[2] / A];
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i], a = area[t];
    const d: V3 = [nrm[t * 3] - mn[0], nrm[t * 3 + 1] - mn[1], nrm[t * 3 + 2] - mn[2]];
    for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) C[r * 3 + q] += a * d[r] * d[q];
  }
  const eg = eigen3(C);
  const tr = eg.values[0] + eg.values[1] + eg.values[2];
  if (tr > 1e-9 * A && eg.values[0] / tr < 0.02 && eg.values[2] / A > 1e-4) {
    const ax = norm(eg.vectors[0]);
    // Streuung von n·a prüfen
    let s = 0, s2 = 0;
    for (let i = 0; i < tris.length; i++) { const t = tris[i], d = nrm[t * 3] * ax[0] + nrm[t * 3 + 1] * ax[1] + nrm[t * 3 + 2] * ax[2]; s += d * area[t]; s2 += d * d * area[t]; }
    s /= A;
    const sd = Math.sqrt(Math.max(0, s2 / A - s * s));
    if (sd < 0.03) {
      const u = norm(Math.abs(ax[0]) < 0.9 ? cross(ax, [1, 0, 0]) : cross(ax, [0, 1, 0])), w = cross(ax, u);
      const xs = pts.map((p) => dot(p, u)), ys = pts.map((p) => dot(p, w)), hs = pts.map((p) => dot(p, ax));
      const cone = Math.abs(s) > 0.05 && Math.abs(s) < 0.998;
      let best: { cx: number; cy: number; r0: number; rms: number; k: number } | null = null;
      if (!cone) { const f = fitCircle(xs, ys); if (f) best = { ...f, k: 0 }; }
      else {
        const th = Math.asin(Math.min(1, Math.abs(s))), k0 = Math.tan(th);
        for (const k of [k0, -k0]) { const f = fitCircle(xs, ys, k, hs); if (f && (!best || f.rms < best.rms)) best = { ...f, k }; }
      }
      if (best) {
        let hmin = Infinity, hmax = -Infinity;
        for (const h of hs) { hmin = Math.min(hmin, h); hmax = Math.max(hmax, h); }
        const r1 = best.r0 + best.k * hmin, r2 = best.r0 + best.k * hmax;
        const rRef = Math.max(r1, r2);
        if (rRef > 0 && Math.min(r1, r2) > -tol && best.rms <= Math.max(tol * 2, rRef * 0.003)) {
          const angs = pts.map((p, i) => Math.atan2(ys[i] - best!.cy, xs[i] - best!.cx));
          const arc = arcSpan(angs);
          // Richtung der Normalen: zur Achse hin = Bohrung
          let inward = 0;
          for (let i = 0; i < tris.length; i++) {
            const t = tris[i], v = m.indices[t * 3];
            const p = vtx(m, v), rx = dot(p, u) - best.cx, ry = dot(p, w) - best.cy;
            const nx = nrm[t * 3] * u[0] + nrm[t * 3 + 1] * u[1] + nrm[t * 3 + 2] * u[2];
            const ny = nrm[t * 3] * w[0] + nrm[t * 3 + 1] * w[1] + nrm[t * 3 + 2] * w[2];
            inward += (rx * nx + ry * ny) * area[t];
          }
          const hm = (hmin + hmax) / 2;
          const center: V3 = [u[0] * best.cx + w[0] * best.cy + ax[0] * hm, u[1] * best.cx + w[1] * best.cy + ax[1] * hm, u[2] * best.cx + w[2] * best.cy + ax[2] * hm];
          if (arc >= 20 || rRef < 50 * tol) {
            const base = { id, tris: T, area: A, rms: best.rms, axis: ax, center, length: hmax - hmin, hole: inward < 0, arc: Math.round(arc) };
            if (!cone) round = { ...base, kind: 'cylinder', radius: best.r0 };
            else round = { ...base, kind: 'cone', radius: Math.max(0, r1), radius2: Math.max(0, r2), angle: (Math.atan(Math.abs(best.k)) * 180) / Math.PI };
          }
        }
      }
    }
  }

  // Kugel: x²+y²+z² = 2ax + 2by + 2cz + d
  {
    const M = Array.from({ length: 4 }, () => new Array(4).fill(0)), b = new Array(4).fill(0);
    for (const p of pts) {
      const q = p.map((x, i) => x - cen[i]);
      const row = [q[0], q[1], q[2], 1], rhs = q[0] * q[0] + q[1] * q[1] + q[2] * q[2];
      for (let r = 0; r < 4; r++) { b[r] += row[r] * rhs; for (let k = 0; k < 4; k++) M[r][k] += row[r] * row[k]; }
    }
    const s = solve(M, b);
    if (s) {
      const sc: V3 = [s[0] / 2, s[1] / 2, s[2] / 2];
      const r2 = s[3] + dot(sc, sc);
      if (r2 > 0) {
        const r = Math.sqrt(r2);
        let e = 0;
        for (const p of pts) { const d = Math.hypot(p[0] - cen[0] - sc[0], p[1] - cen[1] - sc[1], p[2] - cen[2] - sc[2]) - r; e += d * d; }
        const rms = Math.sqrt(e / pts.length);
        const center: V3 = [cen[0] + sc[0], cen[1] + sc[1], cen[2] + sc[2]];
        // Normalen müssen radial stehen (zwei Kreise liegen sonst auch auf einer Kugel)
        let inward = 0, radial = 0;
        for (let i = 0; i < tris.length; i++) {
          const t = tris[i], i0 = m.indices[t * 3] * 3, i1 = m.indices[t * 3 + 1] * 3, i2 = m.indices[t * 3 + 2] * 3;
          const q: V3 = [(m.positions[i0] + m.positions[i1] + m.positions[i2]) / 3, (m.positions[i0 + 1] + m.positions[i1 + 1] + m.positions[i2 + 1]) / 3, (m.positions[i0 + 2] + m.positions[i1 + 2] + m.positions[i2 + 2]) / 3];
          const d = dot(norm(sub(q, center)), [nrm[t * 3], nrm[t * 3 + 1], nrm[t * 3 + 2]]);
          inward += d * area[t]; radial += Math.abs(d) * area[t];
        }
        if (radial / A > 0.998 && rms <= Math.max(tol * 2, r * 0.003) && (!round || rms < round.rms * 0.5)) {
          return { id, kind: 'sphere', tris: T, area: A, rms, center, radius: r, hole: inward < 0 };
        }
      }
    }
  }
  return round;
}

/** Wächst eine streng ebene Fläche (Punkte höchstens tol von der Startebene) innerhalb von allowed. */
export function growPlane(c: Ctx, seed: number, allowed: (t: number) => boolean, owner: Int32Array, mark: number, tol = c.tol): number[] {
  const { m, nrm, nb } = c;
  const n0: V3 = [nrm[seed * 3], nrm[seed * 3 + 1], nrm[seed * 3 + 2]];
  const p0 = vtx(m, m.indices[seed * 3]);
  const d0 = dot(n0, p0);
  const out = [seed];
  owner[seed] = mark;
  for (let i = 0; i < out.length; i++) {
    const t = out[i];
    for (let k = 0; k < 3; k++) {
      const u = nb[t * 3 + k];
      if (u < 0 || owner[u] !== -1 || !allowed(u)) continue;
      if (nrm[u * 3] * n0[0] + nrm[u * 3 + 1] * n0[1] + nrm[u * 3 + 2] * n0[2] < 0.9986) continue; // 3°
      let ok = true;
      for (let j = 0; j < 3 && ok; j++) { const v = m.indices[u * 3 + j] * 3; ok = Math.abs(n0[0] * m.positions[v] + n0[1] * m.positions[v + 1] + n0[2] * m.positions[v + 2] - d0) <= tol; }
      if (!ok) continue;
      owner[u] = mark;
      out.push(u);
    }
  }
  return out;
}

/** Abstand eines Punkts zur Idealform und deren Normale dort. */
function surface(p: Prim, q: V3): { d: number; n: V3 } {
  const c = p.center!;
  if (p.kind === 'plane') return { d: Math.abs(dot(sub(q, c), p.normal!)), n: p.normal! };
  if (p.kind === 'sphere') { const r = sub(q, c); return { d: Math.abs(Math.hypot(r[0], r[1], r[2]) - p.radius!), n: norm(r) }; }
  const a = p.axis!, r = sub(q, c), h = dot(r, a);
  const rad: V3 = [r[0] - a[0] * h, r[1] - a[1] * h, r[2] - a[2] * h];
  const rl = Math.hypot(rad[0], rad[1], rad[2]) || 1e-9;
  const ru: V3 = [rad[0] / rl, rad[1] / rl, rad[2] / rl];
  if (p.kind === 'cylinder') return { d: Math.abs(rl - p.radius!), n: ru };
  const len = p.length || 1e-9, k = (p.radius2! - p.radius!) / len, rm = (p.radius! + p.radius2!) / 2;
  const cs = 1 / Math.sqrt(1 + k * k);
  const n = norm([ru[0] - a[0] * k, ru[1] - a[1] * k, ru[2] - a[2] * k]);
  return { d: Math.abs(rl - (rm + k * h)) * cs, n };
}

/** Teilt eine nicht erkannte Fläche: kleiner Fleck um einen Keim → Form erkennen → so weit wachsen, wie die Form passt. */
function splitBySeeds(c: Ctx, tris: number[]): { tris: number[]; prim: Prim | null }[] {
  const { m, nb, nrm, area } = c;
  const inSet = new Map<number, number>(); // Dreieck → 0 frei, 1 vergeben, 2 Keim versucht
  for (const t of tris) inSet.set(t, 0);
  let total = 0; for (const t of tris) total += area[t];
  const out: { tris: number[]; prim: Prim | null }[] = [];
  const patchN = Math.min(40, Math.max(12, tris.length >> 3));
  const bfs = (seed: number, ok: (u: number) => boolean, limit = Infinity) => {
    const list = [seed], seen = new Set([seed]);
    for (let i = 0; i < list.length && list.length < limit; i++) {
      const t = list[i];
      for (let k = 0; k < 3; k++) { const u = nb[t * 3 + k]; if (u >= 0 && !seen.has(u) && ok(u)) { seen.add(u); list.push(u); if (list.length >= limit) break; } }
    }
    return list;
  };
  const fits = (p: Prim, t: number) => {
    const tolF = Math.max(c.tol * 2, (p.radius ?? 0) * 0.003);
    for (let k = 0; k < 3; k++) if (surface(p, vtx(m, m.indices[t * 3 + k])).d > tolF) return false;
    const a = m.indices[t * 3] * 3, b = m.indices[t * 3 + 1] * 3, d = m.indices[t * 3 + 2] * 3;
    const cen: V3 = [(m.positions[a] + m.positions[b] + m.positions[d]) / 3, (m.positions[a + 1] + m.positions[b + 1] + m.positions[d + 1]) / 3, (m.positions[a + 2] + m.positions[b + 2] + m.positions[d + 2]) / 3];
    const sn = surface(p, cen).n;
    return Math.abs(sn[0] * nrm[t * 3] + sn[1] * nrm[t * 3 + 1] + sn[2] * nrm[t * 3 + 2]) > 0.95;
  };
  const sorted = [...tris].sort((a, b) => area[b] - area[a]);
  // Große organische Flächen: nur eine Stichprobe an Keimen versuchen, sonst dauert es ewig
  const MAX_SEEDS = 1500;
  const step = Math.max(1, Math.floor(sorted.length / MAX_SEEDS));
  const order = step === 1 ? sorted : sorted.filter((_, i) => i % step === 0);
  for (let round = 0; round < (step === 1 ? 4 : 1); round++) {
  let found = false;
  for (const s of order) {
    if (inSet.get(s) !== 0) continue;
    const patch = bfs(s, (u) => { const st = inSet.get(u); return st === 0 || st === 2; }, patchN);
    const p0 = patch.length >= 6 ? classify(c, patch) : null;
    if (!p0 || p0.kind === 'plane') { inSet.set(s, 2); continue; }
    let prim: Prim = p0, region = patch;
    for (let pass = 0; pass < 3; pass++) {
      const grown = bfs(s, (u) => { const st = inSet.get(u); return (st === 0 || st === 2) && fits(prim, u); });
      if (grown.length <= region.length && pass > 0) break;
      const refit = classify(c, grown);
      region = grown;
      if (!refit || refit.kind !== p0.kind) break;
      prim = refit;
    }
    let a = 0; for (const t of region) a += area[t];
    if (region.length < 12 && a < total * 0.05) { inSet.set(s, 2); continue; }
    const final = classify(c, region);
    if (!final || final.kind !== p0.kind) { inSet.set(s, 2); continue; }
    for (const t of region) inSet.set(t, 1);
    out.push({ tris: region, prim: final });
    found = true;
  }
  if (!found) break;
  // nach einem Fund die gescheiterten Keime erneut versuchen (ihr Fleck ist jetzt sauberer)
  for (const [t, st] of inSet) if (st === 2) inSet.set(t, 0);
  }
  // Rest als Freiform (zusammenhängende Stücke)
  for (const t of tris) {
    if (inSet.get(t) === 1) continue;
    const list = bfs(t, (u) => { const st = inSet.get(u); return st === 0 || st === 2; });
    for (const u of list) inSet.set(u, 1);
    out.push({ tris: list, prim: null });
  }
  return out;
}

export function context(m: IndexedMesh, tol?: number): Ctx {
  const nt = m.indices.length / 3;
  const nb = triNeighbors(m.indices), nrm = triNormals(m);
  const area = new Float32Array(nt);
  const p = m.positions, ix = m.indices;
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[i + k]); hi[k] = Math.max(hi[k], p[i + k]); }
  for (let t = 0; t < nt; t++) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, cc = ix[t * 3 + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[cc] - p[a], vy = p[cc + 1] - p[a + 1], vz = p[cc + 2] - p[a + 2];
    area[t] = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  const diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1;
  return { m, nrm, area, nb, tol: tol ?? Math.max(0.005, diag * 1e-4) };
}

/**
 * Zerlegt die Oberfläche in Grundformen.
 * 1. Glatte Bereiche bis zu scharfen Kanten (Knick > edgeDeg).
 * 2. Jeden Bereich als Ebene/Zylinder/Kegel/Kugel prüfen.
 * 3. Passt nichts: breite ebene Teilflächen herauslösen, den Rest (z. B. Rundungen zwischen Flächen) erneut prüfen.
 * 4. Schmale Facetten, die auf einer erkannten Rundung liegen, dieser zuschlagen.
 */
export function segment(m: IndexedMesh, opts: SegmentOpts = {}): Segmentation {
  const c = context(m, opts.tol);
  const { nb, nrm, area } = c;
  const nt = m.indices.length / 3;
  const cosE = Math.cos(((opts.edgeDeg ?? 30) * Math.PI) / 180);
  const region = new Int32Array(nt).fill(-1);
  const regions: number[][] = [];
  for (let s = 0; s < nt; s++) {
    if (region[s] !== -1) continue;
    const r = regions.length, list = [s];
    region[s] = r;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      for (let k = 0; k < 3; k++) {
        const u = nb[t * 3 + k];
        if (u < 0 || region[u] !== -1) continue;
        if (nrm[t * 3] * nrm[u * 3] + nrm[t * 3 + 1] * nrm[u * 3 + 1] + nrm[t * 3 + 2] * nrm[u * 3 + 2] < cosE) continue;
        region[u] = r; list.push(u);
      }
    }
    regions.push(list);
  }

  const prims: Prim[] = [];
  const triPrim = new Int32Array(nt).fill(-1);
  const add = (p: Prim) => { p.id = prims.length; prims.push(p); for (const t of p.tris) triPrim[t] = p.id; return p; };
  /** Ebenen, die aus einem glatten Bereich herausgelöst wurden (Kandidaten zum Zuschlagen) */
  const subPlanes = new Set<number>();

  for (let r = 0; r < regions.length; r++) {
    const tris = regions[r];
    const p = classify(c, tris);
    if (p) { add(p); continue; }
    // breite ebene Teilflächen herauslösen
    let regArea = 0;
    for (const t of tris) regArea += area[t];
    const order = [...tris].sort((a, b) => area[b] - area[a]);
    const tmp = triPrim; // -1 = frei
    const inRegion = (t: number) => region[t] === r;
    const tried = new Set<number>();
    for (const s of order) {
      if (tmp[s] !== -1 || tried.has(s)) continue;
      const mark = -2 - s;
      const pl = growPlane(c, s, inRegion, tmp, mark);
      let pa = 0;
      for (const t of pl) pa += area[t];
      // Breite = Fläche / Länge entlang der Hauptrichtung → schmale Facetten (Zylinder) aussortieren
      const enough = pa >= Math.max(regArea * 0.02, 4);
      const pts = enough ? uniqueVerts(m, pl).map((v) => vtx(m, v)) : [];
      let len = 0;
      if (pts.length > 1) {
        const cm: V3 = [0, 0, 0]; for (const q of pts) { cm[0] += q[0] / pts.length; cm[1] += q[1] / pts.length; cm[2] += q[2] / pts.length; }
        const C = new Array(9).fill(0);
        for (const q of pts) { const d = sub(q, cm); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] += d[i] * d[j]; }
        const dir = eigen3(C).vectors[2];
        let lo = Infinity, hi = -Infinity; for (const q of pts) { const h = dot(q, dir); lo = Math.min(lo, h); hi = Math.max(hi, h); }
        len = hi - lo;
      }
      const width = len > 0 ? pa / len : 0;
      const big = enough && width >= Math.max(1, c.tol * 100);
      for (const t of pl) tmp[t] = -1;
      if (!big) { for (const t of pl) tried.add(t); continue; }
      const pp = classify(c, pl);
      if (pp && pp.kind === 'plane') { add(pp); subPlanes.add(pp.id); }
    }
    // Rest: zusammenhängende Stücke erneut prüfen
    for (const s of tris) {
      if (triPrim[s] !== -1) continue;
      const list = [s];
      triPrim[s] = -3;
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        for (let k = 0; k < 3; k++) { const u = nb[t * 3 + k]; if (u >= 0 && region[u] === r && triPrim[u] === -1) { triPrim[u] = -3; list.push(u); } }
      }
      for (const t of list) triPrim[t] = -1;
      const q = classify(c, list);
      if (q) { add(q); continue; }
      // Mehrere Rundungen hängen tangential zusammen (z. B. Bolzen mit Kugelkuppe): von Keimen aus wachsen
      for (const piece of splitBySeeds(c, list)) {
        if (piece.prim) { add(piece.prim); continue; }
        let a = 0; for (const t of piece.tris) a += area[t];
        add({ id: 0, kind: 'free', tris: Uint32Array.from(piece.tris), area: a, rms: 0 });
      }
    }
  }

  // Schmale Ebenen-Facetten, die auf einer benachbarten Rundung liegen, zuschlagen
  for (const p of prims) {
    if (p.kind !== 'cylinder' && p.kind !== 'cone' && p.kind !== 'sphere') continue;
    let grew = true;
    while (grew) {
      grew = false;
      const nbPrims = new Set<number>();
      for (const t of p.tris) for (let k = 0; k < 3; k++) { const u = nb[t * 3 + k]; if (u >= 0 && triPrim[u] !== p.id) nbPrims.add(triPrim[u]); }
      for (const qi of nbPrims) {
        const q = prims[qi];
        if (!q || q.tris.length === 0 || !(subPlanes.has(qi) || q.kind === 'free')) continue;
        if (q.tris.length > Math.max(2000, p.tris.length * 2)) continue; // große Freiformen nicht anfassen (teuer, passt eh nicht)
        const merged = classify(c, [...p.tris, ...q.tris]);
        if (!merged || merged.kind !== p.kind) continue;
        Object.assign(p, { ...merged, id: p.id });
        for (const t of q.tris) triPrim[t] = p.id;
        q.tris = new Uint32Array(0); q.area = 0;
        grew = true;
      }
    }
  }

  // Winzige Splitter (typisch bei Figuren/Scans) sind keine sinnvollen Grundformen
  for (const p of prims) if (p.kind !== 'free' && p.tris.length < 6 && p.area < 1) { p.kind = 'free'; p.rms = 0; }
  // leere entfernen, neu nummerieren
  const keep = prims.filter((p) => p.tris.length > 0);
  keep.forEach((p, i) => { p.id = i; for (const t of p.tris) triPrim[t] = i; });
  let total = 0, known = 0;
  for (const p of keep) { total += p.area; if (p.kind !== 'free') known += p.area; }
  return { prims: keep, triPrim, coverage: total > 0 ? known / total : 0, area: total, tol: c.tol };
}

/** Bekannte Bohrungs-/Bolzenmaße als Hinweis (Durchmesser in mm). */
const HOLE_HINTS: [number, number, string][] = [
  [2.4, 2.6, 'Kernloch M3'], [2.9, 3.1, 'Stift Ø3'], [3.2, 3.5, 'Durchgang M3'], [3.9, 4.25, 'Gewindeeinsatz M3 / Durchgang M3,5'],
  [4.3, 4.6, 'Durchgang M4'], [4.9, 5.1, 'Kernloch M6 / Ø5'], [5.3, 5.6, 'Durchgang M5 / Gewindeeinsatz M4'], [5.9, 6.15, 'Magnet Ø6 / Ø6'],
  [6.3, 6.7, 'Durchgang M6'], [7.9, 8.15, 'Magnet Ø8 / Welle 8'], [8.3, 8.7, 'Durchgang M8'], [9.9, 10.15, 'Magnet Ø10 / Ø10'],
  [21.9, 22.2, 'Kugellager 608 (außen 22)'],
];
export function holeHint(d: number) {
  for (const [lo, hi, t] of HOLE_HINTS) if (d >= lo && d <= hi) return t;
  return '';
}

const AXES: [V3, string][] = [[[1, 0, 0], '+X'], [[-1, 0, 0], '−X'], [[0, 1, 0], '+Y'], [[0, -1, 0], '−Y'], [[0, 0, 1], 'oben'], [[0, 0, -1], 'unten']];
/** Richtung als Wort („oben“, „+X“, …) oder schräg mit Winkeln. */
export function dirName(n: V3, axis = false) {
  for (const [a, name] of AXES) {
    const d = dot(n, a);
    if (d > 0.9995) return axis ? (name === 'oben' || name === 'unten' ? 'Z' : name.slice(1)) : name;
    if (axis && d < -0.9995) return name === 'oben' || name === 'unten' ? 'Z' : name.slice(1);
  }
  return `schräg (${n.map((x) => x.toFixed(2)).join(' / ')})`;
}
