/**
 * Gandalf_Crystal.3mf → Lampe mit GU10 (Jens' echte Fassung) im Sockel.
 *
 * Aufruf: node --max-old-space-size=8000 --import tsx scripts/gandalf-lamp.ts <Gandalf_Crystal.3mf> <Ausgabe.3mf> [figur-cache.bin]
 *
 * Warum im Sockel: Die Kristallkugel ist nur Ø ≈ 35 mm, der Kelch darunter an der dünnsten Stelle Ø ≈ 15 mm.
 * Eine GU10 (oben Ø 48,2, mit Fassung 64 mm lang) passt dort nicht hinein, ohne Hände, Finger und Bart wegzuschneiden.
 * Deshalb sitzt die GU10 senkrecht im Sockel und leuchtet von unten in die Figur:
 *  - Hohlraum im Fuß der Figur (Ø 50,4) → 45°-Kegel → Lichtschacht Ø 10 durch den Kelch → hohle Kugel (Wand 2 mm).
 *  - Die Außenseite der Figur bleibt unverändert, auch der Bart.
 *  - Große Öffnung unten: die ganze Bodenplatte (Schnapphaken). Fassung + Lampe sitzen auf der Platte und werden mit ihr eingesetzt.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import Module, { type Manifold } from 'manifold-3d';
import { parseFile } from '../src/io/parse';
import { repair } from '../src/mesh/repair';
import { basePlate } from '../src/connect/connectors';
import { to3MFMulti } from '../src/io/export';
import type { IndexedMesh } from '../src/mesh/types';

const [src, out, cache] = process.argv.slice(2);
if (!src || !out) { console.error('Aufruf: gandalf-lamp.ts <Gandalf_Crystal.3mf> <Ausgabe.3mf> [cache.bin]'); process.exit(1); }
const w = await Module(); w.setup();
const toIndexed = (m: Manifold): IndexedMesh => {
  const mesh = m.getMesh(), np = mesh.numProp, nv = mesh.numVert, pos = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = mesh.vertProperties[i * np + k];
  return { positions: pos, indices: new Uint32Array(mesh.triVerts) };
};

// ---------- Figur laden und reparieren (≈ 50 s) ----------
let fm: IndexedMesh;
if (cache && existsSync(cache)) {
  const raw = readFileSync(cache), [np, ni] = new Uint32Array(raw.buffer, raw.byteOffset, 2);
  fm = { positions: new Float32Array(raw.buffer.slice(raw.byteOffset + 8, raw.byteOffset + 8 + np * 4)), indices: new Uint32Array(raw.buffer.slice(raw.byteOffset + 8 + np * 4, raw.byteOffset + 8 + np * 4 + ni * 4)) };
} else {
  const buf = readFileSync(src);
  const objs = parseFile('g.3mf', buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const main = (objs[0].parts ?? []).find((p) => p.type !== 'negative_part')?.mesh ?? objs[0].mesh;
  fm = repair(main, w, (m) => console.log('  ..', m)).mesh;
  if (cache) writeFileSync(cache, Buffer.concat([Buffer.from(new Uint32Array([fm.positions.length, fm.indices.length]).buffer), Buffer.from(fm.positions.buffer), Buffer.from(fm.indices.buffer)]));
}
const fig = new w.Manifold(new w.Mesh({ numProp: 3, vertProperties: fm.positions, triVerts: fm.indices }));
if (fig.status() !== 'NoError') throw new Error('Figur nicht geschlossen: ' + fig.status());

// ---------- Maße ----------
const AX: [number, number] = [128.5, 107.9];       // Achse durch Kugel und Kelch (aus den Negativteilen der 3MF)
const ORB: [number, number, number] = [128.5, 107.9, 78]; const ORB_R = 17.5; // gemessene Kristallkugel
const GU10 = { sockD: 28, sockH: 16, total: 64, topD: 48.2, neckD: 36 }; // Jens' Fassung + Lampe (gemessen)
const BULB_TOP = 9.5;     // Oberkante Lampe (mm über Figur-Unterseite)
const CLR = 0.6;          // Luft rund um die Lampe
const SHAFT_R = 5;        // Lichtschacht durch den Kelch
const ORB_WALL = 2;       // Wand der hohlen Kugel (lichtdurchlässig)
const PLATE_T = 3, POST = 9; // Bodenplatte, Fassungshalter-Sockel (Kabelfenster)
const sockBottom = BULB_TOP - GU10.total;              // Unterkante Fassung
const z0 = sockBottom - POST - PLATE_T;                // Unterkante Sockel = Druckbett
const cyl = (h: number, r1: number, r2: number, n = 96) => w.Manifold.cylinder(h, r1, r2, n);
console.log(`Sockelhöhe ${(-z0).toFixed(1)} mm, Gesamthöhe ${(172.8 - z0).toFixed(1)} mm`);

// ---------- Lichtweg in der Figur (nur innen) ----------
const rCav = GU10.topD / 2 + CLR + 0.3;
const cav = cyl(BULB_TOP + 0.5 + 1, rCav, rCav).translate([0, 0, -1]);
const coneH = rCav - SHAFT_R;
const cone = cyl(coneH, rCav, SHAFT_R).translate([0, 0, BULB_TOP + 0.5]);
const shaft = cyl(ORB[2] - (BULB_TOP + 0.5 + coneH) + 1, SHAFT_R, SHAFT_R, 48).translate([0, 0, BULB_TOP + 0.5 + coneH - 0.5]);
const ri = ORB_R - ORB_WALL;
// Tropfenform: Kugel + 45°-Spitze oben, auf Kugelhöhe abgeschnitten (kleine flache Decke Ø ≈ 15 mm überbrückt der Drucker)
const orbIn = w.Manifold.hull([w.Manifold.sphere(ri, 96), w.Manifold.sphere(0.4, 8).translate([0, 0, ri * Math.SQRT2 - 0.4])]).trimByPlane([0, 0, -1], -(ri - 2)).translate([0, 0, ORB[2]]);
const light = w.Manifold.union([cav, cone, shaft]).translate([AX[0], AX[1], 0]).add(orbIn.translate([ORB[0], ORB[1], 0]));

// Prüfen: Lichtweg darf nirgends durch die Außenhaut gehen (Wand ≥ 2 mm)
const grown = w.Manifold.union([cyl(BULB_TOP + 0.5, rCav + 2, rCav + 2).translate([AX[0], AX[1], 0.6]), cyl(coneH, rCav + 2, SHAFT_R + 2).translate([AX[0], AX[1], BULB_TOP + 0.5]),
  cyl(ORB[2] - (BULB_TOP + 0.5 + coneH), SHAFT_R + 2, SHAFT_R + 2, 48).translate([AX[0], AX[1], BULB_TOP + 0.5 + coneH]), orbIn.translate([ORB[0], ORB[1], 0]).add(w.Manifold.sphere(ri + 1.6, 96).translate(ORB)).add(w.Manifold.cylinder(1.6, 7.5, 7.5, 48).translate([ORB[0], ORB[1], ORB[2] + ri - 2]))]);
const leakM = grown.subtract(fig), leak = leakM.volume();
for (const c of leakM.decompose()) if (c.volume() > 0.5) { const b = c.boundingBox(); console.log('  dünn bei', b.min.map((v) => v.toFixed(1)).join(','), '…', b.max.map((v) => v.toFixed(1)).join(','), c.volume().toFixed(1), 'mm³'); }
console.log('Körper der Figur:', fig.decompose().length);
console.log(`Wandprüfung: ${leak.toFixed(1)} mm³ des um 2 mm (Kugel 1,6 mm) vergrößerten Lichtwegs liegen außerhalb der Figur`);

// ---------- Sockel unter der Figur ----------
const foot = fig.slice(0.3).add(fig.slice(1.5)).add(fig.slice(3)).hull();
const F = foot.offset(3, 'Round', 2, 64);
const plinth = F.extrude(-z0 + 0.4).translate([0, 0, z0]);
const pr = basePlate(w, plinth, { t: PLATE_T, cavity: -z0 - PLATE_T - 3, wall: 4, hooks: 4, L: 12, y: 0.7, beta: 70, cableD: 7, exit: 1, c: 0.3, join: 'snap', roof: true });
if (pr.warn) console.log('Hinweis Bodenplatte:', pr.warn);
// Öffnung von der Sockeldecke in den Figur-Hohlraum (Lampe wird von unten eingeschoben)
const throughTop = cyl(-z0 + 2, rCav, rCav).translate([AX[0], AX[1], z0 + PLATE_T + 1]);
// Lüftung: 6 Schlitze hinten im Sockel (unterhalb der Dachschräge)
const fb = F.bounds();
const vents: Manifold[] = [];
for (let i = 0; i < 6; i++) vents.push(w.Manifold.cube([3, 30, 22]).translate([AX[0] - 22.5 + i * 8 - 1.5, fb.max[1] - 20, z0 + PLATE_T + 14]));
let model = pr.model.add(fig).subtract(w.Manifold.union([light, throughTop, ...vents]));

// ---------- Bodenplatte mit Fassungshalter ----------
// basePlate legt die Platte neben den Sockel: zurückschieben (Platte = Sockelumriss − 1,6 − 0,3 mm Spiel)
const pb = pr.plate.boundingBox();
const ri2 = GU10.sockD / 2 + 0.3, ro = ri2 + 2.4;
let holder = cyl(POST + 12, ro, ro).translate([0, 0, PLATE_T - 0.01]);
holder = holder.subtract(cyl(12 + 1, ri2, ri2).translate([0, 0, PLATE_T + POST]));                    // Tasche für die Fassung (12 von 16 mm)
holder = holder.subtract(cyl(POST + 1, ri2 - 2, ri2 - 2).translate([0, 0, PLATE_T]));                 // Raum unter der Fassung für die Anschlüsse
holder = holder.subtract(w.Manifold.cube([14, ro + 2, POST - 1]).translate([-7, 0, PLATE_T]));         // Kabelfenster nach hinten (+Y)
for (let k = 0; k < 3; k++) {                                                                       // Klemmrippen
  const a = (k * 120 + 90) * Math.PI / 180;
  holder = holder.add(cyl(12, 0.9, 0.9, 16).translate([Math.cos(a) * (ri2 + 0.4), Math.sin(a) * (ri2 + 0.4), PLATE_T + POST]));
}
// Kabelbinder-Brücke vor dem Ausgang (Zugentlastung)
const relief = w.Manifold.cube([16, 4, 6]).subtract(w.Manifold.cube([10, 6, 4]).translate([3, -1, -0.01])).translate([-8, ro + 6, PLATE_T - 0.01]);
const plateLocal = pr.plate.translate([fb.min[0] + 1.9 - pb.min[0], 0, 0]);
const plate = plateLocal.add(holder.add(relief).translate([AX[0], AX[1], z0]));

// ---------- Kontrolle: Lampe (Geist) muss frei sitzen ----------
const ghost = w.Manifold.union([cyl(GU10.sockH, GU10.sockD / 2, GU10.sockD / 2), cyl(GU10.total - GU10.sockH, GU10.neckD / 2, GU10.topD / 2).translate([0, 0, GU10.sockH])]).translate([AX[0], AX[1], sockBottom]);
const clash = ghost.intersect(model).volume();
const plateClash = ghost.trimByPlane([0, 0, 1], sockBottom + 12.2).intersect(plate).volume(); // oberhalb der Tasche darf nichts im Weg sein
console.log(`Lampe ↔ Figur/Sockel: ${clash.toFixed(2)} mm³ Überschneidung, Lampe ↔ Platte (über der Tasche): ${plateClash.toFixed(2)} mm³`);
console.log(`Figur+Sockel: ${(model.volume() / 1000).toFixed(0)} cm³, Platte ${(plate.volume() / 1000).toFixed(1)} cm³, Körper: ${model.decompose().length} / ${plate.decompose().length}`);

// Auf Druckbett (z = 0) stellen, Platte neben den Sockel legen
const zUp = -z0;
const mOut = model.translate([0, 0, zUp]);
const pbb = plate.boundingBox();
const pOut = plate.translate([fb.max[0] + 15 - pbb.min[0], 0, zUp]);
const bb = mOut.boundingBox();
console.log('Figur+Sockel Größe', bb.max.map((v, i) => (v - bb.min[i]).toFixed(1)).join(' × '));
writeFileSync(out, to3MFMulti([{ mesh: toIndexed(mOut), name: 'Gandalf mit GU10-Sockel' }, { mesh: toIndexed(pOut), name: 'Bodenplatte mit GU10-Halter' }]));
writeFileSync(out.replace(/\.3mf$/, '-geist.3mf'), to3MFMulti([{ mesh: toIndexed(ghost.translate([0, 0, zUp])), name: 'GU10 (nicht drucken)' }]));
console.log('geschrieben', out);

// ---------- Schnittbild (XZ durch die Lampenachse, YZ seitlich) für die Kontrolle ----------
console.log(`Platte ↔ Sockel (eingesetzt): ${plate.intersect(model).volume().toFixed(1)} mm³ (nur Haken in den Rastnuten erlaubt)`);
const sec = (m: Manifold, axis: 'x' | 'y') => {
  // Ebene durch die Achse: für y-Schnitt um X drehen, für x-Schnitt um Y drehen
  // erst dünne Scheibe ausschneiden (spart Speicher), dann drehen und schneiden
  const slab = axis === 'y' ? w.Manifold.cube([400, 2, 600]).translate([-100, AX[1] - 1, -300]) : w.Manifold.cube([2, 400, 600]).translate([AX[0] - 1, -100, -300]);
  const r0 = m.intersect(slab);
  const r = axis === 'y' ? r0.rotate([-90, 0, 0]) : r0.rotate([0, 90, 0]);
  const cs = axis === 'y' ? r.slice(-AX[1]) : r.slice(-AX[0]);
  return cs.toPolygons() as number[][][];
};
const svg = (axis: 'x' | 'y') => {
  const items: [Manifold, string][] = [[model, '#d9a840'], [plate, '#5aa9e6'], [ghost, '#ffd84d']];
  const paths = items.map(([m, col]) => sec(m, axis).map((p) => `<path d="M${p.map((q) => axis === 'y' ? `${q[0].toFixed(2)},${(-q[1]).toFixed(2)}` : `${q[1].toFixed(2)},${(-q[0]).toFixed(2)}`).join('L')}Z" fill="${col}" fill-opacity="${col === '#ffd84d' ? 0.55 : 0.9}" stroke="#222" stroke-width=".25" fill-rule="evenodd"/>`).join('')).join('');
  return paths;
};
const html = `<html><body style="margin:0;background:#fff;font:14px sans-serif">
<div style="display:flex;gap:10px"><div><b>Schnitt von vorn (durch Lampenachse)</b><svg width="820" height="1240" viewBox="55 -180 150 255">${svg('y')}</svg></div>
<div><b>Schnitt von der Seite</b><svg width="820" height="1240" viewBox="60 -180 150 255">${svg('x')}</svg></div></div>
<p>gelb: GU10 (nicht drucken) · braun: Figur mit Sockel · blau: Bodenplatte mit Fassungshalter</p></body></html>`;
writeFileSync(out.replace(/\.3mf$/, '-schnitt.html'), html);
// Lüftungsschlitze müssen innen im Hohlraum ankommen
const ventOpen = vents.filter((v) => v.intersect(pr.model.subtract(fig)).volume() < v.volume() - 1).length;
console.log(`Lüftungsschlitze offen: ${ventOpen} von ${vents.length}`);
