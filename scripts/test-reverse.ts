// Prüft die Grundform-Erkennung (Reverse Engineering) und den STEP-Export an einem Testteil aus manifold.
import Module from 'manifold-3d';
import { writeFileSync } from 'node:fs';
const w = await Module(); w.setup();
const { segment, holeHint } = await import('../src/reverse/fit');
const { toSTEP } = await import('../src/reverse/step');
const toIndexed = (x: any) => { const g = x.getMesh(); return { positions: new Float32Array(g.vertProperties), indices: new Uint32Array(g.triVerts) }; };
const M = w.Manifold;
// Platte 60×40×10 mit Bohrung Ø5,5, Senkung 90° (Ø11), Bolzen Ø12×8 und Kugelkuppe R6
const plate = M.cube([60, 40, 10])
  .subtract(M.cylinder(12, 2.75, 2.75, 96).translate([15, 20, -1]))
  .subtract(M.cylinder(2.76, 2.75, 5.51, 96).translate([15, 20, 7.25]))
  .add(M.cylinder(8, 6, 6, 96).translate([42, 20, 10]))
  .add(M.sphere(6, 96).translate([42, 20, 18]));
const mesh = toIndexed(plate);
console.log('Volumen manifold', plate.volume().toFixed(3));
let fails = 0;
const check = (ok: boolean, text: string) => { console.log(`${ok ? 'ok  ' : 'FEHL'} ${text}`); if (!ok) fails++; };
const t0 = Date.now();
const seg = segment(mesh);
console.log('Dreiecke', mesh.indices.length / 3, 'Formen', seg.prims.length, 'Abdeckung', (seg.coverage * 100).toFixed(1) + ' %', (Date.now() - t0) + ' ms');
for (const p of seg.prims) console.log(' ', p.kind, p.tris.length, 'A', p.area.toFixed(1), 'r', p.radius?.toFixed(3) ?? '', p.radius2?.toFixed(3) ?? '', 'L', p.length?.toFixed(2) ?? '', p.hole ? 'innen' : '', p.angle ? p.angle.toFixed(1) + '°' : '', p.arc ?? '');
const planes = seg.prims.filter((p) => p.kind === 'plane');
const holes = seg.prims.filter((p) => p.kind === 'cylinder' && p.hole);
const bosses = seg.prims.filter((p) => p.kind === 'cylinder' && !p.hole);
const cones = seg.prims.filter((p) => p.kind === 'cone');
const spheres = seg.prims.filter((p) => p.kind === 'sphere');
check(planes.length >= 6, `Ebenen gefunden: ${planes.length}`);
check(holes.length === 1 && Math.abs(holes[0].radius! * 2 - 5.5) < 0.05 && Math.abs(holes[0].length! - 7.25) < 0.1, `Bohrung Ø${holes[0]?.radius! * 2} L ${holes[0]?.length}`);
check(holeHint(5.5).includes('M5'), 'Hinweis Ø5,5 → M5');
check(bosses.length === 1 && Math.abs(bosses[0].radius! - 6) < 0.05 && bosses[0].arc! > 350, `Bolzen r ${bosses[0]?.radius}`);
check(cones.length === 1 && Math.abs(cones[0].angle! - 45) < 1.5 && cones[0].hole === true, `Senkung ${cones[0]?.angle?.toFixed(1)}°`);
check(spheres.length === 1 && Math.abs(spheres[0].radius! - 6) < 0.1, `Kugel r ${spheres[0]?.radius}`);
check(seg.coverage > 0.97, 'fast alles erkannt');
// STEP
const st = toSTEP(mesh, 'Testteil');
writeFileSync('/tmp/reverse-test.step', st.text);
console.log('STEP Flächen', st.faces, 'Körper', st.solids, 'Abweichung', st.maxDev.toExponential(2), (st.text.length / 1024).toFixed(0) + ' kB');
check(st.text.startsWith('ISO-10303-21;') && st.text.trim().endsWith('END-ISO-10303-21;'), 'STEP-Rahmen');
check(st.solids === 1, 'ein Körper');
// Quader: genau 6 Flächen, 12 Kanten, 8 Ecken
const box = toSTEP(toIndexed(M.cube([20, 10, 5])), 'Quader');
writeFileSync('/tmp/reverse-box.step', box.text);
const count = (s: string, k: string) => (s.match(new RegExp(`=${k}\\(`, 'g')) ?? []).length;
check(box.faces === 6 && count(box.text, 'EDGE_CURVE') === 12 && count(box.text, 'VERTEX_POINT') === 8, `Quader: ${box.faces} Flächen, ${count(box.text, 'EDGE_CURVE')} Kanten, ${count(box.text, 'VERTEX_POINT')} Ecken`);
// Würfel mit innerem Hohlraum → BREP_WITH_VOIDS
const hollow = toSTEP(toIndexed(M.cube([20, 20, 20], true).subtract(M.cube([10, 10, 10], true))), 'Hohl');
writeFileSync('/tmp/reverse-hollow.step', hollow.text);
check(hollow.voids === 1 && hollow.text.includes('BREP_WITH_VOIDS'), 'Hohlraum als Void');
let threw = false;
try { toSTEP({ positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 2]) }); } catch { threw = true; }
check(threw, 'offenes Netz wird abgelehnt');
if (fails) { console.error(fails + ' Prüfungen fehlgeschlagen'); process.exit(1); }
console.log('Alle Prüfungen bestanden.');
