// Startet alle automatischen Tests nacheinander („npm test“). Bricht mit Fehler ab, wenn einer scheitert.
// test-golum.ts und test-supports.ts brauchen eine Modelldatei als Argument und laufen nur von Hand.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const MANUAL = new Set(['test-golum.ts', 'test-supports.ts']);
const tests = readdirSync(new URL('.', import.meta.url)).filter((f) => /^test-.*\.ts$/.test(f) && !MANUAL.has(f)).sort();
const failed = [];
for (const t of tests) {
  const start = Date.now();
  const r = spawnSync(process.execPath, ['--import', 'tsx', `scripts/${t}`], { encoding: 'utf8' });
  const ok = r.status === 0;
  console.log(`${ok ? 'OK    ' : 'FEHLER'} ${t.padEnd(24)} ${((Date.now() - start) / 1000).toFixed(1)} s`);
  if (!ok) { failed.push(t); console.log((r.stdout + r.stderr).split('\n').filter((l) => !/certificate/.test(l)).slice(-15).join('\n')); }
}
console.log(failed.length ? `\n${failed.length} von ${tests.length} Tests fehlgeschlagen: ${failed.join(', ')}` : `\nAlle ${tests.length} Tests bestanden.`);
process.exit(failed.length ? 1 : 0);
