/** Lithophane-Maker: Formen nach dem Vorbild verbreiteter Lithophane-Lampen (Platte, Herz, Rahmen mit LED, Zylinder/Prisma, Würfel aus 4 Platten, Kugel/Mond). */
import type { ManifoldToplevel, Manifold, CrossSection } from 'manifold-3d';
import type { Gen } from '../generator/parts';
import { brightness, heightfield } from '../generator/image3d';
import { lithoShell, lithoSphere, lightBase, BASE_ORDER, BASE_NAMES, sample, transmissionCanvas, type Img } from './core';

const gridFor = (bm: ImageBitmap, wmm: number, hmm: number, res: number): Img => {
  const gw = Math.max(16, Math.min(1600, Math.round(wmm / res) + 1)), gh = Math.max(16, Math.min(1600, Math.round(hmm / res) + 1));
  return { g: brightness(bm, gw, gh), gw, gh };
};
const thick = (img: Img, tmin: number, tmax: number) => { const h = new Float32Array(img.g.length); for (let k = 0; k < h.length; k++) h[k] = tmin + (1 - img.g[k]) * (tmax - tmin); return h; };

/** Umriss in der Bildebene (x mittig, y von 0 = unten bis H). */
function outline(w: ManifoldToplevel, form: number, W: number, H: number): CrossSection {
  if (form === 1) { // Herz
    const pts: [number, number][] = [];
    for (let i = 0; i < 120; i++) {
      const t = (i / 120) * Math.PI * 2, x = 16 * Math.pow(Math.sin(t), 3), y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      pts.push([x, y]);
    }
    if (pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) < 0) pts.reverse();
    const cs = new w.CrossSection([pts]); const b = cs.bounds();
    return cs.translate([-(b.min[0] + b.max[0]) / 2, -b.min[1]]).scale([W / (b.max[0] - b.min[0]), H / (b.max[1] - b.min[1])]);
  }
  if (form === 2) return w.CrossSection.circle(0.5, 128).scale([W, H]).translate([0, H / 2]);
  if (form === 3) { // Rundbogen (Fenster)
    const r = W / 2; return w.CrossSection.square([W, Math.max(1, H - r)]).translate([-W / 2, 0]).add(w.CrossSection.circle(r, 96).translate([0, Math.max(1, H - r)])).intersect(w.CrossSection.square([W, H]).translate([-W / 2, 0]));
  }
  return w.CrossSection.square([W, H]).translate([-W / 2, 0]);
}
/** 2D-Umriss (x, Höhe) → aufrechtes Prisma in -Y (Dicke d, Vorderseite bei y = 0). */
const upright = (cs: CrossSection, d: number, y0 = 0) => cs.extrude(d).rotate([90, 0, 0]).translate([0, y0 + d, 0]);

function place(w: ManifoldToplevel, parts: Manifold[], gap = 8, maxW = 240): Manifold {
  // Teile in Reihen auf die Druckplatte legen (max. Reihenbreite maxW), alle auf z = 0
  let x = 0, y = 0, rowD = 0; const out: Manifold[] = [];
  for (const p of parts) {
    const b = p.boundingBox(), pw = b.max[0] - b.min[0], pd = b.max[1] - b.min[1];
    if (x > 0 && x + pw > maxW) { x = 0; y += rowD + gap; rowD = 0; }
    out.push(p.translate([x - b.min[0], y - b.min[1], -b.min[2]]));
    x += pw + gap; rowD = Math.max(rowD, pd);
  }
  const all = out.length > 1 ? w.Manifold.union(out) : out[0];
  const b = all.boundingBox();
  return all.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, 0]);
}

const baseParam = { key: 'base', label: 'Lichtsockel (0 ohne · 1 Kit 001 · 2 E14 · 3 Teelicht · 4 LED-Streifen)', min: 0, max: 4, step: 1, def: 1 };
const layoutParam = { key: 'layout', label: 'Ansicht (0 zusammengebaut · 1 Druckanordnung)', min: 0, max: 1, step: 1, def: 0 };
const PRINT = 'Weißes PLA, 0,12 mm Schichthöhe, 100 % Infill (bzw. 10 Wände), langsam (≤ 40 mm/s), Lithophane aufrecht. Gegen Licht halten zum Prüfen.';

let lastNote = '';
let prev: { img: Img; tmin: number; tmax: number; ar: number; title: string } | null = null;
const setPrev = (img: Img, tmin: number, tmax: number, ar: number, title = 'Licht-Vorschau (Durchlicht, Näherung)') => { prev = { img, tmin, tmax, ar, title }; };
const litPrev = () => {
  if (!prev) return null;
  const P = prev, W = 560, H = Math.max(60, Math.min(700, Math.round(W * P.ar)));
  return { canvas: transmissionCanvas((u, v) => P.tmin + (1 - sample(P.img.g, P.img.gw, P.img.gh, u, v)) * (P.tmax - P.tmin), W, H, P.tmin), title: P.title };
};
export const lithoNote = () => lastNote;

export const LITHO_GENS: Gen[] = [
  { id: 'flat', name: 'Platte / Herz / Kreis', icon: '🖼️', image: 'litho', extra: () => lastNote, preview: litPrev, imgHint: 'Jedes Foto geht – kontrastreich mit hellen Gesichtern wirkt am besten. Dunkel = dick, hell = dünn.',
    desc: 'Lithophane-Platte zum Hinstellen oder ins Fenster – rechteckig, als Herz, Kreis oder Rundbogen, flach oder gebogen, mit Rahmen und Standfuß.', tip: PRINT,
    params: [{ key: 'w', label: 'Breite', min: 40, max: 250, step: 5, def: 100, unit: 'mm' }, { key: 'form', label: 'Form (0 Rechteck · 1 Herz · 2 Kreis · 3 Rundbogen)', min: 0, max: 3, step: 1, def: 0 },
      { key: 'tmin', label: 'Min. Dicke', min: 0.4, max: 2, step: 0.1, def: 0.8, unit: 'mm' }, { key: 'tmax', label: 'Max. Dicke', min: 1.5, max: 6, step: 0.1, def: 3, unit: 'mm' },
      { key: 'frame', label: 'Rahmenbreite', min: 0, max: 10, step: 0.5, def: 3, unit: 'mm' }, { key: 'curve', label: 'Biegung (nur Rechteck)', min: 0, max: 180, step: 10, def: 0, unit: '°' },
      { key: 'foot', label: 'Standfuß (0/1)', min: 0, max: 1, step: 1, def: 1 }, { key: 'res', label: 'Auflösung', min: 0.15, max: 0.6, step: 0.05, def: 0.3, unit: 'mm' }],
    build: (w, p, _t, im) => {
      if (!im) throw new Error('Bitte zuerst ein Bild wählen.');
      const W = p.w, H = (p.w * im.bitmap.height) / im.bitmap.width;
      const img = gridFor(im.bitmap, W, H, p.res);
      setPrev(img, p.tmin, p.tmax, H / W);
      const pitch = W / (img.gw - 1);
      const form = p.curve > 0 ? 0 : p.form;
      let m: Manifold;
      if (form === 0) {
        const h = thick(img, p.tmin, p.tmax), fr = Math.round(p.frame / pitch);
        if (fr > 0) for (let j = 0; j < img.gh; j++) for (let i = 0; i < img.gw; i++) if (i < fr || j < fr || i >= img.gw - fr || j >= img.gh - fr) h[j * img.gw + i] = p.tmax + 0.6;
        m = heightfield(w, h, img.gw, img.gh, pitch, { mirror: true, upright: true, curveDeg: p.curve });
      } else {
        const hf = heightfield(w, thick(img, p.tmin, p.tmax), img.gw, img.gh, pitch, { mirror: true, upright: true, curveDeg: 0 });
        const ol = outline(w, form, W, (img.gh - 1) * pitch);
        m = hf.intersect(upright(ol, p.tmax + 4, -p.tmax - 2));
        if (p.frame > 0) m = m.add(upright(ol.subtract(ol.offset(-p.frame, 'Round', 2, 32)), p.tmax + 0.6, -(p.tmax + 0.6)));
      }
      if (p.foot) {
        const b = m.boundingBox(), fw = Math.min(b.max[0] - b.min[0], 60), d = 22;
        const foot = w.Manifold.cube([fw, d, 4], true).translate([(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, 2])
          .add(w.Manifold.cube([fw, 3, 8], true).translate([(b.min[0] + b.max[0]) / 2, b.min[1] - 1.5, 4]))
          .add(w.Manifold.cube([fw, 3, 8], true).translate([(b.min[0] + b.max[0]) / 2, b.max[1] + 1.5, 4]));
        m = m.translate([0, 0, 3]).add(foot);
      }
      lastNote = form === 1 ? 'Herz: Rand ringsum als Rahmen – Herz aufrecht drucken.' : '';
      return m;
    } },

  { id: 'frame', name: 'LED-Rahmen (Leuchtbild)', icon: '🪟', image: 'litho', extra: () => lastNote, preview: litPrev, imgHint: 'Querformat-Foto. Im Rahmen sitzt hinten ein LED-Streifen bzw. ein LED-Panel.',
    desc: 'Leuchtbild zum Hinstellen: Lithophane vorne, dahinter ein Lichtkasten mit Platz für LED-Streifen und Kabelausgang unten – wie ein Bilderrahmen mit Hintergrundlicht.', tip: PRINT + ' Kasten aufrecht mitdrucken; LED-Streifen innen auf die Rückwand kleben (Abstand Bild ↔ LED ≥ 25 mm, sonst sieht man einzelne LEDs).',
    params: [{ key: 'w', label: 'Bildbreite', min: 60, max: 220, step: 5, def: 140, unit: 'mm' }, { key: 'depth', label: 'Kastentiefe', min: 20, max: 80, step: 1, def: 35, unit: 'mm' },
      { key: 'tmin', label: 'Min. Dicke', min: 0.4, max: 2, step: 0.1, def: 0.8, unit: 'mm' }, { key: 'tmax', label: 'Max. Dicke', min: 1.5, max: 6, step: 0.1, def: 3, unit: 'mm' },
      { key: 'wall', label: 'Wand', min: 1.6, max: 4, step: 0.2, def: 2.4, unit: 'mm' }, { key: 'res', label: 'Auflösung', min: 0.2, max: 0.6, step: 0.05, def: 0.3, unit: 'mm' }],
    build: (w, p, _t, im) => {
      if (!im) throw new Error('Bitte zuerst ein Bild wählen.');
      const W = p.w, H = (p.w * im.bitmap.height) / im.bitmap.width;
      const img = gridFor(im.bitmap, W, H, p.res), pitch = W / (img.gw - 1), Hh = (img.gh - 1) * pitch;
      setPrev(img, p.tmin, p.tmax, H / W);
      const litho = heightfield(w, thick(img, p.tmin, p.tmax), img.gw, img.gh, pitch, { mirror: true, upright: true, curveDeg: 0 }); // y ∈ [-tmax, 0]
      const fw = 6, ow = W + 2 * fw, oh = Hh + 2 * fw + 10;
      // Frontrahmen (vor dem Bild) und Kasten dahinter
      const front = w.Manifold.cube([ow, 3, oh]).translate([-ow / 2, 0, 0]).subtract(w.Manifold.cube([W - 2, 5, Hh - 2]).translate([-(W - 2) / 2, -1, 10 + fw + 1]));
      const box = w.Manifold.cube([ow, p.depth, oh]).translate([-ow / 2, -p.depth - p.tmax, 0])
        .subtract(w.Manifold.cube([ow - 2 * p.wall, p.depth - p.wall, oh - 2 * p.wall]).translate([-(ow - 2 * p.wall) / 2, -p.depth - p.tmax + p.wall, p.wall]))
        .subtract(w.Manifold.cube([10, 8, p.wall + 2]).translate([-5, -p.depth - p.tmax + p.wall + 4, -1]));
      lastNote = `Innenraum ${Math.round(ow - 2 * p.wall)} × ${Math.round(p.depth - p.wall)} × ${Math.round(oh - 2 * p.wall)} mm – LED-Streifen 5 V (USB) innen auf die Rückwand, Kabel unten durch die Kerbe.`;
      return w.Manifold.union([box, front, litho.translate([0, 0, 10 + fw])]);
    } },

  { id: 'cyl', name: 'Zylinder- / Prisma-Lampe', icon: '🏮', image: 'litho', extra: () => lastNote, preview: litPrev, imgHint: 'Breites Panorama-Foto (ca. 3:1) läuft einmal rundum. Hochformat wird gestreckt.',
    desc: 'Lithophane-Mantel rundum (360°) – rund oder 4- bis 8-eckig, mit Lichtsockel: Bambu Lab LED Lamp Kit 001, E14-Fassung, LED-Teelicht oder LED-Streifen.', tip: PRINT + ' Mantel aufrecht, ohne Stützen. Sockel aus undurchsichtigem Filament.',
    params: [{ key: 'd', label: 'Durchmesser', min: 60, max: 200, step: 2, def: 90, unit: 'mm' }, { key: 'h', label: 'Höhe', min: 50, max: 250, step: 5, def: 120, unit: 'mm' },
      { key: 'sides', label: 'Ecken (0 rund · 4–8 Prisma)', min: 0, max: 8, step: 1, def: 0 },
      { key: 'tmin', label: 'Min. Dicke', min: 0.4, max: 2, step: 0.1, def: 0.8, unit: 'mm' }, { key: 'tmax', label: 'Max. Dicke', min: 1.5, max: 5, step: 0.1, def: 2.8, unit: 'mm' },
      { key: 'rim', label: 'Rand oben/unten', min: 1, max: 10, step: 0.5, def: 3, unit: 'mm' }, baseParam, layoutParam, { key: 'res', label: 'Auflösung', min: 0.25, max: 0.8, step: 0.05, def: 0.4, unit: 'mm' }],
    build: (w, p, _t, im) => {
      if (!im) throw new Error('Bitte zuerst ein Bild wählen.');
      const sides = p.sides >= 3 ? p.sides : 0;
      const C = Math.PI * p.d, img = gridFor(im.bitmap, C, p.h, p.res * 1.5);
      setPrev(img, p.tmin, p.tmax, (p.h - 2 * p.rim) / C, 'Licht-Vorschau: Mantel abgewickelt (einmal rundum)');
      const shell = lithoShell(w, img, { d: p.d, h: p.h, tmin: p.tmin, tmax: p.tmax, rim: p.rim, sides, res: p.res });
      const kind = BASE_ORDER[Math.round(p.base)] ?? 'none';
      const inner = sides ? p.d * Math.cos(Math.PI / sides) - 2 * p.tmax : p.d - 2 * p.tmax;
      const lb = lightBase(w, kind, p.d, inner, { ledH: p.h * 0.6 });
      lastNote = lb.note + (kind === 'kit001' && p.d < 76 ? ' Achtung: Durchmesser unter 76 mm – der Kit-Ring (Ø 70) passt nicht unter den Mantel.' : '');
      if (!lb.base) return shell;
      if (p.layout) return place(w, [shell, lb.base]);
      return w.Manifold.union([lb.base, shell.translate([0, 0, lb.top])]);
    } },

  { id: 'box', name: 'Würfel aus 4 Platten', icon: '🧊', image: 'litho', extra: () => lastNote, preview: litPrev, imgHint: 'Panorama-Foto wird auf 4 Seiten verteilt; mit „Gleiches Bild“ = 1 zeigt jede Seite das ganze Bild.',
    desc: 'Lithophane-Würfel: 4 einzelne Platten, die in Nuten von Boden- und Deckelrahmen stecken – mit Lichtsockel. Jede Platte wird einzeln aufrecht gedruckt.', tip: PRINT + ' Rahmen und Sockel undurchsichtig (schwarz/weiß). Platten mit 0,2 mm Spiel in den Nuten – bei Bedarf 1 Tropfen Kleber.',
    params: [{ key: 's', label: 'Seitenlänge', min: 60, max: 160, step: 5, def: 90, unit: 'mm' }, { key: 'h', label: 'Plattenhöhe', min: 60, max: 200, step: 5, def: 100, unit: 'mm' },
      { key: 'tmin', label: 'Min. Dicke', min: 0.4, max: 2, step: 0.1, def: 0.8, unit: 'mm' }, { key: 'tmax', label: 'Max. Dicke', min: 1.5, max: 4, step: 0.1, def: 3, unit: 'mm' },
      { key: 'same', label: 'Gleiches Bild auf jeder Seite (0/1)', min: 0, max: 1, step: 1, def: 0 }, baseParam, { key: 'layout', label: 'Ansicht (0 zusammengebaut · 1 Druckanordnung)', min: 0, max: 1, step: 1, def: 0 },
      { key: 'res', label: 'Auflösung', min: 0.2, max: 0.6, step: 0.05, def: 0.35, unit: 'mm' }],
    build: (w, p, _t, im) => {
      if (!im) throw new Error('Bitte zuerst ein Bild wählen.');
      const S = p.s, H = p.h, T = p.tmax, cl = 0.2, groove = 3, fr = 8;
      const pw = S - T; // Plattenbreite: Windrad-Anordnung – jede Platte deckt eine Ecke ab, keine Spalte
      const img = gridFor(im.bitmap, p.same ? pw : 4 * pw, H, p.res);
      setPrev(img, p.tmin, p.tmax, H / (p.same ? pw : 4 * pw), p.same ? 'Licht-Vorschau: eine Seite' : 'Licht-Vorschau: 4 Seiten nebeneinander');
      const panels: Manifold[] = [];
      for (let k = 0; k < 4; k++) {
        // Bildausschnitt der Seite k
        const sub: Img = p.same ? img : (() => {
          const gw = Math.round(img.gw / 4), g = new Float32Array(gw * img.gh);
          for (let j = 0; j < img.gh; j++) for (let i = 0; i < gw; i++) g[j * gw + i] = img.g[j * img.gw + Math.min(img.gw - 1, k * gw + i)];
          return { g, gw, gh: img.gh };
        })();
        const pitch = pw / (sub.gw - 1);
        const h = thick(sub, p.tmin, p.tmax);
        const fr2 = Math.round(groove / pitch) + 1;
        for (let j = 0; j < sub.gh; j++) for (let i = 0; i < sub.gw; i++) if (j < fr2 || j >= sub.gh - fr2) h[j * sub.gw + i] = T;
        panels.push(heightfield(w, h, sub.gw, sub.gh, pitch, { mirror: true, upright: true, curveDeg: 0 }).translate([0, 0, 0]));
      }
      // Rahmen: Boden und Deckel mit umlaufender Nut (Breite T + 2·cl, Tiefe groove)
      const ring = (h: number) => w.Manifold.cube([S + 2 * fr / 2, S + 2 * fr / 2, h], true).translate([0, 0, h / 2]);
      const slot = w.Manifold.cube([S + 2 * cl, S + 2 * cl, groove * 2], true).subtract(w.Manifold.cube([S - 2 * T - 2 * cl, S - 2 * T - 2 * cl, groove * 3], true));
      const kind = BASE_ORDER[Math.round(p.base)] ?? 'none';
      const lb = lightBase(w, kind, Math.min(S - 2 * T - 6, 76), Math.min(S - 2 * T - 6, 76) - 6, { ledH: H * 0.6 });
      const bh = 6 + groove;
      let bottom = ring(bh).subtract(slot.translate([0, 0, bh])).subtract(w.Manifold.cube([S - 2 * T - 6, S - 2 * T - 6, bh * 3], true));
      const top = ring(bh).subtract(slot.translate([0, 0, 0])).subtract(w.Manifold.cube([S - 2 * T - 16, S - 2 * T - 16, bh * 3], true));
      let note = lb.note;
      if (lb.base) {
        if (kind === 'kit001' && S - 2 * T < 80) note += ' Achtung: Würfel zu klein für den Kit-Ring – Seitenlänge ≥ 90 mm wählen.';
        bottom = bottom.add(lb.base.translate([0, 0, -lb.top + bh - 3]).intersect(w.Manifold.cube([S, S, 400], true).translate([0, 0, 0]))).add(ring(3));
      } else bottom = bottom.add(ring(3));
      lastNote = `${note} 4 Platten (je ${Math.round(pw)} × ${Math.round(H)} mm), Boden- und Deckelrahmen mit Nut ${groove} mm.`.trim();
      if (p.layout) return place(w, [...panels, bottom, top], 6);
      // zusammengebaut: Platte k an Seite k, Bild nach außen
      const asm: Manifold[] = [bottom, top.translate([0, 0, bh - groove + H - groove])];
      for (let k = 0; k < 4; k++) {
        const pb = panels[k].boundingBox();
        const m = panels[k].translate([0, -pb.max[1], 0]); // Vorderseite (Bildseite) bei y = 0, Dicke nach −y
        asm.push(m.rotate([0, 0, 180]).translate([-T / 2, -S / 2, bh - groove]).rotate([0, 0, k * 90]));
      }
      return w.Manifold.union(asm);
    } },

  { id: 'moon', name: 'Kugel / Mond / Erde', icon: '🌕', image: 'litho', extra: () => lastNote, preview: litPrev, imgHint: 'Rundum-Karte im Seitenverhältnis 2:1 (equirektangular), z. B. eine Mondkarte (NASA, gemeinfrei) oder Erdkarte. Andere Fotos werden darüber gezogen.',
    desc: 'Lithophane-Kugel: das Bild wird als Rundum-Karte auf die Kugel gelegt (dunkel = dick). Unten offen für den Lichtsockel.', tip: 'Weißes PLA, 0,16 mm Schichten, 100 % Infill. Kugel mit der Öffnung nach unten drucken; ab ca. 45° oben Baumstützen nur außen.',
    params: [{ key: 'd', label: 'Durchmesser', min: 60, max: 200, step: 5, def: 120, unit: 'mm' }, { key: 'tmin', label: 'Min. Dicke', min: 0.5, max: 2, step: 0.1, def: 0.8, unit: 'mm' },
      { key: 'tmax', label: 'Max. Dicke', min: 1.5, max: 5, step: 0.1, def: 2.8, unit: 'mm' }, { key: 'open', label: 'Öffnung unten', min: 30, max: 90, step: 1, def: 62, unit: 'mm' },
      baseParam, layoutParam, { key: 'res', label: 'Auflösung', min: 0.3, max: 1, step: 0.05, def: 0.5, unit: 'mm' }],
    build: (w, p, _t, im) => {
      if (!im) throw new Error('Bitte zuerst ein Bild wählen.');
      const img = gridFor(im.bitmap, Math.PI * p.d, (Math.PI * p.d) / 2, p.res * 1.4);
      setPrev(img, p.tmin, p.tmax, 0.5, 'Licht-Vorschau: Kugel als Weltkarte abgewickelt');
      const kind = BASE_ORDER[Math.round(p.base)] ?? 'none';
      const open = kind === 'kit001' ? Math.max(p.open, 62) : p.open;
      const ball = lithoSphere(w, img, { d: p.d, tmin: p.tmin, tmax: p.tmax, open, res: p.res });
      const lb = lightBase(w, kind, Math.max(open + 14, kind === 'kit001' ? 76 : 0), open - 0.5, { ledH: p.d * 0.45 });
      lastNote = lb.note + (BASE_NAMES[kind] && kind !== 'none' ? '' : '');
      if (!lb.base) return ball;
      if (p.layout) return place(w, [ball, lb.base]);
      const R = p.d / 2, sink = R - Math.sqrt(Math.max(0, R * R - (open / 2) ** 2));
      return w.Manifold.union([lb.base, ball.translate([0, 0, lb.top - 0.01 + 0 * sink])]);
    } },
];
