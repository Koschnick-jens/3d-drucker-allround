// Lage-Erkennung im Lampenbau (src/lamp/stand.ts) an einfachen Körpern prüfen.
import Module from 'manifold-3d';
import { standInfo } from '../src/lamp/stand';
import type { IndexedMesh } from '../src/mesh/types';

const w = await Module(); w.setup();
const mesh = (m: InstanceType<typeof w.Manifold>): IndexedMesh => {
  const g = m.getMesh(), pos = new Float32Array(g.numVert * 3);
  for (let i = 0; i < g.numVert; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = g.vertProperties[i * g.numProp + k];
  return { positions: pos, indices: new Uint32Array(g.triVerts) };
};
// Figur: breiter Fuß unten (Scheibe), schmaler Körper darüber
const figure = w.Manifold.cylinder(6, 30, 30, 64).add(w.Manifold.cylinder(100, 10, 6, 48).translate([0, 0, 6]));
const cases: [string, IndexedMesh, (s: ReturnType<typeof standInfo>) => boolean][] = [
  ['stehende Figur', mesh(figure), (s) => s.down === null && !s.wallPicture],
  ['kopfüber', mesh(figure.rotate([180, 0, 0])), (s) => !!s.down && s.down[2] > 0.9 && s.sure],
  ['Wandbild', mesh(w.Manifold.cube([200, 150, 6]).add(w.Manifold.sphere(20, 32).translate([100, 75, 6]).intersect(w.Manifold.cube([200, 150, 20]).translate([0, 0, 6])))), (s) => s.wallPicture],
  ['Würfel', mesh(w.Manifold.cube([40, 40, 40], true)), (s) => s.down === null && !s.wallPicture],
];
let bad = 0;
for (const [name, m, ok] of cases) {
  const s = standInfo(m);
  const pass = ok(s);
  if (!pass) bad++;
  console.log(pass ? 'OK    ' : 'FEHLER', name.padEnd(16), JSON.stringify(s));
}
if (bad) process.exitCode = 1;
