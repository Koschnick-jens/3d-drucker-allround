import { readFileSync } from 'node:fs';
import { parseFile } from '../src/io/parse';
import { weld } from '../src/mesh/weld';
import { analyzeSupports } from '../src/supports/analyze';
const buf = readFileSync(process.argv[2]);
const m = weld(parseFile(process.argv[2], buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))[0].mesh);
for (const a of [30, 45]) {
  const t = performance.now();
  const r = analyzeSupports(m, a);
  console.log(`Winkel ${a}: ${(performance.now() - t).toFixed(0)} ms, Inseln ${r.islands.length}, auf Modell ${r.islands.filter(i=>i.onModel).length}, Fläche ${(r.overhangArea/100).toFixed(1)} cm², Spitzen ${r.tips.length} (auf Modell ${r.tips.filter(t=>t.onModel).length}), größte ${r.islands.slice(0,3).map(i=>i.area.toFixed(0)).join('/')} mm²`);
}
