// Prüft Auswahl, Löschen + Loch schließen am Zylinder.
import Module from 'manifold-3d';
const w = await Module(); w.setup();
const { triNeighbors, triNormals, grow, deleteTris, fillHoles, fillSmart, openEdges } = await import('../src/edit/ops');
const { weld } = await import('../src/mesh/weld');
const toIndexed = (x: any) => { const g = x.getMesh(); return { positions: new Float32Array(g.vertProperties), indices: new Uint32Array(g.triVerts) }; };
const m = toIndexed(w.Manifold.cylinder(20, 10, 10, 48).add(w.Manifold.cube([30, 30, 5], true).translate([0, 0, 2.5])));
const nb = triNeighbors(m.indices), nrm = triNormals(m);
const nt = m.indices.length / 3;
let top = -1; for (let t = 0; t < nt; t++) if (nrm[t * 3 + 2] > 0.99) { const z = m.positions[m.indices[t * 3] * 3 + 2]; if (z > 19) { top = t; break; } }
const flat = grow(m, nb, nrm, top, 'angle', 10, 0);
let side = -1; for (let t = 0; t < nt; t++) if (Math.abs(nrm[t * 3 + 2]) < 0.01 && m.positions[m.indices[t * 3] * 3 + 2] > 6) { side = t; break; }
const round = grow(m, nb, nrm, side, 'smooth', 20, 0);
const sel = new Uint8Array(nt); for (const t of flat) sel[t] = 1;
const del = deleteTris(m, sel);
const open = openEdges(del);
const filled = fillHoles(weld(del));
const fe = openEdges(filled.mesh);
const mm = new w.Mesh({ numProp: 3, vertProperties: filled.mesh.positions, triVerts: filled.mesh.indices }); mm.merge();
const st = new w.Manifold(mm).status();
console.log('Dreiecke', nt, 'Deckel', flat.length, 'Mantel', round.length, 'offen nach Löschen', open, 'Löcher', filled.holes, 'offen danach', fe, st);
if (!(flat.length > 10 && round.length >= 90 && open > 0 && filled.holes === 1 && fe === 0 && st === 'NoError')) { console.error('FEHL'); process.exit(1); }
// Platte mit 2 Bohrungen: Deckfläche löschen, eben schließen → Bohrungen bleiben offen (Genus 2)
const plate = w.Manifold.cube([40, 20, 4]).subtract(w.Manifold.cylinder(10, 3, 3, 32).translate([10, 10, -1])).subtract(w.Manifold.cylinder(10, 3, 3, 32).translate([30, 10, -1]));
const pm = toIndexed(plate); const pnb = triNeighbors(pm.indices), pn = triNormals(pm);
let pt = -1; for (let t = 0; t < pm.indices.length / 3; t++) if (pn[t * 3 + 2] > 0.99) { pt = t; break; }
const ps = new Uint8Array(pm.indices.length / 3); for (const t of grow(pm, pnb, pn, pt, 'angle', 5, 0)) ps[t] = 1;
const sm = fillSmart(weld(deleteTris(pm, ps)), w.triangulate as any);
const m2 = new w.Mesh({ numProp: 3, vertProperties: sm.mesh.positions, triVerts: sm.mesh.indices }); m2.merge();
const P2 = new w.Manifold(m2);
console.log('platte', P2.status(), 'genus', P2.genus(), 'eben', sm.planar, 'vol', P2.volume().toFixed(0), 'soll', plate.volume().toFixed(0));
if (!(P2.status() === 'NoError' && P2.genus() === 2 && sm.planar && Math.abs(P2.volume() - plate.volume()) < 1)) { console.error('FEHL'); process.exit(1); }
console.log('ok');
