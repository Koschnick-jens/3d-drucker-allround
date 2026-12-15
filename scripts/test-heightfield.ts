import Module from 'manifold-3d';
import { heightfield } from '../src/generator/image3d';
const w = await Module(); w.setup();
const gw = 120, gh = 80, h = new Float32Array(gw * gh);
for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) h[j * gw + i] = 0.8 + 2.2 * (0.5 + 0.5 * Math.sin(i / 7) * Math.cos(j / 5));
for (const s of [{ mirror: true, upright: true, curveDeg: 0 }, { mirror: true, upright: true, curveDeg: 120 }, { mirror: false, upright: false, curveDeg: 0 }]) {
  const m = heightfield(w as any, h, gw, gh, 0.5, s);
  const bb = m.boundingBox();
  if (m.status() !== 'NoError' || !(m.volume() > 0)) { console.error('FEHLER', JSON.stringify(s)); process.exitCode = 1; }
  console.log(JSON.stringify(s), m.status(), 'genus', m.genus(), 'vol', m.volume().toFixed(0), 'tris', m.numTri(), bb.min.map((v: number) => v.toFixed(1)).join(','), '→', bb.max.map((v: number) => v.toFixed(1)).join(','));
}
