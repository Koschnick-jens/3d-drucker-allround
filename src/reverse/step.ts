import type { IndexedMesh } from '../mesh/types';
import { context, growPlane, type V3 } from './fit';

export interface StepResult {
  text: string;
  faces: number;
  solids: number;
  /** innere Hohlräume (Shells mit negativem Volumen), die als Hohlraum des Körpers geschrieben wurden */
  voids: number;
  /** größte Abweichung eines Eckpunkts von der Ebene seiner Fläche (mm) */
  maxDev: number;
}

/** Zahl im STEP-Format (immer mit Dezimalpunkt). */
function num(x: number) {
  if (!Number.isFinite(x) || Math.abs(x) < 1e-9) return '0.';
  let s = String(+x.toFixed(6));
  if (s.includes('e')) s = x.toExponential(6).replace('e', 'E');
  else if (!s.includes('.')) s += '.';
  return s;
}
const str = (s: string) => `'${s.replace(/[^\x20-\x7e]/g, '_').replace(/'/g, "''")}'`;

/**
 * Schreibt ein geschlossenes Dreiecksnetz als STEP (AP214, Volumenkörper).
 * Ebene Bereiche werden zu je einer exakten Ebene mit einem Umriss zusammengefasst,
 * gerade Kantenzüge zwischen zwei Ebenen werden zu einer Kante. Gewölbte Bereiche bleiben facettiert.
 */
export function toSTEP(m: IndexedMesh, name = 'KoschiPrint', tol?: number): StepResult {
  const c = context(m, tol ?? undefined);
  // Für STEP enger als für die Erkennung: Flächen sollen wirklich eben sein
  const ptol = tol ?? Math.min(c.tol, Math.max(5e-4, c.tol * 0.05));
  const { nb, area } = c;
  const ix = m.indices, P = m.positions;
  const nt = ix.length / 3, nv = P.length / 3;
  for (let i = 0; i < nb.length; i++) if (nb[i] < 0) throw new Error('Das Modell ist nicht geschlossen (offene oder mehrfache Kanten). Bitte zuerst unter „Prüfen & Reparieren“ reparieren.');

  // 1. Ebene Flächen (größte Dreiecke zuerst als Keim)
  const face = new Int32Array(nt).fill(-1);
  const order = Array.from({ length: nt }, (_, i) => i).sort((a, b) => area[b] - area[a]);
  const fNormal: V3[] = [];
  const all = () => true;
  for (const s of order) {
    if (face[s] !== -1) continue;
    const f = fNormal.length;
    growPlane(c, s, all, face, f, ptol);
    fNormal.push([c.nrm[s * 3], c.nrm[s * 3 + 1], c.nrm[s * 3 + 2]]);
  }
  const nf = fNormal.length;

  // 2. Wie viele Flächen treffen sich an jedem Eckpunkt? (1, 2 oder ≥3)
  const vf1 = new Int32Array(nv).fill(-1), vf2 = new Int32Array(nv).fill(-1), vcnt = new Uint8Array(nv);
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const v = ix[t * 3 + k], f = face[t];
    if (vf1[v] === -1) { vf1[v] = f; vcnt[v] = 1; }
    else if (vf1[v] !== f && vf2[v] === -1) { vf2[v] = f; vcnt[v] = 2; }
    else if (vf1[v] !== f && vf2[v] !== f) vcnt[v] = 3;
  }
  const kept = new Uint8Array(nv);
  for (let v = 0; v < nv; v++) {
    if (vcnt[v] >= 3) kept[v] = 1;
    else if (vcnt[v] === 2) {
      // Zwei nicht parallele Ebenen schneiden sich in einer Geraden → Zwischenpunkt entbehrlich
      const a = fNormal[vf1[v]], b = fNormal[vf2[v]];
      if (Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) > 0.99985) kept[v] = 1;
    }
  }

  // 3. Randschleifen jeder Fläche aus den Halbkanten
  const heKey = (f: number, v: number) => f * nv + v;
  const starts = new Map<number, number[]>();
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const u = nb[t * 3 + k];
    if (face[u] === face[t]) continue;
    const key = heKey(face[t], ix[t * 3 + k]);
    const l = starts.get(key);
    if (l) l.push(t * 3 + k); else starts.set(key, [t * 3 + k]);
  }
  interface Loop { f: number; verts: number[]; nbFace: number[] }
  const loops: Loop[] = [];
  const used = new Set<number>();
  for (const [, list] of starts) for (const he0 of list) {
    if (used.has(he0)) continue;
    const f = face[(he0 / 3) | 0];
    const verts: number[] = [], nbFace: number[] = [];
    let he = he0;
    for (let guard = 0; guard < nt * 3; guard++) {
      used.add(he);
      const t = (he / 3) | 0, k = he % 3;
      verts.push(ix[he]);
      nbFace.push(face[nb[t * 3 + k]]);
      const b = ix[t * 3 + ((k + 1) % 3)];
      const next = (starts.get(heKey(f, b)) ?? []).find((h) => !used.has(h));
      if (next === undefined) break;
      he = next;
    }
    loops.push({ f, verts, nbFace });
  }
  // Schleifen mit < 3 Eckpunkten: alle ihre Punkte behalten (wirkt global, also für beide Nachbarn gleich)
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const L of loops) {
      let n = 0; for (const v of L.verts) if (kept[v]) n++;
      // auch Wechsel des Nachbarn erzwingt einen Eckpunkt
      for (let i = 0; i < L.verts.length; i++) {
        const prev = L.nbFace[(i - 1 + L.verts.length) % L.verts.length];
        if (prev !== L.nbFace[i] && !kept[L.verts[i]]) { kept[L.verts[i]] = 1; changed = true; n++; }
      }
      if (n < 3) { for (const v of L.verts) if (!kept[v]) { kept[v] = 1; changed = true; } }
    }
    if (!changed) break;
  }

  // 4. Entitäten schreiben
  const out: string[] = [];
  let id = 0;
  const e = (s: string) => { out.push(`#${++id}=${s};`); return id; };
  const nm = str(name);
  const appCtx = e(`APPLICATION_CONTEXT('automotive design')`);
  e(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#${appCtx})`);
  const prodCtx = e(`PRODUCT_CONTEXT('',#${appCtx},'mechanical')`);
  const prod = e(`PRODUCT(${nm},${nm},'',(#${prodCtx}))`);
  e(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(#${prod}))`);
  const pdf = e(`PRODUCT_DEFINITION_FORMATION('','',#${prod})`);
  const pdc = e(`PRODUCT_DEFINITION_CONTEXT('part definition',#${appCtx},'design')`);
  const pd = e(`PRODUCT_DEFINITION('design','',#${pdf},#${pdc})`);
  const pds = e(`PRODUCT_DEFINITION_SHAPE('','',#${pd})`);
  const lenU = e(`( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.) )`);
  const angU = e(`( NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.) )`);
  const solU = e(`( NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT() )`);
  const uncIdx = out.length; // Platzhalter, Wert erst nach dem Messen bekannt
  const unc = e('');
  const geoCtx = e(`( GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${unc})) GLOBAL_UNIT_ASSIGNED_CONTEXT((#${lenU},#${angU},#${solU})) REPRESENTATION_CONTEXT('','') )`);

  const pt = (x: number, y: number, z: number) => e(`CARTESIAN_POINT('',(${num(x)},${num(y)},${num(z)}))`);
  const dirE = (d: V3) => e(`DIRECTION('',(${num(d[0])},${num(d[1])},${num(d[2])}))`);
  const vertexId = new Int32Array(nv).fill(0);
  const vtxE = (v: number) => {
    if (!vertexId[v]) { const p = pt(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); vertexId[v] = e(`VERTEX_POINT('',#${p})`); }
    return vertexId[v];
  };
  const edges = new Map<string, { id: number; a: number }>();
  const edgeE = (a: number, b: number, f: number, g: number) => {
    const key = a < b ? `${a},${b},${Math.min(f, g)},${Math.max(f, g)}` : `${b},${a},${Math.min(f, g)},${Math.max(f, g)}`;
    const have = edges.get(key);
    if (have) return { id: have.id, same: have.a === a };
    const d: V3 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]];
    const len = Math.hypot(d[0], d[1], d[2]) || 1e-9;
    const p = pt(P[a * 3], P[a * 3 + 1], P[a * 3 + 2]);
    const dd = dirE([d[0] / len, d[1] / len, d[2] / len]);
    const vec = e(`VECTOR('',#${dd},${num(len)})`);
    const line = e(`LINE('',#${p},#${vec})`);
    const ec = e(`EDGE_CURVE('',#${vtxE(a)},#${vtxE(b)},#${line},.T.)`);
    edges.set(key, { id: ec, a });
    return { id: ec, same: true };
  };

  const loopsOf: Loop[][] = Array.from({ length: nf }, () => []);
  for (const L of loops) loopsOf[L.f].push(L);
  const faceId = new Int32Array(nf);
  let maxDev = 0;
  for (let f = 0; f < nf; f++) {
    const n = fNormal[f];
    const bounds: { id: number; area: number }[] = [];
    let origin = -1;
    // Ebene durch die Eckpunkte (Mittel), Normale aus dem Keim
    let d0 = 0, cnt = 0;
    for (const L of loopsOf[f]) for (const v of L.verts) if (kept[v]) { d0 += n[0] * P[v * 3] + n[1] * P[v * 3 + 1] + n[2] * P[v * 3 + 2]; cnt++; }
    d0 /= cnt || 1;
    for (const L of loopsOf[f]) {
      const ks: number[] = [], nbF: number[] = [];
      for (let i = 0; i < L.verts.length; i++) if (kept[L.verts[i]]) { ks.push(L.verts[i]); nbF.push(L.nbFace[i]); }
      const oe: number[] = [];
      let ar = 0;
      const ax = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : (Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2);
      const i1 = (ax + 1) % 3, i2 = (ax + 2) % 3;
      for (let i = 0; i < ks.length; i++) {
        const a = ks[i], b = ks[(i + 1) % ks.length];
        const ed = edgeE(a, b, f, nbF[i]);
        oe.push(e(`ORIENTED_EDGE('',*,*,#${ed.id},${ed.same ? '.T.' : '.F.'})`));
        ar += P[a * 3 + i1] * P[b * 3 + i2] - P[b * 3 + i1] * P[a * 3 + i2];
        maxDev = Math.max(maxDev, Math.abs(n[0] * P[a * 3] + n[1] * P[a * 3 + 1] + n[2] * P[a * 3 + 2] - d0));
      }
      ar *= Math.sign(n[ax]) || 1;
      const el = e(`EDGE_LOOP('',(${oe.map((x) => '#' + x).join(',')}))`);
      bounds.push({ id: el, area: ar });
      if (origin < 0) origin = ks[0];
    }
    bounds.sort((a, b) => b.area - a.area);
    const bIds = bounds.map((b, i) => e(`${i === 0 ? 'FACE_OUTER_BOUND' : 'FACE_BOUND'}('',#${b.id},.T.)`));
    const ref: V3 = Math.abs(n[0]) < 0.9 ? [0, -n[2], n[1]] : [-n[2], 0, n[0]];
    const rl = Math.hypot(ref[0], ref[1], ref[2]);
    const o = origin;
    // Ursprung auf die Ebene projizieren
    const od = n[0] * P[o * 3] + n[1] * P[o * 3 + 1] + n[2] * P[o * 3 + 2] - d0;
    const op = pt(P[o * 3] - n[0] * od, P[o * 3 + 1] - n[1] * od, P[o * 3 + 2] - n[2] * od);
    const ap = e(`AXIS2_PLACEMENT_3D('',#${op},#${dirE(n)},#${dirE([ref[0] / rl, ref[1] / rl, ref[2] / rl])})`);
    const pl = e(`PLANE('',#${ap})`);
    faceId[f] = e(`ADVANCED_FACE('',(${bIds.map((x) => '#' + x).join(',')}),#${pl},.T.)`);
  }

  // 5. Shells: zusammenhängende Dreiecke, Vorzeichen des Volumens
  const comp = new Int32Array(nt).fill(-1);
  const shells: { faces: Set<number>; vol: number }[] = [];
  for (let s = 0; s < nt; s++) {
    if (comp[s] !== -1) continue;
    const ci = shells.length, list = [s];
    comp[s] = ci;
    let vol = 0;
    const fs = new Set<number>();
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      fs.add(face[t]);
      const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, cc = ix[t * 3 + 2] * 3;
      vol += (P[a] * (P[b + 1] * P[cc + 2] - P[b + 2] * P[cc + 1]) - P[a + 1] * (P[b] * P[cc + 2] - P[b + 2] * P[cc]) + P[a + 2] * (P[b] * P[cc + 1] - P[b + 1] * P[cc])) / 6;
      for (let k = 0; k < 3; k++) { const u = nb[t * 3 + k]; if (comp[u] === -1) { comp[u] = ci; list.push(u); } }
    }
    shells.push({ faces: fs, vol });
  }
  const shellE = (sh: { faces: Set<number> }) => e(`CLOSED_SHELL('',(${[...sh.faces].map((f) => '#' + faceId[f]).join(',')}))`);
  const outer = shells.filter((s) => s.vol > 0), inner = shells.filter((s) => s.vol <= 0);
  const solids: number[] = [];
  let voids = 0;
  if (outer.length === 1 && inner.length) {
    const os = shellE(outer[0]);
    const vs = inner.map((s) => e(`ORIENTED_CLOSED_SHELL('',*,#${shellE(s)},.F.)`));
    solids.push(e(`BREP_WITH_VOIDS(${nm},#${os},(${vs.map((x) => '#' + x).join(',')}))`));
    voids = inner.length;
  } else {
    for (const s of shells) solids.push(e(`MANIFOLD_SOLID_BREP(${nm},#${shellE(s)})`));
  }
  const originP = pt(0, 0, 0);
  const wcs = e(`AXIS2_PLACEMENT_3D('',#${originP},#${dirE([0, 0, 1])},#${dirE([1, 0, 0])})`);
  const rep = e(`ADVANCED_BREP_SHAPE_REPRESENTATION(${nm},(#${wcs},${solids.map((x) => '#' + x).join(',')}),#${geoCtx})`);
  e(`SHAPE_DEFINITION_REPRESENTATION(#${pds},#${rep})`);
  const u = Math.min(0.05, Math.max(1e-4, maxDev * 2));
  out[uncIdx] = `#${unc}=UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(${num(u)}),#${lenU},'distance_accuracy_value','Toleranz');`;

  const now = new Date().toISOString().slice(0, 19);
  const head = [
    'ISO-10303-21;', 'HEADER;',
    `FILE_DESCRIPTION(('KoschiPrint Reverse Engineering'),'2;1');`,
    `FILE_NAME(${str(name + '.step')},'${now}',(''),(''),'KoschiPrint','KoschiPrint','');`,
    `FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));`, 'ENDSEC;', 'DATA;',
  ];
  const text = [...head, ...out, 'ENDSEC;', 'END-ISO-10303-21;', ''].join('\n');
  return { text, faces: nf, solids: solids.length, voids, maxDev };
}
