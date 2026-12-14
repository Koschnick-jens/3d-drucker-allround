// Prüft Grundkörper, Bohrung und Modell-Operationen.
import Module from 'manifold-3d';
import { readFileSync } from 'node:fs';
const w = await Module(); w.setup();
const fontPath = new URL('../node_modules/@fontsource/roboto/files/roboto-latin-700-normal.woff', import.meta.url);
const { setFontSource } = await import('../src/generator/parts');
setFontSource(async () => { const b = readFileSync(fontPath); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; });
const { SHAPES, shapeLocal, placeShape, modelOp } = await import('../src/edit/cad');
const box = w.Manifold.cube([40, 30, 10]);
let fail = 0;
for (const s of SHAPES) {
  const p = Object.fromEntries(s.params.map((x) => [x.key, x.def]));
  for (const op of ['add', 'sub'] as const) {
    const body = placeShape(await shapeLocal(w as any, s.id, p, 'Ab', op === 'sub' ? 1 : 0), [20, 15, 10], [0, 0, 1], op === 'add' ? 0.2 : (p.z ?? p.d), 0);
    const r = op === 'add' ? box.add(body) : box.subtract(body);
    const dv = r.volume() - box.volume();
    const ok = r.status() === 'NoError' && (op === 'add' ? dv > 0 : dv < 0);
    if (!ok) fail++;
    console.log(ok ? 'ok  ' : 'FEHL', s.id.padEnd(7), op, 'ΔV', dv.toFixed(0), 'genus', r.genus());
  }
}
const ops: any[] = [{ op: 'move', v: [5, 0, 0] }, { op: 'rotate', v: [0, 0, 90] }, { op: 'scale', v: [2, 1, 1] }, { op: 'mirror', axis: 0 }, { op: 'bed' }, { op: 'hollow', wall: 2, drain: 4 }];
for (const o of ops) { const r = modelOp(w as any, box, o); const ok = r.status() === 'NoError' && !r.isEmpty(); if (!ok) fail++; console.log(ok ? 'ok  ' : 'FEHL', o.op.padEnd(7), 'vol', r.volume().toFixed(0), 'genus', r.genus()); }
if (fail) { console.error(fail, 'Fehler'); process.exit(1); }
