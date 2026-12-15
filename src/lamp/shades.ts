/**
 * Lampen-Designer: eigene parametrische Lampenschirme (Bauformen wie sie auf MakerWorld & Co. beliebt sind,
 * aber selbst konstruiert) + Sockel mit Fassungshalter und Bodenplatte.
 */
import { lightBase } from '../litho/core';
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import { basePlate, PLATE_DEFAULT, PLATE_JOINS, type PlateJoin } from '../connect/connectors';
import { LIGHTS, type LightDef, type Bulb } from './data';

export type LampKind = 'table' | 'pendant' | 'night';
export type Profile = 'zyl' | 'kegel' | 'trichter' | 'bauch' | 'glocke' | 'kugel';
export type Surface = 'glatt' | 'spirale' | 'welle' | 'falten' | 'facetten' | 'waben' | 'voronoi' | 'mond' | 'pilz' | 'litho';

export interface LampSpec {
  kind: LampKind; profile: Profile; surface: Surface;
  /** Schirm: Höhe, Ø unten, Ø oben (mm) */
  h: number; db: number; dt: number;
  /** Bauch (mm zusätzlicher Radius in der Mitte) */
  belly: number;
  wall: number;
  /** Rippen/Wellen/Falten-Anzahl, Amplitude (mm), Verdrehung (°), Reihen */
  n: number; amp: number; twist: number; rows: number;
  /** Löcher: Stegbreite (mm), Seed */
  strut: number; seed: number;
  lightId: string; bulbId: string;
  join: PlateJoin; material: string;
  /** Sockel-Höhe (mm) */
  baseH: number;
}

export const SURFACES: { id: Surface; name: string; icon: string; tip: string }[] = [
  { id: 'glatt', name: 'Glatt', icon: '⚪', tip: 'Schlichter Schirm – im Vasenmodus besonders gleichmäßig.' },
  { id: 'spirale', name: 'Spirale (verdrehte Rippen)', icon: '🌀', tip: 'Rippen, die sich nach oben verdrehen. Druckt im Vasenmodus ohne Stützen.' },
  { id: 'welle', name: 'Wellen (waagerecht)', icon: '〰️', tip: 'Ringförmige Wellen – wirft schöne Lichtstreifen.' },
  { id: 'falten', name: 'Faltpapier (Plissee)', icon: '🪭', tip: 'Versetzte Falten wie gefaltetes Papier. Rauten-Licht.' },
  { id: 'facetten', name: 'Low-Poly (Facetten)', icon: '💎', tip: 'Wenige, zufällig verschobene Flächen – moderner Kristall-Look.' },
  { id: 'waben', name: 'Waben-Lochmuster', icon: '🐝', tip: 'Sechseck-Löcher, Licht fällt direkt durch. Ohne Stützen druckbar, wenn die Löcher spitz nach oben zeigen.' },
  { id: 'voronoi', name: 'Voronoi', icon: '🕸️', tip: 'Organisches Zellen-Gitter. Stegbreite ≥ 3 mm, sonst wird es instabil.' },
  { id: 'mond', name: 'Mond (Krater)', icon: '🌕', tip: 'Kugel mit Kratern – dünne Stellen leuchten heller (Lithophane-Effekt). Weißes PLA/PETG, 100 % Füllung.' },
  { id: 'litho', name: 'Lithophane (Foto)', icon: '🖼️', tip: 'Foto läuft einmal rundum im Schirm: dunkle Stellen dick, helle dünn – leuchtet erst mit Licht als Bild. Außen glatt, weißes PLA, 100 % Infill, 0,12 mm. Formen: Zylinder, Kegel, Bauch, Glocke …' },
  { id: 'pilz', name: 'Pilz (Hut auf Stiel)', icon: '🍄', tip: 'Hut sitzt mit drei Stegen auf dem Fassungsrohr. Hut kopfüber drucken.' },
];
export const PROFILES: { id: Profile; name: string }[] = [
  { id: 'zyl', name: 'Zylinder' }, { id: 'kegel', name: 'Kegel (unten breit)' }, { id: 'trichter', name: 'Trichter (oben breit)' },
  { id: 'bauch', name: 'Bauch' }, { id: 'glocke', name: 'Glocke' }, { id: 'kugel', name: 'Kugel' },
];
export const KINDS: { id: LampKind; name: string }[] = [{ id: 'table', name: 'Tischlampe' }, { id: 'pendant', name: 'Hängelampe' }, { id: 'night', name: 'Nachtlicht' }];

export const DEFAULT_SPEC: LampSpec = {
  kind: 'table', profile: 'bauch', surface: 'spirale', h: 200, db: 140, dt: 110, belly: 12, wall: 1.6,
  n: 18, amp: 4, twist: 120, rows: 8, strut: 3.5, seed: 7, lightId: 'gu10', bulbId: 'jens', join: 'snap', material: 'petg', baseH: 28,
};

/** Foto für den Lithophane-Schirm (Helligkeit 0…1, Zeile 0 = oben); wird von der Designer-Seite gesetzt. */
let lithoImg: { g: Float32Array; gw: number; gh: number } | null = null;
export const setLithoImage = (img: typeof lithoImg) => { lithoImg = img; };
export const hasLithoImage = () => !!lithoImg;
const LITHO_TMIN = 0.8, LITHO_TMAX = 3, LITHO_RIM = 3;
const lithoT = (u: number, v: number) => {
  if (!lithoImg) return LITHO_TMAX;
  const { g, gw, gh } = lithoImg, x = Math.min(gw - 1, Math.max(0, u * (gw - 1))), y = Math.min(gh - 1, Math.max(0, v * (gh - 1)));
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, i2 = Math.min(gw - 1, i + 1), j2 = Math.min(gh - 1, j + 1);
  const b = (g[j * gw + i] * (1 - fx) + g[j * gw + i2] * fx) * (1 - fy) + (g[j2 * gw + i] * (1 - fx) + g[j2 * gw + i2] * fx) * fy;
  return LITHO_TMIN + (1 - b) * (LITHO_TMAX - LITHO_TMIN);
};

const rng = (seed: number) => { let s = (seed * 2654435761) >>> 0 || 1; return () => ((s = (s ^ (s << 13)) >>> 0, s = (s ^ (s >>> 17)) >>> 0, s = (s ^ (s << 5)) >>> 0) / 4294967296); };

/** Grundradius des Profils auf Höhe u (0 = unten, 1 = oben). */
export function profileR(s: LampSpec, u: number) {
  const rb = s.db / 2, rt = s.dt / 2;
  switch (s.profile) {
    case 'zyl': return rb + Math.sin(Math.PI * u) * s.belly * 0.3;
    case 'kegel': case 'trichter': return rb + (rt - rb) * u + Math.sin(Math.PI * u) * s.belly * 0.3;
    case 'bauch': return rb + (rt - rb) * u + Math.sin(Math.PI * u) * s.belly;
    case 'glocke': { const e = 1 - Math.pow(u, 2.2); return rt + (rb - rt) * e + s.belly * Math.sin(Math.PI * u) * 0.4; }
    case 'kugel': { const R = Math.max(rb, rt) + s.belly; const z = (u - 0.5) * 2; return Math.max(Math.max(rb, rt) * 0.55, R * Math.sqrt(Math.max(0, 1 - z * z * 0.75))); }
  }
}

/** Schirm als geschlossener Mantel (außen/innen, oben und unten offen). */
function shellMesh(w: ManifoldToplevel, s: LampSpec): Manifold {
  const facet = s.surface === 'facetten', litho = s.surface === 'litho';
  const nt = litho ? Math.min(1800, Math.max(128, Math.round((Math.PI * Math.max(s.db, s.dt)) / 0.5))) : facet ? Math.max(5, Math.round(s.n)) : s.surface === 'falten' ? Math.max(6, Math.round(s.n)) * 2 : s.surface === 'spirale' ? Math.max(96, Math.round(s.n) * 10) : 128;
  const nz = litho ? Math.min(900, Math.max(60, Math.round(s.h / 0.5))) : facet ? Math.max(2, Math.round(s.rows)) : s.surface === 'falten' ? Math.max(2, Math.round(s.rows)) * 2 : s.surface === 'welle' ? Math.max(40, Math.round(s.rows) * 10) : 60;
  const R = rng(s.seed);
  const jit: number[] = [];
  for (let i = 0; i < (nz + 1) * nt; i++) jit.push(R() * 2 - 1);
  const rOut = (iz: number, it: number) => {
    const u = iz / nz, th = (it / nt) * Math.PI * 2;
    let r = profileR(s, u);
    switch (s.surface) {
      case 'spirale': r += s.amp * Math.cos(s.n * (th + (s.twist * Math.PI / 180) * u)); break;
      case 'welle': r += s.amp * Math.sin(Math.PI * 2 * s.rows * u); break;
      case 'falten': r += (it % 2 === (iz % 2) ? s.amp : -s.amp) * (iz === 0 || iz === nz ? 0.3 : 1); break;
      case 'facetten': if (iz > 0 && iz < nz) r += s.amp * jit[iz * nt + it]; break;
      default: break;
    }
    return Math.max(8, r);
  };
  const pos: number[] = [];
  const ring = (iz: number, inner: boolean) => {
    const z = (iz / nz) * s.h;
    for (let it = 0; it < nt; it++) {
      const th = (it / nt) * Math.PI * 2, ro = rOut(iz, it);
      let r = inner ? ro - s.wall : ro;
      if (inner && litho) r = ro - (z < LITHO_RIM || z > s.h - LITHO_RIM ? LITHO_TMAX : lithoT(it / nt, 1 - (z - LITHO_RIM) / Math.max(1, s.h - 2 * LITHO_RIM)));
      pos.push(r * Math.cos(th), r * Math.sin(th), z);
    }
  };
  for (let iz = 0; iz <= nz; iz++) ring(iz, false);
  for (let iz = 0; iz <= nz; iz++) ring(iz, true);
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
  return new w.Manifold(new w.Mesh({ numProp: 3, vertProperties: new Float32Array(pos), triVerts: new Uint32Array(tri) }));
}

/** Loch-Prismen (radial) aus Zellen im abgewickelten Mantel. */
function holePattern(w: ManifoldToplevel, s: LampSpec, cells: [number, number][][]) {
  const rm = (u: number) => profileR(s, u);
  const out: Manifold[] = [];
  for (const c of cells) {
    const pts: [number, number, number][] = [];
    for (const [x, z] of c) {
      const u = Math.min(1, Math.max(0, z / s.h)), r0 = rm(u), th = x / ((s.db + s.dt) / 4);
      for (const r of [r0 - s.wall - s.amp - 4, r0 + s.amp + 4]) pts.push([r * Math.cos(th), r * Math.sin(th), z]);
    }
    out.push(w.Manifold.hull(pts));
  }
  return out.length ? w.Manifold.union(out) : null;
}

function clipPoly(poly: [number, number][], a: number, b: number, c: number): [number, number][] {
  // behält a*x + b*y <= c
  const res: [number, number][] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const fp = a * p[0] + b * p[1] - c, fq = a * q[0] + b * q[1] - c;
    if (fp <= 0) res.push(p);
    if ((fp < 0) !== (fq < 0) && fp !== fq) { const t = fp / (fp - fq); res.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
  }
  return res;
}
function shrink(poly: [number, number][], d: number): [number, number][] {
  // konvexes Polygon nach innen versetzen (Kanten parallel verschieben)
  let res = poly;
  for (let i = 0; i < poly.length && res.length > 2; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey) || 1;
    let nx = ey / L, ny = -ex / L; // Außen-Normale bei CCW
    const cx = poly.reduce((s2, v) => s2 + v[0], 0) / poly.length, cy = poly.reduce((s2, v) => s2 + v[1], 0) / poly.length;
    if (nx * (cx - p[0]) + ny * (cy - p[1]) > 0) { nx = -nx; ny = -ny; }
    res = clipPoly(res, nx, ny, nx * p[0] + ny * p[1] - d);
  }
  return res;
}
const area = (p: [number, number][]) => Math.abs(p.reduce((s2, a, i) => { const b = p[(i + 1) % p.length]; return s2 + a[0] * b[1] - b[0] * a[1]; }, 0) / 2);

function patternCells(s: LampSpec): [number, number][][] {
  const W = Math.PI * ((s.db + s.dt) / 2), z0 = 10, z1 = s.h - 6;
  if (z1 - z0 < 15) return [];
  const cells: [number, number][][] = [];
  if (s.surface === 'waben') {
    const cols = Math.max(6, Math.round(s.n)), cw = W / cols, rows = Math.max(2, Math.round(s.rows)), rh = (z1 - z0) / rows;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const cx = (c + (r % 2) * 0.5) * cw, cz = z0 + (r + 0.5) * rh, rr = Math.min(cw * 0.5, rh * 0.62) - s.strut / 2;
      if (rr < 2) continue;
      // Spitze nach oben/unten → stützenfrei
      const hex: [number, number][] = [];
      for (let k = 0; k < 6; k++) { const a = Math.PI / 2 + (k * Math.PI) / 3; hex.push([cx + rr * Math.cos(a) * 0.95, cz + rr * Math.sin(a)]); }
      cells.push(hex);
    }
    return cells;
  }
  // Voronoi: Zellen per Halbebenen (periodisch in x)
  const R = rng(s.seed + 11), n = Math.max(8, Math.round(s.n * s.rows * 0.4));
  const seeds: [number, number][] = [];
  for (let i = 0; i < n; i++) seeds.push([R() * W, z0 + R() * (z1 - z0)]);
  const all = [...seeds, ...seeds.map(([x, z]) => [x - W, z] as [number, number]), ...seeds.map(([x, z]) => [x + W, z] as [number, number])];
  for (const p of seeds) {
    let poly: [number, number][] = [[p[0] - W / 2, z0], [p[0] + W / 2, z0], [p[0] + W / 2, z1], [p[0] - W / 2, z1]];
    for (const q of all) {
      if (q === p) continue;
      const a = q[0] - p[0], b = q[1] - p[1];
      if (a === 0 && b === 0) continue;
      poly = clipPoly(poly, a, b, (a * (p[0] + q[0])) / 2 + (b * (p[1] + q[1])) / 2);
      if (poly.length < 3) break;
    }
    // Ränder oben/unten als Steg
    poly = clipPoly(poly, 0, -1, -(z0 + s.strut / 2));
    poly = clipPoly(poly, 0, 1, z1 - s.strut / 2);
    const sh = shrink(poly, s.strut / 2);
    if (sh.length >= 3 && area(sh) > 12) cells.push(sh);
  }
  return cells;
}

export function lightOf(s: LampSpec): { def: LightDef; bulb: Bulb | null } {
  const def = LIGHTS.find((l) => l.id === s.lightId) ?? LIGHTS[1];
  return { def, bulb: def.bulbs.find((b) => b.id === s.bulbId) ?? def.bulbs[0] ?? null };
}

/** Halter für das Leuchtmittel auf dem Sockel (Rohr mit Fassungsaufnahme bzw. Säule für Streifen). */
function holder(w: ManifoldToplevel, s: LampSpec, zBase: number, holderTop: number) {
  const { def, bulb } = lightOf(s);
  const strip = !!def.strip;
  if (strip) {
    // Säule zum Umwickeln (LED-Streifen / LED-Filament), innen hohl für Kabel
    const r = 10, hgt = Math.max(30, s.h * 0.75);
    const col = w.Manifold.cylinder(hgt, r, r, 64).subtract(w.Manifold.cylinder(hgt + 2, 6, 6, 32).translate([0, 0, -1]));
    return { add: col.translate([0, 0, zBase]), cut: w.Manifold.cylinder(zBase + 2, 6, 6, 32).translate([0, 0, -1]), top: zBase + hgt };
  }
  const sd = def.sockD > 0 ? def.sockD : (bulb?.d ?? 30), sh = def.sockD > 0 ? Math.max(def.sockH, 6) : 4;
  const ro = sd / 2 + 2.4, ri = sd / 2 + 0.25;
  const top = Math.max(zBase + sh + 2, holderTop);
  const tube = w.Manifold.cylinder(top - zBase, ro, ro, 72).translate([0, 0, zBase]);
  const pocket = w.Manifold.cylinder(sh + 1, ri, ri, 72).translate([0, 0, top - sh]);
  const bore = w.Manifold.cylinder(top - sh + 2, Math.min(6, ri - 1.5), Math.min(6, ri - 1.5), 32).translate([0, 0, -1]);
  return { add: tube, cut: pocket.add(bore), top };
}

export interface LampParts { shade: Manifold; base: Manifold | null; plate: Manifold | null; cap: Manifold | null; warn: string[]; bulbZ: number; shadeZ: number }

/** Baut alle Teile der Lampe. Lage: Sockel bei z 0, Schirm darüber (Vorschau „zusammengebaut“). */
export function buildLamp(w: ManifoldToplevel, s: LampSpec): LampParts {
  const warn: string[] = [];
  const { def, bulb } = lightOf(s);
  let shade: Manifold;
  // ---------- Schirm ----------
  if (s.surface === 'mond') {
    const R = Math.max(s.db, s.dt) / 2 + s.belly;
    let outer = w.Manifold.sphere(R, 128);
    const rnd = rng(s.seed), craters: Manifold[] = [];
    const nC = Math.max(6, Math.round(s.n * 2));
    for (let i = 0; i < nC; i++) {
      const zc = 1 - 2 * (0.15 + 0.85 * rnd()), ph = rnd() * Math.PI * 2, rc = R * (0.06 + 0.16 * rnd());
      const d = [Math.sqrt(1 - zc * zc) * Math.cos(ph), Math.sqrt(1 - zc * zc) * Math.sin(ph), zc];
      const depth = Math.min(s.wall * 0.55, 0.4 + rnd() * s.amp * 0.3);
      const rs = (rc * rc + depth * depth) / (2 * depth);
      craters.push(w.Manifold.sphere(rs, 48).translate(d.map((v) => v * (R + rs - depth)) as [number, number, number]));
    }
    outer = outer.subtract(w.Manifold.union(craters));
    const open = Math.min(R * 0.9, Math.max(s.db / 2 * 0.6, 30));
    shade = outer.subtract(w.Manifold.sphere(R - s.wall, 128)).subtract(w.Manifold.cylinder(R, open, open, 96).translate([0, 0, -2 * R]).translate([0, 0, R * 0.2]));
    const bb = shade.boundingBox();
    shade = shade.translate([0, 0, -bb.min[2]]);
  } else if (s.surface === 'pilz') {
    const R = Math.max(s.db, s.dt) / 2, Hc = Math.max(20, s.h * 0.45);
    const dome = w.Manifold.sphere(1, 96).scale([R, R, Hc]);
    const inner = w.Manifold.sphere(1, 96).scale([R - s.wall, R - s.wall, Hc - s.wall]);
    shade = dome.subtract(inner).trimByPlane([0, 0, 1], 0);
    // Lamellen unter dem Hut (dekorativ, tragen nicht)
    const lam: Manifold[] = [];
    for (let i = 0; i < Math.max(8, Math.round(s.n)); i++) lam.push(w.Manifold.cube([R * 0.55, 0.8, Hc * 0.35]).translate([R * 0.4, -0.4, 0]).rotate([0, 0, (i * 360) / Math.max(8, Math.round(s.n))]));
    shade = shade.add(w.Manifold.union(lam).intersect(dome));
  } else {
    shade = shellMesh(w, s);
    if (s.surface === 'waben' || s.surface === 'voronoi') {
      const holes = holePattern(w, s, patternCells(s));
      if (holes) shade = shade.subtract(holes);
    }
  }
  // ---------- Sockel / Deckel ----------
  const sb = shade.boundingBox();
  const rBot = s.surface === 'mond' ? Math.min(Math.max(s.db, s.dt) / 2 * 0.9, Math.max(s.db / 2 * 0.6, 30)) : s.surface === 'pilz' ? 0 : profileR(s, 0);
  const bulbL = bulb?.l ?? 40;
  let base: Manifold | null = null, plate: Manifold | null = null, cap: Manifold | null = null;
  let shadeZ = 0, bulbZ = 0;
  if (s.kind === 'pendant' && s.surface !== 'pilz' && s.surface !== 'mond') {
    // Deckel oben im Schirm, Fassung hängt nach unten
    const rTop = profileR(s, 1) - s.wall;
    const sd = def.sockD > 0 ? def.sockD : 20;
    cap = w.Manifold.cylinder(3, rTop + 4, rTop + 4, 96)
      .add(w.Manifold.cylinder(6, rTop - 0.3, rTop - 0.3, 96).subtract(w.Manifold.cylinder(8, rTop - 2.2, rTop - 2.2, 96).translate([0, 0, -1])).translate([0, 0, -6]))
      .subtract(w.Manifold.cylinder(10, sd / 2 + 0.3, sd / 2 + 0.3, 72).translate([0, 0, -5]));
    // Lüftungsschlitze im Deckel
    const vents: Manifold[] = [];
    for (let i = 0; i < 6; i++) vents.push(w.Manifold.cylinder(10, 3, 3, 24).translate([(sd / 2 + (rTop - sd / 2) / 2), 0, -5]).rotate([0, 0, i * 60]));
    if (rTop - sd / 2 > 12) cap = cap.subtract(w.Manifold.union(vents));
    cap = cap.translate([0, 0, s.h]);
    bulbZ = s.h - (def.sockH || 10) - bulbL / 2;
    if (def.volt === 230) warn.push('Hängelampe an 230 V: Fassung mit Zugentlastung/Gewindering verwenden, Anschluss nur durch eine Elektrofachkraft.');
  } else if (def.id === 'kit001' && s.surface !== 'pilz') {
    // Bambu Lab LED Lamp Kit 001: Sockelrohr mit Aufnahmering, LED-Einheit wird von unten eingedreht (keine Bodenplatte)
    const dIn = 2 * (rBot - s.wall);
    const lb = lightBase(w, 'kit001', 2 * rBot, dIn);
    base = lb.base; shadeZ = lb.top; bulbZ = lb.lightZ;
    if (rBot < 38) warn.push(`Kit 001: Schirm unten nur Ø ${Math.round(2 * rBot)} mm – der Aufnahmering braucht außen Ø 70 mm; der Sockel wird breiter als der Schirm.`);
    warn.push('Kit 001: Ring-Maße nachgemessen (Ø 70/60 mm, 4 Rastnasen) – den Sockel zuerst einzeln drucken und die LED-Einheit probehalber eindrehen.');
  } else {
    const rb = Math.max(rBot + 8, s.kind === 'night' ? 40 : 50), hb = s.baseH;
    const bodyM = w.Manifold.cylinder(hb, rb, rb - 3, 128);
    // Zentrierring für den Schirm
    const lipR = rBot - s.wall - 0.35;
    let body = bodyM;
    if (s.surface !== 'pilz' && lipR > 10) body = body.add(w.Manifold.cylinder(4, lipR, lipR, 128).subtract(w.Manifold.cylinder(6, lipR - 2, lipR - 2, 128).translate([0, 0, -1])).translate([0, 0, hb]));
    const want = s.surface === 'pilz' ? hb + s.h * 0.55 : hb + Math.max(10, s.h * 0.4 - bulbL / 2);
    const hd = holder(w, s, hb, want);
    body = body.add(hd.add);
    let bp;
    try {
      bp = basePlate(w, body, { ...PLATE_DEFAULT, cavity: Math.max(10, hb - 8), wall: Math.max(4, PLATE_JOINS.find((j) => j.id === s.join)?.minWall ?? 4), hooks: 4, join: s.join, exit: 1 });
    } catch (e) { warn.push((e as Error).message); }
    base = (bp ? bp.model : body).subtract(hd.cut);
    if (bp) { plate = bp.plate; if (bp.warn) warn.push(bp.warn); }
    bulbZ = hd.top + bulbL / 2;
    shadeZ = hb;
    if (s.surface === 'pilz') {
      // Hut mit Kragen auf das Rohr setzen: 3 Stege zum Kragen
      const sd = def.sockD > 0 ? def.sockD : 20, ro = sd / 2 + 2.4;
      const R = Math.max(s.db, s.dt) / 2;
      const collar = w.Manifold.cylinder(6, ro + 2.4, ro + 2.4, 64).subtract(w.Manifold.cylinder(8, ro + 0.3, ro + 0.3, 64).translate([0, 0, -1]));
      const ribs: Manifold[] = [];
      for (let i = 0; i < 3; i++) ribs.push(w.Manifold.cube([R - ro - 2, 2.4, 6]).translate([ro + 1, -1.2, 0]).rotate([0, 0, i * 120 + 30]));
      const capCol = collar.add(w.Manifold.union(ribs)).intersect(w.Manifold.cylinder(6, R - s.wall / 2, R - s.wall / 2, 96));
      shade = shade.add(capCol);
      shadeZ = hd.top - 4; // Kragen sitzt am oberen Rohrende
      bulbZ = hd.top + bulbL / 2;
      if (def.sockD > 0) warn.push('Pilz: Hut hängt mit dem Kragen am Fassungsrohr – Kragen Innenmaß prüfen (Spiel 0,3 mm).');
    }
  }
  // ---------- Prüfungen ----------
  const bulbR = (bulb?.d ?? 20) / 2;
  const rAtBulb = s.surface === 'mond' ? Math.max(s.db, s.dt) / 2 : s.surface === 'pilz' ? Math.max(s.db, s.dt) / 2 : profileR(s, Math.min(1, Math.max(0, (bulbZ - shadeZ) / s.h))) - s.wall;
  if (rAtBulb - bulbR < 8) warn.push(`Leuchtmittel (Ø ${Math.round(bulbR * 2)} mm) sitzt sehr nah am Schirm (${Math.max(0, Math.round(rAtBulb - bulbR))} mm) – Schirm breiter machen.`);
  if (s.surface !== 'mond' && s.surface !== 'pilz' && s.kind !== 'pendant' && bulbZ + bulbL / 2 > shadeZ + s.h) warn.push('Leuchtmittel ragt oben aus dem Schirm – Schirm höher oder Sockel niedriger.');
  if (s.wall < 0.8) warn.push('Wand unter 0,8 mm: zu dünn für den Druck.');
  void sb;
  return { shade, base, plate, cap, warn, bulbZ, shadeZ };
}

/** Abstand Leuchtmittel → Schirm (für die Wärmeschätzung). */
export function bulbGap(s: LampSpec, p: LampParts) {
  const { bulb } = lightOf(s);
  const bulbR = (bulb?.d ?? 20) / 2;
  const rAt = s.surface === 'mond' || s.surface === 'pilz' ? Math.max(s.db, s.dt) / 2 - s.wall : profileR(s, Math.min(1, Math.max(0, (p.bulbZ - p.shadeZ) / s.h))) - s.wall;
  return Math.max(0, rAt - bulbR);
}
