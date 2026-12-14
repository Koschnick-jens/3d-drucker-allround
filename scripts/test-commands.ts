// Prüft Text-Befehle: Verstehen und Ausführen am Quader.
import Module from 'manifold-3d';
import { readFileSync } from 'node:fs';
const w = await Module(); w.setup();
const fontPath = new URL('../node_modules/@fontsource/roboto/files/roboto-latin-700-normal.woff', import.meta.url);
const { setFontSource } = await import('../src/generator/parts');
setFontSource(async () => { const b = readFileSync(fontPath); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; });
const { parseCommands, EXAMPLES } = await import('../src/edit/commands');
const { runSolid, isSolid } = await import('../src/edit/run');
const { triNeighbors, triNormals, grow } = await import('../src/edit/ops');
const toIndexed = (x: any) => { const g = x.getMesh(); return { positions: new Float32Array(g.vertProperties), indices: new Uint32Array(g.triVerts) }; };
let fail = 0;
const { actions, errors } = parseCommands(EXAMPLES.join('\n'));
console.log('Beispiele:', EXAMPLES.length, 'verstanden:', actions.length, 'Fehler:', errors);
for (const a of actions) console.log('  ·', a.label);
if (errors.length) fail++;
const bad = parseCommands('mach was schönes');
if (bad.errors.length !== 1) fail++;
const box = w.Manifold.cube([60, 40, 20]);
const mesh = toIndexed(box);
// Klick oben in der Mitte, Deckfläche ausgewählt
const nrm = triNormals(mesh), nb = triNeighbors(mesh.indices);
let top = -1; for (let t = 0; t < mesh.indices.length / 3; t++) if (nrm[t * 3 + 2] > 0.99) { top = t; break; }
const sel = new Uint8Array(mesh.indices.length / 3); for (const t of grow(mesh, nb, nrm, top, 'angle', 10, 0)) sel[t] = 1;
const ctx = { mesh, click: { pos: [30, 20, 20] as [number, number, number], n: [0, 0, 1] as [number, number, number] }, sel };
for (const a of actions) {
  if (!isSolid(a)) continue;
  try {
    const r = await runSolid(w as any, box, a, ctx);
    const dv = r.volume() - box.volume();
    const ok = r.status() === 'NoError' && !r.isEmpty();
    if (!ok) fail++;
    console.log(ok ? 'ok  ' : 'FEHL', a.label.padEnd(60), 'ΔV', dv.toFixed(0), 'genus', r.genus());
  } catch (e) { fail++; console.log('FEHL', a.label, (e as Error).message); }
}
// Fläche absenken: Volumen muss genau 60*40*2 kleiner werden
const lower = (await runSolid(w as any, box, parseCommands('Fläche 2 mm absenken').actions[0], ctx));
const raise = (await runSolid(w as any, box, parseCommands('Fläche 3 mm anheben').actions[0], ctx));
console.log('absenken ΔV', (lower.volume() - box.volume()).toFixed(1), 'Höhe', lower.boundingBox().max[2], '| anheben Höhe', raise.boundingBox().max[2].toFixed(2));
if (Math.abs(lower.volume() - box.volume() + 4800) > 1 || Math.abs(lower.boundingBox().max[2] - 18) > 0.01 || Math.abs(raise.boundingBox().max[2] - 23) > 0.01) fail++;
// „oben“ ohne Klick: Strahl trifft Deckfläche
const ctx2 = { ...ctx, click: null };
const top2 = await runSolid(w as any, box, parseCommands('Bohrung 6 mm tief 5 oben').actions[0], ctx2);
console.log('Bohrung oben ΔV', (top2.volume() - box.volume()).toFixed(1));
if (Math.abs(top2.volume() - box.volume() + Math.PI * 9 * 5) > 2) fail++;
try { await runSolid(w as any, box, parseCommands('Bohrung 6 mm hier').actions[0], ctx2); fail++; } catch { console.log('ohne Klick: Hinweis kommt'); }
if (fail) { console.error(fail, 'Fehler'); process.exit(1); }
console.log('alles ok');
// Platte mit Bohrung: Deckfläche absenken, Bohrung bleibt (EvenOdd)
{
  const plate = w.Manifold.cube([40, 20, 6]).subtract(w.Manifold.cylinder(10, 3, 3, 32).translate([20, 10, -1]));
  const pm = toIndexed(plate); const pn = triNormals(pm), pnb = triNeighbors(pm.indices);
  let t0 = -1; for (let t = 0; t < pm.indices.length / 3; t++) if (pn[t * 3 + 2] > 0.99) { t0 = t; break; }
  const s2 = new Uint8Array(pm.indices.length / 3); for (const t of grow(pm, pnb, pn, t0, 'angle', 10, 0)) s2[t] = 1;
  const r = await runSolid(w as any, plate, parseCommands('Fläche 1 mm absenken').actions[0], { mesh: pm, click: null, sel: s2 });
  const exp = plate.volume() * 5 / 6;
  console.log('Platte mit Bohrung absenken: V', r.volume().toFixed(1), 'erwartet', exp.toFixed(1), 'genus', r.genus());
  if (Math.abs(r.volume() - exp) > 1 || r.genus() !== 1) { console.error('FEHL'); process.exit(1); }
}
