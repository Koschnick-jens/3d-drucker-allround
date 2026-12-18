// Automatische Vorschläge für die Topologie-Optimierung: findet Bohrungen, Zapfen und ebene Auflageflächen
// und schlägt daraus Lager (fest), Kraft (Angriffspunkt + Richtung) und „bleibt erhalten“ vor.
// Reine Geometrie, ohne DOM: läuft im Browser und in den Tests (scripts/test-topo-auto.ts).
import type { IndexedMesh } from '../mesh/types';
import { triNeighbors, triNormals } from '../edit/ops';

export type V3 = [number, number, number];
export type Dir = 'normal' | '-z' | '+z' | '-x' | '+x' | '-y' | '+y';

export interface Feature {
  id: number;
  kind: 'hole' | 'shaft' | 'plane';
  tris: number[];
  area: number;
  center: V3;
  /** Bohrung/Zapfen: Achse; Ebene: Normale (nach außen) */
  axis: V3;
  radius: number;
  /** Länge entlang der Achse (Bohrung) bzw. kleinste Ausdehnung in der Ebene */
  length: number;
}

export interface Anchor {
  kind: 'holes' | 'shaft' | 'plane';
  features: Feature[];
  center: V3;
  /** Gemeinsame Achse der Bohrungen bzw. Normale der Fläche */
  axis: V3;
  area: number;
}

/** Ring um eine Bohrungsmündung: Mitte xyz, Achse xyz, Innen- und Außenradius */
export type Ring = [number, number, number, number, number, number, number, number];

export interface Proposal {
  label: string;
  fixedRings: Ring[];
  loadRings: Ring[];
  why: string;
  fixed: number[];
  load: number[];
  keep: number[];
  dir: Dir;
  score: number;
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Eigenwerte/-vektoren einer symmetrischen 3×3-Matrix (Jacobi), aufsteigend sortiert. */
export function eigSym(m: number[]): { values: number[]; vectors: V3[] } {
  const a = [[m[0], m[1], m[2]], [m[3], m[4], m[5]], [m[6], m[7], m[8]]];
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) off += a[p][q] ** 2;
    if (off < 1e-20) break;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) {
      if (Math.abs(a[p][q]) < 1e-30) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
      for (let k = 0; k < 3; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < 3; k++) { const vkp = v[k][p], vkq = v[k][q]; v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq; }
    }
  }
  const idx = [0, 1, 2].sort((i, j) => a[i][i] - a[j][j]);
  return { values: idx.map((i) => a[i][i]), vectors: idx.map((i) => [v[0][i], v[1][i], v[2][i]] as V3) };
}

interface Geo { nt: number; nb: Int32Array; nrm: Float32Array; area: Float64Array; cen: Float64Array; total: number; lo: V3; hi: V3; diag: number }

function geometry(m: IndexedMesh): Geo {
  const nt = m.indices.length / 3, p = m.positions, ix = m.indices;
  const nb = triNeighbors(m.indices), nrm = triNormals(m);
  const area = new Float64Array(nt), cen = new Float64Array(nt * 3);
  let total = 0;
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[i + k]); hi[k] = Math.max(hi[k], p[i + k]); }
  for (let t = 0; t < nt; t++) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
    const u: V3 = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], w: V3 = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    area[t] = len(cross(u, w)) / 2; total += area[t];
    for (let k = 0; k < 3; k++) cen[t * 3 + k] = (p[a + k] + p[b + k] + p[c + k]) / 3;
  }
  return { nt, nb, nrm, area, cen, total, lo, hi, diag: len(sub(hi, lo)) };
}

const nOf = (g: Geo, t: number): V3 => [g.nrm[t * 3], g.nrm[t * 3 + 1], g.nrm[t * 3 + 2]];
const cOf = (g: Geo, t: number): V3 => [g.cen[t * 3], g.cen[t * 3 + 1], g.cen[t * 3 + 2]];

/** Zusammenhängende Bereiche: Nachbar kommt dazu, wenn ok(von, nach, start) gilt. */
function regions(g: Geo, allowed: (t: number) => boolean, ok: (t: number, u: number, seed: number) => boolean): number[][] {
  const seen = new Uint8Array(g.nt), out: number[][] = [];
  for (let s = 0; s < g.nt; s++) {
    if (seen[s] || !allowed(s)) continue;
    const reg: number[] = [], stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const t = stack.pop()!;
      reg.push(t);
      for (let k = 0; k < 3; k++) {
        const u = g.nb[t * 3 + k];
        if (u < 0 || seen[u] || !allowed(u) || !ok(t, u, s)) continue;
        seen[u] = 1; stack.push(u);
      }
    }
    out.push(reg);
  }
  return out;
}

/** Kreis durch Punkte in der Ebene (u,v) nach Kasa; gewichtet. */
function fitCircle(pts: [number, number][], wts: number[]): { cx: number; cy: number; r: number; rms: number } {
  let sw = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0;
  pts.forEach(([x, y], i) => {
    const w = wts[i], z = x * x + y * y;
    sw += w; sx += w * x; sy += w * y; sxx += w * x * x; syy += w * y * y; sxy += w * x * y; sxz += w * x * z; syz += w * y * z; sz += w * z;
  });
  // Normalgleichungen für x²+y² + D x + E y + F = 0
  const A = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, sw]], B = [-sxz, -syz, -sz];
  const det = (M: number[][]) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  const d = det(A);
  if (Math.abs(d) < 1e-12) return { cx: 0, cy: 0, r: 0, rms: Infinity };
  const col = (k: number) => A.map((row, i) => row.map((v, j) => (j === k ? B[i] : v)));
  const D = det(col(0)) / d, E = det(col(1)) / d, F = det(col(2)) / d;
  const cx = -D / 2, cy = -E / 2, r = Math.sqrt(Math.max(0, cx * cx + cy * cy - F));
  let e = 0;
  pts.forEach(([x, y], i) => { e += wts[i] * (Math.hypot(x - cx, y - cy) - r) ** 2; });
  return { cx, cy, r, rms: Math.sqrt(e / (sw || 1)) };
}

/** Örtliche Zylinderachse je Dreieck: Kreuzprodukt der Normalen zu gewölbten Nachbarn (0, wenn eben). */
function localAxes(g: Geo): Float64Array {
  const out = new Float64Array(g.nt * 3);
  const cos3 = Math.cos((3 * Math.PI) / 180), cos65 = Math.cos((65 * Math.PI) / 180);
  for (let t = 0; t < g.nt; t++) {
    const n = nOf(g, t);
    let a: V3 = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const u = g.nb[t * 3 + k];
      if (u < 0) continue;
      const m = nOf(g, u), d = dot(n, m);
      if (d > cos3 || d < cos65) continue;
      let c = norm(cross(n, m));
      if (dot(c, a) < 0) c = [-c[0], -c[1], -c[2]];
      a = [a[0] + c[0], a[1] + c[1], a[2] + c[2]];
    }
    const l = len(a);
    if (l > 1e-9) for (let k = 0; k < 3; k++) out[t * 3 + k] = a[k] / l;
  }
  return out;
}

/** Bohrungen, Zapfen und ebene Flächen des Bauteils. */
export function findFeatures(m: IndexedMesh, dbg?: (s: string) => void): Feature[] {
  const g = geometry(m);
  const feats: Feature[] = [];
  const cosFlat = Math.cos((2 * Math.PI) / 180);
  // 1. Ebene Bereiche (Normale weicht höchstens 2° vom Start ab)
  const planes = regions(g, () => true, (_t, u, s) => dot(nOf(g, u), nOf(g, s)) >= cosFlat);
  const inPlane = new Uint8Array(g.nt);
  const minPlane = Math.max(0.012 * g.total, 1e-9);
  for (const reg of planes) {
    let a = 0; const c: V3 = [0, 0, 0];
    for (const t of reg) { a += g.area[t]; for (let k = 0; k < 3; k++) c[k] += g.area[t] * g.cen[t * 3 + k]; }
    if (a < minPlane) continue;
    // Kleinste Ausdehnung in der Ebene: schmale Streifen (Facetten einer groben Bohrung) sind keine Auflage
    const n = nOf(g, reg[0]);
    const e1 = norm(Math.abs(n[0]) < 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0])), e2 = cross(n, e1);
    let a1 = Infinity, b1 = -Infinity, a2 = Infinity, b2 = -Infinity;
    for (const t of reg) for (let k = 0; k < 3; k++) {
      const v = m.indices[t * 3 + k] * 3, p: V3 = [m.positions[v], m.positions[v + 1], m.positions[v + 2]], x = dot(p, e1), y = dot(p, e2);
      a1 = Math.min(a1, x); b1 = Math.max(b1, x); a2 = Math.min(a2, y); b2 = Math.max(b2, y);
    }
    const width = Math.min(b1 - a1, b2 - a2);
    if (width < 0.06 * g.diag && reg.length < 8) continue;
    for (const t of reg) inPlane[t] = 1;
    feats.push({ id: feats.length, kind: 'plane', tris: reg, area: a, center: [c[0] / a, c[1] / a, c[2] / a], axis: n, radius: 0, length: width });
  }
  // 2. Gewölbte Bereiche (Knick zum Nachbarn < 65°) → Zylinder?
  const cosSmooth = Math.cos((65 * Math.PI) / 180);
  const ax = localAxes(g);
  const axisOk = (t: number, u: number) => {
    const a: V3 = [ax[t * 3], ax[t * 3 + 1], ax[t * 3 + 2]], b: V3 = [ax[u * 3], ax[u * 3 + 1], ax[u * 3 + 2]];
    if (!a[0] && !a[1] && !a[2]) return true;
    if (!b[0] && !b[1] && !b[2]) return true;
    return Math.abs(dot(a, b)) > 0.85;
  };
  const curved = regions(g, (t) => !inPlane[t], (t, u) => dot(nOf(g, t), nOf(g, u)) >= cosSmooth && axisOk(t, u));
  const arcs: { reg: number[]; axis: V3; e1: V3; e2: V3; cf: ReturnType<typeof fitCircle>; area: number }[] = [];
  for (const reg of curved) {
    let a = 0;
    const M = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const t of reg) {
      const n = nOf(g, t), w = g.area[t];
      a += w;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M[i * 3 + j] += w * n[i] * n[j];
    }
    if (a < 1e-6 || reg.length < 6) continue;
    const { values, vectors } = eigSym(M);
    const c0 = cOf(g, reg[0]);
    dbg?.(`Bereich ${reg.length} Dr. bei ${c0.map((x) => x.toFixed(1))} λ=${values.map((x) => (x / a).toFixed(3))}`);
    if (values[0] / a > 0.03 || values[1] / a < 0.08) continue; // Normalen liegen nicht in einer Ebene → kein Zylinder
    const axis = norm(vectors[0]);
    const e1 = norm(Math.abs(axis[0]) < 0.9 ? cross(axis, [1, 0, 0]) : cross(axis, [0, 1, 0])), e2 = cross(axis, e1);
    const pts: [number, number][] = [], wts: number[] = [];
    for (const t of reg) { const p = cOf(g, t); pts.push([dot(p, e1), dot(p, e2)]); wts.push(g.area[t]); }
    const cf = fitCircle(pts, wts);
    arcs.push({ reg, axis, e1, e2, cf, area: a });
  }
  // Teilstücke derselben Bohrung (z. B. von einer Querbohrung zerschnitten) zusammenführen
  for (let i = 0; i < arcs.length; i++) for (let j = i + 1; j < arcs.length; j++) {
    const A = arcs[i], B = arcs[j];
    if (!A.reg.length || !B.reg.length || Math.abs(dot(A.axis, B.axis)) < 0.98) continue;
    if (Math.abs(A.cf.r - B.cf.r) > 0.05 * A.cf.r + 0.05) continue;
    const ca: V3 = [0, 1, 2].map((k) => A.cf.cx * A.e1[k] + A.cf.cy * A.e2[k]) as V3, cb: V3 = [0, 1, 2].map((k) => B.cf.cx * B.e1[k] + B.cf.cy * B.e2[k]) as V3;
    const d = sub(cb, ca), off = len(sub(d, A.axis.map((x) => x * dot(d, A.axis)) as V3));
    if (off > 0.15 * A.cf.r + 0.05) continue;
    // nur zusammenführen, wenn sie sich entlang der Achse überlappen
    const span = (R: number[]) => { let lo = Infinity, hi = -Infinity; for (const t of R) { const v = dot(cOf(g, t), A.axis); lo = Math.min(lo, v); hi = Math.max(hi, v); } return [lo, hi]; };
    const [a0, a1] = span(A.reg), [b0, b1] = span(B.reg);
    if (Math.min(a1, b1) - Math.max(a0, b0) < -0.5 * A.cf.r) continue;
    A.reg = A.reg.concat(B.reg); A.area += B.area; B.reg = [];
  }
  for (const arc of arcs) {
    const { reg, axis, e1, e2 } = arc;
    if (!reg.length) continue;
    const a = arc.area;
    const pts: [number, number][] = [], wts: number[] = [];
    for (const t of reg) { const p = cOf(g, t); pts.push([dot(p, e1), dot(p, e2)]); wts.push(g.area[t]); }
    const cf = fitCircle(pts, wts);
    dbg?.(`   Kreis r=${cf.r.toFixed(2)} rms=${cf.rms.toFixed(3)}`);
    if (!(cf.r > 0) || cf.rms > 0.08 * cf.r + 0.05 || cf.r > 0.45 * g.diag) continue;
    // Umfang: wie viele 30°-Sektoren sind belegt? Rundungen an Kanten (Viertelkreis) sind keine Bohrungen.
    const bins = new Set<number>();
    let inward = 0;
    reg.forEach((t, i) => {
      const [x, y] = pts[i], ang = Math.atan2(y - cf.cy, x - cf.cx);
      bins.add(Math.floor(((ang + Math.PI) / (2 * Math.PI)) * 12) % 12);
      const n = nOf(g, t), rx = x - cf.cx, ry = y - cf.cy;
      inward += g.area[t] * Math.sign(dot(n, e1) * rx + dot(n, e2) * ry);
    });
    dbg?.(`   Sektoren ${bins.size}`);
    if (bins.size < 8) continue;
    // Länge entlang der Achse aus den Eckpunkten der Dreiecke
    let lmin = Infinity, lmax = -Infinity;
    const p = m.positions, ix = m.indices;
    for (const t of reg) for (let k = 0; k < 3; k++) { const v = ix[t * 3 + k] * 3, d = p[v] * axis[0] + p[v + 1] * axis[1] + p[v + 2] * axis[2]; lmin = Math.min(lmin, d); lmax = Math.max(lmax, d); }
    const mid = (lmin + lmax) / 2;
    const center: V3 = [0, 0, 0];
    for (let k = 0; k < 3; k++) center[k] = cf.cx * e1[k] + cf.cy * e2[k] + mid * axis[k];
    feats.push({ id: feats.length, kind: inward < 0 ? 'hole' : 'shaft', tris: reg, area: a, center, axis, radius: cf.r, length: lmax - lmin });
  }
  return feats;
}

/** Bohrungen zu Befestigungen zusammenfassen: gleiche Achsrichtung, nah beieinander, gleiche Mündungsebene. */
export function anchors(m: IndexedMesh, feats: Feature[]): Anchor[] {
  const g = geometry(m);
  const holes = feats.filter((f) => f.kind === 'hole');
  // Bohrungen, die durch dieselbe ebene Fläche münden, bilden eine Befestigung (Lochbild)
  const planeOf = new Int32Array(g.nt).fill(-1);
  for (const f of feats) if (f.kind === 'plane') for (const t of f.tris) planeOf[t] = f.id;
  const parent = holes.map((_h, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const mouths = holes.map((h) => {
    const s = new Set<number>();
    for (const t of h.tris) for (let k = 0; k < 3; k++) {
      const u = g.nb[t * 3 + k];
      if (u >= 0 && planeOf[u] >= 0 && Math.abs(dot(feats[planeOf[u]].axis, h.axis)) > 0.97) s.add(planeOf[u]);
    }
    return s;
  });
  const holeOf = new Int32Array(g.nt).fill(-1);
  holes.forEach((h, i) => { for (const t of h.tris) holeOf[t] = i; });
  for (let i = 0; i < holes.length; i++) for (let j = i + 1; j < holes.length; j++) {
    if (Math.abs(dot(holes[i].axis, holes[j].axis)) < 0.97) continue;
    if ([...mouths[i]].some((x) => mouths[j].has(x))) parent[find(i)] = find(j);
  }
  // Sich kreuzende Bohrungen (Welle + Madenschraube, Querstift) gehören zusammen
  holes.forEach((h, i) => { for (const t of h.tris) for (let k = 0; k < 3; k++) { const u = g.nb[t * 3 + k], j = u >= 0 ? holeOf[u] : -1; if (j >= 0 && j !== i) parent[find(i)] = find(j); } });
  // Gleichachsige Bohrungen in einer Flucht (Gabel mit zwei Laschen) gehören zusammen
  for (let i = 0; i < holes.length; i++) for (let j = i + 1; j < holes.length; j++) {
    const a = holes[i], b = holes[j];
    if (Math.abs(dot(a.axis, b.axis)) < 0.99 || Math.abs(a.radius - b.radius) > 0.05 * a.radius + 0.05) continue;
    const d = sub(b.center, a.center), off = len(sub(d, a.axis.map((x) => x * dot(d, a.axis)) as V3));
    if (off < 0.1 * a.radius + 0.05 && Math.abs(dot(d, a.axis)) < 0.5 * g.diag) parent[find(i)] = find(j);
  }
  let groups = new Map<number, Feature[]>();
  holes.forEach((h, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r)!.push(h); });
  // Nur ein einziges Lochbild und kein Zapfen (z. B. Lasche): an der größten Lücke in zwei Hälften teilen
  if (groups.size === 1 && holes.length >= 2 && !feats.some((f) => f.kind === 'shaft')) {
    const hs = [...groups.values()][0];
    const M = [0, 0, 0, 0, 0, 0, 0, 0, 0], c: V3 = [0, 0, 0];
    for (const h of hs) for (let k = 0; k < 3; k++) c[k] += h.center[k] / hs.length;
    for (const h of hs) { const d = sub(h.center, c); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M[i * 3 + j] += d[i] * d[j]; }
    const dir = eigSym(M).vectors[2];
    const sorted = [...hs].sort((a, b) => dot(a.center, dir) - dot(b.center, dir));
    let cut = 1, gap = -1;
    for (let i = 1; i < sorted.length; i++) { const d = dot(sorted[i].center, dir) - dot(sorted[i - 1].center, dir); if (d > gap) { gap = d; cut = i; } }
    groups = new Map([[0, sorted.slice(0, cut)], [1, sorted.slice(cut)]]);
  }
  const out: Anchor[] = [];
  for (const fs of groups.values()) {
    if (!fs.length) continue;
    const area = fs.reduce((s, f) => s + f.area, 0);
    const c: V3 = [0, 0, 0];
    for (const f of fs) for (let k = 0; k < 3; k++) c[k] += f.center[k] / fs.length;
    out.push({ kind: 'holes', features: fs, center: c, axis: fs[0].axis, area });
  }
  for (const f of feats) if (f.kind === 'shaft' && f.radius < 0.25 * g.diag) out.push({ kind: 'shaft', features: [f], center: f.center, axis: f.axis, area: f.area });
  // Ebene Flächen ganz außen (Endflächen, Auflagen) – nur die größten je Richtung
  // nur die größten Außenflächen (sonst bei vielen kleinen Facetten zu viele Vorschläge)
  const planes = feats.filter((f) => f.kind === 'plane').sort((a, b) => b.area - a.area).slice(0, 12);
  let nPlanes = 0;
  for (const f of planes) {
    if (nPlanes >= 6) break;
    // außen liegend: kein Teil des Modells liegt weiter in Normalenrichtung
    const reach = dot(f.center, f.axis);
    let beyond = 0;
    for (let i = 0; i < m.positions.length; i += 3) if (m.positions[i] * f.axis[0] + m.positions[i + 1] * f.axis[1] + m.positions[i + 2] * f.axis[2] > reach + 0.02 * g.diag) beyond++;
    if (beyond > 0) continue;
    out.push({ kind: 'plane', features: [f], center: f.center, axis: f.axis, area: f.area });
    nPlanes++;
  }
  return out;
}

const DIRVEC: [Dir, V3][] = [['-z', [0, 0, -1]], ['+z', [0, 0, 1]], ['-x', [-1, 0, 0]], ['+x', [1, 0, 0]], ['-y', [0, -1, 0]], ['+y', [0, 1, 0]]];

/**
 * Lastrichtungen, die wichtigste zuerst:
 * - Bohrungen mit gleicher Achse (Lasche, Kupplung): quer zur Achse, möglichst entlang der Verbindung (Zug/Druck bzw. Querkraft)
 * - Bohrungen mit verschiedener Achse (Winkel, Strebe): entlang der Kraft-Bohrungsachse, von der Lagerseite weg (Schraube zieht)
 * - sonst (Flächen, Zapfen): quer zur Verbindung (Biegung), bei Gleichstand nach unten
 */
export function loadDirs(lager: Anchor, kraft: Anchor): Dir[] {
  const l = norm(sub(kraft.center, lager.center));
  const rank = (f: (v: V3, d: Dir) => number) => DIRVEC.map(([d, v]) => ({ d, s: f(v, d) + (d === '-z' ? -0.02 : 0) + (d.startsWith('+') ? 0.005 : 0) })).sort((a, b) => a.s - b.s).map((x) => x.d);
  const bending = rank((v) => Math.abs(dot(v, l)));
  let first: Dir[];
  if (kraft.kind === 'holes' && lager.kind === 'holes' && Math.abs(dot(kraft.axis, lager.axis)) > 0.97) {
    first = rank((v) => 2 * Math.abs(dot(v, kraft.axis)) - dot(v, l));
  } else if (kraft.kind === 'holes') {
    first = rank((v) => 2 * (1 - Math.abs(dot(v, kraft.axis))) - Math.sign(dot(v, kraft.axis) * dot(kraft.axis, l) || 1) * 0.5);
  } else first = bending;
  const out: Dir[] = [first[0]];
  for (const d of bending) if (!out.includes(d) && out.length < 2) out.push(d);
  return out;
}

export function loadDir(lager: Anchor, kraft: Anchor): Dir { return loadDirs(lager, kraft)[0]; }

const fmtN = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });

/** Lage im Bauteil in Worten (links/rechts, vorne/hinten, unten/oben). */
function where(c: V3, lo: V3, hi: V3): string {
  const words: [string, string][] = [['links', 'rechts'], ['vorne', 'hinten'], ['unten', 'oben']];
  const rel = [0, 1, 2].map((k) => (hi[k] - lo[k] > 1e-6 ? (c[k] - lo[k]) / (hi[k] - lo[k]) - 0.5 : 0));
  const k = [0, 1, 2].sort((a, b) => Math.abs(rel[b]) - Math.abs(rel[a]))[0];
  if (Math.abs(rel[k]) < 0.15) return 'Mitte';
  return rel[k] < 0 ? words[k][0] : words[k][1];
}

export function describe(a: Anchor, lo: V3, hi: V3): string {
  const w = where(a.center, lo, hi);
  if (a.kind === 'plane') return `Fläche ${w}`;
  if (a.kind === 'shaft') return `Zapfen Ø${fmtN(2 * a.features[0].radius)} ${w}`;
  const ds = [...new Set(a.features.map((f) => fmtN(2 * f.radius)))].join('/');
  return `${a.features.length === 1 ? '1 Bohrung' : `${a.features.length} Bohrungen`} Ø${ds} ${w}`;
}

const DIRTXT: Record<Dir, string> = { normal: 'in die Fläche', '-z': 'nach unten (−Z)', '+z': 'nach oben (+Z)', '-x': '−X', '+x': '+X', '-y': '−Y', '+y': '+Y' };

/** Bewertung eines Paares Lager/Kraft: weit auseinander, Befestigung mit mehreren Bohrungen bevorzugt. */
function score(L: Anchor, K: Anchor, diag: number): number {
  const d = len(sub(K.center, L.center)) / diag;
  const typ = (a: Anchor, asLager: boolean) => {
    if (a.kind === 'holes') return asLager ? 0.6 + 0.25 * Math.min(a.features.length - 1, 3) : 0.6;
    if (a.kind === 'shaft') return 0.45;
    return asLager ? 0.25 : 0.15;
  };
  return d + typ(L, true) + typ(K, false);
}

/** Bis zu 5 Vorschläge, der beste zuerst. */
export function propose(m: IndexedMesh, feats = findFeatures(m)): Proposal[] {
  const g = geometry(m);
  let as = anchors(m, feats);
  // Gibt es Bohrungen, sind Flächen nur Ersatz – sonst die beiden Endflächen entlang der längsten Achse
  if (!as.some((a) => a.kind !== 'plane')) {
    const ax = [0, 1, 2].sort((a, b) => (g.hi[b] - g.lo[b]) - (g.hi[a] - g.lo[a]))[0];
    const ends = as.filter((a) => Math.abs(a.axis[ax]) > 0.9);
    if (ends.length >= 2) as = ends;
  }
  const holeTris = feats.filter((f) => f.kind === 'hole').flatMap((f) => f.tris);
  const holeSet = new Set(holeTris);
  const contact = (a: Anchor): number[] => a.features.flatMap((f) => f.tris);
  /** Anlagefläche wie eine Unterlegscheibe an beiden Bohrungsmündungen (Radius bis 2,2 × r). Der Server markiert dort
   *  die Elementflächen selbst – unabhängig davon, wie grob die STL-Dreiecke sind. Verteilt Lager und Kraft, sonst gibt es
   *  an der Bohrungswand Spannungsspitzen, an denen die Optimierung stehen bleibt. */
  const rings = (a: Anchor): Ring[] => a.kind !== 'holes' ? [] : a.features.flatMap((f) => [-1, 1].map((sgn) => [
    ...(f.center.map((c, k) => c + sgn * f.axis[k] * f.length / 2) as V3), ...f.axis, f.radius, 2.2 * f.radius] as Ring));
  const pairs: Proposal[] = [];
  for (const L of as) for (const K of as) {
    if (L === K) continue;
    if (len(sub(K.center, L.center)) < 0.15 * g.diag) continue;
    const fixed = contact(L), load = contact(K);
    const used = new Set([...fixed, ...load]);
    // Erhalten: übrige Bohrungen (Passungen). Ganze Auflageflächen nicht – eine geschützte Haut führt zu hohlen „Sandwich“-Ergebnissen;
    // die Lager- und Kraftflächen samt einer Schicht darunter schützt der Server ohnehin.
    const keep = holeTris.filter((t) => !used.has(t));
    // Lochbild mit mehreren Bohrungen: die Anlagefläche, die von der Last wegzeigt, bleibt als Grundplatte erhalten.
    // Sonst bleiben Bohrungen, die keine Last tragen, als lose Inseln stehen. Nur eine Seite – zwei geschützte
    // Häute ergeben ein hohles „Sandwich“.
    if (L.kind === 'holes' && L.features.length >= 2) {
      const l = sub(K.center, L.center);
      let best: Feature | null = null;
      for (const f of feats) {
        if (f.kind !== 'plane' || Math.abs(dot(f.axis, L.axis)) < 0.97 || dot(f.axis, l) >= 0) continue;
        const touches = L.features.some((h) => f.tris.some((t) => { for (let k = 0; k < 3; k++) { const u = g.nb[t * 3 + k]; if (u >= 0 && holeSet.has(u) && h.tris.includes(u)) return true; } return false; }));
        if (touches && (!best || f.area > best.area)) best = f;
      }
      if (best) for (const t of best.tris) if (!used.has(t)) keep.push(t);
    }
    const s = score(L, K, g.diag);
    loadDirs(L, K).forEach((dir, i) => pairs.push({
      label: `Lager: ${describe(L, g.lo, g.hi)} · Kraft: ${describe(K, g.lo, g.hi)}, ${DIRTXT[dir]}`,
      why: L.kind === 'holes' ? 'Befestigungsbohrungen als Lager, die entfernteste Anbindung trägt die Last. Lager und Kraft wirken auch auf einen Ring um die Bohrungen (wie eine Unterlegscheibe).' : 'Keine Bohrungen gefunden: Endflächen als Einspannung und Lastangriff.',
      fixed, load, keep: [...new Set(keep)], dir, score: s - 0.04 * i, fixedRings: rings(L).slice(0, 64), loadRings: rings(K).slice(0, 64),
    }));
  }
  pairs.sort((a, b) => b.score - a.score);
  // gleiche Kombination nicht zweimal (z. B. mehrere Flächen derselben Seite)
  const seen = new Set<string>(), out: Proposal[] = [];
  for (const p of pairs) { if (seen.has(p.label)) continue; seen.add(p.label); out.push(p); if (out.length >= 5) break; }
  return out;
}
