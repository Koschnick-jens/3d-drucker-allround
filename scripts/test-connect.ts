// Prüft alle Verbinder auf einem Testquader (oben und seitlich) und das Teilen mit Passstiften.
import Module from 'manifold-3d';
const w = await Module(); w.setup();
const { CONNS, applyAll, splitWithPins, basePlate, PLATE_DEFAULT } = await import('../src/connect/connectors');
const box = w.Manifold.cube([80, 60, 40]);
let fail = 0;
for (const c of CONNS) {
  const p = Object.fromEntries(c.params.map((x) => [x.key, x.def]));
  for (const [pos, n, where] of [[[40, 30, 40], [0, 0, 1], 'oben'], [[80, 30, 20], [1, 0, 0], 'seite']] as const) {
    const m = applyAll(w, box, [{ id: 1, kind: c.id, p, pos: [...pos], n: [...n] }]);
    const dv = m.volume() - box.volume();
    const ok = m.status() === 'NoError' && (c.op === 'cut' ? dv < 0 : dv > 0);
    if (!ok) fail++;
    const bb = m.boundingBox();
    console.log((ok ? 'ok  ' : 'FEHL'), c.id.padEnd(10), where.padEnd(6), 'ΔV', dv.toFixed(0).padStart(7), 'genus', m.genus(), 'bb', bb.min.map((v: number) => v.toFixed(1)).join(','), '→', bb.max.map((v: number) => v.toFixed(1)).join(','));
  }
}
const torus = w.Manifold.cylinder(30, 40, 40, 64).subtract(w.Manifold.cylinder(32, 20, 20, 64).translate([0, 0, -1]));
for (const axis of [0, 1, 2] as const) {
  const r = splitWithPins(w, torus, { axis, pct: 50, n: 3, d: 5, depth: 6, c: 0.15 });
  const ok = r.combined.status() === 'NoError' && r.parts.length === 2 && r.pinCount > 0;
  if (!ok) fail++;
  console.log(ok ? 'ok  ' : 'FEHL', 'split achse', axis, 'teile', r.parts.length, 'stifte', r.pinCount, r.warn ?? '', 'minZ', r.parts.map((p) => p.boundingBox().min[2].toFixed(2)).join('/'), 'vol', r.parts.map((p) => (p.volume() / 1000).toFixed(1)).join('/'));
}
{
  const foot = w.Manifold.cylinder(60, 40, 30, 96).add(w.Manifold.sphere(25, 64).translate([0, 0, 80]));
  const r = basePlate(w, foot, PLATE_DEFAULT);
  const ok = r.model.status() === 'NoError' && r.plate.status() === 'NoError' && r.hooks === 4 && r.model.volume() < foot.volume();
  if (!ok) fail++;
  console.log(ok ? 'ok  ' : 'FEHL', 'bodenplatte haken', r.hooks, 'platte', (r.plate.volume() / 1000).toFixed(1), 'cm³', r.warn ?? '');
  for (const join of ['screw', 'magnet', 'lip'] as const) {
    const q = basePlate(w, foot, { ...PLATE_DEFAULT, wall: 8, join });
    const ok2 = q.model.status() === 'NoError' && q.plate.status() === 'NoError' && q.model.volume() < r.model.volume() + 1e6 && (join === 'lip' ? q.plate.volume() > r.plate.volume() * 0.5 : q.hooks === 4);
    if (!ok2) fail++;
    console.log(ok2 ? 'ok  ' : 'FEHL', 'bodenplatte', join, 'punkte', q.hooks, 'platte', (q.plate.volume() / 1000).toFixed(2), 'cm³ genus', q.plate.genus(), 'fuß genus', q.model.genus(), q.warn ?? '');
  }
}
if (fail) { console.error(fail, 'Fehler'); process.exit(1); }
