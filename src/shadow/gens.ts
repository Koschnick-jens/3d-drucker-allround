/**
 * Schattenlampen-Designer: aus einem Schwarz-Weiß-Bild (Silhouette) eine Schablone, die mit einer Punkt-LED ein Schattenbild
 * an Wand oder Raum wirft. Schwarz = Material = Schatten, Weiß = ausgeschnitten = Licht.
 * Zylinder: Zentralprojektion von der LED (auf der Achse) durch jeden Wandpunkt auf die Zimmerwand (Ebene im Abstand D)
 * bzw. rundum auf alle Wände (Bild umlaufend). Lose Inseln (z. B. das Innere eines „O“) bekommen automatisch Stege.
 */
import type { Gen } from '../generator/parts';
import { brightness } from '../generator/image3d';
import { contour, bridgeIslands, lightBase, sample, wallCanvas, type BaseKind } from '../litho/core';

let lastNote = '';
let prevFn: (() => { canvas: HTMLCanvasElement; title: string }) | null = null;
const preview = () => (prevFn ? prevFn() : null);
const SHADOW_BASES: BaseKind[] = ['none', 'led5', 'tealight', 'kit001'];
const baseLabel = 'Licht (0 ohne · 1 Punkt-LED 5 mm · 2 LED-Teelicht · 3 Kit 001)';
const TIP = 'Dunkles, mattes PLA (schwarz/grau), 0,2 mm Schichten, mind. 3 Wände bzw. 100 % Infill (die Wand ist dünn). Aufrecht drucken, ohne Stützen. Raum abdunkeln – je kleiner und klarer die LED, desto schärfer der Schatten.';

/** Schablonen-Raster (1 = Material) aus dem Bild. */
function threshold(g: Float32Array, thr: number, inv: boolean) {
  const m = new Float32Array(g.length);
  for (let k = 0; k < g.length; k++) m[k] = (inv ? g[k] > thr : g[k] < thr) ? 1 : 0;
  return m;
}

export const SHADOW_GENS: Gen[] = [
  { id: 'cyl', name: 'Schatten-Zylinder', icon: '🕯️', image: 'litho', extra: () => lastNote, preview,
    imgHint: 'Schwarz-Weiß-Silhouette (schwarz = Schatten). Klare Formen, keine Graustufen-Fotos. Dünne Linien ≥ 1 mm im Ergebnis.',
    desc: 'Zylinder-Schablone mit Punkt-LED in der Mitte: rundum (Bild läuft um den ganzen Raum) oder auf eine Wand gerichtet – dann wird das Bild für die Wand entzerrt (Zentralprojektion).', tip: TIP,
    params: [{ key: 'd', label: 'Durchmesser', min: 50, max: 160, step: 2, def: 80, unit: 'mm' }, { key: 'h', label: 'Höhe', min: 50, max: 220, step: 5, def: 110, unit: 'mm' },
      { key: 't', label: 'Wandstärke', min: 1.2, max: 3, step: 0.1, def: 1.6, unit: 'mm' }, { key: 'mode', label: 'Projektion (0 rundum · 1 auf eine Wand)', min: 0, max: 1, step: 1, def: 1 },
      { key: 'dist', label: 'Abstand zur Wand (Mitte Lampe)', min: 150, max: 2000, step: 50, def: 400, unit: 'mm' }, { key: 'led', label: 'LED-Höhe über Zylinderboden', min: 10, max: 150, step: 1, def: 45, unit: 'mm' },
      { key: 'thr', label: 'Schwelle schwarz/weiß', min: 0.2, max: 0.8, step: 0.05, def: 0.5 }, { key: 'inv', label: 'Umkehren (0/1)', min: 0, max: 1, step: 1, def: 0 },
      { key: 'bridge', label: 'Stegbreite für Inseln', min: 0.6, max: 3, step: 0.1, def: 1.0, unit: 'mm' }, { key: 'rim', label: 'Rand oben/unten', min: 3, max: 20, step: 1, def: 6, unit: 'mm' },
      { key: 'base', label: baseLabel, min: 0, max: 3, step: 1, def: 1 }, { key: 'res', label: 'Auflösung', min: 0.2, max: 0.6, step: 0.05, def: 0.3, unit: 'mm' }],
    build: (w, p, _t, im) => {
      if (!im) throw new Error('Bitte zuerst eine Silhouette wählen.');
      const R = p.d / 2, C = Math.PI * p.d, H = p.h;
      const gw = Math.max(64, Math.min(2000, Math.round(C / p.res))), gh = Math.max(32, Math.min(900, Math.round(H / p.res)));
      const pitchX = C / gw, pitchZ = H / gh;
      // Bild in feinem Raster vorhalten (Helligkeit 0…1)
      const iw = Math.min(1200, Math.max(200, im.bitmap.width)), ih = Math.round((iw * im.bitmap.height) / im.bitmap.width);
      const bright = brightness(im.bitmap, iw, ih), aspect = ih / iw;
      const kind = SHADOW_BASES[Math.round(p.base)] ?? 'none';
      const lb = lightBase(w, kind, p.d, p.d - 2 * p.t, { ledH: p.led });
      const ledZ = lb.base ? lb.lightZ - lb.top : p.led; // LED-Höhe in Zylinderkoordinaten
      const mat = new Float32Array(gw * gh);
      const D = p.dist, maxA = (62 * Math.PI) / 180;
      // Bildgröße an der Wand: Breite so, dass ±maxA genutzt wird; Höhe nach Seitenverhältnis, mittig auf Höhe der Zylindermitte
      const Wimg = 2 * D * Math.tan(maxA) * 0.92, Himg = Wimg * aspect;
      const zc = ledZ + ((H / 2 - ledZ) * D) / R;
      let used = 0;
      for (let j = 0; j < gh; j++) {
        const z = (gh - 1 - j + 0.5) * pitchZ; // Zeile 0 = oben
        for (let i = 0; i < gw; i++) {
          const k = j * gw + i;
          if (z < p.rim || z > H - p.rim) { mat[k] = 1; continue; }
          const th = ((i + 0.5) / gw) * Math.PI * 2 - Math.PI; // −π … π, 0 = zur Wand
          let u: number, v: number;
          if (p.mode < 0.5) {
            u = 1 - (th + Math.PI) / (2 * Math.PI); v = 1 - (z - p.rim) / (H - 2 * p.rim);
          } else {
            if (Math.abs(th) > maxA) { mat[k] = 1; continue; }
            const s = D / (R * Math.cos(th)), yw = D * Math.tan(th), zw = ledZ + (z - ledZ) * s;
            u = 0.5 - yw / Wimg; v = 0.5 - (zw - zc) / Himg;
          }
          if (u < 0 || u > 1 || v < 0 || v > 1) { mat[k] = 1; continue; }
          const b = sample(bright, iw, ih, u, v);
          mat[k] = (p.inv ? b > p.thr : b < p.thr) ? 1 : 0;
          used++;
        }
      }
      if (!used) throw new Error('Das Bild trifft die Lampe nicht – LED-Höhe oder Wandabstand ändern.');
      // Nahtstege bei ±90° (dort wird der Mantel in zwei Hälften gebogen)
      const seamCols = Math.max(2, Math.round(2.4 / pitchX));
      for (const c of [Math.round(gw / 4), Math.round((3 * gw) / 4)]) for (let j = 0; j < gh; j++) for (let i = c - seamCols; i <= c + seamCols; i++) mat[j * gw + ((i + gw) % gw)] = 1;
      const islands = bridgeIslands(mat, gw, gh, Math.max(2, Math.round(p.bridge / pitchX)));
      // Zwei Hälften (θ −π/2 … π/2 und π/2 … 3π/2) mit Überlappung, je abgewickelt → gebogen → vereint
      const half = (c0: number) => {
        const cols = Math.round(gw / 2) + 2 * seamCols;
        const sub = new Float32Array(cols * gh);
        for (let j = 0; j < gh; j++) for (let i = 0; i < cols; i++) sub[j * cols + i] = mat[j * gw + ((c0 - seamCols + i + gw) % gw)];
        const cs = contour(w, sub, cols, gh, pitchX).scale([1, pitchZ / pitchX]);
        const th0 = ((c0 - seamCols) / gw) * Math.PI * 2 - Math.PI, Rin = R - p.t;
        return cs.extrude(p.t).refineToLength(1.2).warp((v) => {
          const th = th0 + v[0] / R, r = Rin + v[2], z = v[1];
          v[0] = r * Math.cos(th); v[1] = r * Math.sin(th); v[2] = z;
        });
      };
      const matAt = (th: number, z: number) => {
        if (z < 0) return 1; if (z > H) return 0;
        const i = Math.min(gw - 1, Math.max(0, Math.floor(((th + Math.PI) / (2 * Math.PI)) * gw))), j = Math.min(gh - 1, Math.max(0, gh - 1 - Math.floor(z / pitchZ)));
        return mat[j * gw + i];
      };
      prevFn = p.mode >= 0.5 ? () => {
        const k = 1.25, ar = Himg / Wimg;
        return { title: `Schattenbild an der Wand (zurückgerechnet, ${Math.round((Wimg * k) / 10)} × ${Math.round((Himg * k) / 10)} cm Ausschnitt)`, canvas: wallCanvas((u, v) => {
          const yw = (0.5 - u) * Wimg * k, zw = zc + (0.5 - v) * Himg * k, hd = Math.hypot(D, yw), sR = R / hd;
          return 1 - matAt(Math.atan2(yw, D), ledZ + sR * (zw - ledZ));
        }, 560, Math.round(560 * ar)) };
      } : () => ({ title: 'Schattenbild rundum (abgewickelt, 360°)', canvas: wallCanvas((u, v) => 1 - matAt(Math.PI - u * 2 * Math.PI, H - v * H), 720, Math.round((720 * H) / C)) });
      let shade = half(Math.round(gw / 4)).add(half(Math.round((3 * gw) / 4)));
      const bb = shade.boundingBox();
      shade = shade.translate([0, 0, -bb.min[2]]);
      lastNote = [
        p.mode >= 0.5 ? `Bild an der Wand ca. ${Math.round(Wimg / 10)} × ${Math.round(Himg / 10)} cm bei ${Math.round(D / 10)} cm Abstand (Lampenmitte → Wand), Rückseite geschlossen. Lampe mit der Naht-Seite nach hinten aufstellen.` : 'Bild läuft einmal rundum über alle Wände.',
        islands ? `${islands} lose Insel(n) mit Stegen (${p.bridge} mm) angebunden.` : 'Keine losen Inseln.',
        lb.note, kind === 'kit001' ? 'Hinweis: Die Kit-LED ist flächig – der Schatten wird weicher als mit einer Punkt-LED.' : '',
      ].filter(Boolean).join(' ');
      if (!lb.base) return shade;
      return w.Manifold.union([lb.base, shade.translate([0, 0, lb.top])]);
    } },

  { id: 'box', name: 'Schatten-Box (flache Schablone)', icon: '🗿', image: 'litho', extra: () => lastNote, preview,
    imgHint: 'Schwarz-Weiß-Silhouette, schwarz = Schatten.',
    desc: 'Flache Schablone im Rahmen, dahinter eine Punkt-LED auf dem Fuß – wirft das Motiv vergrößert an die Wand (wie eine Schattenspiel-Box). Platte und Fuß sind getrennte Teile.', tip: TIP + ' Platte liegend drucken (Vorderseite unten), Fuß ohne Stützen.',
    params: [{ key: 'w', label: 'Plattenbreite', min: 50, max: 200, step: 5, def: 100, unit: 'mm' }, { key: 't', label: 'Plattenstärke', min: 1.2, max: 3, step: 0.1, def: 1.6, unit: 'mm' },
      { key: 'frame', label: 'Rahmen', min: 3, max: 15, step: 1, def: 6, unit: 'mm' }, { key: 'gap', label: 'Abstand LED ↔ Platte', min: 15, max: 120, step: 1, def: 40, unit: 'mm' },
      { key: 'dist', label: 'Abstand Platte ↔ Wand', min: 100, max: 2000, step: 50, def: 500, unit: 'mm' },
      { key: 'thr', label: 'Schwelle schwarz/weiß', min: 0.2, max: 0.8, step: 0.05, def: 0.5 }, { key: 'inv', label: 'Umkehren (0/1)', min: 0, max: 1, step: 1, def: 0 },
      { key: 'bridge', label: 'Stegbreite für Inseln', min: 0.6, max: 3, step: 0.1, def: 1.0, unit: 'mm' }, { key: 'layout', label: 'Ansicht (0 zusammengebaut · 1 Druckanordnung)', min: 0, max: 1, step: 1, def: 0 },
      { key: 'res', label: 'Auflösung', min: 0.15, max: 0.6, step: 0.05, def: 0.25, unit: 'mm' }],
    build: (w, p, _t, im) => {
      if (!im) throw new Error('Bitte zuerst eine Silhouette wählen.');
      const W = p.w, H = (W * im.bitmap.height) / im.bitmap.width, f = p.frame;
      const gw = Math.max(32, Math.min(1600, Math.round(W / p.res))), gh = Math.max(32, Math.min(1600, Math.round(H / p.res))), pitch = W / gw;
      const fg = Math.round(f / pitch), GW = gw + 2 * fg, GH = gh + 2 * fg;
      const g = brightness(im.bitmap, gw, gh), mat = new Float32Array(GW * GH).fill(1);
      const inner = threshold(g, p.thr, !!p.inv);
      for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) mat[(j + fg) * GW + i + fg] = inner[j * gw + i];
      const islands = bridgeIslands(mat, GW, GH, Math.max(2, Math.round(p.bridge / pitch)));
      const cs = contour(w, mat, GW, GH, pitch);
      const PW = GW * pitch, PH = GH * pitch;
      prevFn = () => ({ title: 'Schattenbild an der Wand', canvas: wallCanvas((u, v) => 1 - mat[Math.min(GH - 1, Math.floor(v * GH)) * GW + Math.min(GW - 1, Math.floor(u * GW))], 560, Math.round((560 * GH) / GW)) });
      // Platte aufrecht (x = Breite, z = Höhe), Licht fällt in +y; Ansicht von der LED-Seite = Bild richtig herum
      const plate = cs.translate([-PW / 2, 0]).extrude(p.t).rotate([90, 0, 0]).translate([0, p.t / 2, 10]);
      // Fuß: Brett mit Nut für die Platte und LED-Stab hinten (Mitte der Platte auf LED-Höhe)
      const footL = p.gap + 25, footW = Math.min(PW, 70), slotD = 8, ledZ = 10 - slotD + PH / 2;
      let foot = w.Manifold.cube([footW, footL, 10]).translate([-footW / 2, -footL + 8, 0])
        .subtract(w.Manifold.cube([PW + 2, p.t + 0.35, slotD + 1]).translate([-PW / 2 - 1, -(p.t + 0.35) / 2, 10 - slotD]));
      foot = foot.add(w.Manifold.cube([footW, 4, 10 + slotD]).translate([-footW / 2, -p.t / 2 - 0.2 - 4, 0])).add(w.Manifold.cube([footW, 4, 10 + slotD]).translate([-footW / 2, p.t / 2 + 0.2, 0]));
      const post = w.Manifold.cylinder(ledZ, 5, 4, 48).translate([0, -p.gap, 0])
        .subtract(w.Manifold.cylinder(6, 2.6, 2.6, 32).translate([0, -p.gap, ledZ - 5.5]))
        .subtract(w.Manifold.cylinder(ledZ + 2, 1.6, 1.6, 24).translate([0, -p.gap, -1]))
        .subtract(w.Manifold.cube([3.2, p.gap / 2 + 6, 4]).translate([-1.6, -p.gap, -1]));
      foot = foot.add(post).subtract(w.Manifold.cube([3.2, footL, 4]).translate([-1.6, -footL + 8 - 1, -1]));
      const s = (p.gap + p.dist) / p.gap;
      lastNote = `Vergrößerung ${s.toLocaleString('de-DE', { maximumFractionDigits: 1 })}× → Bild an der Wand ca. ${Math.round((W * s) / 10)} × ${Math.round((H * s) / 10)} cm. ${islands ? `${islands} lose Insel(n) mit Stegen angebunden.` : 'Keine losen Inseln.'} Punkt-LED 5 mm (klar) oben in den Stab, Drähte durch Stab und Rille im Boden.`;
      if (p.layout) {
        const flat = cs.extrude(p.t);
        const fb = foot.boundingBox();
        return w.Manifold.union([flat.translate([-PW / 2 - (fb.max[0] - fb.min[0]) / 2 - 10, -PH / 2, 0]), foot.translate([PW / 2 + 10 - fb.min[0] - (fb.max[0] - fb.min[0]) / 2, 0, 0])]);
      }
      return w.Manifold.union([foot, plate.translate([0, 0, 10 - slotD - 10])]);
    } },
];
