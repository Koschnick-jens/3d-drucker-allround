import type { ManifoldToplevel, Manifold } from 'manifold-3d';

/** Bild auf ein Raster skalieren und Helligkeit (0 = schwarz … 1 = weiß) je Punkt liefern. */
export function brightness(src: ImageBitmap | HTMLCanvasElement, gw: number, gh: number): Float32Array {
  const c = document.createElement('canvas');
  c.width = gw; c.height = gh;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, gw, gh);
  ctx.drawImage(src, 0, 0, gw, gh);
  const d = ctx.getImageData(0, 0, gw, gh).data, out = new Float32Array(gw * gh);
  for (let i = 0; i < out.length; i++) out[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
  return out;
}

/** Graustufen-Raster (z. B. KI-Tiefenkarte) auf gw×gh umrechnen, 0…1. */
export function resampleGray(data: Uint8Array | Uint8ClampedArray, w: number, h: number, ch: number, gw: number, gh: number): Float32Array {
  const out = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const x = Math.min(w - 1, Math.round((i / (gw - 1)) * (w - 1))), y = Math.min(h - 1, Math.round((j / (gh - 1)) * (h - 1)));
    out[j * gw + i] = data[(y * w + x) * ch] / 255;
  }
  return out;
}

export interface Shape { mirror: boolean; upright: boolean; curveDeg: number }

/**
 * Höhenfeld (mm je Rasterpunkt, Zeile 0 = Bildoberkante) als geschlossenen Körper:
 * Oberseite = Relief, Unterseite flach, Seitenwände ringsum. Optional gespiegelt, aufrecht und gebogen.
 */
export function heightfield(w: ManifoldToplevel, hgt: Float32Array, gw: number, gh: number, pitch: number, s: Shape): Manifold {
  const W = (gw - 1) * pitch, H = (gh - 1) * pitch;
  const n = gw * gh, pos = new Float32Array(n * 2 * 3);
  const R = s.curveDeg > 0 ? W / ((s.curveDeg * Math.PI) / 180) : 0;
  const put = (k: number, x: number, y: number, z: number) => {
    let X = x, Y = y, Z = z;
    if (s.upright) {
      // (x, y, z) → (x, −z, y): steht aufrecht, Relief zeigt nach hinten (−Y)
      if (R > 0) { const th = (x - W / 2) / R, r = R - z; X = r * Math.sin(th); Y = r * Math.cos(th) - R; Z = y; }
      else { X = x - W / 2; Y = -z; Z = y; }
    } else { X = x - W / 2; Y = y - H / 2; }
    pos[k * 3] = X; pos[k * 3 + 1] = Y; pos[k * 3 + 2] = Z;
  };
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const k = j * gw + i, x = (s.mirror ? gw - 1 - i : i) * pitch, y = (gh - 1 - j) * pitch;
    put(k, x, y, hgt[k]);
    put(n + k, x, y, 0);
  }
  const tris: number[] = [], bot: number[] = [];
  for (let j = 0; j < gh - 1; j++) for (let i = 0; i < gw - 1; i++) {
    const a = j * gw + i, b = a + 1, c = a + gw, d = c + 1;
    tris.push(a, c, b, b, c, d);
    bot.push(n + a, n + b, n + c, n + b, n + d, n + c);
  }
  // Randkanten der Oberseite (ohne Gegenkante) → Seitenwände
  const edges = new Set<number>();
  const key = (a: number, b: number) => a * n * 2 + b;
  for (let t = 0; t < tris.length; t += 3) { const a = tris[t], b = tris[t + 1], c = tris[t + 2]; edges.add(key(a, b)); edges.add(key(b, c)); edges.add(key(c, a)); }
  const walls: number[] = [];
  for (let t = 0; t < tris.length; t += 3) {
    const v = [tris[t], tris[t + 1], tris[t + 2]];
    for (let e = 0; e < 3; e++) {
      const a = v[e], b = v[(e + 1) % 3];
      if (!edges.has(key(b, a))) walls.push(b, a, n + a, n + a, n + b, b);
    }
  }
  let tv = new Uint32Array(tris.length + bot.length + walls.length);
  tv.set(tris); tv.set(bot, tris.length); tv.set(walls, tris.length + bot.length);
  // Orientierung prüfen (Volumen muss positiv sein)
  let vol = 0;
  for (let t = 0; t < tv.length; t += 3) {
    const [a, b, c] = [tv[t] * 3, tv[t + 1] * 3, tv[t + 2] * 3];
    vol += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  if (vol < 0) for (let t = 0; t < tv.length; t += 3) { const x = tv[t + 1]; tv[t + 1] = tv[t + 2]; tv[t + 2] = x; }
  const m = new w.Manifold(new w.Mesh({ numProp: 3, vertProperties: pos, triVerts: tv }));
  tv = new Uint32Array(0);
  const bb = m.boundingBox();
  return m.translate([0, 0, -bb.min[2]]);
}

let depthPipe: Promise<(img: Blob) => Promise<{ depth: { data: Uint8Array; width: number; height: number; channels: number } }>> | null = null;
/**
 * Tiefenkarte mit Depth Anything V2 small (Apache-2.0) über transformers.js – läuft im Browser.
 * Modell (~25–100 MB) wird beim ersten Mal von Hugging Face geladen und danach gecacht; das Foto verlässt den Rechner nicht.
 */
export async function depthMap(img: Blob, onProgress?: (msg: string) => void) {
  depthPipe ??= (async () => {
    const { pipeline } = await import('@huggingface/transformers');
    const webgpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
    const p = await pipeline('depth-estimation', 'onnx-community/depth-anything-v2-small', {
      device: webgpu ? 'webgpu' : 'wasm', dtype: webgpu ? 'fp32' : 'q8',
      progress_callback: (e: { status?: string; progress?: number; file?: string }) => { if (e.status === 'progress' && e.progress != null) onProgress?.(`KI-Modell laden … ${Math.round(e.progress)} %`); },
    });
    return p as unknown as (img: Blob) => Promise<{ depth: { data: Uint8Array; width: number; height: number; channels: number } }>;
  })();
  try {
    const pipe = await depthPipe;
    onProgress?.('Tiefe berechnen …');
    const { RawImage } = await import('@huggingface/transformers');
    const raw = await RawImage.fromBlob(img);
    const out = await (pipe as unknown as (i: unknown) => ReturnType<typeof pipe>)(raw);
    return out.depth;
  } catch (e) { depthPipe = null; throw e; }
}

type P2 = [number, number];
/**
 * Konturen einer Maske (1 = innen) per Marching Squares, in mm. Zeile 0 = Bildoberkante.
 * Ergebnis ist ungerichtet – mit CrossSection.evenOdd() einlesen.
 */
export function maskContours(mask: Uint8Array, gw: number, gh: number, pitch: number, mirror = false): P2[][] {
  const W = gw + 2, H = gh + 2; // Rand aus Nullen, damit alle Konturen geschlossen sind
  const at = (i: number, j: number) => (i <= 0 || j <= 0 || i > gw || j > gh ? 0 : mask[(j - 1) * gw + (i - 1)]);
  const hE = (i: number, j: number) => (j * W + i) * 2, vE = (i: number, j: number) => (j * W + i) * 2 + 1;
  const adj = new Map<number, number[]>();
  const link = (a: number, b: number) => { (adj.get(a) ?? adj.set(a, []).get(a)!).push(b); (adj.get(b) ?? adj.set(b, []).get(b)!).push(a); };
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    const c = at(i, j) * 8 + at(i + 1, j) * 4 + at(i + 1, j + 1) * 2 + at(i, j + 1);
    const T = hE(i, j), R = vE(i + 1, j), B = hE(i, j + 1), L = vE(i, j);
    switch (c) {
      case 1: case 14: link(L, B); break;
      case 2: case 13: link(B, R); break;
      case 3: case 12: link(L, R); break;
      case 4: case 11: link(T, R); break;
      case 6: case 9: link(T, B); break;
      case 7: case 8: link(T, L); break;
      case 5: link(T, R); link(L, B); break;
      case 10: link(T, L); link(B, R); break;
    }
  }
  const pt = (e: number): P2 => {
    const k = e >> 1, i = k % W, j = Math.floor(k / W);
    const x = (e & 1 ? i : i + 0.5) - 1, y = (e & 1 ? j + 0.5 : j) - 1;
    return [(mirror ? gw - 1 - x : x) * pitch, (gh - 1 - y) * pitch];
  };
  const seen = new Set<number>(), loops: P2[][] = [];
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    const loop: P2[] = [];
    let prev = -1, cur = start;
    while (!seen.has(cur)) {
      seen.add(cur); loop.push(pt(cur));
      const nb = adj.get(cur)!;
      const next = nb[0] !== prev ? nb[0] : nb[1];
      prev = cur; cur = next;
      if (cur === undefined) break;
    }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}
