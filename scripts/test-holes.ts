import Module from 'manifold-3d';
import { findHoles } from '../src/infill/holes';
const w = await Module(); w.setup();
const { Manifold } = w;
let part = Manifold.cube([60, 40, 10]);
for (const [x, y, r] of [[10, 10, 1.6], [50, 10, 1.6], [10, 30, 2.5], [50, 30, 4]]) part = part.subtract(Manifold.cylinder(30, r, r, 48).translate([x, y, -5]));
part = part.add(Manifold.cylinder(15, 6, 6, 48).translate([30, 20, 10]).subtract(Manifold.cylinder(40, 3, 3, 48).translate([30, 20, -5])));
const mm = part.getMesh();
const pos = new Float32Array(mm.numVert * 3); for (let i = 0; i < mm.numVert; i++) for (let k = 0; k < 3; k++) pos[i*3+k] = mm.vertProperties[i*mm.numProp+k];
const t = performance.now();
const r = findHoles(w, { positions: pos, indices: new Uint32Array(mm.triVerts) });
if (r.holes.length !== 5) { console.error('FEHLER: 5 Löcher erwartet, gefunden', r.holes.length); process.exitCode = 1; }
console.log((performance.now()-t).toFixed(0),'ms', r.holes.map(h => `(${h.center.map(v=>v.toFixed(1))}) r=${h.r.toFixed(2)} z ${h.z0.toFixed(1)}–${h.z1.toFixed(1)}`));
