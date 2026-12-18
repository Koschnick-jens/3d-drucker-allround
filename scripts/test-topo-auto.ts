// Prüft die automatische Flächenerkennung der Topologie an Testteilen mit bekannter „Wahrheit“.
// Aufruf: node --import tsx scripts/test-topo-auto.ts [STL-Dateien …]   (STL-Dateien nur als Bericht)
import { readFileSync, existsSync } from 'node:fs';
import { makeParts } from './make-topo-parts';
import { findFeatures, anchors, propose, type Feature, type V3 } from '../src/topo/auto';
import { parseSTL } from '../src/io/parse';
import { weld } from '../src/mesh/weld';
import type { IndexedMesh } from '../src/mesh/types';

const AX: Record<string, V3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const fmt = (n: number) => n.toFixed(2);

/** Zu welcher Wahrheits-Bohrung gehört ein gefundenes Merkmal? (Mitte auf deren Achse, gleicher Radius) */
function matchHole(f: Feature, holes: { c: V3; axis: string; r: number }[]): number {
  for (let i = 0; i < holes.length; i++) {
    const h = holes[i], a = AX[h.axis];
    if (Math.abs(dot(f.axis, a)) < 0.98 || Math.abs(f.radius - h.r) > 0.1 * h.r + 0.05) continue;
    const d: V3 = [f.center[0] - h.c[0], f.center[1] - h.c[1], f.center[2] - h.c[2]];
    const off = Math.hypot(d[0] - a[0] * dot(d, a), d[1] - a[1] * dot(d, a), d[2] - a[2] * dot(d, a));
    if (off < 0.3 * h.r + 0.1 && Math.abs(dot(d, a)) < 0.6 * f.length + h.r) return i;
  }
  return -1;
}

const centerOf = (m: IndexedMesh, tris: number[]): V3 => {
  const c: V3 = [0, 0, 0]; let n = 0;
  for (const t of tris) for (let k = 0; k < 3; k++) { const v = m.indices[t * 3 + k] * 3; c[0] += m.positions[v]; c[1] += m.positions[v + 1]; c[2] += m.positions[v + 2]; n++; }
  return [c[0] / n, c[1] / n, c[2] / n];
};

let failed = 0;
const parts = await makeParts();
for (const p of parts) {
  const t0 = performance.now();
  const feats = findFeatures(p.mesh);
  const holes = feats.filter((f) => f.kind === 'hole');
  const props = propose(p.mesh, feats);
  const ms = performance.now() - t0;
  const errs: string[] = [];
  // 1. Jede Wahrheits-Bohrung gefunden, keine falschen Bohrungen
  const hit = new Set<number>();
  for (const f of holes) { const i = matchHole(f, p.holes); if (i < 0) errs.push(`falsche Bohrung Ø${fmt(2 * f.radius)} bei ${f.center.map(fmt).join('/')}`); else hit.add(i); }
  p.holes.forEach((h, i) => { if (!hit.has(i)) errs.push(`Bohrung Ø${fmt(2 * h.r)} bei ${h.c.join('/')} nicht gefunden`); });
  // 2. Bester Vorschlag: Lager und Kraft an verschiedenen Befestigungen
  const best = props[0];
  if (!best) errs.push('kein Vorschlag');
  else if (p.groups.length) {
    const groupOf = (tris: number[]) => {
      const gs = new Set<number>();
      for (const f of holes) if (f.tris.some((t) => tris.includes(t))) { const i = matchHole(f, p.holes); gs.add(p.groups.findIndex((g) => g.includes(i))); }
      return gs;
    };
    const gl = groupOf(best.fixed), gk = groupOf(best.load);
    if (gl.size !== 1 || gk.size !== 1) errs.push(`Lager/Kraft nicht genau eine Befestigung (Lager ${[...gl]}, Kraft ${[...gk]})`);
    else if ([...gl][0] === [...gk][0]) errs.push('Lager und Kraft an derselben Befestigung');
  } else if (p.endsAlong) {
    const k = { x: 0, y: 1, z: 2 }[p.endsAlong];
    const cl = centerOf(p.mesh, best.fixed), ck = centerOf(p.mesh, best.load);
    if (Math.abs(cl[k] - ck[k]) < 0.8 * 80) errs.push('Lager/Kraft nicht an den beiden Enden');
  }
  // 3. Erhalten enthält keine Lager-/Kraftdreiecke
  if (best && best.keep.some((t) => best.fixed.includes(t) || best.load.includes(t))) errs.push('Erhalten überschneidet Lager/Kraft');
  const ok = errs.length === 0;
  if (!ok) failed++;
  console.log(`${ok ? 'OK    ' : 'FEHLER'} ${p.label.padEnd(24)} ${String(holes.length).padStart(2)} Bohrungen, ${feats.filter((f) => f.kind === 'plane').length} Flächen, ${ms.toFixed(0)} ms`);
  if (best) console.log(`         → ${best.label}`);
  for (const e of errs) console.log('         ! ' + e);
}

// Echte Bauteile: nur Bericht
for (const f of process.argv.slice(2)) {
  if (!existsSync(f)) continue;
  const buf = readFileSync(f);
  const m = weld(parseSTL(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)));
  const t0 = performance.now();
  const feats = findFeatures(m);
  const as = anchors(m, feats);
  const props = propose(m, feats);
  console.log(`BERICHT ${f.split('/').pop()!.padEnd(24)} ${m.indices.length / 3} Dreiecke, ${feats.filter((x) => x.kind === 'hole').length} Bohrungen, ${feats.filter((x) => x.kind === 'shaft').length} Zapfen, ${as.length} Anbindungen, ${(performance.now() - t0).toFixed(0)} ms`);
  props.slice(0, 3).forEach((p, i) => console.log(`         ${i + 1}. ${p.label}  (${p.score.toFixed(2)})`));
}
if (failed) { console.log(`${failed} Testteil(e) fehlerhaft`); process.exitCode = 1; }
