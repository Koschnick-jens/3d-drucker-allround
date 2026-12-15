/**
 * Lage einer Figur erkennen. Viele Modelle sind in Drucklage gespeichert:
 *  – kopfüber (Figur steht auf dem Kopf, der Schwerpunkt liegt nicht über der Unterseite),
 *  – liegend auf einer flachen Rückseite (Büste, Halbrelief): flach im Verhältnis zur Größe.
 * Für jede der 6 Achsrichtungen wird die Auflagefläche (konvexe Hülle der Punkte ganz außen),
 * die ebene Fläche dort und ob der Schwerpunkt darüber liegt (steht stabil) bestimmt.
 * Flache Wandbilder (Relief mit glatter Rückseite, kaum Tiefe) werden extra gemeldet.
 */
import type { IndexedMesh } from '../mesh/types';

type V3 = [number, number, number];
type P2 = [number, number];
export interface StandInfo {
  /** Richtung (nach außen), die nach unten (0,0,-1) gedreht werden soll; null = Lage passt */
  down: V3 | null;
  /** Begründung für Meldungen, z. B. „steht kopfüber“ */
  why: string;
  /** true: Richtung ist eindeutig (kopfüber → automatisch drehen); false: nur Verdacht (liegend → Nutzer wählt die Standfläche) */
  sure: boolean;
  /** flaches Wandbild: kaum Tiefe, große glatte Rückseite – braucht Hinterleuchtung statt Lampe innen */
  wallPicture: boolean;
}

const DIRS: V3[] = [[0, 0, -1], [0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];

function hull(pts: P2[]): P2[] {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: P2[] = [], up: P2[] = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const polyArea = (h: P2[]) => { let A = 0; for (let i = 0; i < h.length; i++) { const a = h[i], b = h[(i + 1) % h.length]; A += a[0] * b[1] - b[0] * a[1]; } return Math.abs(A) / 2; };
/** Punkt in konvexem Polygon (gegen den Uhrzeigersinn) mit Rand `m` mm nach innen */
function insideConvex(h: P2[], p: P2, m = 0) {
  if (h.length < 3) return false;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    if (((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L < m) return false;
  }
  return true;
}

export interface DirStat { d: V3; hullArea: number; flat: number; stable: boolean; height: number }

/** Auflage je Richtung. Schwerpunkt = Volumenschwerpunkt des Netzes. */
export function dirStats(m: IndexedMesh, tol = 1.0): DirStat[] {
  const p = m.positions, ix = m.indices;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[i + k]); hi[k] = Math.max(hi[k], p[i + k]); }
  // Volumenschwerpunkt (Tetraeder zum Ursprung); bei offenen Netzen Ersatz: Flächenschwerpunkt
  let V = 0, cx = 0, cy = 0, cz = 0, Aw = 0, ax = 0, ay = 0, az = 0;
  const flat = DIRS.map(() => 0);
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    const v = (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
    V += v; cx += v * (p[a] + p[b] + p[c]) / 4; cy += v * (p[a + 1] + p[b + 1] + p[c + 1]) / 4; cz += v * (p[a + 2] + p[b + 2] + p[c + 2]) / 4;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const wx = p[c] - p[a], wy = p[c + 1] - p[a + 1], wz = p[c + 2] - p[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) continue;
    Aw += l; ax += l * (p[a] + p[b] + p[c]) / 3; ay += l * (p[a + 1] + p[b + 1] + p[c + 1]) / 3; az += l * (p[a + 2] + p[b + 2] + p[c + 2]) / 3;
    for (let k = 0; k < 6; k++) {
      const d = DIRS[k], axn = d.findIndex((x) => x !== 0), ext = d[axn] > 0 ? hi[axn] : lo[axn];
      if ((nx * d[0] + ny * d[1] + nz * d[2]) / l < 0.97) continue;
      if (Math.abs(p[a + axn] - ext) < tol && Math.abs(p[b + axn] - ext) < tol && Math.abs(p[c + axn] - ext) < tol) flat[k] += l / 2;
    }
  }
  const com: V3 = Math.abs(V) > 1 ? [cx / V, cy / V, cz / V] : [ax / Aw, ay / Aw, az / Aw];
  return DIRS.map((d, k) => {
    const axn = d.findIndex((x) => x !== 0), ext = d[axn] > 0 ? hi[axn] : lo[axn], o = [0, 1, 2].filter((x) => x !== axn);
    const pts: P2[] = [];
    for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i + axn] - ext) < tol) pts.push([p[i + o[0]], p[i + o[1]]]);
    const h = pts.length >= 3 ? hull(pts) : [];
    return { d, hullArea: polyArea(h), flat: flat[k], stable: insideConvex(h, [com[o[0]], com[o[1]]], 1), height: hi[axn] - lo[axn] };
  });
}

export function standInfo(m: IndexedMesh): StandInfo {
  const st = dirStats(m);
  const now = st[0], sides = st.slice(2);
  const others = [st[2].height, st[4].height];
  const ratio = now.height / Math.min(...others);
  // Flaches Wandbild: kaum Tiefe, große glatte Unterseite
  const wallPicture = ratio < 0.3 && now.flat > 0.35 * others[0] * others[1];
  if (wallPicture) return { down: null, why: 'flaches Wandbild', wallPicture, sure: true };
  // Kopfüber / gekippt: steht jetzt nicht stabil, eine andere Richtung schon → die höchste stabile nehmen
  if (!now.stable) {
    const ok = st.slice(1).filter((s) => s.stable && s.hullArea > 0.5 * Math.max(now.hullArea, 1));
    ok.sort((a, b) => b.height - a.height || b.hullArea - a.hullArea);
    if (ok[0] && ok[0].height > now.height * 0.6) return { down: ok[0].d, why: ok[0].d[2] > 0 ? 'steht kopfüber' : 'steht schief auf einer Seite', wallPicture, sure: true };
  }
  // Kopfüber auf der Spitze: oben eine ebene Standfläche, mindestens 4× so groß wie unten (Fuß oben, Kopf unten)
  const top = st[1];
  if (top.flat > 4 * Math.max(now.flat, 1) && top.hullArea > 4 * Math.max(now.hullArea, 1) && top.flat > 0.5 * top.hullArea && top.stable) {
    return { down: top.d, why: 'steht kopfüber', wallPicture, sure: true };
  }
  // Liegt auf flacher Rückseite (Büste, Halbrelief): flach im Verhältnis zur Größe. Welches Ende der Fuß ist,
  // lässt sich aus der Form nicht sicher sagen (Büste: schmaler Sockel unten, breiter Kopf oben) → nur Verdacht.
  if (ratio < 0.55 && now.flat > 500) {
    const best = [...sides].sort((a, b) => b.flat - a.flat || b.hullArea - a.hullArea)[0];
    return { down: best.d, why: 'liegt vermutlich auf der Rückseite (Drucklage)', wallPicture, sure: false };
  }
  return { down: null, why: 'steht richtig', wallPicture, sure: true };
}
