import type { ManifoldToplevel, Manifold } from 'manifold-3d';
import { textSection } from '../generator/parts';
import { frame } from '../connect/connectors';

export interface ShapeParam { key: string; label: string; min: number; max: number; step: number; def: number; unit?: string }
export interface ShapeDef { id: string; name: string; icon: string; params: ShapeParam[]; text?: boolean }

/** Grundkörper im lokalen System: Boden bei z = 0, mittig, +Z zeigt von der Fläche weg. */
export const SHAPES: ShapeDef[] = [
  { id: 'box', name: 'Quader', icon: '⬛', params: [{ key: 'x', label: 'Breite', min: 0.4, max: 300, step: 0.5, def: 20, unit: 'mm' }, { key: 'y', label: 'Tiefe', min: 0.4, max: 300, step: 0.5, def: 20, unit: 'mm' }, { key: 'z', label: 'Höhe', min: 0.2, max: 300, step: 0.5, def: 10, unit: 'mm' }, { key: 'r', label: 'Kantenradius', min: 0, max: 20, step: 0.5, def: 0, unit: 'mm' }] },
  { id: 'cyl', name: 'Zylinder / Bohrung', icon: '⚪', params: [{ key: 'd', label: 'Durchmesser', min: 0.4, max: 300, step: 0.1, def: 10, unit: 'mm' }, { key: 'z', label: 'Höhe / Tiefe', min: 0.2, max: 300, step: 0.5, def: 10, unit: 'mm' }, { key: 'seg', label: 'Segmente', min: 3, max: 256, step: 1, def: 64 }] },
  { id: 'cone', name: 'Kegel / Senkung', icon: '🔺', params: [{ key: 'd1', label: 'Ø unten', min: 0, max: 300, step: 0.1, def: 12, unit: 'mm' }, { key: 'd2', label: 'Ø oben', min: 0, max: 300, step: 0.1, def: 6, unit: 'mm' }, { key: 'z', label: 'Höhe', min: 0.2, max: 300, step: 0.5, def: 6, unit: 'mm' }] },
  { id: 'sphere', name: 'Kugel', icon: '🔵', params: [{ key: 'd', label: 'Durchmesser', min: 0.4, max: 300, step: 0.5, def: 15, unit: 'mm' }] },
  { id: 'text', name: 'Text', icon: '🔤', text: true, params: [{ key: 'size', label: 'Schrifthöhe', min: 2, max: 100, step: 0.5, def: 8, unit: 'mm' }, { key: 'z', label: 'Höhe / Tiefe', min: 0.2, max: 20, step: 0.1, def: 1, unit: 'mm' }] },
];

/** extra: Zugabe nach oben (beim Abziehen ragt die Form 1 mm aus der Fläche, damit keine Haut stehen bleibt). */
export async function shapeLocal(w: ManifoldToplevel, id: string, p0: Record<string, number>, text: string, extra = 0): Promise<Manifold> {
  const p: Record<string, number> = { ...p0, z: (p0.z ?? 0) + extra };
  switch (id) {
    case 'box': {
      if (p.r > 0) {
        const r = Math.min(p.r, p.x / 2 - 0.01, p.y / 2 - 0.01);
        return w.CrossSection.square([p.x - 2 * r, p.y - 2 * r], true).offset(r, 'Round', 2, 48).extrude(p.z);
      }
      return w.Manifold.cube([p.x, p.y, p.z], true).translate([0, 0, p.z / 2]);
    }
    case 'cyl': return w.Manifold.cylinder(p.z, p.d / 2, p.d / 2, Math.round(p.seg));
    case 'cone': {
      // Verlängerung oben mit gleichem Ø oben, damit die Senkung sauber an der Fläche beginnt
      const c = w.Manifold.cylinder(p0.z, Math.max(p.d1, 0.01) / 2, Math.max(p.d2, 0.01) / 2, 64);
      return extra > 0 ? c.add(w.Manifold.cylinder(extra + 0.01, Math.max(p.d2, 0.01) / 2, Math.max(p.d2, 0.01) / 2, 64).translate([0, 0, p0.z - 0.01])) : c;
    }
    case 'sphere': return w.Manifold.sphere(p.d / 2, 64).translate([0, 0, p.d / 2]);
    case 'text': {
      const cs = await textSection(w, text || ' ', p.size);
      if (!cs) throw new Error('Text ist leer.');
      const b = cs.bounds();
      return cs.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2]).extrude(p.z);
    }
  }
  throw new Error('Unbekannte Form');
}

/** Form auf Fläche setzen: sink = wie tief sie in die Fläche eintaucht, rot = Drehung um die Normale. */
export function placeShape(local: Manifold, pos: [number, number, number], n: [number, number, number], sink: number, rot: number) {
  return local.translate([0, 0, -sink]).rotate([0, 0, rot]).transform(frame(pos, n));
}

export type ModelOp =
  | { op: 'move'; v: [number, number, number] }
  | { op: 'rotate'; v: [number, number, number] }
  | { op: 'scale'; v: [number, number, number] }
  | { op: 'mirror'; axis: 0 | 1 | 2 }
  | { op: 'bed' }
  | { op: 'hollow'; wall: number; drain: number };

/** Transformationen am ganzen Modell (um die Mitte des Begrenzungsquaders). */
export function modelOp(w: ManifoldToplevel, M: Manifold, o: ModelOp): Manifold {
  const b = M.boundingBox();
  const c: [number, number, number] = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
  const around = (f: (x: Manifold) => Manifold) => f(M.translate([-c[0], -c[1], -c[2]])).translate(c);
  switch (o.op) {
    case 'move': return M.translate(o.v);
    case 'rotate': return around((x) => x.rotate(o.v));
    case 'scale': return around((x) => x.scale(o.v));
    case 'mirror': { const n: [number, number, number] = [0, 0, 0]; n[o.axis] = 1; return around((x) => x.mirror(n)); }
    case 'bed': return M.translate([0, 0, -b.min[2]]);
    case 'hollow': {
      // Erosion mit einer kleinen Kugel = Innenkörper im Abstand „wall“ zur Außenhaut
      const inner = M.minkowskiDifference(w.Manifold.sphere(o.wall, 12));
      if (inner.isEmpty()) throw new Error('Wand zu dick – es bleibt kein Hohlraum.');
      let r = M.subtract(inner);
      if (o.drain > 0) r = r.subtract(w.Manifold.cylinder(o.wall * 3 + 2, o.drain / 2, o.drain / 2, 32).translate([c[0], c[1], b.min[2] - 1]));
      return r;
    }
  }
}
