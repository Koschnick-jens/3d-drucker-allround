// Baut alle 10 Bodenverbindungen als Testsockel (eckig und rund) und prüft, ob Sockel und Platte entstehen.
import Module from 'manifold-3d';
const w = await Module(); w.setup();
const { GENS } = await import('../src/generator/parts');
let fail = 0;
for (const g of GENS.filter((x) => x.id.startsWith('join-'))) {
  for (const round of [0, 1]) {
    const p: Record<string, number> = Object.fromEntries(g.params.map((q) => [q.key, q.def])); p.round = round;
    try {
      const m = await g.build(w, p, {});
      const parts = m.decompose();
      const ok = m.status() === 'NoError' && parts.length >= 2 && m.volume() > 1000;
      if (!ok) fail++;
      console.log(ok ? 'OK ' : 'XX ', g.id.padEnd(14), round ? 'rund ' : 'eckig', 'Vol', m.volume().toFixed(0), 'Teile', parts.length);
    } catch (e) { fail++; console.log('XX ', g.id, round, (e as Error).message); }
  }
}
console.log(fail ? `${fail} Fehler` : 'alle OK'); process.exit(fail ? 1 : 0);
