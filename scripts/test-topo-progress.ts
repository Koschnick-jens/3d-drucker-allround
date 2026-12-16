// Fortschrittsschätzung der Topologie-Optimierung (src/topo/progress.ts) – Werte aus dem Oberarm-Lauf vom 16.12.2026:
// Zielmasse 35 %, 51 Iterationen, ca. 10 s je Iteration.
import { estimate, expectedIterations, fmtDuration } from '../src/topo/progress';

let bad = 0;
const check = (name: string, ok: boolean, info: unknown) => { if (!ok) bad++; console.log(ok ? 'OK    ' : 'FEHLER', name, JSON.stringify(info)); };

check('35 % → ca. 51 Iterationen', Math.abs(expectedIterations(35) - 51) <= 2, expectedIterations(35));
check('Grenze 90 Iterationen', expectedIterations(5) <= 90, expectedIterations(5));
const t0 = 1_000_000;
const tm = { start: t0, firstIt: { it: 1, t: t0 + 60_000 }, lastIt: { it: 26, t: t0 + 60_000 + 25 * 10_000 } };
const mid = estimate('running', 'Optimieren (CalculiX + beso)', 26, 35, tm, t0 + 320_000);
check('Mitte: rund die Hälfte', mid.frac > 0.45 && mid.frac < 0.6, mid);
check('Mitte: Restzeit ca. 25 × 10 s + Glätten', mid.remaining != null && Math.abs(mid.remaining - 270) < 30, mid.remaining);
const mesh = estimate('running', 'Vernetzen (gmsh)', 0, 35, { start: t0 }, t0 + 5000);
check('Vernetzen: kleiner Fortschritt, keine Restzeit', mesh.frac < 0.1 && mesh.remaining === null, mesh);
const end = estimate('running', 'Glaetten und STL erzeugen', 51, 35, tm, t0 + 600_000);
check('Glätten: über 90 %', end.frac >= 0.9 && end.frac < 1, end.frac);
const over = estimate('running', 'Optimieren (CalculiX + beso)', 70, 35, tm, t0 + 900_000);
check('mehr Iterationen als geschätzt: unter 100 %, keine falsche Restzeit', over.frac < 0.95 && over.remaining === null && /länger als geschätzt/.test(over.phase), over);
check('Zeitformat', fmtDuration(42) === '40 s' && fmtDuration(400) === '7 min' && fmtDuration(3900) === '1 h 5 min', [fmtDuration(42), fmtDuration(400), fmtDuration(3900)]);
if (bad) process.exitCode = 1;
