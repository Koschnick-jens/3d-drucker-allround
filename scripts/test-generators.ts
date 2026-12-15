// Prüft alle Generatoren in Node: gültige, geschlossene Körper mit Volumen.
import Module from 'manifold-3d';
import { readFileSync } from 'node:fs';
const w = await Module(); w.setup();
// Schrift für Node: fetch auf Datei umbiegen
const fontPath = new URL('../node_modules/@fontsource/roboto/files/roboto-latin-700-normal.woff', import.meta.url);
const { GENS, setFontSource } = await import('../src/generator/parts');
setFontSource(async () => { const b = readFileSync(fontPath); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; });
for (const g of GENS) {
  if ((g as any).image) { console.log(g.id.padEnd(8), "übersprungen (braucht Bild)"); continue; }
  const p = Object.fromEntries(g.params.map((x) => [x.key, x.def]));
  const t = Object.fromEntries((g.text ?? []).map((x) => [x.key, x.def]));
  const m = await g.build(w as any, p, t);
  const bb = m.boundingBox();
  if (m.status() !== 'NoError' || !(m.volume() > 0)) { console.error('FEHLER', g.id, m.status(), m.volume()); process.exitCode = 1; }
  console.log(g.id.padEnd(8), 'status', m.status(), 'genus', m.genus(), 'vol', m.volume().toFixed(0), 'tris', m.numTri(), 'bb', bb.min.map((v: number) => v.toFixed(1)).join(','), '→', bb.max.map((v: number) => v.toFixed(1)).join(','));
}
