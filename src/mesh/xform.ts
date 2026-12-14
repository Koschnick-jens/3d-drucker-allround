import type { IndexedMesh } from './types';

/** Skaliert ein Netz um die Mitte seines Begrenzungsquaders (f = 1 → unverändert). */
export function scaleAbout(m: IndexedMesh, f: number, shift: number[] = [0, 0, 0]): IndexedMesh {
  if (Math.abs(f - 1) < 1e-6 && !shift.some((x) => x)) return m;
  const p = m.positions, mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[i + k]); mx[k] = Math.max(mx[k], p[i + k]); }
  const c = [0, 1, 2].map((k) => (mn[k] + mx[k]) / 2);
  const out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) out[i + k] = c[k] + shift[k] + (p[i + k] - c[k]) * f;
  return { positions: out, indices: m.indices };
}

/** Mitte und halbe Kantenlänge des Begrenzungsquaders. */
export function bboxCenter(m: IndexedMesh) {
  const p = m.positions, mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[i + k]); mx[k] = Math.max(mx[k], p[i + k]); }
  return { c: [0, 1, 2].map((k) => (mn[k] + mx[k]) / 2), half: [0, 1, 2].map((k) => (mx[k] - mn[k]) / 2) };
}

/** Für die Vorschau: Ecken hinter Mitte + back (in +Y) auf diese Ebene drücken. */
export function clipBack(m: IndexedMesh, back: number | null): IndexedMesh {
  if (back == null) return m;
  const { c } = bboxCenter(m), lim = c[1] + back, out = new Float32Array(m.positions);
  for (let i = 1; i < out.length; i += 3) if (out[i] > lim) out[i] = lim;
  return { positions: out, indices: m.indices };
}
