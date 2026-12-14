import type { ManifoldToplevel, Manifold, CrossSection as CS } from 'manifold-3d';
import * as OT from 'opentype.js';
import { brightness, resampleGray, heightfield, maskContours } from './image3d';
type Font = OT.Font;
// ESM-Build (Vite) hat benannte Exporte, der UMD-Build in Node nur default.
const parseFont: typeof OT.parse = (OT as unknown as { parse?: typeof OT.parse }).parse ?? (OT as unknown as { default: typeof OT }).default.parse;

export interface Param { key: string; label: string; min: number; max: number; step: number; def: number; unit?: string }
export interface TextParam { key: string; label: string; def: string }
export interface ImgInput { bitmap: ImageBitmap; blob: Blob; depth?: { data: Uint8Array; width: number; height: number; channels: number } }
export interface Gen {
  id: string; name: string; icon: string; desc: string; tip: string;
  params: Param[]; text?: TextParam[];
  /** Generator braucht ein Foto; „relief“ zusätzlich die KI-Tiefenkarte. */
  image?: 'litho' | 'relief';
  /** Live-Hinweis zu den aktuellen Werten (z. B. Dehnung beim Schnapphaken). */
  note?: (p: Record<string, number>) => { level: 'ok' | 'warn' | 'error'; text: string } | null;
  build: (w: ManifoldToplevel, p: Record<string, number>, t: Record<string, string>, img?: ImgInput) => Promise<Manifold> | Manifold;
}

type V2 = [number, number];
const rrect = (w: ManifoldToplevel, x: number, y: number, r: number): CS => {
  const rr = Math.max(0.01, Math.min(r, x / 2 - 0.01, y / 2 - 0.01));
  return w.CrossSection.square([x - 2 * rr, y - 2 * rr], true).offset(rr, 'Round', 2, 48);
};
const hole = (w: ManifoldToplevel, d: number, h: number) => w.Manifold.cylinder(h, d / 2, d / 2, 40);

/** Evolventen-Zahnrad (Eingriffswinkel 20°). */
export function gearProfile(m: number, z: number, clearance = 0.1): V2[] {
  const a = (20 * Math.PI) / 180, inv = (x: number) => Math.tan(x) - x;
  const rp = (m * z) / 2, rb = rp * Math.cos(a), ra = rp + m - clearance, rf = rp - 1.25 * m;
  const psi = Math.PI / (2 * z) + inv(a) - clearance / rp / 2;
  const th = (r: number) => Math.max(0.002, psi - inv(Math.acos(Math.min(1, rb / r))));
  const rs = Math.max(rb, rf), N = 8, pts: V2[] = [];
  const pol = (r: number, ang: number): V2 => [r * Math.cos(ang), r * Math.sin(ang)];
  for (let k = 0; k < z; k++) {
    const c = (2 * Math.PI * k) / z;
    if (rf < rb) pts.push(pol(rf, c - th(rb)));
    for (let i = 0; i <= N; i++) { const r = rs + ((ra - rs) * i) / N; pts.push(pol(r, c - th(r))); }
    for (let i = N; i >= 0; i--) { const r = rs + ((ra - rs) * i) / N; pts.push(pol(r, c + th(r))); }
    if (rf < rb) pts.push(pol(rf, c + th(rb)));
  }
  return pts;
}

let font: Promise<Font> | null = null;
let fontSource: () => Promise<ArrayBuffer> = () => Promise.reject(new Error('Keine Schrift'));
/** Die Seite setzt die Schriftquelle (Vite-URL), Tests lesen die Datei direkt. */
export const setFontSource = (f: () => Promise<ArrayBuffer>) => { fontSource = f; font = null; };
const loadFont = () => (font ??= fontSource().then((b) => parseFont(b)));

/** Text als 2D-Konturen (mm), Ursprung mittig. */
async function textSection(w: ManifoldToplevel, text: string, size: number): Promise<CS | null> {
  const f = await loadFont();
  const path = f.getPath(text, 0, 0, size);
  const contours: V2[][] = []; let cur: V2[] = []; let last: V2 = [0, 0];
  const push = (p: V2) => { cur.push([p[0], -p[1]]); last = p; };
  for (const c of path.commands) {
    if (c.type === 'M') { if (cur.length > 2) contours.push(cur); cur = []; push([c.x, c.y]); }
    else if (c.type === 'L') push([c.x, c.y]);
    else if (c.type === 'Q') { const s = last; for (let i = 1; i <= 6; i++) { const t = i / 6, u = 1 - t; push([u * u * s[0] + 2 * u * t * c.x1 + t * t * c.x, u * u * s[1] + 2 * u * t * c.y1 + t * t * c.y]); } }
    else if (c.type === 'C') { const s = last; for (let i = 1; i <= 8; i++) { const t = i / 8, u = 1 - t; push([u * u * u * s[0] + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x, u * u * u * s[1] + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y]); } }
    else if (c.type === 'Z') { if (cur.length > 2) contours.push(cur); cur = []; }
  }
  if (cur.length > 2) contours.push(cur);
  if (!contours.length) return null;
  // Positive-Füllregel: Außenkonturen gegen, Löcher im Uhrzeigersinn.
  const area = (c: V2[]) => c.reduce((s, p, i) => { const q = c[(i + 1) % c.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
  const inside = (p: V2, c: V2[]) => { let r = false; for (let i = 0, j = c.length - 1; i < c.length; j = i++) { if ((c[i][1] > p[1]) !== (c[j][1] > p[1]) && p[0] < ((c[j][0] - c[i][0]) * (p[1] - c[i][1])) / (c[j][1] - c[i][1]) + c[i][0]) r = !r; } return r; };
  const fixed = contours.map((c, i) => {
    const depth = contours.reduce((d, o, j) => d + (j !== i && inside(c[0], o) ? 1 : 0), 0);
    const ccw = area(c) > 0;
    return (depth % 2 === 0) === ccw ? c : [...c].reverse();
  });
  const cs = new w.CrossSection(fixed);
  const b = cs.bounds();
  return cs.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2]);
}

/** Rastergröße aus Bildseitenverhältnis, Breite und Auflösung. */
const grid = (img: ImageBitmap, width: number, res: number) => {
  const gw = Math.max(8, Math.round(width / res) + 1), gh = Math.max(8, Math.round((width * img.height) / img.width / res) + 1);
  return { gw, gh, pitch: width / (gw - 1) };
};

export const GENS: Gen[] = [
  { id: 'litho', name: 'Lithophane aus Foto', icon: '🖼️', image: 'litho', desc: 'Foto wird zur Lichtbild-Platte: dunkle Stellen dick, helle dünn. Flach oder gebogen, mit Rahmen. Nach dem Prinzip von lithofun (MIT).', tip: 'Weißes PLA, aufrecht drucken (so ausgegeben), 100 % Infill bzw. 10 Wände, 0,12 mm Schichthöhe, langsam. Gegen Licht halten.',
    params: [{ key: 'w', label: 'Breite', min: 40, max: 250, step: 5, def: 100, unit: 'mm' }, { key: 'tmin', label: 'Min. Dicke', min: 0.4, max: 2, step: 0.1, def: 0.8, unit: 'mm' }, { key: 'tmax', label: 'Max. Dicke', min: 1.5, max: 6, step: 0.1, def: 3, unit: 'mm' },
      { key: 'frame', label: 'Rahmenbreite', min: 0, max: 10, step: 0.5, def: 3, unit: 'mm' }, { key: 'curve', label: 'Biegung', min: 0, max: 180, step: 10, def: 0, unit: '°' }, { key: 'res', label: 'Auflösung', min: 0.15, max: 0.6, step: 0.05, def: 0.3, unit: 'mm' }],
    build: (w, p, _t, img) => {
      if (!img) throw new Error('Bitte zuerst ein Foto wählen.');
      const { gw, gh, pitch } = grid(img.bitmap, p.w, p.res);
      const br = brightness(img.bitmap, gw, gh), h = new Float32Array(gw * gh), fr = Math.round(p.frame / pitch);
      for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
        const k = j * gw + i, edge = fr > 0 && (i < fr || j < fr || i >= gw - fr || j >= gh - fr);
        h[k] = edge ? p.tmax + 0.6 : p.tmin + (1 - br[k]) * (p.tmax - p.tmin);
      }
      return heightfield(w, h, gw, gh, pitch, { mirror: true, upright: true, curveDeg: p.curve });
    } },
  { id: 'relief', name: 'Relief aus Foto (KI-Tiefe)', icon: '🗿', image: 'relief', desc: 'Die KI Depth Anything V2 schätzt die Tiefe im Foto – daraus wird ein Relief zum Hinlegen oder Aufhängen. Läuft im Browser, das Foto wird nicht hochgeladen.', tip: 'Liegend drucken, 0,12–0,16 mm Schichten, 3 Wände, 15 % Infill. Gut mit Farbwechsel nach Höhe (Bambu: „Farbwechsel hinzufügen“).',
    params: [{ key: 'w', label: 'Breite', min: 40, max: 250, step: 5, def: 120, unit: 'mm' }, { key: 'base', label: 'Grundplatte', min: 0.6, max: 6, step: 0.2, def: 2, unit: 'mm' }, { key: 'depth', label: 'Relieftiefe', min: 1, max: 30, step: 0.5, def: 8, unit: 'mm' },
      { key: 'inv', label: 'Tiefe umkehren (0/1)', min: 0, max: 1, step: 1, def: 0 }, { key: 'smooth', label: 'Glätten', min: 0, max: 4, step: 1, def: 1 }, { key: 'res', label: 'Auflösung', min: 0.2, max: 1, step: 0.05, def: 0.4, unit: 'mm' }],
    build: (w, p, _t, img) => {
      if (!img?.depth) throw new Error('Bitte zuerst ein Foto wählen.');
      const { gw, gh, pitch } = grid(img.bitmap, p.w, p.res);
      let d = resampleGray(img.depth.data, img.depth.width, img.depth.height, img.depth.channels, gw, gh);
      for (let s = 0; s < p.smooth; s++) { const o = new Float32Array(d.length); for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { let sum = 0, c = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const x = i + di, y = j + dj; if (x >= 0 && y >= 0 && x < gw && y < gh) { sum += d[y * gw + x]; c++; } } o[j * gw + i] = sum / c; } d = o; }
      const h = new Float32Array(gw * gh);
      for (let k = 0; k < h.length; k++) h[k] = p.base + (p.inv ? 1 - d[k] : d[k]) * p.depth;
      return heightfield(w, h, gw, gh, pitch, { mirror: false, upright: false, curveDeg: 0 });
    } },
  { id: 'contour', name: 'Bild → Ausstecher / Stempel / Schild', icon: '✂️', image: 'litho', desc: 'Umriss aus einem Bild (Logo, Zeichnung, Silhouette): dunkle Flächen werden zur Form, „Breite“ ist die Breite der Form. Art: 0 = Schild/Silhouette, 1 = Stempel (gespiegelt), 2 = Ausstecher, 3 = Schablone.', tip: 'Klare Schwarz-Weiß-Bilder funktionieren am besten. Ausstecher in PLA/PETG, nur für Teig (lebensmittelecht ist FDM nicht dauerhaft). Stempel: Platte auf einen Holzklotz kleben.',
    params: [{ key: 'mode', label: 'Art (0–3)', min: 0, max: 3, step: 1, def: 0 }, { key: 'w', label: 'Breite', min: 20, max: 250, step: 1, def: 80, unit: 'mm' }, { key: 'thr', label: 'Schwelle hell/dunkel', min: 0.1, max: 0.9, step: 0.05, def: 0.5 },
      { key: 'inv', label: 'Umkehren (0/1)', min: 0, max: 1, step: 1, def: 0 }, { key: 'h', label: 'Höhe', min: 0.6, max: 30, step: 0.2, def: 3, unit: 'mm' }, { key: 'base', label: 'Grundplatte', min: 0, max: 6, step: 0.2, def: 0, unit: 'mm' },
      { key: 'wall', label: 'Wand (Ausstecher)', min: 0.8, max: 3, step: 0.1, def: 1.2, unit: 'mm' }, { key: 'res', label: 'Auflösung', min: 0.2, max: 1, step: 0.05, def: 0.4, unit: 'mm' }],
    build: (w, p, _t, img) => {
      if (!img) throw new Error('Bitte zuerst ein Bild wählen.');
      const { gw, gh, pitch } = grid(img.bitmap, p.w, p.res);
      const br = brightness(img.bitmap, gw, gh), mask = new Uint8Array(gw * gh);
      for (let k = 0; k < mask.length; k++) mask[k] = (p.inv ? br[k] > p.thr : br[k] < p.thr) ? 1 : 0;
      let cs = w.CrossSection.evenOdd(maskContours(mask, gw, gh, pitch, p.mode === 1));
      // Treppen glätten und Krümel entfernen
      cs = cs.offset(-pitch * 0.6, 'Round').offset(pitch * 0.6, 'Round').simplify(pitch * 0.15);
      const parts = cs.decompose().filter((c) => c.area() > 16 * pitch * pitch);
      if (!parts.length) throw new Error('Keine Form erkannt – Schwelle ändern oder „Umkehren“ probieren.');
      cs = w.CrossSection.union(parts);
      const b = cs.bounds(), cx = (b.min[0] + b.max[0]) / 2, cy = (b.min[1] + b.max[1]) / 2;
      // Breite = Breite der Form (nicht des ganzen Bildes)
      const sc = p.w / Math.max(1e-6, b.max[0] - b.min[0]);
      cs = cs.translate([-cx, -cy]).scale([sc, sc]);
      const bw = (b.max[0] - b.min[0]) * sc, bh = (b.max[1] - b.min[1]) * sc;
      const plate = (m: number, t: number) => rrect(w, bw + 2 * m, bh + 2 * m, 3).extrude(t);
      if (p.mode === 2) {
        // Ausstecher: nur Außenkonturen, Wand + Kragen
        const outer = w.CrossSection.union(cs.decompose().map((c) => { const polys = c.toPolygons(); const area = (q: V2[]) => Math.abs(q.reduce((s, v, i) => { const n = q[(i + 1) % q.length]; return s + v[0] * n[1] - n[0] * v[1]; }, 0)); return new w.CrossSection([polys.reduce((a, q) => (area(q as V2[]) > area(a as V2[]) ? q : a))]); }));
        const wallCs = outer.offset(p.wall, 'Round').subtract(outer);
        const flange = outer.offset(p.wall + 3, 'Round').subtract(outer).extrude(1.2);
        return wallCs.extrude(Math.max(p.h, 8)).add(flange);
      }
      if (p.mode === 3) return plate(8, Math.max(0.8, p.h)).subtract(cs.extrude(p.h + 2).translate([0, 0, -1]));
      const base = p.mode === 1 ? Math.max(p.base, 3) : p.base;
      const relief = cs.extrude(p.h).translate([0, 0, base]);
      return base > 0 ? plate(p.mode === 1 ? 2 : 4, base).add(relief) : relief;
    } },
  { id: 'layers', name: 'Farbschicht-Bild (HueForge-Art)', icon: '🎨', image: 'litho', desc: 'Foto wird in 2–5 Helligkeitsstufen zerlegt. Jede Stufe liegt höher – mit Farbwechsel nach Höhe entsteht ein mehrfarbiges Bild (dunkel unten, hell oben).', tip: 'Flach drucken, Schichthöhe so wählen, dass „Höhe je Stufe“ ein Vielfaches ist (z. B. 0,2 mm). Farbwechsel-Höhen stehen oben – in Bambu Studio/Orca per Rechtsklick auf die Schicht „Farbwechsel hinzufügen“ oder AMS.',
    params: [{ key: 'w', label: 'Breite', min: 40, max: 250, step: 5, def: 120, unit: 'mm' }, { key: 'levels', label: 'Farben', min: 2, max: 5, step: 1, def: 3 }, { key: 'base', label: 'Grundplatte (Farbe 1)', min: 0.6, max: 4, step: 0.2, def: 1.2, unit: 'mm' },
      { key: 'step', label: 'Höhe je Stufe', min: 0.2, max: 2, step: 0.2, def: 0.6, unit: 'mm' }, { key: 'inv', label: 'Hell unten (0/1)', min: 0, max: 1, step: 1, def: 0 }, { key: 'res', label: 'Auflösung', min: 0.2, max: 0.8, step: 0.05, def: 0.35, unit: 'mm' }],
    note: (p) => ({ level: 'ok', text: 'Farbwechsel: ' + Array.from({ length: p.levels - 1 }, (_, k) => `Farbe ${k + 2} ab ${(p.base + k * p.step).toFixed(2).replace('.', ',')} mm`).join(' · ') }),
    build: (w, p, _t, img) => {
      if (!img) throw new Error('Bitte zuerst ein Foto wählen.');
      const { gw, gh, pitch } = grid(img.bitmap, p.w, p.res);
      const br = brightness(img.bitmap, gw, gh), h = new Float32Array(gw * gh);
      for (let k = 0; k < h.length; k++) { const v = p.inv ? 1 - br[k] : br[k]; const lv = Math.min(p.levels - 1, Math.floor(v * p.levels)); h[k] = p.base + lv * p.step; }
      return heightfield(w, h, gw, gh, pitch, { mirror: false, upright: false, curveDeg: 0 });
    } },
  { id: 'box', name: 'Box mit Deckel', icon: '📦', desc: 'Aufbewahrungsbox mit Stülpdeckel, Ecken gerundet.', tip: 'PLA oder PETG, 3 Wände, 15 % Infill. Deckel liegt mit dem Rand nach oben.',
    params: [{ key: 'w', label: 'Breite', min: 20, max: 250, step: 1, def: 80, unit: 'mm' }, { key: 'd', label: 'Tiefe', min: 20, max: 250, step: 1, def: 60, unit: 'mm' }, { key: 'h', label: 'Höhe', min: 10, max: 200, step: 1, def: 40, unit: 'mm' },
      { key: 't', label: 'Wandstärke', min: 1.2, max: 5, step: 0.2, def: 2, unit: 'mm' }, { key: 'r', label: 'Eckenradius', min: 0, max: 20, step: 1, def: 5, unit: 'mm' }, { key: 'c', label: 'Deckelspiel', min: 0.1, max: 0.6, step: 0.05, def: 0.25, unit: 'mm' }],
    build: (w, p) => {
      const box = rrect(w, p.w, p.d, p.r).extrude(p.h).subtract(rrect(w, p.w - 2 * p.t, p.d - 2 * p.t, Math.max(0.5, p.r - p.t)).extrude(p.h).translate([0, 0, p.t]));
      const lipW = p.w - 2 * p.t - 2 * p.c, lipD = p.d - 2 * p.t - 2 * p.c, lipR = Math.max(0.5, p.r - p.t - p.c);
      const lid = rrect(w, p.w, p.d, p.r).extrude(p.t).add(rrect(w, lipW, lipD, lipR).extrude(6).subtract(rrect(w, lipW - 2 * p.t, lipD - 2 * p.t, Math.max(0.5, lipR - p.t)).extrude(6)).translate([0, 0, p.t]));
      return box.add(lid.translate([p.w + 10, 0, 0])).translate([-(p.w + 10) / 2, 0, 0]);
    } },
  { id: 'bracket', name: 'L-Winkel mit Bohrungen', icon: '📐', desc: 'Befestigungswinkel mit Versteifungsrippe – optional mit Nutführung für 2020-Profile.', tip: 'Liegend auf der breiten Seite drucken, PETG/ASA, 5 Wände, 40 % Gyroid. Last quer zu den Schichten vermeiden.',
    params: [{ key: 'l', label: 'Schenkellänge', min: 15, max: 120, step: 1, def: 40, unit: 'mm' }, { key: 'b', label: 'Breite', min: 8, max: 80, step: 1, def: 20, unit: 'mm' }, { key: 't', label: 'Materialstärke', min: 2, max: 10, step: 0.5, def: 4, unit: 'mm' },
      { key: 'hd', label: 'Lochdurchmesser', min: 2, max: 10, step: 0.1, def: 5.3, unit: 'mm' }, { key: 'n', label: 'Löcher je Schenkel', min: 0, max: 3, step: 1, def: 1 }, { key: 'rib', label: 'Rippe (0/1)', min: 0, max: 1, step: 1, def: 1 }, { key: 'slot', label: '2020-Nutführung (0/1)', min: 0, max: 1, step: 1, def: 1 }],
    build: (w, p) => {
      let m = w.Manifold.cube([p.l, p.b, p.t]).add(w.Manifold.cube([p.t, p.b, p.l]));
      if (p.rib) { const g = Math.min(p.l, p.l) - p.t; const tri = new w.CrossSection([[[p.t, p.t], [p.t + g * 0.7, p.t], [p.t, p.t + g * 0.7]]]); m = m.add(tri.extrude(Math.min(3, p.b / 4)).rotate([90, 0, 0]).translate([0, p.b / 2 + Math.min(3, p.b / 4) / 2, 0])); }
      if (p.slot) { m = m.add(w.Manifold.cube([p.l - p.t - 2, 6, 1.5]).translate([p.t + 1, p.b / 2 - 3, -1.5])).add(w.Manifold.cube([1.5, 6, p.l - p.t - 2]).translate([-1.5, p.b / 2 - 3, p.t + 1])); }
      for (let i = 0; i < p.n; i++) {
        const pos = p.t + ((p.l - p.t) * (i + 1)) / (p.n + 1);
        m = m.subtract(hole(w, p.hd, 20).translate([pos, p.b / 2, -5])).subtract(hole(w, p.hd, 20).rotate([0, 90, 0]).translate([-5, p.b / 2, pos]));
      }
      return p.slot ? m.translate([0, 0, 1.5]) : m;
    } },
  { id: 'gear', name: 'Stirnzahnrad (Evolvente)', icon: '⚙️', desc: 'Zahnrad nach Modul und Zähnezahl, mit Bohrung und optional Abflachung für D-Wellen.', tip: 'PETG, PA oder POM-ähnliche Filamente. 100 % Infill oder 6 Wände, Schichthöhe 0,12–0,16 mm.',
    params: [{ key: 'm', label: 'Modul', min: 0.5, max: 4, step: 0.25, def: 1.5 }, { key: 'z', label: 'Zähne', min: 8, max: 120, step: 1, def: 24 }, { key: 'h', label: 'Dicke', min: 2, max: 40, step: 0.5, def: 8, unit: 'mm' },
      { key: 'bore', label: 'Bohrung', min: 0, max: 30, step: 0.1, def: 5.2, unit: 'mm' }, { key: 'flat', label: 'D-Abflachung (0/1)', min: 0, max: 1, step: 1, def: 1 }, { key: 'cl', label: 'Zahnspiel', min: 0, max: 0.3, step: 0.05, def: 0.1, unit: 'mm' }],
    build: (w, p) => {
      let g = new w.CrossSection([gearProfile(p.m, p.z, p.cl)]).extrude(p.h);
      if (p.bore > 0) {
        let b = hole(w, p.bore, p.h + 2).translate([0, 0, -1]);
        if (p.flat) b = b.subtract(w.Manifold.cube([p.bore, p.bore * 2, p.h + 4]).translate([p.bore / 2 - p.bore * 0.1, -p.bore, -2]));
        g = g.subtract(b);
      }
      return g;
    } },
  { id: 'plate', name: 'Schild mit Text', icon: '🏷️', desc: 'Platte mit erhabenem Text und Befestigungslöchern – ideal mit Farbwechsel.', tip: 'Für zweifarbig: Farbwechsel ab Textbeginn (Höhe = Plattendicke). AMS oder M600.',
    text: [{ key: 'txt', label: 'Text', def: 'KoschiPrint' }],
    params: [{ key: 'w', label: 'Breite', min: 30, max: 250, step: 1, def: 120, unit: 'mm' }, { key: 'h', label: 'Höhe', min: 15, max: 150, step: 1, def: 35, unit: 'mm' }, { key: 't', label: 'Plattendicke', min: 1, max: 8, step: 0.2, def: 2.4, unit: 'mm' },
      { key: 'th', label: 'Texthöhe', min: 0.4, max: 5, step: 0.2, def: 1.2, unit: 'mm' }, { key: 'fs', label: 'Schriftgröße', min: 5, max: 80, step: 1, def: 16, unit: 'mm' }, { key: 'holes', label: 'Löcher (0/2/4)', min: 0, max: 4, step: 2, def: 2 }, { key: 'r', label: 'Eckenradius', min: 0, max: 15, step: 1, def: 4, unit: 'mm' }],
    build: async (w, p, t) => {
      let m = rrect(w, p.w, p.h, p.r).extrude(p.t);
      const ts = await textSection(w, t.txt || ' ', p.fs);
      if (ts) m = m.add(ts.extrude(p.th).translate([0, 0, p.t]));
      const hx = p.w / 2 - 6, hy = p.h / 2 - 6;
      const hs: V2[] = p.holes >= 4 ? [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]] : p.holes >= 2 ? [[-hx, 0], [hx, 0]] : [];
      for (const [x, y] of hs) m = m.subtract(hole(w, 3.4, p.t + 2).translate([x, y, -1])).subtract(w.Manifold.cylinder(1.6, 1.7, 3.2, 32).translate([x, y, p.t - 1.6 + 0.001]));
      return m;
    } },
  { id: 'bearing', name: 'Lagergehäuse', icon: '🛞', desc: 'Gehäuse mit Flansch für Kugellager (Standard 608: 22 × 7 mm).', tip: 'PETG/ASA, 5 Wände. Lagersitz mit 0,1–0,2 mm Übermaß testen.',
    params: [{ key: 'od', label: 'Lager-Außen-Ø', min: 8, max: 60, step: 0.5, def: 22, unit: 'mm' }, { key: 'bw', label: 'Lagerbreite', min: 3, max: 20, step: 0.5, def: 7, unit: 'mm' }, { key: 'fit', label: 'Spiel', min: 0, max: 0.4, step: 0.05, def: 0.15, unit: 'mm' },
      { key: 'wall', label: 'Wandstärke', min: 2, max: 10, step: 0.5, def: 4, unit: 'mm' }, { key: 'fl', label: 'Flanschlänge', min: 0, max: 60, step: 1, def: 52, unit: 'mm' }, { key: 'hd', label: 'Schrauben-Ø', min: 2, max: 8, step: 0.1, def: 4.3, unit: 'mm' }],
    build: (w, p) => {
      const R = p.od / 2 + p.wall, H = p.bw + 1.5;
      let m = w.Manifold.cylinder(H, R, R, 64);
      if (p.fl > 2 * R) m = m.add(rrect(w, p.fl, Math.max(12, p.hd * 3), 3).extrude(4));
      m = m.subtract(hole(w, p.od + 2 * p.fit, p.bw + 0.01).translate([0, 0, H - p.bw])).subtract(hole(w, p.od - 4, H + 2).translate([0, 0, -1]));
      if (p.fl > 2 * R) for (const s of [-1, 1]) m = m.subtract(hole(w, p.hd, 10).translate([s * (p.fl / 2 - p.hd * 1.2), 0, -2]));
      return m;
    } },
  { id: 'clip', name: 'Kabelclip für Profilnut', icon: '🔗', desc: 'Clip, der in die Nut von 2020-Profilen gedrückt wird und Kabel hält.', tip: 'Liegend drucken, PETG oder TPU 95A. 100 % Infill.',
    params: [{ key: 'cd', label: 'Kabelbündel-Ø', min: 2, max: 15, step: 0.5, def: 6, unit: 'mm' }, { key: 'slot', label: 'Nutbreite', min: 5, max: 10, step: 0.1, def: 6.2, unit: 'mm' }, { key: 'len', label: 'Cliplänge', min: 4, max: 30, step: 1, def: 8, unit: 'mm' }],
    build: (w, p) => {
      const sw = p.slot - 0.4, R = p.cd / 2 + 1.6, cy = 6 + R - 0.8;
      const plug = new w.CrossSection([[[-sw / 2, 0], [sw / 2, 0], [sw / 2 + 0.6, 2.2], [sw / 2 - 0.2, 4.5], [sw / 2 - 0.2, 6], [-sw / 2 + 0.2, 6], [-sw / 2 + 0.2, 4.5], [-sw / 2 - 0.6, 2.2]]]);
      const ring = w.CrossSection.circle(R, 64).translate([0, cy]).subtract(w.CrossSection.circle(p.cd / 2, 64).translate([0, cy]))
        .subtract(w.CrossSection.square([p.cd * 0.75, R + 1]).translate([-p.cd * 0.375, cy + 0.2]));
      const gap = w.CrossSection.square([0.8, 4]).translate([-0.4, 0.8]);
      return w.CrossSection.union([plug.subtract(gap), ring]).extrude(p.len);
    } },
  { id: 'foot', name: 'Fuß / Schwingungsdämpfer', icon: '🦶', desc: 'Kegelstumpf-Fuß mit Senkung für eine Schraube – in TPU als Dämpfer.', tip: 'TPU 95A, 3 Wände, 20 % Gyroid für gute Dämpfung.',
    params: [{ key: 'd1', label: 'Unten-Ø', min: 15, max: 80, step: 1, def: 40, unit: 'mm' }, { key: 'd2', label: 'Oben-Ø', min: 10, max: 80, step: 1, def: 28, unit: 'mm' }, { key: 'h', label: 'Höhe', min: 5, max: 50, step: 1, def: 15, unit: 'mm' },
      { key: 'sd', label: 'Schrauben-Ø', min: 0, max: 8, step: 0.1, def: 5.3, unit: 'mm' }],
    build: (w, p) => {
      let m = w.Manifold.cylinder(p.h, p.d1 / 2, p.d2 / 2, 64);
      if (p.sd > 0) m = m.subtract(hole(w, p.sd, p.h + 2).translate([0, 0, -1])).subtract(hole(w, p.sd * 1.9, p.h * 0.6).translate([0, 0, -0.01]));
      return m;
    } },
  { id: 'snap', name: 'Schnapphaken (Klick)', icon: '🪝', desc: 'Biegebalken mit Rasthaken und passendem Gegenstück mit Fenster. Klickt ein, lösbar oder dauerhaft je nach Haltewinkel.', tip: 'So liegend drucken, wie ausgegeben – dann laufen die Schichten längs durch den Balken und er bricht nicht. PETG oder PA sind ideal, PLA nur mit kurzem Hub. Spiel mit dem Toleranztest ermitteln (PLA ≈ 0,2, PETG/ASA ≈ 0,25 mm).',
    params: [{ key: 'L', label: 'Balkenlänge', min: 8, max: 40, step: 1, def: 18, unit: 'mm' }, { key: 't', label: 'Balkendicke', min: 1, max: 4, step: 0.1, def: 1.8, unit: 'mm' }, { key: 'b', label: 'Breite', min: 4, max: 25, step: 1, def: 8, unit: 'mm' },
      { key: 'y', label: 'Hakentiefe', min: 0.4, max: 3, step: 0.1, def: 1.0, unit: 'mm' }, { key: 'beta', label: 'Haltewinkel (90 = fest)', min: 35, max: 90, step: 5, def: 90, unit: '°' }, { key: 'c', label: 'Spiel', min: 0.1, max: 0.5, step: 0.05, def: 0.2, unit: 'mm' }, { key: 'mat', label: 'Material 1=PLA 2=PETG 3=ABS/ASA 4=PA', min: 1, max: 4, step: 1, def: 2 }],
    note: (p) => {
      const eps = (1.5 * p.t * p.y) / (p.L * p.L) * 100, lim = [0, 1.5, 2.5, 2.5, 4][p.mat], name = ['', 'PLA', 'PETG', 'ABS/ASA', 'PA (Nylon)'][p.mat];
      const txt = `Dehnung beim Einrasten ca. ${eps.toFixed(1).replace('.', ',')} % – zulässig für ${name} etwa ${String(lim).replace('.', ',')} %.`;
      return eps > lim ? { level: 'error', text: `${txt} Balken bricht wahrscheinlich: länger oder dünner machen bzw. Hakentiefe verringern.` } : eps > lim * 0.75 ? { level: 'warn', text: `${txt} Knapp – für häufiges Öffnen etwas länger machen.` } : { level: 'ok', text: txt };
    },
    build: (w, p) => {
      const { L, t, b, y, c } = p, beta = (p.beta * Math.PI) / 180;
      const ramp = y / Math.tan((30 * Math.PI) / 180), back = p.beta >= 89.9 ? 0 : y / Math.tan(beta);
      const hookStart = L - ramp - 0.6 - back;
      // Hakenteil: 2D-Profil (x = Balken, y = Biegerichtung), Breite b in z
      const base = w.CrossSection.square([8, t + 6]).translate([-8, -(y + c) - 2]);
      const beam = w.CrossSection.square([L, t]);
      const hook = new w.CrossSection([[[hookStart, t], [L, t], [L - ramp, t + y], [hookStart + back, t + y]]]);
      const part = w.CrossSection.union([base, beam, hook]).extrude(b);
      // Gegenstück: Block mit Kanal (Platz zum Durchbiegen) und Rastfenster
      const wall = 2, x0 = 0.5 + c, x1 = L + 3;
      const y0 = -(y + c) - wall, y1 = t + y + c + wall;
      let rec = w.Manifold.cube([x1 - x0, y1 - y0, b + 2 * wall + 2 * c]).translate([x0, y0, -wall - c]);
      rec = rec.subtract(w.Manifold.cube([x1 - x0 + 2, t + y + 2 * c, b + 2 * c]).translate([x0 - 1, -(y + c), -c]));
      rec = rec.subtract(w.Manifold.cube([L - hookStart + 2 * c + 3, y1 - t, b + 2 * c]).translate([hookStart - c, t, -c]));
      // nebeneinander aufs Bett legen (Profilebene = Bett)
      return part.add(rec.translate([0, y1 - y0 + 6 + (t + 6), wall + c]));
    } },
  { id: 'pin', name: 'Klick-Stift (Schnappniete)', icon: '📌', desc: 'Geschlitzter Stift mit Rastlippe, der zwei Teile durch eine Bohrung verbindet – mit zwei Testplatten.', tip: 'Wird liegend auf der Abflachung ausgegeben, damit die Federzungen in Schichtrichtung biegen. PETG/ASA, 100 % Infill. Bohrung im Gegenstück = Stift-Ø (Spiel ist schon eingerechnet).',
    params: [{ key: 'D', label: 'Bohrung-Ø', min: 3, max: 12, step: 0.5, def: 6, unit: 'mm' }, { key: 'T', label: 'Klemmdicke gesamt', min: 2, max: 30, step: 0.5, def: 8, unit: 'mm' }, { key: 'lip', label: 'Rastlippe', min: 0.3, max: 1.5, step: 0.1, def: 0.6, unit: 'mm' }, { key: 'c', label: 'Spiel', min: 0.05, max: 0.5, step: 0.05, def: 0.2, unit: 'mm' }],
    build: (w, p) => {
      const rs = p.D / 2 - p.c, rh = p.D / 2 + 2, hh = 1.6, lipH = Math.max(1.5, p.lip * 2.5), top = hh + p.T + lipH;
      let pin = w.Manifold.cylinder(hh, rh, rh, 48).add(w.Manifold.cylinder(p.T + 0.01, rs, rs, 48).translate([0, 0, hh]))
        .add(w.Manifold.cylinder(lipH, rs + p.lip, rs - 0.3, 48).translate([0, 0, hh + p.T]));
      const slot = Math.max(1, p.D * 0.25);
      pin = pin.subtract(w.Manifold.cube([slot, p.D * 3, top]).translate([-slot / 2, -p.D * 1.5, hh + p.T * 0.25]));
      const f = rs * 0.72;
      pin = pin.intersect(w.Manifold.cube([rh * 3, 2 * f, top * 2]).translate([-rh * 1.5, -f, -1]));
      pin = pin.rotate([90, 0, 0]);
      const bb = pin.boundingBox();
      pin = pin.translate([0, 0, -bb.min[2]]);
      const plate = (th: number) => rrect(w, p.D + 12, p.D + 12, 2).extrude(th).subtract(hole(w, p.D, th + 2).translate([0, 0, -1]));
      return pin.add(plate(p.T / 2).translate([rh + p.D / 2 + 10, 0, 0])).add(plate(p.T / 2).translate([rh + p.D * 1.5 + 24, 0, 0]));
    } },
  { id: 'dovetail', name: 'Schwalbenschwanz-Steckverbindung', icon: '🧩', desc: 'Schiebeverbindung aus Feder und Nut mit einstellbarem Spiel – zum Teilen großer Modelle oder für Halterungen.', tip: 'Beide Teile mit der Grundfläche nach unten drucken. Spiel: 0,15 mm = stramm, 0,25 mm = leicht verschiebbar. Ein Tropfen Sekundenkleber macht es dauerhaft.',
    params: [{ key: 'W', label: 'Blockbreite', min: 15, max: 80, step: 1, def: 30, unit: 'mm' }, { key: 'len', label: 'Länge', min: 10, max: 120, step: 1, def: 30, unit: 'mm' }, { key: 'a', label: 'Halsbreite', min: 4, max: 30, step: 0.5, def: 8, unit: 'mm' },
      { key: 'h', label: 'Federhöhe', min: 2, max: 12, step: 0.5, def: 5, unit: 'mm' }, { key: 'ang', label: 'Flankenwinkel', min: 10, max: 30, step: 1, def: 15, unit: '°' }, { key: 'c', label: 'Spiel', min: 0.05, max: 0.5, step: 0.05, def: 0.2, unit: 'mm' }],
    build: (w, p) => {
      const top = p.a + 2 * p.h * Math.tan((p.ang * Math.PI) / 180), base = 4;
      const tail = new w.CrossSection([[[-p.a / 2, 0], [p.a / 2, 0], [top / 2, p.h], [-top / 2, p.h]]]);
      const male = w.CrossSection.union([w.CrossSection.square([p.W, base]).translate([-p.W / 2, -base]), tail.translate([0, 0])]).extrude(p.len);
      const fh = p.h + base + p.c;
      const female = w.CrossSection.square([p.W, fh]).translate([-p.W / 2, 0]).subtract(tail.offset(p.c, 'Miter').translate([0, -0.001 - p.c])).extrude(p.len);
      // Feder: Grundplatte unten; Nut-Block daneben (Öffnung unten liegt auf dem Bett → Brücke vermeiden: Block drehen, Öffnung nach oben)
      const m = male.translate([0, base, 0]).rotate([0, 0, 0]);
      const f = female.rotate([0, 0, 180]).translate([p.W + 8, fh, 0]);
      // Profilebene ist XY, Länge in Z → beide stehen auf der Stirnfläche; flach legen: um X drehen
      return m.add(f).rotate([90, 0, 0]);
    } },
  { id: 'tol', name: 'Toleranztest', icon: '🎯', desc: 'Platte mit 5 Löchern (Spiel 0,1–0,5 mm) und passenden Stiften – zeigt, welches Spiel dein Drucker braucht.', tip: 'Mit den Einstellungen drucken, die du für Passungen nutzt. Löcher von links nach rechts: 0,1 / 0,2 / 0,3 / 0,4 / 0,5 mm.',
    params: [{ key: 'd', label: 'Stift-Ø', min: 3, max: 12, step: 0.5, def: 6, unit: 'mm' }, { key: 'h', label: 'Plattendicke', min: 2, max: 8, step: 0.5, def: 4, unit: 'mm' }],
    build: (w, p) => {
      const pitch = p.d + 6, W = pitch * 5 + 4;
      let m = rrect(w, W, p.d + 10, 2).extrude(p.h);
      for (let i = 0; i < 5; i++) {
        const x = -W / 2 + 2 + pitch * (i + 0.5);
        m = m.subtract(hole(w, p.d + 2 * (0.1 * (i + 1)), p.h + 2).translate([x, 0, -1]));
        for (let k = 0; k <= i; k++) m = m.subtract(w.Manifold.cube([0.8, 0.8, 0.6]).translate([x - 2 + k * 1.2, -(p.d + 10) / 2 + 1, p.h - 0.6 + 0.001]));
        m = m.add(hole(w, p.d, p.h + 4).translate([x, p.d + 12, 0]));
      }
      return m;
    } },
];
