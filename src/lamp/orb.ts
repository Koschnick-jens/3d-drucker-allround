import type { IndexedMesh } from '../mesh/types';

type V3 = [number, number, number];

/** Gefundene Kugel an der Figur (z. B. Kristallkugel in den Händen). */
export interface Orb {
  c: V3;
  r: number;
  /** Anteil der Kugeloberfläche, der im Modell sichtbar ist (0–1) */
  coverage: number;
  /** mittlere Abweichung der Oberfläche von der Kugel (mm) */
  err: number;
  /** Anteil der Kugel unterhalb des Mittelpunkts, der frei liegt (0 = sitzt auf, 1 = schwebt) */
  freeBelow: number;
}

/**
 * Sucht kugelförmige Bereiche der Oberfläche (Hough-Abstimmung über die Flächennormalen):
 * jeder Oberflächenpunkt stimmt für Mittelpunkte entgegen seiner Normalen in Abständen rMin…rMax.
 * Wo viele Punkte im selben Abstand übereinstimmen, liegt eine Kugel. Danach Nachrechnen mit
 * allen Punkten nahe der Kugel (Abweichung, Abdeckung). Liefert die besten Kandidaten, größte Abdeckung zuerst.
 */
export function findOrbs(m: IndexedMesh, opts: { rMin?: number; rMax?: number; samples?: number } = {}): Orb[] {
  const P = m.positions, I = m.indices, nt = I.length / 3;
  let lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]); }
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const rMin = opts.rMin ?? Math.max(4, size * 0.04), rMax = opts.rMax ?? size * 0.3;

  // Flächen, Normalen, Schwerpunkte
  const area = new Float32Array(nt), cen = new Float32Array(nt * 3), nrm = new Float32Array(nt * 3);
  let total = 0;
  for (let t = 0; t < nt; t++) {
    const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    area[t] = l / 2; total += l / 2;
    if (l > 0) { nrm[t * 3] = nx / l; nrm[t * 3 + 1] = ny / l; nrm[t * 3 + 2] = nz / l; }
    for (let k = 0; k < 3; k++) cen[t * 3 + k] = (P[a + k] + P[b + k] + P[c + k]) / 3;
  }
  // Stichprobe nach Fläche (gleichmäßig über die Oberfläche)
  const N = Math.min(opts.samples ?? 40000, nt);
  const pick = new Int32Array(N);
  { let acc = 0, t = 0; const stepA = total / N; let next = stepA * 0.5; for (let i = 0; i < N; i++) { while (t < nt - 1 && acc + area[t] < next) { acc += area[t]; t++; } pick[i] = t; next += stepA; } }
  const sampleArea = total / N;

  // Abstimmung: Gitter für Mittelpunkte (Zelle ~ 1/8 des Radius), Radius in Stufen
  const rStep = Math.max(0.5, (rMax - rMin) / 60);
  const cell = Math.max(0.6, rMin / 4);
  const votes = new Map<string, number>();
  for (let i = 0; i < N; i++) {
    const t = pick[i];
    const px = cen[t * 3], py = cen[t * 3 + 1], pz = cen[t * 3 + 2], nx = nrm[t * 3], ny = nrm[t * 3 + 1], nz = nrm[t * 3 + 2];
    for (let r = rMin; r <= rMax; r += rStep) {
      const key = `${Math.round((px - nx * r) / cell)},${Math.round((py - ny * r) / cell)},${Math.round((pz - nz * r) / cell)},${Math.round((r - rMin) / rStep)}`;
      votes.set(key, (votes.get(key) ?? 0) + 1);
    }
  }
  // Stimmen gewichten: erwartete Stimmen einer vollen Kugel ~ 4πr² / sampleArea
  const cands = [...votes.entries()].map(([k, v]) => {
    const [x, y, z, ri] = k.split(',').map(Number);
    const r = rMin + ri * rStep;
    return { c: [x * cell, y * cell, z * cell] as V3, r, v, frac: v / ((4 * Math.PI * r * r) / sampleArea) };
  }).filter((c) => c.v >= 12).sort((a, b) => b.frac - a.frac).slice(0, 40);

  // Nachrechnen: Punkte nahe der Kugel, deren Normale vom Mittelpunkt weg zeigt; Kugel neu einpassen
  const out: Orb[] = [];
  for (const cd of cands) {
    let c: V3 = cd.c, r = cd.r, inl: number[] = [];
    for (let it = 0; it < 3; it++) {
      const tol = Math.max(0.6, r * 0.08);
      inl = [];
      for (let i = 0; i < N; i++) {
        const t = pick[i];
        const dx = cen[t * 3] - c[0], dy = cen[t * 3 + 1] - c[1], dz = cen[t * 3 + 2] - c[2];
        const d = Math.hypot(dx, dy, dz);
        if (Math.abs(d - r) > tol || d === 0) continue;
        if ((dx * nrm[t * 3] + dy * nrm[t * 3 + 1] + dz * nrm[t * 3 + 2]) / d < 0.8) continue;
        inl.push(t);
      }
      if (inl.length < 10) break;
      // Mittelpunkt: Mittel aus (Punkt − r·Normale), Radius: mittlerer Abstand
      let sx = 0, sy = 0, sz = 0;
      for (const t of inl) { sx += cen[t * 3] - nrm[t * 3] * r; sy += cen[t * 3 + 1] - nrm[t * 3 + 1] * r; sz += cen[t * 3 + 2] - nrm[t * 3 + 2] * r; }
      c = [sx / inl.length, sy / inl.length, sz / inl.length];
      let sr = 0; for (const t of inl) sr += Math.hypot(cen[t * 3] - c[0], cen[t * 3 + 1] - c[1], cen[t * 3 + 2] - c[2]);
      r = sr / inl.length;
    }
    if (inl.length < 10) continue;
    let se = 0, below = 0, belowFree = 0;
    for (const t of inl) se += Math.abs(Math.hypot(cen[t * 3] - c[0], cen[t * 3 + 1] - c[1], cen[t * 3 + 2] - c[2]) - r);
    // freie Unterseite: Anteil der Stichproben-Inlier unterhalb der Mitte im Verhältnis zur Halbkugel
    for (const t of inl) if (cen[t * 3 + 2] < c[2]) below++;
    belowFree = Math.min(1, (below * sampleArea) / (2 * Math.PI * r * r));
    const coverage = Math.min(1, (inl.length * sampleArea) / (4 * Math.PI * r * r));
    const err = se / inl.length;
    if (coverage < 0.3 || err > r * 0.05) continue;
    if (out.some((o) => Math.hypot(o.c[0] - c[0], o.c[1] - c[1], o.c[2] - c[2]) < Math.max(o.r, r) * 0.5)) continue;
    out.push({ c, r, coverage, err, freeBelow: belowFree });
  }
  return out.sort((a, b) => b.coverage * b.r - a.coverage * a.r);
}
