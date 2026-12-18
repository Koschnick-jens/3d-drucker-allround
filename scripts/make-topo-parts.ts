// Testteile für die automatische Flächenerkennung der Topologie (scripts/test-topo-auto.ts).
// Jedes Teil kommt mit seiner „Wahrheit“: Bohrungen (Mitte, Achse, Radius) und welche Bohrungsgruppen
// fachlich als Lager bzw. Kraft in Frage kommen.
import Module from 'manifold-3d';
import type { IndexedMesh } from '../src/mesh/types';

export interface TruthHole { c: [number, number, number]; axis: 'x' | 'y' | 'z'; r: number }
export interface TestPart { name: string; label: string; mesh: IndexedMesh; holes: TruthHole[]; /** Bohrungs-Indizes, die zusammen eine Befestigung bilden */ groups: number[][]; /** keine Bohrungen: Lager/Kraft an Endflächen entlang dieser Achse */ endsAlong?: 'x' | 'y' | 'z' }

const SEG = 48;

export async function makeParts(): Promise<TestPart[]> {
  const w = await Module(); w.setup();
  const { Manifold } = w;
  const toMesh = (m: InstanceType<typeof Manifold>): IndexedMesh => {
    const mm = m.getMesh();
    const pos = new Float32Array(mm.numVert * 3);
    for (let i = 0; i < mm.numVert; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = mm.vertProperties[i * mm.numProp + k];
    return { positions: pos, indices: new Uint32Array(mm.triVerts) };
  };
  /** Bohrung als Zylinder entlang Achse durch Punkt c */
  const bore = (c: [number, number, number], axis: 'x' | 'y' | 'z', r: number, len = 200) => {
    let z = Manifold.cylinder(len, r, r, SEG, true);
    if (axis === 'x') z = z.rotate([0, 90, 0]); else if (axis === 'y') z = z.rotate([90, 0, 0]);
    return z.translate(c);
  };
  const parts: TestPart[] = [];

  // 1. Winkel: Grundplatte 50×30×5 mit 2 Bohrungen (Z), Wand 50×5×40 mit 2 Bohrungen (Y)
  {
    const holes: TruthHole[] = [
      { c: [12, 17, 2.5], axis: 'z', r: 2.75 }, { c: [38, 17, 2.5], axis: 'z', r: 2.75 },
      { c: [12, 2.5, 28], axis: 'y', r: 2.75 }, { c: [38, 2.5, 28], axis: 'y', r: 2.75 },
    ];
    let p = Manifold.cube([50, 30, 5]).add(Manifold.cube([50, 5, 40]));
    for (const h of holes) p = p.subtract(bore(h.c, h.axis, h.r, 30));
    parts.push({ name: 'winkel', label: 'Winkel (L-Halter)', mesh: toMesh(p), holes, groups: [[0, 1], [2, 3]] });
  }

  // 2. Lasche / Verbinder: Platte 80×20×6, je eine Bohrung an den Enden
  {
    const holes: TruthHole[] = [{ c: [10, 10, 3], axis: 'z', r: 3 }, { c: [70, 10, 3], axis: 'z', r: 3 }];
    let p = Manifold.cube([80, 20, 6]);
    for (const h of holes) p = p.subtract(bore(h.c, h.axis, h.r, 20));
    parts.push({ name: 'lasche', label: 'Lasche (Verbinder)', mesh: toMesh(p), holes, groups: [[0], [1]] });
  }

  // 3. Wellenkupplung: Zylinder Ø26 × 40, Bohrung Ø8 unten und Ø6 oben, je eine Madenschraube radial
  {
    const holes: TruthHole[] = [
      { c: [0, 0, 10], axis: 'z', r: 4 }, { c: [0, 0, 30], axis: 'z', r: 3 },
      { c: [0, 9, 8], axis: 'y', r: 1.5 }, { c: [0, 9, 32], axis: 'y', r: 1.5 },
    ];
    let p = Manifold.cylinder(40, 13, 13, 96);
    p = p.subtract(Manifold.cylinder(20.5, 4, 4, SEG).translate([0, 0, -0.5]));
    p = p.subtract(Manifold.cylinder(20.5, 3, 3, SEG).translate([0, 0, 20]));
    p = p.subtract(bore([0, 9, 8], 'y', 1.5, 14)).subtract(bore([0, 9, 32], 'y', 1.5, 14));
    parts.push({ name: 'kupplung', label: 'Wellenkupplung', mesh: toMesh(p), holes, groups: [[0, 2], [1, 3]] });
  }

  // 4. T-Rohrverbinder: drei Steckmuffen (innen Ø16) in +X, −X und +Z
  {
    const holes: TruthHole[] = [
      { c: [-20, 0, 0], axis: 'x', r: 8 }, { c: [20, 0, 0], axis: 'x', r: 8 }, { c: [0, 0, 20], axis: 'z', r: 8 },
    ];
    let p = Manifold.cylinder(60, 12, 12, 96, true).rotate([0, 90, 0]).add(Manifold.cylinder(30, 12, 12, 96).translate([0, 0, 0]));
    p = p.subtract(Manifold.cylinder(22, 8, 8, SEG).rotate([0, 90, 0]).translate([8.5, 0, 0]));
    p = p.subtract(Manifold.cylinder(22, 8, 8, SEG).rotate([0, -90, 0]).translate([-8.5, 0, 0]));
    p = p.subtract(Manifold.cylinder(22, 8, 8, SEG).translate([0, 0, 8.5]));
    parts.push({ name: 't-verbinder', label: 'T-Rohrverbinder', mesh: toMesh(p), holes, groups: [[0, 1], [2]] }); // Rohr in einer Flucht = eine Anbindung
  }

  // 5. Halter mit Wand (wie scripts/make-bracket.ts): Platte mit 4 Bohrungen, Wand mit 1 Bohrung
  {
    const holes: TruthHole[] = [
      { c: [10, 10, 5], axis: 'z', r: 1.6 }, { c: [50, 10, 5], axis: 'z', r: 1.6 }, { c: [10, 30, 5], axis: 'z', r: 2.5 }, { c: [50, 30, 5], axis: 'z', r: 4 },
      { c: [30, 37, 28], axis: 'y', r: 2.5 },
    ];
    let p = Manifold.cube([60, 40, 10]);
    for (const h of holes.slice(0, 4)) p = p.subtract(bore(h.c, h.axis, h.r, 30));
    p = p.add(Manifold.cube([60, 6, 40]).translate([0, 34, 0])).subtract(bore(holes[4].c, 'y', 2.5, 20));
    parts.push({ name: 'halter', label: 'Halter mit Wand', mesh: toMesh(p), holes, groups: [[0, 1, 2, 3], [4]] });
  }

  // 6. Einfacher Balken ohne Bohrungen: 80×15×10
  {
    parts.push({ name: 'balken', label: 'Balken ohne Bohrungen', mesh: toMesh(Manifold.cube([80, 15, 10])), holes: [], groups: [], endsAlong: 'x' });
  }

  // 7. Gabelkopf: Steg mit Querbohrung und zwei Laschen mit gemeinsamer Bohrung
  {
    const holes: TruthHole[] = [{ c: [5, 10, 7.5], axis: 'y', r: 3 }, { c: [52, 10, 7.5], axis: 'x', r: 2.5 }];
    let p = Manifold.cube([40, 20, 15]).add(Manifold.cube([20, 6, 15]).translate([40, 0, 0])).add(Manifold.cube([20, 6, 15]).translate([40, 14, 0]));
    p = p.subtract(bore(holes[0].c, 'y', 3, 30));
    p = p.subtract(bore([52, 10, 7.5], 'y', 2.5, 30));
    // die Querbohrung geht durch beide Laschen: zwei Bohrungsstücke, eine Befestigung
    holes[1] = { c: [52, 3, 7.5], axis: 'y', r: 2.5 };
    holes.push({ c: [52, 17, 7.5], axis: 'y', r: 2.5 });
    parts.push({ name: 'gabelkopf', label: 'Gabelkopf', mesh: toMesh(p), holes, groups: [[0], [1, 2]] });
  }
  return parts;
}
