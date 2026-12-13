import type { IndexedMesh } from '../mesh/types';

export type Use = 'deko' | 'mechanik';
export type LoadAxis = 'none' | 'x' | 'y' | 'z';

export interface OrientCandidate {
  up: [number, number, number]; // Modellrichtung, die nach oben (+Z) zeigen soll
  rot: number[]; // 3x3 Rotationsmatrix (zeilenweise)
  overhang: number; // mm² Fläche > Überhangwinkel, die Stützen braucht
  contact: number; // mm² Auflagefläche auf dem Bett
  height: number; // mm
  footprint: number; // mm² Grundfläche (Bounding-Box XY)
  score: number;
  label: string;
}

function dirs(): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
    if (!x && !y && !z) continue;
    const l = Math.hypot(x, y, z);
    out.push([x / l, y / l, z / l]);
  }
  return out;
}

/** Rotation, die Vektor u auf +Z dreht (Rodrigues). */
export function rotToZ(u: [number, number, number]): number[] {
  const [x, y, z] = u;
  if (z > 0.999999) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  if (z < -0.999999) return [1, 0, 0, 0, -1, 0, 0, 0, -1];
  // Achse k = u × z, Winkel θ
  const kx = y, ky = -x; // (x,y,z)×(0,0,1) = (y, -x, 0)
  const s = Math.hypot(kx, ky), c = z;
  const ax = kx / s, ay = ky / s;
  const t = 1 - c;
  return [
    t * ax * ax + c, t * ax * ay, s * ay,
    t * ax * ay, t * ay * ay + c, -s * ax,
    -s * ay, s * ax, c,
  ];
}

export function applyRot(m: IndexedMesh, r: number[]): IndexedMesh {
  const p = m.positions, out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    out[i] = r[0] * x + r[1] * y + r[2] * z;
    out[i + 1] = r[3] * x + r[4] * y + r[5] * z;
    out[i + 2] = r[6] * x + r[7] * y + r[8] * z;
  }
  return { positions: out, indices: m.indices };
}

const LABEL = (u: number[]) => {
  const n = (v: number, a: string) => (v > 0.5 ? '+' + a : v < -0.5 ? '−' + a : '');
  const parts = [n(u[0], 'X'), n(u[1], 'Y'), n(u[2], 'Z')].filter(Boolean);
  return parts.join(' ') + ' nach oben';
};

/**
 * Bewertet 26 Ausrichtungen. Kriterien:
 * - Überhangfläche (Stützen = Material, Zeit, Spuren auf der Oberfläche)
 * - Auflagefläche (Haftung, Kippgefahr)
 * - Höhe (Druckzeit, Wackeln)
 * - Mechanik: Hauptlast soll entlang der Schichten (in XY) laufen, nie quer zu den Schichten (Z)
 */
export function findOrientations(m: IndexedMesh, use: Use, load: LoadAxis, overhangDeg = 45): OrientCandidate[] {
  const p = m.positions, ix = m.indices;
  const nt = ix.length / 3;
  const nx = new Float32Array(nt), ny = new Float32Array(nt), nz = new Float32Array(nt), area = new Float32Array(nt);
  let totalArea = 0;
  for (let t = 0; t < nt; t++) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const l = Math.hypot(cx, cy, cz) || 1;
    nx[t] = cx / l; ny[t] = cy / l; nz[t] = cz / l; area[t] = l / 2; totalArea += l / 2;
  }
  const cosO = Math.cos((overhangDeg * Math.PI) / 180);
  const nv = p.length / 3;
  const proj = new Float32Array(nv);
  const res: OrientCandidate[] = [];
  for (const u of dirs()) {
    let mn = Infinity, mx = -Infinity;
    for (let i = 0; i < nv; i++) { const h = p[i * 3] * u[0] + p[i * 3 + 1] * u[1] + p[i * 3 + 2] * u[2]; proj[i] = h; if (h < mn) mn = h; if (h > mx) mx = h; }
    let overhang = 0, contact = 0;
    for (let t = 0; t < nt; t++) {
      const d = nx[t] * u[0] + ny[t] * u[1] + nz[t] * u[2];
      if (d >= -cosO) continue;
      const lo = Math.min(proj[ix[t * 3]], proj[ix[t * 3 + 1]], proj[ix[t * 3 + 2]]);
      if (lo - mn < 0.25) { if (d < -0.985) contact += area[t]; }
      else overhang += area[t];
    }
    const rot = rotToZ(u);
    // Grundfläche über rotierte XY-Ausdehnung (Stichprobe reicht)
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const step = Math.max(1, Math.floor(nv / 20000));
    for (let i = 0; i < nv; i += step) {
      const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
      const rx = rot[0] * x + rot[1] * y + rot[2] * z, ry = rot[3] * x + rot[4] * y + rot[5] * z;
      if (rx < x0) x0 = rx; if (rx > x1) x1 = rx; if (ry < y0) y0 = ry; if (ry > y1) y1 = ry;
    }
    const height = mx - mn;
    const footprint = (x1 - x0) * (y1 - y0);
    // Score: kleiner ist besser, normiert auf Gesamtfläche
    const ov = overhang / totalArea;
    const ct = Math.min(contact / Math.max(footprint, 1), 1);
    const slender = height / Math.sqrt(Math.max(footprint, 1));
    let score = use === 'deko'
      ? ov * 100 + (ct < 0.05 ? 6 : 0) + Math.max(0, slender - 3) * 4 + height * 0.01
      : ov * 150 + (1 - ct) * 25 + Math.max(0, slender - 2) * 8 + height * 0.03;
    if (u[2] > 0.99) score -= 0.5; // bei Gleichstand die Lage aus dem CAD bevorzugen
    if (use === 'mechanik' && load !== 'none') {
      const la = load === 'x' ? [1, 0, 0] : load === 'y' ? [0, 1, 0] : [0, 0, 1];
      const along = Math.abs(la[0] * u[0] + la[1] * u[1] + la[2] * u[2]); // 1 = Last quer zu den Schichten
      score += along * 60;
    }
    res.push({ up: u, rot, overhang, contact, height, footprint, score, label: LABEL(u) });
  }
  res.sort((a, b) => a.score - b.score);
  return res;
}

/** Dreiecke, die in einer Ausrichtung Stützen brauchen (für die Vorschau). */
export function overhangTris(m: IndexedMesh, overhangDeg = 45): Uint32Array {
  const p = m.positions, ix = m.indices;
  let mn = Infinity;
  for (let i = 2; i < p.length; i += 3) if (p[i] < mn) mn = p[i];
  const cosO = Math.cos((overhangDeg * Math.PI) / 180);
  const out: number[] = [];
  for (let t = 0; t < ix.length / 3; t++) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const cz = ux * vy - uy * vx, l = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, cz) || 1;
    if (cz / l < -cosO && Math.min(p[a + 2], p[b + 2], p[c + 2]) - mn > 0.25) out.push(t);
  }
  return Uint32Array.from(out);
}
