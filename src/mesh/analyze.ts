import type { IndexedMesh, MeshReport, Issue } from './types';

const OVERHANG_COS = Math.cos((45 * Math.PI) / 180);

/** Kanten-Schlüssel für ungerichtete Kante a-b */
export const edgeKey = (a: number, b: number) => (a < b ? a * 4294967296 + b : b * 4294967296 + a);

export interface EdgeInfo {
  /** Dreiecke an der Kante */
  tris: number[];
  /** Richtung je Dreieck: +1 wenn a->b mit a<b, sonst -1 */
  dirs: number[];
}

export function buildEdges(indices: Uint32Array): Map<number, EdgeInfo> {
  const edges = new Map<number, EdgeInfo>();
  const nt = indices.length / 3;
  for (let t = 0; t < nt; t++) {
    for (let k = 0; k < 3; k++) {
      const a = indices[t * 3 + k], b = indices[t * 3 + ((k + 1) % 3)];
      if (a === b) continue;
      const key = edgeKey(a, b);
      let e = edges.get(key);
      if (!e) { e = { tris: [], dirs: [] }; edges.set(key, e); }
      e.tris.push(t);
      e.dirs.push(a < b ? 1 : -1);
    }
  }
  return edges;
}

/** Union-Find für Shells */
export function components(nt: number, edges: Map<number, EdgeInfo>): Int32Array {
  const parent = new Int32Array(nt);
  for (let i = 0; i < nt; i++) parent[i] = i;
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (const e of edges.values()) {
    for (let i = 1; i < e.tris.length; i++) {
      const ra = find(e.tris[0]), rb = find(e.tris[i]);
      if (ra !== rb) parent[ra] = rb;
    }
  }
  const comp = new Int32Array(nt);
  const ids = new Map<number, number>();
  for (let i = 0; i < nt; i++) {
    const r = find(i);
    let id = ids.get(r);
    if (id === undefined) { id = ids.size; ids.set(r, id); }
    comp[i] = id;
  }
  return comp;
}

function triKey(a: number, b: number, c: number) {
  const s = [a, b, c].sort((x, y) => x - y);
  return s[0] + '_' + s[1] + '_' + s[2];
}

export function analyze(mesh: IndexedMesh): MeshReport {
  const { positions: p, indices: ix } = mesh;
  const nt = ix.length / 3;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) { const v = p[i + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
  }
  const edges = buildEdges(ix);
  const comp = components(nt, edges);
  let nComp = 0;
  for (let i = 0; i < nt; i++) if (comp[i] + 1 > nComp) nComp = comp[i] + 1;
  const compVol = new Float64Array(nComp);

  let area = 0, overhang = 0, degenerate = 0, dup = 0;
  const seen = new Set<string>();
  for (let t = 0; t < nt; t++) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
    if (ix[t * 3] === ix[t * 3 + 1] || ix[t * 3 + 1] === ix[t * 3 + 2] || ix[t * 3] === ix[t * 3 + 2]) { degenerate++; continue; }
    const k = triKey(ix[t * 3], ix[t * 3 + 1], ix[t * 3 + 2]);
    if (seen.has(k)) dup++; else seen.add(k);
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-12) { degenerate++; continue; }
    const ta = len / 2;
    area += ta;
    // Überhang: Normale zeigt nach unten, nicht auf dem Druckbett
    const zMin = Math.min(p[a + 2], p[b + 2], p[c + 2]);
    if (nz / len < -OVERHANG_COS && zMin > min[2] + 0.3) overhang += ta;
    compVol[comp[t]] += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
  }

  let boundary = 0, nonManifold = 0, flipped = 0;
  const lines: number[] = [];
  const flippedTris = new Set<number>();
  const boundaryAdj = new Map<number, number[]>();
  for (const [key, e] of edges) {
    const n = e.tris.length;
    const va = Math.floor(key / 4294967296), vb = key % 4294967296;
    if (n === 1) {
      boundary++;
      lines.push(p[va * 3], p[va * 3 + 1], p[va * 3 + 2], p[vb * 3], p[vb * 3 + 1], p[vb * 3 + 2]);
      (boundaryAdj.get(va) ?? boundaryAdj.set(va, []).get(va)!).push(vb);
      (boundaryAdj.get(vb) ?? boundaryAdj.set(vb, []).get(vb)!).push(va);
    } else if (n > 2) {
      nonManifold++;
      lines.push(p[va * 3], p[va * 3 + 1], p[va * 3 + 2], p[vb * 3], p[vb * 3 + 1], p[vb * 3 + 2]);
    } else if (e.dirs[0] === e.dirs[1]) {
      flipped++;
      flippedTris.add(e.tris[0]); flippedTris.add(e.tris[1]);
    }
  }
  // Löcher = zusammenhängende Randschleifen
  let holes = 0;
  const visited = new Set<number>();
  for (const v of boundaryAdj.keys()) {
    if (visited.has(v)) continue;
    holes++;
    const stack = [v];
    while (stack.length) { const x = stack.pop()!; if (visited.has(x)) continue; visited.add(x); for (const y of boundaryAdj.get(x)!) if (!visited.has(y)) stack.push(y); }
  }

  let volume = 0, inverted = 0;
  for (let i = 0; i < nComp; i++) { volume += compVol[i]; if (compVol[i] < -1e-6) inverted++; }

  return {
    triangles: nt,
    vertices: p.length / 3,
    bbox: { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] },
    volume: Math.abs(volume),
    area,
    shells: nComp,
    boundaryEdges: boundary,
    nonManifoldEdges: nonManifold,
    flippedEdges: flipped,
    invertedShells: inverted,
    degenerateTriangles: degenerate,
    duplicateTriangles: dup,
    holes,
    overhangArea: overhang,
    watertight: boundary === 0 && nonManifold === 0 && flipped === 0 && flippedTris.size === 0,
    problemLines: new Float32Array(lines),
    flippedTris: Uint32Array.from(flippedTris),
  };
}

/** Übersetzt den Bericht in verständliche Meldungen (Deutsch). */
export function issues(r: MeshReport): Issue[] {
  const out: Issue[] = [];
  if (r.nonManifoldEdges) out.push({ level: 'error', text: `${r.nonManifoldEdges} non-manifold edges (Kanten mit mehr als zwei Flächen)` });
  if (r.boundaryEdges) out.push({ level: 'error', text: `${r.holes} Loch/Löcher mit ${r.boundaryEdges} offenen Kanten – Modell ist nicht wasserdicht` });
  if (r.flippedTris.length) out.push({ level: 'error', text: `Umgekehrte Flächen: ${r.flippedTris.length} Dreiecke mit falscher Orientierung` });
  if (r.invertedShells) out.push({ level: 'error', text: `${r.invertedShells} Körper komplett nach innen gedreht` });
  if (r.duplicateTriangles) out.push({ level: 'warn', text: `${r.duplicateTriangles} doppelte Dreiecke` });
  if (r.degenerateTriangles) out.push({ level: 'warn', text: `${r.degenerateTriangles} entartete Dreiecke (Fläche 0)` });
  if (r.shells > 1) out.push({ level: 'warn', text: `${r.shells} getrennte Körper (Shells) – ggf. überlappend` });
  const overPct = r.area ? (r.overhangArea / r.area) * 100 : 0;
  if (overPct > 5) out.push({ level: 'warn', text: `${overPct.toFixed(1)} % der Oberfläche sind Überhänge > 45° – Stützen nötig` });
  if (!out.some((i) => i.level === 'error')) out.unshift({ level: 'ok', text: 'Geometrie ist wasserdicht und korrekt orientiert' });
  return out;
}
