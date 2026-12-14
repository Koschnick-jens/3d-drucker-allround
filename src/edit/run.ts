import type { ManifoldToplevel, Manifold } from 'manifold-3d';
import type { IndexedMesh } from '../mesh/types';
import { shapeLocal, placeShape, modelOp } from './cad';
import { CONNS, frame } from '../connect/connectors';
import { keepTris, boundaryLoops } from './ops';
import { DIR_VEC, type Action, type Where } from './commands';

type V3 = [number, number, number];
export interface RunCtx { mesh: IndexedMesh; click: { pos: V3; n: V3 } | null; sel: Uint8Array }

/** Strahl von außen auf das Modell: trifft die Außenfläche in Richtung dir (z. B. oben = von oben herab). */
export function faceHit(m: IndexedMesh, dir: V3): V3 {
  const p = m.positions, ix = m.indices;
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[i + k]); mx[k] = Math.max(mx[k], p[i + k]); }
  const c = [0, 1, 2].map((k) => (mn[k] + mx[k]) / 2);
  const o = c.map((x, k) => x + dir[k] * (mx[k] - mn[k] + 10)) as V3;
  const d = dir.map((x) => -x);
  let best = Infinity;
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, cc = ix[t + 2] * 3;
    const e1 = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], e2 = [p[cc] - p[a], p[cc + 1] - p[a + 1], p[cc + 2] - p[a + 2]];
    const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
    if (Math.abs(det) < 1e-12) continue;
    const s = [o[0] - p[a], o[1] - p[a + 1], o[2] - p[a + 2]];
    const u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det;
    if (u < 0 || u > 1) continue;
    const qv = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = (d[0] * qv[0] + d[1] * qv[1] + d[2] * qv[2]) / det;
    if (v < 0 || u + v > 1) continue;
    const tt = (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) / det;
    if (tt > 0 && tt < best) best = tt;
  }
  if (!Number.isFinite(best)) {
    // Mitte hohl (z. B. Ring): auf die Begrenzung setzen
    return c.map((x, k) => (dir[k] > 0 ? mx[k] : dir[k] < 0 ? mn[k] : x)) as V3;
  }
  return [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best];
}

export function resolveWhere(w: Where, ctx: RunCtx): { pos: V3; n: V3 } {
  if (w.at === 'click') {
    if (!ctx.click) throw new Error('Erst auf das Modell klicken (für „hier“) – oder „oben“, „vorne“ … bzw. „bei x 10 y 20 z 5“ schreiben.');
    return ctx.click;
  }
  const n = DIR_VEC[w.dir];
  return { pos: w.at === 'xyz' ? w.pos : faceHit(ctx.mesh, n), n };
}

/** Ebene Auswahl als Prisma: d > 0 anheben (Körper zum Hinzufügen), d < 0 absenken (Körper zum Abziehen). */
export function selectionPrism(w: ManifoldToplevel, m: IndexedMesh, sel: Uint8Array, d: number): Manifold {
  let any = 0; for (let i = 0; i < sel.length; i++) any |= sel[i];
  if (!any) throw new Error('Keine Fläche ausgewählt – erst eine Fläche anklicken.');
  const p = m.positions, ix = m.indices;
  // flächengewichtete Normale und Schwerpunkt
  const n = [0, 0, 0], c = [0, 0, 0]; let A = 0;
  for (let t = 0; t < sel.length; t++) if (sel[t]) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, e = ix[t * 3 + 2] * 3;
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], v = [p[e] - p[a], p[e + 1] - p[a + 1], p[e + 2] - p[a + 2]];
    const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const ar = Math.hypot(x[0], x[1], x[2]) / 2;
    for (let k = 0; k < 3; k++) { n[k] += x[k] / 2; c[k] += ar * (p[a + k] + p[b + k] + p[e + k]) / 3; }
    A += ar;
  }
  const nl = Math.hypot(n[0], n[1], n[2]);
  if (nl < 1e-9 || A < 1e-9) throw new Error('Auswahl hat keine Fläche.');
  const N = n.map((x) => x / nl) as V3, C = c.map((x) => x / A) as V3;
  let dev = 0, ext = 0;
  for (let t = 0; t < sel.length; t++) if (sel[t]) for (let k = 0; k < 3; k++) {
    const i = ix[t * 3 + k] * 3, dx = p[i] - C[0], dy = p[i + 1] - C[1], dz = p[i + 2] - C[2];
    dev = Math.max(dev, Math.abs(dx * N[0] + dy * N[1] + dz * N[2])); ext = Math.max(ext, Math.hypot(dx, dy, dz));
  }
  if (dev > Math.max(0.05, ext * 0.01)) throw new Error('Die Auswahl ist nicht eben. Absenken/Anheben geht nur mit ebenen Flächen (Auswahl-Modus „ebene Fläche“).');
  let U = Math.abs(N[2]) > 0.9 ? [1, 0, 0] : [-N[1], N[0], 0];
  const dd = U[0] * N[0] + U[1] * N[1] + U[2] * N[2]; U = [U[0] - dd * N[0], U[1] - dd * N[1], U[2] - dd * N[2]];
  const ul = Math.hypot(U[0], U[1], U[2]); U = U.map((x) => x / ul);
  const V = [N[1] * U[2] - N[2] * U[1], N[2] * U[0] - N[0] * U[2], N[0] * U[1] - N[1] * U[0]];
  const sub = keepTris(m, sel);
  const loops = boundaryLoops(sub);
  const sp = sub.positions;
  const polys = loops.map((l) => l.map((i) => { const x = sp[i * 3] - C[0], y = sp[i * 3 + 1] - C[1], z = sp[i * 3 + 2] - C[2]; return [x * U[0] + y * U[1] + z * U[2], x * V[0] + y * V[1] + z * V[2]] as [number, number]; }));
  // manifold verwirft Polygone im Uhrzeigersinn – alle gegen den Uhrzeigersinn drehen, Löcher ergeben sich über EvenOdd
  for (const poly of polys) { let a2 = 0; for (let i = 0; i < poly.length; i++) { const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length]; a2 += x1 * y2 - x2 * y1; } if (a2 < 0) poly.reverse(); }
  const cs = (w.CrossSection as unknown as { evenOdd(p: [number, number][][]): ReturnType<typeof w.CrossSection.square> }).evenOdd(polys);
  if (cs.area() < 1e-6) throw new Error('Umriss der Auswahl nicht gefunden.');
  const h = Math.abs(d);
  const body = d < 0 ? cs.extrude(h + 1).translate([0, 0, -h]) : cs.extrude(h + 0.02).translate([0, 0, -0.02]);
  const T = [U[0], U[1], U[2], 0, V[0], V[1], V[2], 0, N[0], N[1], N[2], 0, C[0], C[1], C[2], 1] as Parameters<Manifold['transform']>[0];
  return body.transform(T);
}

/** Führt eine Aktion aus, die am geschlossenen Körper arbeitet. */
export async function runSolid(w: ManifoldToplevel, M: Manifold, a: Action, ctx: RunCtx): Promise<Manifold> {
  switch (a.kind) {
    case 'shape': {
      const at = resolveWhere(a.where, ctx);
      const body = placeShape(await shapeLocal(w, a.shape, a.p, a.text ?? '', a.op === 'sub' ? 1 : 0), at.pos, at.n, a.sink, 0);
      return a.op === 'add' ? M.add(body) : M.subtract(body);
    }
    case 'conn': {
      const def = CONNS.find((c) => c.id === a.id);
      if (!def) throw new Error('Unbekanntes Element');
      const at = resolveWhere(a.where, ctx);
      const p = { ...Object.fromEntries(def.params.map((x) => [x.key, x.def])), ...a.p };
      const body = def.local(w, p).transform(frame(at.pos, at.n));
      return def.op === 'add' ? M.add(body) : M.subtract(body);
    }
    case 'model': return modelOp(w, M, { op: a.op, v: a.v } as never);
    case 'mirror': return modelOp(w, M, { op: 'mirror', axis: a.axis });
    case 'bed': return modelOp(w, M, { op: 'bed' });
    case 'hollow': return modelOp(w, M, { op: 'hollow', wall: a.wall, drain: a.drain });
    case 'offsetSel': {
      const body = selectionPrism(w, ctx.mesh, ctx.sel, a.d);
      return a.d < 0 ? M.subtract(body) : M.add(body);
    }
  }
  throw new Error('Diese Aktion arbeitet nicht am Körper.');
}

export const isSolid = (a: Action) => ['shape', 'conn', 'model', 'mirror', 'bed', 'hollow', 'offsetSel'].includes(a.kind);
