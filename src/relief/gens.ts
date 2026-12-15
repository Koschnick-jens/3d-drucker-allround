/** Relief-Maker: Reliefs aus Fotos – mit KI-Tiefe (Depth Anything V2, im Browser) oder aus der Helligkeit, als Platte oder rundes Medaillon. */
import type { ManifoldToplevel, Manifold } from 'manifold-3d';
import type { Gen, ImgInput } from '../generator/parts';
import { brightness, resampleGray, heightfield } from '../generator/image3d';

const grid = (img: ImageBitmap, width: number, res: number) => {
  const gw = Math.max(8, Math.min(1400, Math.round(width / res) + 1)), gh = Math.max(8, Math.min(1400, Math.round((width * img.height) / img.width / res) + 1));
  return { gw, gh, pitch: width / (gw - 1) };
};
const blur = (d: Float32Array, gw: number, gh: number, n: number) => {
  for (let s = 0; s < n; s++) {
    const o = new Float32Array(d.length);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      let sum = 0, c = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const x = i + di, y = j + dj; if (x >= 0 && y >= 0 && x < gw && y < gh) { sum += d[y * gw + x]; c++; } }
      o[j * gw + i] = sum / c;
    }
    d = o;
  }
  return d;
};
/** Höhenwerte 0…1 je Rasterpunkt – aus KI-Tiefe oder Helligkeit. */
function heights(img: ImgInput, gw: number, gh: number, ai: boolean, inv: boolean, smooth: number) {
  let d = ai && img.depth ? resampleGray(img.depth.data, img.depth.width, img.depth.height, img.depth.channels, gw, gh) : brightness(img.bitmap, gw, gh);
  d = blur(d, gw, gh, smooth);
  if (inv) for (let k = 0; k < d.length; k++) d[k] = 1 - d[k];
  return d;
}
const relief = (w: ManifoldToplevel, d: Float32Array, gw: number, gh: number, pitch: number, base: number, depth: number): Manifold => {
  const h = new Float32Array(d.length);
  for (let k = 0; k < h.length; k++) h[k] = base + d[k] * depth;
  return heightfield(w, h, gw, gh, pitch, { mirror: false, upright: false, curveDeg: 0 });
};
const TIP = 'Liegend drucken, 0,12–0,16 mm Schichten, 3 Wände, 15 % Infill. Schön mit Farbwechsel nach Höhe (Bambu Studio: „Farbwechsel hinzufügen“ an 2–3 Höhen).';
const common = [{ key: 'base', label: 'Grundplatte', min: 0.6, max: 6, step: 0.2, def: 2, unit: 'mm' }, { key: 'depth', label: 'Relieftiefe', min: 1, max: 30, step: 0.5, def: 8, unit: 'mm' },
  { key: 'inv', label: 'Höhe umkehren (0/1)', min: 0, max: 1, step: 1, def: 0 }, { key: 'smooth', label: 'Glätten', min: 0, max: 5, step: 1, def: 1 }];

export const RELIEF_GENS: Gen[] = [
  { id: 'ai', name: 'Relief mit KI-Tiefe', icon: '🗿', image: 'relief', imgHint: 'Fotos von Personen, Tieren, Gebäuden. Die KI schätzt, was vorne und hinten ist.',
    desc: 'Die KI Depth Anything V2 schätzt die Tiefe im Foto – nah = hoch. Läuft im Browser, das Foto wird nicht hochgeladen.', tip: TIP,
    params: [{ key: 'w', label: 'Breite', min: 40, max: 250, step: 5, def: 120, unit: 'mm' }, ...common, { key: 'res', label: 'Auflösung', min: 0.2, max: 1, step: 0.05, def: 0.4, unit: 'mm' }],
    build: (w, p, _t, img) => {
      if (!img?.depth) throw new Error('Bitte zuerst ein Foto wählen.');
      const { gw, gh, pitch } = grid(img.bitmap, p.w, p.res);
      return relief(w, heights(img, gw, gh, true, !!p.inv, p.smooth), gw, gh, pitch, p.base, p.depth);
    } },
  { id: 'gray', name: 'Relief aus Helligkeit', icon: '🌄', image: 'litho', imgHint: 'Grafiken, Logos, Höhenkarten (Graustufen) oder Zeichnungen: hell = hoch. Fotos wirken eher wie ein Prägedruck.',
    desc: 'Ohne KI: die Helligkeit wird direkt zur Höhe – ideal für Logos, Graustufen-Höhenkarten und Zeichnungen.', tip: TIP,
    params: [{ key: 'w', label: 'Breite', min: 30, max: 250, step: 5, def: 100, unit: 'mm' }, ...common, { key: 'res', label: 'Auflösung', min: 0.15, max: 1, step: 0.05, def: 0.3, unit: 'mm' }],
    build: (w, p, _t, img) => {
      if (!img) throw new Error('Bitte zuerst ein Bild wählen.');
      const { gw, gh, pitch } = grid(img.bitmap, p.w, p.res);
      return relief(w, heights(img, gw, gh, false, !!p.inv, p.smooth), gw, gh, pitch, p.base, p.depth);
    } },
  { id: 'medal', name: 'Medaillon (rund, mit Rand)', icon: '🏅', image: 'litho', wantsDepth: (p) => !!p.ai, imgHint: 'Porträt oder Motiv in der Bildmitte – der Rand wird rund abgeschnitten.',
    desc: 'Rundes Relief mit erhabenem Rand und optionaler Aufhängeöse – als Anhänger, Untersetzer oder Wandbild. Höhe aus der Helligkeit (oder KI, wenn gewählt).', tip: TIP + ' Für Anhänger: 1,2 mm Grundplatte, 3 mm Tiefe.',
    params: [{ key: 'd', label: 'Durchmesser', min: 30, max: 200, step: 5, def: 80, unit: 'mm' }, ...common.map((c) => (c.key === 'depth' ? { ...c, def: 4 } : c)),
      { key: 'rim', label: 'Rand (Breite)', min: 0, max: 10, step: 0.5, def: 3, unit: 'mm' }, { key: 'loop', label: 'Öse (0/1)', min: 0, max: 1, step: 1, def: 1 }, { key: 'ai', label: 'KI-Tiefe statt Helligkeit (0/1)', min: 0, max: 1, step: 1, def: 0 },
      { key: 'res', label: 'Auflösung', min: 0.15, max: 1, step: 0.05, def: 0.3, unit: 'mm' }],
    build: (w, p, _t, img) => {
      if (!img) throw new Error('Bitte zuerst ein Bild wählen.');
      const n = Math.max(8, Math.min(1000, Math.round(p.d / p.res) + 1)), pitch = p.d / (n - 1);
      // quadratischer Ausschnitt aus der Bildmitte
      const c = document.createElement('canvas'); c.width = c.height = 512;
      const s = Math.min(img.bitmap.width, img.bitmap.height);
      c.getContext('2d')!.drawImage(img.bitmap, (img.bitmap.width - s) / 2, (img.bitmap.height - s) / 2, s, s, 0, 0, 512, 512);
      let d = p.ai && img.depth ? resampleGray(img.depth.data, img.depth.width, img.depth.height, img.depth.channels, n, n) : brightness(c, n, n);
      d = blur(d, n, n, p.smooth); if (p.inv) for (let k = 0; k < d.length; k++) d[k] = 1 - d[k];
      let m = relief(w, d, n, n, pitch, p.base, p.depth).intersect(w.Manifold.cylinder(p.base + p.depth + 2, p.d / 2 - p.rim, p.d / 2 - p.rim, 160).translate([0, 0, -1]));
      const top = p.base + p.depth * 0.6 + 1;
      m = m.add(w.Manifold.cylinder(p.base, p.d / 2, p.d / 2, 160));
      if (p.rim > 0) m = m.add(w.Manifold.cylinder(top, p.d / 2, p.d / 2, 160).subtract(w.Manifold.cylinder(top + 2, p.d / 2 - p.rim, p.d / 2 - p.rim, 160).translate([0, 0, -1])));
      if (p.loop) m = m.add(w.Manifold.cylinder(Math.max(2, p.base + 1), 6, 6, 48).subtract(w.Manifold.cylinder(10, 3, 3, 32).translate([0, 0, -2])).translate([0, p.d / 2 + 3.5, 0]));
      return m;
    } },
];
