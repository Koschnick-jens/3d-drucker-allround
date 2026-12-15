/**
 * Gemeinsamer Geometrie-Kern für Lithophane-Maker, Schattenlampen-Designer und Lampen-Designer:
 * Lithophane-Mantel (rund oder n-eckig), Lithophane-Kugel, Lichtsockel (Bambu Lab LED Lamp Kit 001, E14, Teelicht,
 * LED-Streifen, 5-mm-LED), Konturen aus Rasterbildern (Marching Squares) für Schablonen.
 */
import type { ManifoldToplevel, Manifold, CrossSection } from 'manifold-3d';

type V3 = [number, number, number];

/** Geschlossener Körper aus Positionen und Dreiecken; Orientierung wird über das Volumen geprüft. */
export function meshSolid(w: ManifoldToplevel, pos: number[] | Float32Array, tri: number[]): Manifold {
  const P = pos instanceof Float32Array ? pos : new Float32Array(pos);
  const T = new Uint32Array(tri);
  let vol = 0;
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
    vol += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]);
  }
  if (vol < 0) for (let t = 0; t < T.length; t += 3) { const x = T[t + 1]; T[t + 1] = T[t + 2]; T[t + 2] = x; }
  return new w.Manifold(new w.Mesh({ numProp: 3, vertProperties: P, triVerts: T }));
}

/** Bilinear abtasten (u, v in 0…1, v = 0 oben). */
export function sample(g: Float32Array, gw: number, gh: number, u: number, v: number) {
  const x = Math.min(gw - 1, Math.max(0, u * (gw - 1))), y = Math.min(gh - 1, Math.max(0, v * (gh - 1)));
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const i2 = Math.min(gw - 1, i + 1), j2 = Math.min(gh - 1, j + 1);
  return (g[j * gw + i] * (1 - fx) + g[j * gw + i2] * fx) * (1 - fy) + (g[j2 * gw + i] * (1 - fx) + g[j2 * gw + i2] * fx) * fy;
}

export interface Img { g: Float32Array; gw: number; gh: number }

/**
 * Lithophane-Mantel: außen glatt (rund oder n-eckig), innen Relief. Dicke = tmin + (1 − Helligkeit)·(tmax − tmin).
 * Das Bild läuft einmal ganz herum (Panorama). Unten und oben je ein voller Rand (rim mm, Dicke tmax).
 */
export function lithoShell(w: ManifoldToplevel, img: Img, o: { d: number; h: number; tmin: number; tmax: number; rim: number; sides: number; res: number }): Manifold {
  const R = o.d / 2, C = Math.PI * o.d;
  const nt = Math.max(64, Math.min(2400, Math.round(C / o.res))), nz = Math.max(8, Math.min(1400, Math.round(o.h / o.res)));
  const sides = o.sides >= 3 ? Math.round(o.sides) : 0;
  const rOut = (th: number) => {
    if (!sides) return R;
    const seg = (2 * Math.PI) / sides, a = ((th % seg) + seg) % seg - seg / 2;
    return (R * Math.cos(Math.PI / sides)) / Math.cos(a);
  };
  const imgH = o.h - 2 * o.rim;
  const pos: number[] = [];
  for (let k = 0; k < 2; k++) for (let iz = 0; iz <= nz; iz++) {
    const z = (iz / nz) * o.h;
    for (let it = 0; it < nt; it++) {
      const th = (it / nt) * Math.PI * 2, ro = rOut(th);
      let r = ro;
      if (k === 1) {
        let t = o.tmax;
        if (z > o.rim && z < o.h - o.rim && imgH > 1) t = o.tmin + (1 - sample(img.g, img.gw, img.gh, it / nt, 1 - (z - o.rim) / imgH)) * (o.tmax - o.tmin);
        r = ro - t;
      }
      pos.push(r * Math.cos(th), r * Math.sin(th), z);
    }
  }
  const O = (iz: number, it: number) => iz * nt + (it % nt), I = (iz: number, it: number) => (nz + 1) * nt + iz * nt + (it % nt);
  const tri: number[] = [];
  for (let iz = 0; iz < nz; iz++) for (let it = 0; it < nt; it++) {
    tri.push(O(iz, it), O(iz, it + 1), O(iz + 1, it + 1), O(iz, it), O(iz + 1, it + 1), O(iz + 1, it));
    tri.push(I(iz, it), I(iz + 1, it + 1), I(iz, it + 1), I(iz, it), I(iz + 1, it), I(iz + 1, it + 1));
  }
  for (let it = 0; it < nt; it++) {
    tri.push(O(0, it), I(0, it), I(0, it + 1), O(0, it), I(0, it + 1), O(0, it + 1));
    tri.push(O(nz, it), O(nz, it + 1), I(nz, it + 1), O(nz, it), I(nz, it + 1), I(nz, it));
  }
  return meshSolid(w, pos, tri);
}

/**
 * Lithophane-Kugel (Mond/Erde): Bild als Rundum-Karte (equirektangular, 2:1). Außen glatt, innen Relief.
 * Unten eine Öffnung (Ø open) für den Lichtsockel. Liegt mit der Öffnung auf z = 0.
 */
export function lithoSphere(w: ManifoldToplevel, img: Img, o: { d: number; tmin: number; tmax: number; open: number; res: number }): Manifold {
  const R = o.d / 2;
  const nt = Math.max(64, Math.min(2000, Math.round((Math.PI * o.d) / o.res)));
  const latOpen = Math.asin(Math.min(0.95, o.open / 2 / R)); // Öffnungswinkel ab Südpol
  const phi0 = -Math.PI / 2 + latOpen, phi1 = Math.PI / 2;
  const nz = Math.max(16, Math.min(1000, Math.round((R * (phi1 - phi0)) / o.res)));
  const pos: number[] = [];
  // Ringe iz = 0…nz-1 (Nordpol separat)
  for (let k = 0; k < 2; k++) for (let iz = 0; iz < nz; iz++) {
    const phi = phi0 + ((phi1 - phi0) * iz) / nz;
    for (let it = 0; it < nt; it++) {
      const th = (it / nt) * Math.PI * 2;
      let r = R;
      if (k === 1) r = R - (o.tmin + (1 - sample(img.g, img.gw, img.gh, it / nt, 0.5 - phi / Math.PI)) * (o.tmax - o.tmin));
      pos.push(r * Math.cos(phi) * Math.cos(th), r * Math.cos(phi) * Math.sin(th), r * Math.sin(phi));
    }
  }
  const nO = 2 * nz * nt, nI = nO + 1;
  const tN = o.tmin + (1 - sample(img.g, img.gw, img.gh, 0.5, 0)) * (o.tmax - o.tmin);
  pos.push(0, 0, R, 0, 0, R - tN);
  const O = (iz: number, it: number) => iz * nt + (it % nt), I = (iz: number, it: number) => nz * nt + iz * nt + (it % nt);
  const tri: number[] = [];
  for (let iz = 0; iz < nz - 1; iz++) for (let it = 0; it < nt; it++) {
    tri.push(O(iz, it), O(iz, it + 1), O(iz + 1, it + 1), O(iz, it), O(iz + 1, it + 1), O(iz + 1, it));
    tri.push(I(iz, it), I(iz + 1, it + 1), I(iz, it + 1), I(iz, it), I(iz + 1, it), I(iz + 1, it + 1));
  }
  for (let it = 0; it < nt; it++) {
    tri.push(O(nz - 1, it), O(nz - 1, it + 1), nO);
    tri.push(I(nz - 1, it + 1), I(nz - 1, it), nI);
    tri.push(O(0, it), I(0, it), I(0, it + 1), O(0, it), I(0, it + 1), O(0, it + 1));
  }
  const m = meshSolid(w, pos, tri);
  return m.translate([0, 0, -m.boundingBox().min[2]]);
}

/* ------------------------------------------------------------------ Lichtsockel */

export type BaseKind = 'none' | 'kit001' | 'e14' | 'tealight' | 'strip' | 'led5';
export const BASE_NAMES: Record<BaseKind, string> = {
  none: 'ohne Sockel', kit001: 'Bambu Lab LED Lamp Kit 001', e14: 'E14-Fassung (230 V)', tealight: 'LED-Teelicht Ø 38 mm', strip: 'LED-Streifen 5 V (USB)', led5: '5-mm-LED / Punkt-LED (Schatten)',
};
/** Auswahl als Zahl für Regler: 0 … 5 */
export const BASE_ORDER: BaseKind[] = ['none', 'kit001', 'e14', 'tealight', 'strip', 'led5'];

/**
 * Aufnahmering für das Bambu Lab LED Lamp Kit 001 (MH001) – nachgemessen an einem Kit-kompatiblen Schirm:
 * Außen Ø 70, Bohrung Ø 60, Höhe 8,3 mm, innen 4 Rastnasen (r 27 mm, je 6° breit, bei 71°/109°/251°/289°, z 0,8–4,8).
 * Die LED-Einheit wird von unten eingesetzt und gedreht. Vor einem großen Druck den Ring einzeln testen.
 */
export function kitRing(w: ManifoldToplevel, outerD = 70): Manifold {
  const h = 8.3, ri = 30.1;
  let ring = w.Manifold.cylinder(h, outerD / 2, outerD / 2, 128).subtract(w.Manifold.cylinder(h + 2, ri, ri, 128).translate([0, 0, -1]));
  const lug = (deg: number) => {
    const a0 = ((deg - 3) * Math.PI) / 180, a1 = ((deg + 3) * Math.PI) / 180;
    const pts: V3[] = [];
    for (const a of [a0, a1]) for (const r of [27, ri + 0.4]) for (const z of [0.8, 4.8]) pts.push([r * Math.cos(a), r * Math.sin(a), z]);
    return w.Manifold.hull(pts);
  };
  ring = ring.add(w.Manifold.union([71, 109, 251, 289].map(lug)));
  return ring;
}

/**
 * Lichtsockel, auf dem ein Schirm/Mantel mit Innen-Ø dIn steht. Oberkante bei z = top (Rückgabe), Schirm wird dort aufgesetzt.
 * Der Sockel ist so breit wie der Schirm (dOut) und hat einen Zentrierring nach oben.
 */
export function lightBase(w: ManifoldToplevel, kind: BaseKind, dOut: number, dIn: number, o: { ledH?: number } = {}): { base: Manifold | null; top: number; note: string; lightZ: number } {
  if (kind === 'none') return { base: null, top: 0, note: '', lightZ: 0 };
  const R = Math.max(dOut / 2 + 1, kind === 'kit001' ? 38 : 25), lipR = dIn / 2 - 0.3;
  const lip = (z: number) => (lipR > 12 ? w.Manifold.cylinder(5, lipR, lipR, 128).subtract(w.Manifold.cylinder(7, lipR - 2, lipR - 2, 128).translate([0, 0, -1])).translate([0, 0, z]) : null);
  const cable = (z: number) => w.Manifold.cube([R + 2, 9, 7]).translate([0, -4.5, z]);
  let base: Manifold, top: number, note: string, lightZ: number;
  switch (kind) {
    case 'kit001': {
      // Kit-Ring liegt unten im Sockel; der Sockel ist ein Rohr um den Ring
      const H = 14;
      base = w.Manifold.cylinder(H, R, R - 1, 128).subtract(w.Manifold.cylinder(H + 2, 35.2, 35.2, 128).translate([0, 0, -1])).add(kitRing(w, 70.6));
      top = H; lightZ = 20;
      note = 'Bambu Lab LED Lamp Kit 001: LED-Einheit von unten in den Ring setzen und drehen. Ring-Maße nachgemessen – vor dem großen Druck den Sockel einzeln drucken und testen.';
      break;
    }
    case 'e14': {
      const H = 30, sd = 29, ro = sd / 2 + 2.4;
      base = w.Manifold.cylinder(H, R, R - 2, 128).subtract(w.Manifold.cylinder(H - 3, R - 2.4, R - 4, 128).translate([0, 0, -1]));
      base = base.add(w.Manifold.cylinder(H + 12, ro, ro, 64)).subtract(w.Manifold.cylinder(30, sd / 2 + 0.25, sd / 2 + 0.25, 64).translate([0, 0, H + 12 - 28])).subtract(w.Manifold.cylinder(H, 6, 6, 32).translate([0, 0, -1]));
      base = base.subtract(cable(-1));
      top = H; lightZ = H + 12 + 30;
      note = 'E14-Fassung (Ø 29 mm, ca. 28 mm tief) von oben einstecken, Kabel unten seitlich heraus. Nur LED-Leuchtmittel (max. 5 W). 230-V-Anschluss nur durch eine Elektrofachkraft.';
      break;
    }
    case 'tealight': {
      const H = 18;
      base = w.Manifold.cylinder(H, R, R - 1.5, 128).subtract(w.Manifold.cylinder(H, 19.4, 19.4, 96).translate([0, 0, 3]));
      top = H; lightZ = 12;
      note = 'LED-Teelicht (Ø 38 mm) in die Mulde legen – nur LED, keine echte Kerze!';
      break;
    }
    case 'strip': {
      const H = 20, colH = Math.max(30, (o.ledH ?? 80));
      base = w.Manifold.cylinder(H, R, R - 1.5, 128).subtract(w.Manifold.cylinder(H - 3, R - 2.4, R - 3.5, 128).translate([0, 0, -1]));
      base = base.add(w.Manifold.cylinder(colH, 9, 9, 64).translate([0, 0, H])).subtract(w.Manifold.cylinder(colH + H + 2, 5.5, 5.5, 32).translate([0, 0, -1])).subtract(cable(-1));
      top = H; lightZ = H + colH / 2;
      note = `LED-Streifen 5 V (z. B. 30 LED/m, warmweiß) um die Säule (Ø 18 mm, ${Math.round(colH)} mm hoch) wickeln, Kabel innen durch die Säule nach unten und seitlich heraus (USB).`;
      break;
    }
    case 'led5': {
      const H = 16, post = Math.max(20, o.ledH ?? 60);
      base = w.Manifold.cylinder(H, R, R - 1.5, 128).subtract(w.Manifold.cylinder(H - 3, R - 2.4, R - 3.5, 128).translate([0, 0, -1]));
      base = base.add(w.Manifold.cylinder(post, 4.5, 3.6, 48).translate([0, 0, H - 0.01]))
        .subtract(w.Manifold.cylinder(6, 2.6, 2.6, 32).translate([0, 0, H + post - 5.5]))
        .subtract(w.Manifold.cylinder(H + post, 1.6, 1.6, 24).translate([0, 0, -1])).subtract(cable(-1));
      top = H; lightZ = H + post;
      note = `Punkt-LED: 5-mm-LED (klar, nicht diffus – sonst wird der Schatten unscharf) oben in den Stab (Höhe ${Math.round(H + post)} mm über dem Tisch), Drähte durch den Stab nach unten. Mit 5 V und Vorwiderstand (z. B. 100 Ω für eine weiße LED) oder einem USB-LED-Modul.`;
      break;
    }
  }
  const l = lip(top);
  if (l && kind !== 'kit001') base = base.add(l);
  else if (l) base = base.add(l);
  return { base, top, note, lightZ };
}

/* ------------------------------------------------------------------ Konturen (Marching Squares) */

/**
 * Konturen der Fläche „Material“ (val ≥ 0,5) eines Rasters als CrossSection (mm).
 * Raster: gw × gh, Zeile 0 = oben; pitch mm je Zelle. Der Rand wird als leer behandelt (Konturen sind geschlossen).
 */
export function contour(w: ManifoldToplevel, val: Float32Array, gw: number, gh: number, pitch: number): CrossSection {
  const W = gw + 2, H = gh + 2;
  const v = (i: number, j: number) => (i <= 0 || j <= 0 || i >= W - 1 || j >= H - 1 ? 0 : val[(j - 1) * gw + (i - 1)]);
  // Punkt auf Kante: Schlüssel = horizontale (0) oder vertikale (1) Kante
  const pts = new Map<number, [number, number]>();
  const hKey = (i: number, j: number) => (j * W + i) * 2, vKey = (i: number, j: number) => (j * W + i) * 2 + 1;
  const pt = (key: number): [number, number] => {
    let p = pts.get(key);
    if (p) return p;
    const idx = key >> 1, i = idx % W, j = (idx - i) / W;
    let x: number, y: number;
    if ((key & 1) === 0) { const a = v(i, j), b = v(i + 1, j), t = (0.5 - a) / (b - a || 1e-9); x = i + Math.min(1, Math.max(0, t)); y = j; }
    else { const a = v(i, j), b = v(i, j + 1), t = (0.5 - a) / (b - a || 1e-9); x = i; y = j + Math.min(1, Math.max(0, t)); }
    p = [(x - 1) * pitch, (gh - (y - 1) - 1) * pitch];
    pts.set(key, p);
    return p;
  };
  // Segmente: von → nach (Material links in Bildkoordinaten)
  const next = new Map<number, number>();
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    const a = v(i, j) >= 0.5 ? 1 : 0, b = v(i + 1, j) >= 0.5 ? 1 : 0, c = v(i + 1, j + 1) >= 0.5 ? 1 : 0, d = v(i, j + 1) >= 0.5 ? 1 : 0;
    const code = a * 8 + b * 4 + c * 2 + d;
    if (code === 0 || code === 15) continue;
    const T = hKey(i, j), R = vKey(i + 1, j), B = hKey(i, j + 1), L = vKey(i, j);
    const seg = (p: number, q: number) => next.set(p, q);
    switch (code) {
      case 1: seg(B, L); break; case 2: seg(R, B); break; case 3: seg(R, L); break; case 4: seg(T, R); break;
      case 5: seg(T, L); seg(B, R); break; // Sattel: getrennt
      case 6: seg(T, B); break; case 7: seg(T, L); break; case 8: seg(L, T); break; case 9: seg(B, T); break;
      case 10: seg(L, B); seg(R, T); break; case 11: seg(R, T); break; case 12: seg(L, R); break; case 13: seg(B, R); break; case 14: seg(L, B); break;
    }
  }
  const loops: [number, number][][] = [];
  const seen = new Set<number>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop: [number, number][] = [];
    let k: number | undefined = start;
    while (k !== undefined && !seen.has(k)) { seen.add(k); loop.push(pt(k)); k = next.get(k); }
    if (loop.length >= 3) loops.push(loop);
  }
  // Marching Squares liefert eine einheitliche Umlaufrichtung (Material immer auf derselben Seite):
  // Netto-Fläche negativ → alle Schleifen umdrehen (Außen gegen den Uhrzeigersinn, Löcher im Uhrzeigersinn).
  const signed = loops.reduce((s, c) => s + c.reduce((a, p, i) => { const q = c[(i + 1) % c.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0), 0);
  if (signed < 0) loops.forEach((c) => c.reverse());
  return new w.CrossSection(loops);
}

/**
 * Inseln (Material ohne Verbindung zum Rand) anbinden, damit beim Ausschneiden nichts herausfällt:
 * winzige Splitter (< minCells) werden entfernt, jede andere Insel bekommt den kürzesten geraden Steg (4 Richtungen)
 * zu anderem Material. mat: 1 = Material. Gibt die Anzahl angebundener Inseln zurück (entfernte Splitter zählen nicht).
 */
export function bridgeIslands(mat: Float32Array, gw: number, gh: number, bridgeCells: number, minCells = 6): number {
  let bridged = 0;
  const lab = new Int32Array(gw * gh);
  const label = () => {
    lab.fill(-1);
    const comps: number[][] = [];
    const stack: number[] = [];
    const grow = (k0: number, id: number, cells: number[]) => {
      lab[k0] = id; stack.push(k0);
      while (stack.length) {
        const k = stack.pop()!, i = k % gw, j = (k - i) / gw; cells.push(k);
        if (i > 0 && mat[k - 1] >= 0.5 && lab[k - 1] < 0) { lab[k - 1] = id; stack.push(k - 1); }
        if (i < gw - 1 && mat[k + 1] >= 0.5 && lab[k + 1] < 0) { lab[k + 1] = id; stack.push(k + 1); }
        if (j > 0 && mat[k - gw] >= 0.5 && lab[k - gw] < 0) { lab[k - gw] = id; stack.push(k - gw); }
        if (j < gh - 1 && mat[k + gw] >= 0.5 && lab[k + gw] < 0) { lab[k + gw] = id; stack.push(k + gw); }
      }
    };
    const main: number[] = [];
    // Festland: alles Material, das den Rand berührt
    for (let i = 0; i < gw; i++) for (const k of [i, (gh - 1) * gw + i]) if (mat[k] >= 0.5 && lab[k] < 0) grow(k, 0, main);
    for (let j = 0; j < gh; j++) for (const k of [j * gw, j * gw + gw - 1]) if (mat[k] >= 0.5 && lab[k] < 0) grow(k, 0, main);
    for (let k = 0; k < gw * gh; k++) if (mat[k] >= 0.5 && lab[k] < 0) { const c: number[] = []; grow(k, comps.length + 1, c); comps.push(c); }
    return comps;
  };
  const half = Math.max(0, Math.floor(bridgeCells / 2));
  for (let pass = 0; pass < 400; pass++) {
    const comps = label();
    if (!comps.length) break;
    let changed = false;
    for (let ci = 0; ci < comps.length; ci++) {
      const cells = comps[ci], id = ci + 1;
      if (cells.length < minCells) { for (const k of cells) mat[k] = 0; changed = true; continue; }
      // kürzester Steg: von Randzellen der Insel in 4 Richtungen bis zu Material einer anderen Komponente
      let best = { len: Infinity, k: -1, di: 0, dj: 0 };
      const step = Math.max(1, Math.floor(cells.length / 600));
      for (let n = 0; n < cells.length; n += step) {
        const k = cells[n], i = k % gw, j = (k - i) / gw;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ni = i + di, nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= gw || nj >= gh || lab[nj * gw + ni] === id) continue; // nur Randzellen nach außen
          for (let L = 1; L < best.len; L++) {
            const x = i + di * L, y = j + dj * L;
            if (x < 0 || y < 0 || x >= gw || y >= gh) break;
            const q = y * gw + x;
            if (mat[q] >= 0.5 && lab[q] !== id) { best = { len: L, k, di, dj }; break; }
          }
        }
      }
      if (best.k < 0) continue;
      const i0 = best.k % gw, j0 = (best.k - i0) / gw;
      for (let L = 0; L <= best.len; L++) for (let o = -half; o <= half; o++) {
        const x = i0 + best.di * L + (best.dj ? o : 0), y = j0 + best.dj * L + (best.di ? o : 0);
        if (x >= 0 && y >= 0 && x < gw && y < gh) mat[y * gw + x] = 1;
      }
      bridged++;
      changed = true;
      break; // nach jedem Steg neu beschriften (Inseln können verschmolzen sein)
    }
    if (!changed) break;
  }
  return bridged;
}

/* ------------------------------------------------------------------ Vorschau-Bilder */

/** Durchlicht eines Lithophanes: Helligkeit ≈ exp(−k·Dicke), warmweißes Licht. Dicke je Rasterpunkt in mm. */
export function transmissionCanvas(thick: (u: number, v: number) => number, wpx: number, hpx: number, tmin: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = wpx; c.height = hpx;
  const ctx = c.getContext('2d')!, id = ctx.createImageData(wpx, hpx);
  for (let y = 0; y < hpx; y++) for (let x = 0; x < wpx; x++) {
    const t = thick(x / (wpx - 1), y / (hpx - 1)), L = Math.exp(-1.25 * (t - tmin)), k = (y * wpx + x) * 4;
    id.data[k] = 255 * Math.min(1, L * 1.0); id.data[k + 1] = 235 * L; id.data[k + 2] = 190 * L; id.data[k + 3] = 255;
  }
  ctx.putImageData(id, 0, 0);
  return c;
}

/** Schattenbild: hell = Licht, dunkel = Schatten (lit(u, v) liefert 0…1). */
export function wallCanvas(lit: (u: number, v: number) => number, wpx: number, hpx: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = wpx; c.height = hpx;
  const ctx = c.getContext('2d')!, id = ctx.createImageData(wpx, hpx);
  for (let y = 0; y < hpx; y++) for (let x = 0; x < wpx; x++) {
    const L = lit(x / (wpx - 1), y / (hpx - 1)), k = (y * wpx + x) * 4, fall = 1 - 0.35 * Math.hypot(x / wpx - 0.5, y / hpx - 0.5);
    id.data[k] = 40 + 215 * L * fall; id.data[k + 1] = 36 + 200 * L * fall; id.data[k + 2] = 30 + 160 * L * fall; id.data[k + 3] = 255;
  }
  ctx.putImageData(id, 0, 0);
  return c;
}
