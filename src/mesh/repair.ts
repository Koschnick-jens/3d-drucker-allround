import type { IndexedMesh } from './types';
import { weld } from './weld';
import { buildEdges, edgeKey } from './analyze';
import type { ManifoldToplevel, Manifold as ManifoldT } from 'manifold-3d';

export interface RepairLog { steps: string[]; dropped: number }

/** Entfernt entartete und doppelte Dreiecke. Zwei deckungsgleiche, gegenläufige Dreiecke (innere Nullwand) werden beide entfernt. */
function cleanTriangles(m: IndexedMesh, log: RepairLog): IndexedMesh {
  const ix = m.indices;
  const nt = ix.length / 3;
  const byKey = new Map<string, number[]>();
  let degenerate = 0;
  for (let t = 0; t < nt; t++) {
    const a = ix[t * 3], b = ix[t * 3 + 1], c = ix[t * 3 + 2];
    if (a === b || b === c || a === c) { degenerate++; continue; }
    const s = [a, b, c].sort((x, y) => x - y).join('_');
    (byKey.get(s) ?? byKey.set(s, []).get(s)!).push(t);
  }
  const keep: number[] = [];
  let dup = 0;
  for (const tris of byKey.values()) {
    if (tris.length === 1) { keep.push(tris[0]); continue; }
    // Orientierung bestimmen: zyklische Rotation auf kleinsten Index normieren
    const orient = (t: number) => {
      const v = [ix[t * 3], ix[t * 3 + 1], ix[t * 3 + 2]];
      const i = v.indexOf(Math.min(...v));
      return v[(i + 1) % 3] < v[(i + 2) % 3] ? 1 : -1;
    };
    let pos = 0, neg = 0;
    for (const t of tris) orient(t) > 0 ? pos++ : neg++;
    const net = pos - neg;
    const want = net > 0 ? 1 : net < 0 ? -1 : 0;
    let kept = 0;
    for (const t of tris) if (want !== 0 && kept === 0 && orient(t) === want) { keep.push(t); kept++; }
    dup += tris.length - kept;
  }
  keep.sort((a, b) => a - b);
  const out = new Uint32Array(keep.length * 3);
  keep.forEach((t, i) => out.set(ix.subarray(t * 3, t * 3 + 3), i * 3));
  if (degenerate) log.steps.push(`${degenerate} entartete Dreiecke entfernt`);
  if (dup) log.steps.push(`${dup} doppelte/innere Dreiecke entfernt`);
  return { positions: m.positions, indices: out };
}

/** Zerlegt das Netz in Körper, die nur über saubere Kanten (genau 2 Flächen) verbunden sind. So werden non-manifold edges aufgetrennt. */
function splitAtNonManifold(m: IndexedMesh): IndexedMesh[] {
  const ix = m.indices;
  const nt = ix.length / 3;
  const edges = buildEdges(ix);
  const parent = new Int32Array(nt);
  for (let i = 0; i < nt; i++) parent[i] = i;
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (const e of edges.values()) if (e.tris.length === 2) { const a = find(e.tris[0]), b = find(e.tris[1]); if (a !== b) parent[a] = b; }
  const groups = new Map<number, number[]>();
  for (let t = 0; t < nt; t++) { const r = find(t); (groups.get(r) ?? groups.set(r, []).get(r)!).push(t); }
  const parts: IndexedMesh[] = [];
  for (const tris of groups.values()) {
    const vmap = new Map<number, number>();
    const pos: number[] = [];
    const idx = new Uint32Array(tris.length * 3);
    tris.forEach((t, i) => {
      for (let k = 0; k < 3; k++) {
        const v = ix[t * 3 + k];
        let nv = vmap.get(v);
        if (nv === undefined) { nv = pos.length / 3; vmap.set(v, nv); pos.push(m.positions[v * 3], m.positions[v * 3 + 1], m.positions[v * 3 + 2]); }
        idx[i * 3 + k] = nv;
      }
    });
    parts.push({ positions: new Float32Array(pos), indices: idx });
  }
  return parts;
}

/** Richtet alle Dreiecke eines zusammenhängenden Körpers einheitlich aus (Flood-Fill über die Kanten). Gibt Anzahl gedrehter Dreiecke zurück. */
function orient(m: IndexedMesh): number {
  const ix = m.indices;
  const nt = ix.length / 3;
  const edges = buildEdges(ix);
  const done = new Uint8Array(nt);
  let flips = 0;
  const flip = (t: number) => { const b = ix[t * 3 + 1]; ix[t * 3 + 1] = ix[t * 3 + 2]; ix[t * 3 + 2] = b; flips++; };
  for (let s = 0; s < nt; s++) {
    if (done[s]) continue;
    done[s] = 1;
    const queue = [s];
    while (queue.length) {
      const t = queue.pop()!;
      for (let k = 0; k < 3; k++) {
        const a = ix[t * 3 + k], b = ix[t * 3 + ((k + 1) % 3)];
        const e = edges.get(edgeKey(a, b));
        if (!e || e.tris.length !== 2) continue;
        const n = e.tris[0] === t ? e.tris[1] : e.tris[0];
        if (done[n]) continue;
        done[n] = 1;
        // Nachbar muss die Kante b->a enthalten
        let ok = false;
        for (let j = 0; j < 3; j++) if (ix[n * 3 + j] === b && ix[n * 3 + ((j + 1) % 3)] === a) ok = true;
        if (!ok) flip(n);
        queue.push(n);
      }
    }
  }
  // Gesamtvolumen negativ -> komplett umdrehen
  if (signedVolume(m) < 0) for (let t = 0; t < nt; t++) flip(t);
  return flips;
}

export function signedVolume(m: IndexedMesh): number {
  const p = m.positions, ix = m.indices;
  let v = 0;
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return v / 6;
}

/** Schließt Löcher: jede offene Randschleife wird mit einem Fächer um ihren Schwerpunkt gefüllt. */
export function fillHoles(m: IndexedMesh): { mesh: IndexedMesh; holes: number } {
  const ix = m.indices;
  const edges = buildEdges(ix);
  const nxt = new Map<number, number[]>();
  for (const e of edges.values()) {
    if (e.tris.length !== 1) continue;
    const t = e.tris[0];
    for (let k = 0; k < 3; k++) {
      const a = ix[t * 3 + k], b = ix[t * 3 + ((k + 1) % 3)];
      const ee = edges.get(edgeKey(a, b));
      if (ee === e) (nxt.get(b) ?? nxt.set(b, []).get(b)!).push(a); // Füll-Richtung b->a
    }
  }
  if (!nxt.size) return { mesh: m, holes: 0 };
  const pos = Array.from(m.positions);
  const tris = Array.from(ix);
  let holes = 0;
  for (const start of Array.from(nxt.keys())) {
    while ((nxt.get(start)?.length ?? 0) > 0) {
      const loop = [start];
      let cur = nxt.get(start)!.pop()!;
      let guard = 0;
      while (cur !== start && guard++ < 1e6) {
        loop.push(cur);
        const list = nxt.get(cur);
        if (!list || !list.length) break;
        cur = list.pop()!;
      }
      if (cur !== start || loop.length < 3) continue;
      holes++;
      if (loop.length === 3) { tris.push(loop[0], loop[1], loop[2]); continue; }
      let cx = 0, cy = 0, cz = 0;
      for (const v of loop) { cx += pos[v * 3]; cy += pos[v * 3 + 1]; cz += pos[v * 3 + 2]; }
      const c = pos.length / 3;
      pos.push(cx / loop.length, cy / loop.length, cz / loop.length);
      for (let i = 0; i < loop.length; i++) tris.push(loop[i], loop[(i + 1) % loop.length], c);
    }
  }
  return { mesh: { positions: new Float32Array(pos), indices: new Uint32Array(tris) }, holes };
}

/**
 * Vollständige Reparatur. Ablauf:
 * 1. Vertices verschweißen  2. entartete/doppelte Dreiecke entfernen
 * 3. an non-manifold edges auftrennen  4. je Körper Orientierung vereinheitlichen und Löcher schließen
 * 5. mit Manifold zu garantiert wasserdichtem Volumen vereinigen (löst auch Überschneidungen zwischen Körpern)
 */
export function repair(input: IndexedMesh, wasm: ManifoldToplevel, onProgress?: (msg: string) => void): { mesh: IndexedMesh; log: RepairLog } {
  const log: RepairLog = { steps: [], dropped: 0 };
  onProgress?.('Vertices verschweißen …');
  let m = weld(input);
  const merged = input.positions.length / 3 - m.positions.length / 3;
  if (merged > 0) log.steps.push(`${merged.toLocaleString('de-DE')} doppelte Eckpunkte verschweißt`);
  m = cleanTriangles(m, log);

  onProgress?.('Körper auftrennen und ausrichten …');
  const parts = splitAtNonManifold(m);
  const solids: ManifoldT[] = [];
  let flips = 0, holes = 0;
  const { Manifold, Mesh } = wasm;
  for (const part of parts) {
    flips += orient(part);
    const filled = fillHoles(part);
    holes += filled.holes;
    let pm = filled.mesh;
    if (filled.holes) orient(pm);
    if (Math.abs(signedVolume(pm)) < 1e-3) { log.dropped++; continue; } // flache Innenwand ohne Volumen
    try {
      const mesh = new Mesh({ numProp: 3, vertProperties: pm.positions, triVerts: pm.indices });
      mesh.merge();
      solids.push(new Manifold(mesh));
    } catch {
      log.dropped++;
    }
  }
  if (flips) log.steps.push(`${flips.toLocaleString('de-DE')} umgekehrte Flächen gedreht`);
  if (holes) log.steps.push(`${holes} Löcher geschlossen`);
  if (parts.length > 1) log.steps.push(`${parts.length} Teilkörper an non-manifold edges getrennt`);
  if (log.dropped) log.steps.push(`${log.dropped} Fragmente ohne Volumen verworfen`);

  onProgress?.('Volumen mit Manifold vereinigen …');
  if (!solids.length) throw new Error('Nach der Reparatur blieb kein gültiger Körper übrig.');
  const result = solids.length === 1 ? solids[0] : Manifold.union(solids);
  const out = result.getMesh();
  if (solids.length > 1) log.steps.push(`${solids.length} Körper zu einem wasserdichten Volumen vereinigt`);
  // Positionen aus den Properties extrahieren
  const nv = out.numVert, np = out.numProp;
  const positions = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) { positions[i * 3] = out.vertProperties[i * np]; positions[i * 3 + 1] = out.vertProperties[i * np + 1]; positions[i * 3 + 2] = out.vertProperties[i * np + 2]; }
  for (const s of solids) s.delete();
  if (solids.length > 1) result.delete();
  return { mesh: { positions, indices: new Uint32Array(out.triVerts) }, log };
}
