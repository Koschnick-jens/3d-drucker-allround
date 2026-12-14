// Prüft Flächen ersetzen: eben machen und glätten an einer verbeulten Platte.
import Module from 'manifold-3d';
const w = await Module(); w.setup();
const { triNeighbors, triNormals, grow, flattenSel, smoothSel } = await import('../src/edit/ops');
const toIndexed = (x: any) => { const g = x.getMesh(); return { positions: new Float32Array(g.vertProperties), indices: new Uint32Array(g.triVerts) }; };
const st = (m: any) => { const mm = new w.Mesh({ numProp: 3, vertProperties: m.positions, triVerts: m.indices }); mm.merge(); const M = new w.Manifold(mm); return [M.status(), M.volume()] as const; };
// Platte mit Buckel oben: feines Raster, Deckfläche angehoben
const plate = w.Manifold.cube([40, 40, 10]).refine(8).warp((v: number[]) => { if (v[2] > 9.99) { const r = Math.hypot(v[0] - 20, v[1] - 20); v[2] += Math.max(0, 3 - r / 4) + 0.2 * Math.sin(v[0]); } });
const m = toIndexed(plate);
const nrm = triNormals(m), nb = triNeighbors(m.indices);
const nt = m.indices.length / 3;
const sel = new Uint8Array(nt);
for (let t = 0; t < nt; t++) { let top = true; for (let k = 0; k < 3; k++) if (m.positions[m.indices[t * 3 + k] * 3 + 2] < 9.99) top = false; if (top) sel[t] = 1; }
let fail = 0;
for (const where of ['fit', 'high', 'low'] as const) {
  const r = flattenSel(m, sel, where); const [s, v] = st(r.mesh);
  console.log('eben', where, 'Ecken', r.moved, 'max', r.maxShift.toFixed(2), s, 'V', v.toFixed(0));
  if (s !== 'NoError' || !r.moved) fail++;
}
const s2 = smoothSel(m, sel, 10); const [ss, sv] = st(s2.mesh);
console.log('glätten Ecken', s2.moved, ss, 'V', sv.toFixed(0), 'vorher', plate.volume().toFixed(0));
if (ss !== 'NoError' || !s2.moved) fail++;
if (fail) { console.error(fail, 'Fehler'); process.exit(1); }
console.log('alles ok');
