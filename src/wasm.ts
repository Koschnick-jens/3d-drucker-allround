import Module, { type ManifoldToplevel } from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';

let p: Promise<ManifoldToplevel> | null = null;
/** Manifold im Haupt-Thread (für Generatoren, Infill-Zonen und Stützen-Erzwinger). */
export const manifold = () => (p ??= Module({ locateFile: () => wasmUrl }).then((w) => { w.setup(); return w; }));

import type { IndexedMesh } from './mesh/types';
import type { Manifold } from 'manifold-3d';
export function toIndexed(m: Manifold): IndexedMesh {
  const mesh = m.getMesh();
  const np = mesh.numProp, nv = mesh.numVert;
  const pos = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) { pos[i * 3] = mesh.vertProperties[i * np]; pos[i * 3 + 1] = mesh.vertProperties[i * np + 1]; pos[i * 3 + 2] = mesh.vertProperties[i * np + 2]; }
  return { positions: pos, indices: new Uint32Array(mesh.triVerts) };
}

// ---------- Speicher: WASM-Objekte freigeben ----------
// manifold-3d räumt Manifold/CrossSection nicht automatisch auf. Große Modelle (Millionen Dreiecke)
// sprengen sonst nach wenigen Operationen den WASM-Speicher. gcScope() merkt sich alle neu erzeugten
// Objekte und gibt sie am Ende frei – außer denen, die mit keep() markiert wurden.
type Del = { delete: () => void };
let active: Set<Del> | null = null;
let patched = false;
function patch(w: Awaited<ReturnType<typeof manifold>>) {
  if (patched) return;
  patched = true;
  const reg = <T>(r: T): T => {
    if (active && r && typeof (r as unknown as Del).delete === 'function') active.add(r as unknown as Del);
    if (active && Array.isArray(r)) for (const x of r) if (x && typeof x.delete === 'function') active.add(x);
    return r;
  };
  for (const cls of [w.Manifold, w.CrossSection] as unknown as Record<string, unknown>[]) {
    const proto = (cls as unknown as { prototype: Record<string, unknown> }).prototype;
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name === 'constructor' || name === 'delete') continue;
      const f = proto[name];
      if (typeof f !== 'function') continue;
      proto[name] = function (this: unknown, ...a: unknown[]) { return reg((f as (...x: unknown[]) => unknown).apply(this, a)); };
    }
    for (const name of Object.getOwnPropertyNames(cls)) {
      const f = cls[name];
      if (typeof f !== 'function' || ['prototype', 'length', 'name'].includes(name)) continue;
      cls[name] = (...a: unknown[]) => reg((f as (...x: unknown[]) => unknown).apply(cls, a));
    }
  }
}
export function gcScope(w: Awaited<ReturnType<typeof manifold>>) {
  patch(w);
  const mine = new Set<Del>();
  active = mine;
  return {
    /** Objekt außerhalb der Scope weiterverwenden. */
    keep<T>(x: T): T { mine.delete(x as unknown as Del); return x; },
    /** von Hand erzeugte Objekte (new Manifold(...)) mit aufnehmen */
    add<T>(x: T): T { mine.add(x as unknown as Del); return x; },
    end() { if (active === mine) active = null; for (const x of mine) { try { x.delete(); } catch { /* schon frei */ } } mine.clear(); },
  };
}
