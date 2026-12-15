/** Lampenbau: gemeinsame Typen, Ebenen und kleine Helfer (ohne Zustand). */
import type { Manifold } from 'manifold-3d';
import type { LightDef, Bulb, StripType, Volt } from './data';
import type { SurfPt } from './surface';

export type V3 = [number, number, number];
/** Erzeugen mit geänderter Planung noch einmal starten (z. B. Sockel statt Platte im Fuß) */
export class Retry extends Error {}
export type Mat4 = Parameters<Manifold['transform']>[0];
export const fmt = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface Light { id: number; def: LightDef; bulb: Bulb; pos: V3; n: V3; sink: number; cut: boolean; cable: boolean; /** im Sockel, leuchtet von unten durch ein Lichtfenster in die Figur */ base?: boolean; check?: string[]; level?: 'ok' | 'warn' | 'error'; gap?: number; dims: { sockD: number; sockH: number; bulbD: number; bulbL: number; colD: number; colH: number }; /** ersetzt eine gedruckte Kugel der Figur (Kugel wird entfernt, Glaskolben sitzt an ihrer Stelle) */ orb?: { c: V3; r: number }; /** Lampenplatz aus den Negativteilen der 3MF: Figur nur mit den Negativteilen schneiden, nichts zusätzlich */ prep?: boolean; meas?: { h: number; free: number; per: number; need: number; mat: boolean }[] }
export type StripMode = 'wall' | 'chan' | 'out';
export const STRIP_MODES: { id: StripMode; name: string }[] = [
  { id: 'wall', name: 'innen an der Wand, mit Führung (Figur wird ausgehöhlt)' },
  { id: 'chan', name: 'Kanal innen, 1,2 mm unter der Oberfläche (massive Figur)' },
  { id: 'out', name: 'offene Nut außen (2,5 mm, mit Diffusor)' },
];
export type LayerKey = 'figur' | 'sockel' | 'rohr' | 'platte' | 'saeule' | 'fassung' | 'leucht' | 'streifen' | 'schacht' | 'schalter' | 'buchse' | 'esp' | 'mess';
export const LAYER_COL: Record<LayerKey, number> = { figur: 0xd9a840, sockel: 0xb98cff, rohr: 0xff5d73, platte: 0x5aa9e6, saeule: 0xffe08a, fassung: 0x9aa3b2, leucht: 0xffd84d, streifen: 0xff9f43, schacht: 0x4fd1c5, schalter: 0x3d9bff, buchse: 0x8fd14f, esp: 0x2fbf71, mess: 0x2fbf71 };
export const LAYERS: { k: LayerKey; name: string; tip: string }[] = [
  { k: 'figur', name: 'Figur', tip: 'die gedruckte Figur' },
  { k: 'sockel', name: 'Sockel', tip: 'Sockel unter der Figur (gedruckt, gehört zur Figur)' },
  { k: 'rohr', name: 'Rohr (Schacht/Kabel)', tip: 'Wand um Einführschacht und Kabelweg – überbrückt Luft zwischen Figur und Boden (gedruckt)' },
  { k: 'platte', name: 'Bodenplatte', tip: 'abnehmbare Bodenplatte (eigenes Teil)' },
  { k: 'saeule', name: 'Lichtsäule', tip: 'Lichtsäule (eigenes Teil)' },
  { k: 'fassung', name: 'Fassung', tip: 'Fassung bzw. Modul – wird nicht gedruckt' },
  { k: 'leucht', name: 'Leuchtmittel', tip: 'Lampe/LED – wird nicht gedruckt' },
  { k: 'streifen', name: 'LED-Streifen', tip: 'LED-Streifen – wird nicht gedruckt' },
  { k: 'schacht', name: 'Einführschacht', tip: 'Öffnung von unten zum Einschieben des Streifens' },
  { k: 'schalter', name: 'Schalter / Touch', tip: 'Schalter oder Touch-Platine – wird nicht gedruckt' },
  { k: 'buchse', name: 'Buchse', tip: 'Strom-Buchse – wird nicht gedruckt' },
  { k: 'esp', name: 'ESP32', tip: 'ESP32-C3 auf dem Halter – wird nicht gedruckt' },
  { k: 'mess', name: 'Messlinien', tip: 'Linien der Messung' },
];
export interface Strip { id: number; def: LightDef; a: V3; b: V3; n: V3; type: StripType; volt: Volt; mode: StripMode; wd: number; path?: SurfPt[] }
export const STRIP_WIDTHS = [5, 8, 10, 12, 15, 16];

/** Drehmatrix (3×3 zeilenweise), die Richtung a auf b dreht – optional nach einer vorhandenen Drehung. */
export function rot3(a: V3, b: V3, prev: number[] | null): number[] {
  // a liegt im aktuellen (schon gedrehten) System; neue Drehung danach anwenden
  const la = Math.hypot(...a), x = a.map((v) => v / la), y = b;
  const v = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const c = x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  let R: number[][];
  if (c < -0.9999) R = [[1, 0, 0], [0, -1, 0], [0, 0, -1]];
  else {
    const K = [[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]];
    const K2 = K.map((r, i) => r.map((_, j) => K[i][0] * K[0][j] + K[i][1] * K[1][j] + K[i][2] * K[2][j]));
    R = [0, 1, 2].map((i) => [0, 1, 2].map((j) => (i === j ? 1 : 0) + K[i][j] + K2[i][j] / (1 + c)));
  }
  const P = prev ? [[prev[0], prev[1], prev[2]], [prev[3], prev[4], prev[5]], [prev[6], prev[7], prev[8]]] : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const out: number[] = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out.push(R[i][0] * P[0][j] + R[i][1] * P[1][j] + R[i][2] * P[2][j]);
  return out;
}

/** Richtung um X/Y kippen (Grad). */
export function tilt(n0: V3, rotDeg: [number, number]): V3 {
  const [ax, ay] = rotDeg.map((a) => (a * Math.PI) / 180);
  let [x, y, z] = n0;
  if (ax) { const c = Math.cos(ax), s2 = Math.sin(ax); [y, z] = [y * c - z * s2, y * s2 + z * c]; }
  if (ay) { const c = Math.cos(ay), s2 = Math.sin(ay); [x, z] = [x * c + z * s2, -x * s2 + z * c]; }
  const n = Math.hypot(x, y, z) || 1; return [x / n, y / n, z / n];
}
