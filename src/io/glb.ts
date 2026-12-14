import type { IndexedMesh } from '../mesh/types';
import type { LoadedObject } from './parse';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Mat4 = number[]; // spaltenweise wie glTF

const ident = (): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a: Mat4, b: Mat4): Mat4 {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
function trs(n: any): Mat4 {
  if (n.matrix) return n.matrix;
  const [tx, ty, tz] = n.translation ?? [0, 0, 0];
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale ?? [1, 1, 1];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

/**
 * GLB (binäres glTF), wie es KI-Generatoren (TRELLIS, TripoSG, Meshy …) ausgeben.
 * Nur Geometrie; glTF ist Y-oben → wird auf Z-oben gedreht. KI-Modelle haben keine echte
 * Größe, daher wird auf 100 mm längste Seite skaliert, wenn das Modell kleiner als 10 Einheiten ist.
 */
export function parseGLB(buf: ArrayBuffer, name: string): LoadedObject[] {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('Keine gültige GLB-Datei. Bitte .glb (nicht .gltf mit separaten Dateien) verwenden.');
  let off = 12, json: any, bin: Uint8Array | undefined;
  while (off < buf.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    const chunk = new Uint8Array(buf, off + 8, len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk));
    else if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  if (!json || !bin) throw new Error('GLB ohne Geometriedaten.');
  if ((json.extensionsRequired ?? []).some((e: string) => /draco|meshopt/i.test(e))) throw new Error('Diese GLB ist komprimiert (Draco/Meshopt). Bitte unkomprimiert exportieren oder in Blender als STL speichern.');

  const read = (ai: number, comps: number): Float32Array | Uint32Array => {
    const a = json.accessors[ai];
    const bv = json.bufferViews[a.bufferView];
    const size = ({ 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 } as Record<number, number>)[a.componentType];
    const stride = bv.byteStride || size * comps;
    const base = bin!.byteOffset + (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const n = a.count * comps;
    const out = a.componentType === 5126 ? new Float32Array(n) : new Uint32Array(n);
    const v = new DataView(bin!.buffer);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < comps; k++) {
      const p = base + i * stride + k * size;
      out[i * comps + k] = a.componentType === 5126 ? v.getFloat32(p, true) : a.componentType === 5125 ? v.getUint32(p, true) : a.componentType === 5123 ? v.getUint16(p, true) : a.componentType === 5121 ? v.getUint8(p) : 0;
    }
    return out;
  };

  const pos: number[] = [], idx: number[] = [];
  const visit = (ni: number, parent: Mat4, depth: number) => {
    const n = json.nodes[ni];
    if (!n || depth > 32) return;
    const m = mul(parent, trs(n));
    if (n.mesh !== undefined) for (const pr of json.meshes[n.mesh].primitives) {
      if ((pr.mode ?? 4) !== 4 || pr.attributes?.POSITION === undefined) continue;
      const p = read(pr.attributes.POSITION, 3) as Float32Array;
      const base = pos.length / 3;
      for (let i = 0; i < p.length; i += 3) {
        const x = p[i], y = p[i + 1], z = p[i + 2];
        const wx = m[0] * x + m[4] * y + m[8] * z + m[12], wy = m[1] * x + m[5] * y + m[9] * z + m[13], wz = m[2] * x + m[6] * y + m[10] * z + m[14];
        pos.push(wx, -wz, wy); // Y-oben → Z-oben
      }
      if (pr.indices !== undefined) for (const i of read(pr.indices, 1)) idx.push(i + base);
      else for (let i = 0; i < p.length / 3; i++) idx.push(base + i);
    }
    for (const c of n.children ?? []) visit(c, m, depth + 1);
  };
  const scene = json.scenes?.[json.scene ?? 0];
  const roots: number[] = scene?.nodes ?? json.nodes?.map((_: unknown, i: number) => i) ?? [];
  for (const r of roots) visit(r, ident(), 0);
  if (!idx.length) throw new Error('GLB enthält keine Dreiecke.');

  const P = new Float32Array(pos);
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], P[i + k]); mx[k] = Math.max(mx[k], P[i + k]); }
  const ext = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]);
  const s = ext > 0 && ext < 10 ? 100 / ext : 1;
  // auf die Platte stellen und mittig ausrichten
  const cx = (mn[0] + mx[0]) / 2, cy = (mn[1] + mx[1]) / 2;
  for (let i = 0; i < P.length; i += 3) { P[i] = (P[i] - cx) * s; P[i + 1] = (P[i + 1] - cy) * s; P[i + 2] = (P[i + 2] - mn[2]) * s; }
  const mesh: IndexedMesh = { positions: P, indices: new Uint32Array(idx) };
  return [{ name, mesh }];
}
