// Baut alle Lampen-Bauformen und prüft, ob Schirm, Sockel und Platte gültige Körper sind.
import Module from 'manifold-3d';
const w = await Module(); w.setup();
const { buildLamp, DEFAULT_SPEC, SURFACES } = await import('../src/lamp/shades');
let fail = 0;
for (const sf of SURFACES) for (const kind of ['table', 'pendant'] as const) {
  const s = { ...DEFAULT_SPEC, surface: sf.id, kind };
  const t0 = Date.now();
  try {
    const p = buildLamp(w, s);
    const parts = [p.shade, p.base, p.plate, p.cap].filter(Boolean) as any[];
    const ok = parts.every((m) => m.status() === 'NoError' && m.volume() > 100);
    if (!ok) fail++;
    console.log(ok ? 'OK ' : 'XX ', sf.id.padEnd(9), kind.padEnd(8), parts.map((m) => (m.volume() / 1000).toFixed(1)).join(' / '), 'cm³', `${Date.now() - t0} ms`, p.warn.join(' | '));
  } catch (e) { fail++; console.log('XX ', sf.id, kind, (e as Error).message); }
}
console.log(fail ? `${fail} Fehler` : 'alle OK'); process.exit(fail ? 1 : 0);
