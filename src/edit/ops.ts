import type { IndexedMesh } from '../mesh/types';
import { edgeKey } from '../mesh/analyze';
import { fillHoles } from '../mesh/repair';

/** Nachbardreieck über jede Kante (t*3+k → Dreieck oder -1). Nicht-mannigfaltige Kanten zählen als Rand. */
export function triNeighbors(ix: Uint32Array): Int32Array {
  const nt = ix.length / 3;
  const nb = new Int32Array(nt * 3).fill(-1);
  const first = new Map<number, number>();
  const count = new Map<number, number>();
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const key = edgeKey(ix[t * 3 + k], ix[t * 3 + ((k + 1) % 3)]);
    const f = first.get(key);
    if (f === undefined) { first.set(key, t * 3 + k); count.set(key, 1); continue; }
    const c = count.get(key)! + 1;
    count.set(key, c);
    if (c === 2) { nb[t * 3 + k] = (f / 3) | 0; nb[f] = t; } else { nb[t * 3 + k] = -1; nb[f] = -1; }
  }
  return nb;
}

export function triNormals(m: IndexedMesh): Float32Array {
  const p = m.positions, ix = m.indices, nt = ix.length / 3;
  const n = new Float32Array(nt * 3);
  for (let t = 0; t < nt; t++) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z) || 1;
    n[t * 3] = x / l; n[t * 3 + 1] = y / l; n[t * 3 + 2] = z / l;
  }
  return n;
}

export const centroid = (m: IndexedMesh, t: number): [number, number, number] => {
  const p = m.positions, ix = m.indices, a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
  return [(p[a] + p[b] + p[c]) / 3, (p[a + 1] + p[b + 1] + p[c + 1]) / 3, (p[a + 2] + p[b + 2] + p[c + 2]) / 3];
};

/**
 * Wächst von einem Startdreieck über gemeinsame Kanten.
 * mode 'angle': Normale weicht höchstens maxDeg vom Start ab (ebene/leicht gewölbte Fläche).
 * mode 'smooth': Knick zum Nachbarn höchstens maxDeg (folgt gewölbten Flächen bis zur Kante).
 * mode 'brush': alles, was innerhalb radius um den Klickpunkt liegt und verbunden ist.
 */
export function grow(m: IndexedMesh, nb: Int32Array, nrm: Float32Array, seed: number, mode: 'angle' | 'smooth' | 'brush', maxDeg: number, radius: number, at?: [number, number, number]): number[] {
  const cos = Math.cos((maxDeg * Math.PI) / 180);
  const seen = new Uint8Array(nb.length / 3);
  const out: number[] = [];
  const stack = [seed];
  seen[seed] = 1;
  const sx = nrm[seed * 3], sy = nrm[seed * 3 + 1], sz = nrm[seed * 3 + 2];
  const c0 = at ?? centroid(m, seed), r2 = radius * radius;
  while (stack.length) {
    const t = stack.pop()!;
    out.push(t);
    for (let k = 0; k < 3; k++) {
      const u = nb[t * 3 + k];
      if (u < 0 || seen[u]) continue;
      let ok: boolean;
      if (mode === 'angle') ok = nrm[u * 3] * sx + nrm[u * 3 + 1] * sy + nrm[u * 3 + 2] * sz >= cos;
      else if (mode === 'smooth') ok = nrm[u * 3] * nrm[t * 3] + nrm[u * 3 + 1] * nrm[t * 3 + 1] + nrm[u * 3 + 2] * nrm[t * 3 + 2] >= cos;
      else { const c = centroid(m, u); ok = (c[0] - c0[0]) ** 2 + (c[1] - c0[1]) ** 2 + (c[2] - c0[2]) ** 2 <= r2; }
      if (ok) { seen[u] = 1; stack.push(u); }
    }
  }
  return out;
}

/** Auswahl um einen Ring Nachbarn erweitern. */
export function growRing(nb: Int32Array, sel: Uint8Array) {
  const add: number[] = [];
  for (let t = 0; t < sel.length; t++) if (sel[t]) for (let k = 0; k < 3; k++) { const u = nb[t * 3 + k]; if (u >= 0 && !sel[u]) add.push(u); }
  for (const u of add) sel[u] = 1;
}

/** Entfernt ausgewählte Dreiecke (und unbenutzte Punkte). */
export function deleteTris(m: IndexedMesh, sel: Uint8Array): IndexedMesh {
  const ix = m.indices, nt = ix.length / 3;
  const keep: number[] = [];
  for (let t = 0; t < nt; t++) if (!sel[t]) keep.push(t);
  const map = new Int32Array(m.positions.length / 3).fill(-1);
  const pos: number[] = [];
  const out = new Uint32Array(keep.length * 3);
  keep.forEach((t, i) => {
    for (let k = 0; k < 3; k++) {
      const v = ix[t * 3 + k];
      if (map[v] < 0) { map[v] = pos.length / 3; pos.push(m.positions[v * 3], m.positions[v * 3 + 1], m.positions[v * 3 + 2]); }
      out[i * 3 + k] = map[v];
    }
  });
  return { positions: new Float32Array(pos), indices: out };
}

/** Behält nur die Auswahl (Rest löschen). */
export function keepTris(m: IndexedMesh, sel: Uint8Array): IndexedMesh {
  const inv = new Uint8Array(sel.length);
  for (let i = 0; i < sel.length; i++) inv[i] = sel[i] ? 0 : 1;
  return deleteTris(m, inv);
}

export { fillHoles };

/** Offene Kanten zählen (Rand nach dem Löschen). */
export function openEdges(m: IndexedMesh): number {
  const nb = triNeighbors(m.indices);
  let n = 0;
  for (let i = 0; i < nb.length; i++) if (nb[i] < 0) n++;
  return n;
}

/** Offene Randschleifen in Füll-Richtung (so umlaufend, dass ein Deckel nach außen zeigt). */
export function boundaryLoops(m: IndexedMesh): number[][] {
  const ix = m.indices, nt = ix.length / 3;
  const nb = triNeighbors(ix);
  const nxt = new Map<number, number[]>();
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) if (nb[t * 3 + k] < 0) {
    const a = ix[t * 3 + k], b = ix[t * 3 + ((k + 1) % 3)];
    (nxt.get(b) ?? nxt.set(b, []).get(b)!).push(a);
  }
  const loops: number[][] = [];
  for (const start of Array.from(nxt.keys())) {
    while ((nxt.get(start)?.length ?? 0) > 0) {
      const loop = [start];
      let cur = nxt.get(start)!.pop()!, guard = 0;
      while (cur !== start && guard++ < 1e7) { loop.push(cur); const l = nxt.get(cur); if (!l || !l.length) break; cur = l.pop()!; }
      if (cur === start && loop.length >= 3) loops.push(loop);
    }
  }
  return loops;
}

type Tri = (polys: [number, number][][], eps?: number) => [number, number, number][];
/**
 * Schließt offene Ränder. Liegen alle Ränder in einer Ebene (z. B. gelöschte Deckfläche mit Bohrungen),
 * wird eine saubere ebene Fläche trianguliert – Bohrungen bleiben offen. Sonst Fächer je Loch.
 */
export function fillSmart(m: IndexedMesh, triangulate: Tri): { mesh: IndexedMesh; holes: number; planar: boolean } {
  const loops = boundaryLoops(m);
  if (!loops.length) return { mesh: m, holes: 0, planar: false };
  const p = m.positions;
  // Ebene aus allen Randpunkten (Newell-Normale der größten Schleife, Schwerpunkt aller Punkte)
  const newell = (l: number[]) => { let x = 0, y = 0, z = 0; for (let i = 0; i < l.length; i++) { const a = l[i] * 3, b = l[(i + 1) % l.length] * 3; x += (p[a + 1] - p[b + 1]) * (p[a + 2] + p[b + 2]); y += (p[a + 2] - p[b + 2]) * (p[a] + p[b]); z += (p[a] - p[b]) * (p[a + 1] + p[b + 1]); } return [x, y, z]; };
  const areas = loops.map((l) => Math.hypot(...newell(l)));
  const big = loops[areas.indexOf(Math.max(...areas))];
  const nn = newell(big), nl = Math.hypot(...nn) || 1, n = nn.map((v) => v / nl);
  let cx = 0, cy = 0, cz = 0, cnt = 0, ext = 0;
  for (const l of loops) for (const v of l) { cx += p[v * 3]; cy += p[v * 3 + 1]; cz += p[v * 3 + 2]; cnt++; }
  cx /= cnt; cy /= cnt; cz /= cnt;
  let maxDev = 0;
  for (const l of loops) for (const v of l) {
    const dx = p[v * 3] - cx, dy = p[v * 3 + 1] - cy, dz = p[v * 3 + 2] - cz;
    maxDev = Math.max(maxDev, Math.abs(dx * n[0] + dy * n[1] + dz * n[2])); ext = Math.max(ext, Math.hypot(dx, dy, dz));
  }
  const planar = maxDev <= Math.max(0.05, ext * 0.01);
  if (!planar || loops.length === 1 && loops[0].length < 4) { const r = fillHoles(m); return { ...r, planar: false }; }
  let u = Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [-n[1], n[0], 0];
  const d = u[0] * n[0] + u[1] * n[1] + u[2] * n[2]; u = [u[0] - d * n[0], u[1] - d * n[1], u[2] - d * n[2]];
  const ul = Math.hypot(u[0], u[1], u[2]); u = u.map((x) => x / ul);
  const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const to2 = (i: number): [number, number] => { const x = p[i * 3] - cx, y = p[i * 3 + 1] - cy, z = p[i * 3 + 2] - cz; return [x * u[0] + y * u[1] + z * u[2], x * v[0] + y * v[1] + z * v[2]]; };
  const polys2 = loops.map((l) => l.map(to2));
  // Die Ränder laufen bereits richtig herum: außen gegen den Uhrzeigersinn, Bohrungsränder im Uhrzeigersinn
  // (die Bohrungswände geben die Richtung vor) – also direkt triangulieren, Bohrungen bleiben offen.
  const order = loops.map((l, i) => ({ l, poly: polys2[i] }));
  const flat = order.flatMap((o) => o.l);
  const tris = triangulate(order.map((o) => o.poly), 1e-6);
  const idx = new Uint32Array(m.indices.length + tris.length * 3);
  idx.set(m.indices);
  tris.forEach((t, i) => { idx[m.indices.length + i * 3] = flat[t[0]]; idx[m.indices.length + i * 3 + 1] = flat[t[1]]; idx[m.indices.length + i * 3 + 2] = flat[t[2]]; });
  return { mesh: { positions: m.positions, indices: idx }, holes: loops.length, planar: true };
}

/** Ecken der Auswahl: innen = nur von ausgewählten Dreiecken benutzt (Rand bleibt fest, damit nichts aufreißt). */
function selVerts(m: IndexedMesh, sel: Uint8Array) {
  const nv = m.positions.length / 3, ix = m.indices;
  const inSel = new Uint8Array(nv), outSel = new Uint8Array(nv);
  for (let t = 0; t < sel.length; t++) for (let k = 0; k < 3; k++) (sel[t] ? inSel : outSel)[ix[t * 3 + k]] = 1;
  return { inSel, outSel };
}

/**
 * Auswahl eben machen: Ecken auf eine Ebene schieben (Normale = Mittel der Auswahl).
 * where: 'fit' durch den Schwerpunkt, 'high' auf den höchsten Punkt (Mulden füllen), 'low' auf den tiefsten (Buckel abtragen).
 */
export function flattenSel(m: IndexedMesh, sel: Uint8Array, where: 'fit' | 'high' | 'low'): { mesh: IndexedMesh; moved: number; maxShift: number } {
  const p = m.positions, ix = m.indices;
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
  if (A < 1e-9 || nl < 1e-9) throw new Error('Keine Fläche ausgewählt.');
  const N = n.map((x) => x / nl), C = c.map((x) => x / A);
  const { inSel } = selVerts(m, sel);
  const out = new Float32Array(p);
  let d0 = N[0] * C[0] + N[1] * C[1] + N[2] * C[2];
  if (where !== 'fit') {
    let hi = -Infinity, lo = Infinity;
    for (let v = 0; v < inSel.length; v++) if (inSel[v]) { const d = N[0] * p[v * 3] + N[1] * p[v * 3 + 1] + N[2] * p[v * 3 + 2]; hi = Math.max(hi, d); lo = Math.min(lo, d); }
    d0 = where === 'high' ? hi : lo;
  }
  let moved = 0, maxShift = 0;
  for (let v = 0; v < inSel.length; v++) if (inSel[v]) {
    const s = d0 - (N[0] * p[v * 3] + N[1] * p[v * 3 + 1] + N[2] * p[v * 3 + 2]);
    if (Math.abs(s) < 1e-7) continue;
    for (let k = 0; k < 3; k++) out[v * 3 + k] = p[v * 3 + k] + N[k] * s;
    moved++; maxShift = Math.max(maxShift, Math.abs(s));
  }
  return { mesh: { positions: out, indices: m.indices }, moved, maxShift };
}

/** Auswahl glätten (Taubin: schrumpft kaum). Ecken am Auswahlrand bleiben fest. */
export function smoothSel(m: IndexedMesh, sel: Uint8Array, iterations: number): { mesh: IndexedMesh; moved: number } {
  const ix = m.indices, nv = m.positions.length / 3;
  const { inSel, outSel } = selVerts(m, sel);
  const free = new Uint8Array(nv);
  let moved = 0;
  for (let v = 0; v < nv; v++) if (inSel[v] && !outSel[v]) { free[v] = 1; moved++; }
  // Nachbarn (nur Kanten ausgewählter Dreiecke)
  const nbs: number[][] = [];
  for (let t = 0; t < sel.length; t++) if (sel[t]) for (let k = 0; k < 3; k++) {
    const a = ix[t * 3 + k], b = ix[t * 3 + ((k + 1) % 3)];
    if (free[a]) (nbs[a] ??= []).push(b);
    if (free[b]) (nbs[b] ??= []).push(a);
  }
  let cur = new Float32Array(m.positions);
  const step = (f: number) => {
    const nx = new Float32Array(cur);
    for (let v = 0; v < nv; v++) if (free[v] && nbs[v]?.length) {
      const l = nbs[v]; let sx = 0, sy = 0, sz = 0;
      for (const u of l) { sx += cur[u * 3]; sy += cur[u * 3 + 1]; sz += cur[u * 3 + 2]; }
      nx[v * 3] += f * (sx / l.length - cur[v * 3]); nx[v * 3 + 1] += f * (sy / l.length - cur[v * 3 + 1]); nx[v * 3 + 2] += f * (sz / l.length - cur[v * 3 + 2]);
    }
    cur = nx;
  };
  for (let i = 0; i < iterations; i++) { step(0.5); step(-0.53); }
  return { mesh: { positions: cur, indices: m.indices }, moved };
}
