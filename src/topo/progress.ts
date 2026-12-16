/**
 * Fortschritt der Topologie-Optimierung schätzen (ohne Änderung am Server).
 * beso nimmt je Iteration ~4 % Masse weg (mass_removal_ratio 0.04), bis die Zielmasse erreicht ist, und braucht
 * danach etwa gleich viele Iterationen zum Einpendeln. Bei 35 % Zielmasse: ln(0,35)/ln(0,96) ≈ 26 → ~51 Iterationen
 * (gemessen am Roboter-Oberarm: 51).
 */
export const MAX_ITER = 90;
const REMOVAL = 0.04;

/** Geschätzte Gesamtzahl der Iterationen für eine Zielmasse in Prozent. */
export function expectedIterations(targetPct: number) {
  const t = Math.min(0.95, Math.max(0.05, targetPct / 100));
  return Math.min(MAX_ITER, Math.max(8, Math.round((2 * Math.log(t)) / Math.log(1 - REMOVAL))));
}

/** Iterationszeitpunkte merken, um die Restzeit zu schätzen. */
export interface Timing { start: number; firstIt?: { it: number; t: number }; lastIt?: { it: number; t: number } }

export interface Progress {
  /** 0..1 */
  frac: number;
  /** Phase für die Anzeige */
  phase: string;
  /** geschätzte Restzeit in Sekunden (null = noch keine Schätzung) */
  remaining: number | null;
  /** verstrichene Zeit in Sekunden */
  elapsed: number;
  /** erwartete Iterationen */
  total: number;
}

/** step = Schritttext vom Server, state = Auftragszustand. */
export function estimate(state: string, step: string, iteration: number, targetPct: number, tm: Timing, now: number): Progress {
  const total = expectedIterations(targetPct);
  const elapsed = Math.max(0, (now - tm.start) / 1000);
  const s = step.toLowerCase();
  let frac = 0, phase = 'Wartet';
  if (state === 'done') { frac = 1; phase = 'Fertig'; }
  else if (state === 'queued') { frac = 0; phase = 'Wartet in der Warteschlange'; }
  else if (/glaett|glätt|stl/.test(s)) { frac = 0.95; phase = 'Glätten und STL erzeugen'; }
  else if (/optimier/.test(s)) {
    const it = Math.max(0, iteration);
    frac = 0.08 + 0.85 * Math.min(0.98, it / total);
    phase = it >= total ? `Optimieren – Iteration ${it} (dauert länger als geschätzt, höchstens ${MAX_ITER})` : `Optimieren – Iteration ${it} von ca. ${total}`;
  } else if (/lager|kraef|kräf|zuordn/.test(s)) { frac = 0.07; phase = 'Lager und Kräfte zuordnen'; }
  else if (/vernetz|gmsh/.test(s)) { frac = 0.04; phase = 'Vernetzen'; }
  else if (/lesen/.test(s)) { frac = 0.02; phase = 'Modell lesen'; }
  else { frac = 0.01; phase = step || 'Startet'; }

  let remaining: number | null = null;
  const a = tm.firstIt, b = tm.lastIt;
  if (/optimier/.test(s) && a && b && b.it > a.it && iteration < total) {
    const perIt = (b.t - a.t) / 1000 / (b.it - a.it);
    const left = Math.max(0, total - iteration);
    remaining = left * perIt + 20; // + Glätten
  }
  return { frac, phase, remaining, elapsed, total };
}

/** „noch ca. 6 min“ / „noch ca. 40 s“ */
export function fmtDuration(sec: number) {
  if (sec < 60) return `${Math.max(5, Math.round(sec / 5) * 5)} s`;
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
