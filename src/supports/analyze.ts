import type { IndexedMesh } from '../mesh/types';

export interface Island { tris: number[]; area: number; centroid: [number, number, number]; zLow: number; onModel: boolean; dropHeight: number }
export interface Tip { pos: [number, number, number]; onModel: boolean }
export interface SupportAnalysis {
  islands: Island[];
  tips: Tip[];
  overhangArea: number;
  totalArea: number;
  zMin: number;
  bedTris: Uint32Array; islandBedTris: Uint32Array; islandModelTris: Uint32Array;
}

/** Raster aller nach oben zeigenden Flächen, um zu prüfen, ob unter einem Punkt Modell liegt. */
class UpGrid {
  cells = new Map<number, number[]>();
  constructor(private p: Float32Array, private ix: Uint32Array, private up: Uint8Array, private cs: number) {
    for (let t = 0; t < ix.length / 3; t++) {
      if (!up[t]) continue;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let k = 0; k < 3; k++) { const v = ix[t * 3 + k] * 3; x0 = Math.min(x0, p[v]); x1 = Math.max(x1, p[v]); y0 = Math.min(y0, p[v + 1]); y1 = Math.max(y1, p[v + 1]); }
      for (let cx = Math.floor(x0 / cs); cx <= Math.floor(x1 / cs); cx++) for (let cy = Math.floor(y0 / cs); cy <= Math.floor(y1 / cs); cy++) {
        const key = cx * 100003 + cy;
        (this.cells.get(key) ?? this.cells.set(key, []).get(key)!).push(t);
      }
    }
  }
  /** Höchster Treffer unterhalb von z (oder -Infinity = Bett). */
  hitBelow(x: number, y: number, z: number): number {
    const list = this.cells.get(Math.floor(x / this.cs) * 100003 + Math.floor(y / this.cs));
    if (!list) return -Infinity;
    const p = this.p, ix = this.ix;
    let best = -Infinity;
    for (const t of list) {
      const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
      // baryzentrisch in XY
      const d = (p[b + 1] - p[c + 1]) * (p[a] - p[c]) + (p[c] - p[b]) * (p[a + 1] - p[c + 1]);
      if (Math.abs(d) < 1e-12) continue;
      const l1 = ((p[b + 1] - p[c + 1]) * (x - p[c]) + (p[c] - p[b]) * (y - p[c + 1])) / d;
      const l2 = ((p[c + 1] - p[a + 1]) * (x - p[c]) + (p[a] - p[c]) * (y - p[c + 1])) / d;
      const l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      const hz = l1 * p[a + 2] + l2 * p[b + 2] + l3 * p[c + 2];
      if (hz < z - 0.3 && hz > best) best = hz;
    }
    return best;
  }
}

export function analyzeSupports(m: IndexedMesh, angleDeg: number): SupportAnalysis {
  const p = m.positions, ix = m.indices;
  const nt = ix.length / 3, nv = p.length / 3;
  let zMin = Infinity, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < nv; i++) { zMin = Math.min(zMin, p[i * 3 + 2]); x0 = Math.min(x0, p[i * 3]); x1 = Math.max(x1, p[i * 3]); y0 = Math.min(y0, p[i * 3 + 1]); y1 = Math.max(y1, p[i * 3 + 1]); }
  const cosA = Math.cos((angleDeg * Math.PI) / 180);
  const up = new Uint8Array(nt), over = new Uint8Array(nt), bed: number[] = [];
  const area = new Float32Array(nt);
  let totalArea = 0, overhangArea = 0;
  for (let t = 0; t < nt; t++) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const l = Math.hypot(cx, cy, cz) || 1;
    area[t] = l / 2; totalArea += l / 2;
    const nz = cz / l;
    if (nz > 0.05) up[t] = 1;
    const lo = Math.min(p[a + 2], p[b + 2], p[c + 2]);
    if (nz < -cosA) {
      if (lo - zMin < 0.25) bed.push(t);
      else { over[t] = 1; overhangArea += l / 2; }
    }
  }
  const grid = new UpGrid(p, ix, up, Math.max(1, Math.hypot(x1 - x0, y1 - y0) / 250));

  // Inseln: Überhang-Dreiecke, die sich einen Eckpunkt teilen
  const parent = new Int32Array(nt).fill(-1);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const vOwner = new Int32Array(nv).fill(-1);
  for (let t = 0; t < nt; t++) {
    if (!over[t]) continue;
    parent[t] = t;
    for (let k = 0; k < 3; k++) {
      const v = ix[t * 3 + k];
      if (vOwner[v] < 0) vOwner[v] = t;
      else { const ra = find(vOwner[v]), rb = find(t); if (ra !== rb) parent[ra] = rb; }
    }
  }
  const groups = new Map<number, number[]>();
  for (let t = 0; t < nt; t++) if (over[t]) { const r = find(t); (groups.get(r) ?? groups.set(r, []).get(r)!).push(t); }

  const islands: Island[] = [];
  for (const tris of groups.values()) {
    let A = 0, cx = 0, cy = 0, cz = 0, zLow = Infinity, lowX = 0, lowY = 0;
    for (const t of tris) {
      const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
      const w = area[t];
      A += w; cx += (w * (p[a] + p[b] + p[c])) / 3; cy += (w * (p[a + 1] + p[b + 1] + p[c + 1])) / 3; cz += (w * (p[a + 2] + p[b + 2] + p[c + 2])) / 3;
      for (const v of [a, b, c]) if (p[v + 2] < zLow) { zLow = p[v + 2]; lowX = p[v]; lowY = p[v + 1]; }
    }
    if (A < 0.05) continue; // Rauschen
    const cen: [number, number, number] = [cx / A, cy / A, cz / A];
    const h1 = grid.hitBelow(cen[0], cen[1], cen[2]);
    const h2 = grid.hitBelow(lowX, lowY, zLow);
    const hit = Math.max(h1, h2);
    const onModel = hit > zMin + 0.3;
    islands.push({ tris, area: A, centroid: cen, zLow, onModel, dropHeight: onModel ? zLow - hit : zLow - zMin });
  }
  islands.sort((a, b) => b.area - a.area);

  // Hängende Spitzen: tiefster Punkt in 1,5 mm Umkreis, frei in der Luft
  const nbMin = new Float32Array(nv).fill(Infinity);
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const v = ix[t * 3 + k];
    for (let j = 1; j < 3; j++) { const w = ix[t * 3 + ((k + j) % 3)]; if (p[w * 3 + 2] < nbMin[v]) nbMin[v] = p[w * 3 + 2]; }
  }
  const cand: number[] = [];
  for (let v = 0; v < nv; v++) if (p[v * 3 + 2] < nbMin[v] && p[v * 3 + 2] > zMin + 1) cand.push(v);
  const cs = 1.5;
  const hash = new Map<string, number[]>();
  const key = (x: number, y: number, z: number) => `${Math.floor(x / cs)},${Math.floor(y / cs)},${Math.floor(z / cs)}`;
  for (let v = 0; v < nv; v++) { const k = key(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]); (hash.get(k) ?? hash.set(k, []).get(k)!).push(v); }
  const tips: Tip[] = [];
  for (const v of cand) {
    const x = p[v * 3], y = p[v * 3 + 1], z = p[v * 3 + 2];
    let lowest = true;
    const gx = Math.floor(x / cs), gy = Math.floor(y / cs), gz = Math.floor(z / cs);
    outer: for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const l = hash.get(`${gx + dx},${gy + dy},${gz + dz}`);
      if (!l) continue;
      for (const w of l) { if (w === v) continue; const wz = p[w * 3 + 2]; if (wz < z && Math.hypot(p[w * 3] - x, p[w * 3 + 1] - y, wz - z) < cs) { lowest = false; break outer; } }
    }
    if (!lowest) continue;
    if (tips.some((t) => Math.hypot(t.pos[0] - x, t.pos[1] - y, t.pos[2] - z) < 3)) continue;
    const hit = grid.hitBelow(x, y, z);
    if (z - Math.max(hit, zMin) < 2) continue; // knapp über einer Fläche – überbrückt der Drucker selbst
    tips.push({ pos: [x, y, z], onModel: hit > zMin + 0.3 });
  }

  const iBed: number[] = [], iModel: number[] = [];
  for (const isl of islands) (isl.onModel ? iModel : iBed).push(...isl.tris);
  return { islands, tips, overhangArea, totalArea, zMin, bedTris: Uint32Array.from(bed), islandBedTris: Uint32Array.from(iBed), islandModelTris: Uint32Array.from(iModel) };
}
