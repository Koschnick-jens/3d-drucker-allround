/**
 * TripoSR (MIT, Stability AI & Tripo) direkt im Browser: Foto → 3D-Modell, ohne Server.
 * ONNX-Export von cgb/triposr-onnx-webgpu (MIT; DINO-Encoder Apache-2.0):
 *  - triplane_q8.onnx (+ .data, 484 MB): image [1,3,512,512] (RGB 0..1, grauer Hintergrund) → triplane [1,3,40,64,64]
 *  - decoder.onnx (0,2 MB): features [N,120] → density [N,1], color [N,3]
 * Die Abtastung der drei Ebenen (grid_sample, align_corners=false) und das Isoflächen-Netz macht dieser Code.
 * Netz: manifold levelSet → immer geschlossen und druckbar.
 */
import type { ManifoldToplevel, Manifold } from 'manifold-3d';
import type { IndexedMesh } from '../mesh/types';
import { buildEdges, components } from '../mesh/analyze';

export const TRIPOSR_BASE = 'https://huggingface.co/cgb/triposr-onnx-webgpu/resolve/main/';
export const TRIPOSR_MB = 485;
/** Größe des Würfels im TripoSR-Raum (wie im Original) */
export const RADIUS = 0.87;
/** Dichte-Schwelle der Oberfläche (Original: 25) */
export const THRESHOLD = 25;
const PLANES = 3, CH = 40, RES = 64;

// ---------- Bild vorbereiten ----------
/** Hintergrund ohne KI entfernen: Farbe der Ecken, Flutfüllung vom Rand aus mit Toleranz (0–1). */
export function cornerMask(rgba: Uint8ClampedArray, w: number, h: number, tol = 0.12): Uint8Array {
  const alpha = new Uint8Array(w * h).fill(255);
  const px = (i: number) => [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]];
  // Hintergrundfarbe = Mittel der vier Ecken-Bereiche
  const bg = [0, 0, 0]; let n = 0;
  for (const [cx, cy] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    const x = Math.min(w - 1, Math.max(0, cx + dx)), y = Math.min(h - 1, Math.max(0, cy + dy)), p = px(y * w + x);
    bg[0] += p[0]; bg[1] += p[1]; bg[2] += p[2]; n++;
  }
  bg[0] /= n; bg[1] /= n; bg[2] /= n;
  const lim = (tol * 255) ** 2 * 3;
  const near = (i: number) => { const p = px(i); return (p[0] - bg[0]) ** 2 + (p[1] - bg[1]) ** 2 + (p[2] - bg[2]) ** 2 < lim; };
  const stack: number[] = [];
  const push = (i: number) => { if (alpha[i] && near(i)) { alpha[i] = 0; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop()!, x = i % w, y = (i / w) | 0;
    if (x > 0) push(i - 1); if (x < w - 1) push(i + 1); if (y > 0) push(i - w); if (y < h - 1) push(i + w);
  }
  return alpha;
}

/**
 * Wie im Modell vorgesehen: auf den Umriss zuschneiden, quadratisch auffüllen, Objekt füllt 85 % der Breite,
 * 512 × 512, auf mittelgrauen Hintergrund. Ergebnis: CHW-Tensor (RGB 0..1) und eine Vorschau (RGBA 512²).
 */
export function prepare(rgba: Uint8ClampedArray, w: number, h: number, alpha: Uint8Array, size = 512, fill = 0.85) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alpha[y * w + x] > 127) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) throw new Error('Kein Objekt gefunden – Hintergrund-Toleranz verringern oder ein freigestelltes PNG nehmen.');
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, side = Math.max(bw, bh) / fill;
  const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, sc = side / size;
  const t = new Float32Array(3 * size * size), prev = new Uint8ClampedArray(size * size * 4);
  const at = (x: number, y: number, k: number) => (x < 0 || y < 0 || x >= w || y >= h ? (k === 3 ? 0 : 0) : k === 3 ? alpha[y * w + x] : rgba[(y * w + x) * 4 + k]);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    // bilinear aus dem Original
    const sx = cx + (i + 0.5 - size / 2) * sc - 0.5, sy = cy + (j + 0.5 - size / 2) * sc - 0.5;
    const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy;
    const v = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) v[k] = (at(ix, iy, k) * (1 - fx) + at(ix + 1, iy, k) * fx) * (1 - fy) + (at(ix, iy + 1, k) * (1 - fx) + at(ix + 1, iy + 1, k) * fx) * fy;
    const a = v[3] / 255, o = j * size + i;
    for (let k = 0; k < 3; k++) { const c = (v[k] / 255) * a + (1 - a) * 0.5; t[k * size * size + o] = c; prev[o * 4 + k] = c * 255; }
    prev[o * 4 + 3] = 255;
  }
  return { tensor: t, preview: prev, size };
}

// ---------- Triplane abtasten ----------
/**
 * Merkmale (N × 120) für Punkte im TripoSR-Raum (−RADIUS..RADIUS): Ebenen (x,y), (x,z), (y,z),
 * bilinear wie torch grid_sample(align_corners=false, padding zeros); Reihenfolge Ebene × Kanal.
 */
export function sampleFeatures(tri: Float32Array, pts: Float32Array, out?: Float32Array): Float32Array {
  const n = pts.length / 3, f = out ?? new Float32Array(n * PLANES * CH), plane = CH * RES * RES, chs = RES * RES;
  const pairs = [[0, 1], [0, 2], [1, 2]];
  for (let p = 0; p < n; p++) {
    for (let q = 0; q < PLANES; q++) {
      const u = pts[p * 3 + pairs[q][0]] / RADIUS, v = pts[p * 3 + pairs[q][1]] / RADIUS;
      const ix = ((u + 1) * RES - 1) / 2, iy = ((v + 1) * RES - 1) / 2;
      const x0 = Math.floor(ix), y0 = Math.floor(iy), fx = ix - x0, fy = iy - y0;
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      const ok00 = x0 >= 0 && y0 >= 0 && x0 < RES && y0 < RES, ok10 = x0 + 1 >= 0 && y0 >= 0 && x0 + 1 < RES && y0 < RES;
      const ok01 = x0 >= 0 && y0 + 1 >= 0 && x0 < RES && y0 + 1 < RES, ok11 = x0 + 1 >= 0 && y0 + 1 >= 0 && x0 + 1 < RES && y0 + 1 < RES;
      const b = q * plane, o = p * PLANES * CH + q * CH;
      for (let c = 0; c < CH; c++) {
        const cb = b + c * chs;
        let s = 0;
        if (ok00) s += w00 * tri[cb + y0 * RES + x0];
        if (ok10) s += w10 * tri[cb + y0 * RES + x0 + 1];
        if (ok01) s += w01 * tri[cb + (y0 + 1) * RES + x0];
        if (ok11) s += w11 * tri[cb + (y0 + 1) * RES + x0 + 1];
        f[o + c] = s;
      }
    }
  }
  return f;
}

/** Gitterpunkte (res+1)³ im Würfel −RADIUS..RADIUS, x läuft am schnellsten. */
export function gridPoints(res: number, from: number, count: number): Float32Array {
  const m = res + 1, out = new Float32Array(count * 3), step = (2 * RADIUS) / res;
  for (let k = 0; k < count; k++) {
    const i = from + k, x = i % m, y = ((i / m) | 0) % m, z = (i / (m * m)) | 0;
    out[k * 3] = -RADIUS + x * step; out[k * 3 + 1] = -RADIUS + y * step; out[k * 3 + 2] = -RADIUS + z * step;
  }
  return out;
}

/**
 * Dichtegitter (res+1)³ abfragen: decode bekommt Merkmale [n,120] und liefert die Dichte je Punkt.
 */
export async function densityGrid(tri: Float32Array, res: number, decode: (feat: Float32Array, n: number) => Promise<Float32Array>, onProgress?: (f: number) => void, batch = 65536) {
  const total = (res + 1) ** 3, dens = new Float32Array(total), feat = new Float32Array(batch * PLANES * CH);
  for (let s = 0; s < total; s += batch) {
    const n = Math.min(batch, total - s);
    const pts = gridPoints(res, s, n);
    const f = n === batch ? sampleFeatures(tri, pts, feat) : sampleFeatures(tri, pts);
    dens.set((await decode(f, n)).subarray(0, n), s);
    onProgress?.((s + n) / total);
  }
  return dens;
}

/**
 * Geschlossenes Netz aus dem Dichtegitter (manifold levelSet, trilinear interpoliert).
 * Ergebnis im TripoSR-Raum; height = Zielhöhe in mm (längste senkrechte Ausdehnung), Z oben, steht auf z = 0.
 */
export function meshFromDensity(w: ManifoldToplevel, dens: Float32Array, res: number, opts: { height: number; threshold?: number; turn?: number[] }): Manifold {
  const m = res + 1, step = (2 * RADIUS) / res, th = opts.threshold ?? THRESHOLD;
  dens = fillVoids(dens, res, th);
  const val = (x: number, y: number, z: number) => (x < 0 || y < 0 || z < 0 || x > res || y > res || z > res ? 0 : dens[(z * m + y) * m + x]);
  const sdf = (p: number[]) => {
    const gx = (p[0] + RADIUS) / step, gy = (p[1] + RADIUS) / step, gz = (p[2] + RADIUS) / step;
    const x = Math.floor(gx), y = Math.floor(gy), z = Math.floor(gz), fx = gx - x, fy = gy - y, fz = gz - z;
    const c00 = val(x, y, z) * (1 - fx) + val(x + 1, y, z) * fx, c10 = val(x, y + 1, z) * (1 - fx) + val(x + 1, y + 1, z) * fx;
    const c01 = val(x, y, z + 1) * (1 - fx) + val(x + 1, y, z + 1) * fx, c11 = val(x, y + 1, z + 1) * (1 - fx) + val(x + 1, y + 1, z + 1) * fx;
    return ((c00 * (1 - fy) + c10 * fy) * (1 - fz) + (c01 * (1 - fy) + c11 * fy) * fz) - th;
  };
  const r = RADIUS + step;
  let man = w.Manifold.levelSet(sdf, { min: [-r, -r, -r], max: [r, r, r] }, step);
  if (man.isEmpty()) throw new Error('Kein Körper erkannt – anderes Foto probieren (Objekt freistellen, ruhiger Hintergrund).');
  // nur der größte zusammenhängende Körper (Krümel weg)
  const parts = man.decompose();
  if (parts.length > 1) man = parts.reduce((a, b) => (b.volume() > a.volume() ? b : a));
  // TripoSR-Raum: Z oben, Vorderseite zeigt nach −X → Vorderseite nach −Y drehen (wie im Slicer)
  man = man.rotate([0, 0, 90]);
  if (opts.turn) man = man.rotate(opts.turn as [number, number, number]);
  const bb = man.boundingBox(), hz = bb.max[2] - bb.min[2], s = opts.height / Math.max(1e-6, hz);
  man = man.translate([-(bb.min[0] + bb.max[0]) / 2, -(bb.min[1] + bb.max[1]) / 2, -bb.min[2]]).scale(s).simplify(0.02); // Splitterkanten weg (sonst entstehen beim STL-Export Doppelkanten)
  return man;
}

/** Eingeschlossene Hohlräume füllen (TripoSR lässt den Kern oft leer): alles, was von außen nicht erreichbar ist, wird massiv. */
export function fillVoids(dens: Float32Array, res: number, th: number): Float32Array {
  const m = res + 1, out = new Float32Array(dens), seen = new Uint8Array(dens.length), st = new Int32Array(dens.length);
  let top = 0;
  const push = (i: number) => { if (!seen[i] && dens[i] < th) { seen[i] = 1; st[top++] = i; } };
  for (let z = 0; z < m; z++) for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) if (x === 0 || y === 0 || z === 0 || x === res || y === res || z === res) push((z * m + y) * m + x);
  while (top) {
    const i = st[--top], x = i % m, y = ((i / m) | 0) % m, z = (i / (m * m)) | 0;
    if (x > 0) push(i - 1); if (x < res) push(i + 1); if (y > 0) push(i - m); if (y < res) push(i + m); if (z > 0) push(i - m * m); if (z < res) push(i + m * m);
  }
  for (let i = 0; i < out.length; i++) if (!seen[i] && out[i] < th) out[i] = th + 10;
  return out;
}

/** Zum Anzeigen/Exportieren. Innere Schalen (Hohlräume, nach innen gedreht) werden weggelassen → massiver Körper. */
export function indexed(m: Manifold): IndexedMesh {
  const mesh = m.getMesh(), np = mesh.numProp, nv = mesh.numVert, pos = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = mesh.vertProperties[i * np + k];
  const I = new Uint32Array(mesh.triVerts), nt = I.length / 3;
  const comp = components(nt, buildEdges(I)), vol = new Float64Array(nt ? comp.reduce((a, b) => (b > a ? b : a), 0) + 1 : 0);
  for (let t = 0; t < nt; t++) {
    const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
    vol[comp[t]] += (pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c])) / 6;
  }
  if (!vol.some((v) => v < 0)) return { positions: pos, indices: I };
  const keep: number[] = [];
  for (let t = 0; t < nt; t++) if (vol[comp[t]] > 0) keep.push(I[t * 3], I[t * 3 + 1], I[t * 3 + 2]);
  return { positions: pos, indices: new Uint32Array(keep) };
}

// ---------- Modelle laden (einmal herunterladen, dann im Browser-Cache) ----------
const CACHE = 'koschiprint-triposr-v1';
export async function fetchCached(url: string, onProgress?: (loaded: number, total: number) => void): Promise<Uint8Array> {
  const cache = typeof caches !== 'undefined' ? await caches.open(CACHE).catch(() => null) : null;
  const hit = await cache?.match(url);
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Download fehlgeschlagen (${res.status}) – Internet und Zugriff auf huggingface.co prüfen.`);
  const total = +(res.headers.get('content-length') ?? 0);
  const out = total ? new Uint8Array(total) : null, chunks: Uint8Array[] = [];
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (out && got + value.length <= total) out.set(value, got); else chunks.push(value);
    got += value.length;
    onProgress?.(got, total);
  }
  let bytes: Uint8Array;
  if (out && got === total) bytes = out;
  else { bytes = new Uint8Array(got); let o = 0; if (out) { bytes.set(out.subarray(0, Math.min(got, total)), 0); o = Math.min(got, total); } for (const c of chunks) { bytes.set(c, o); o += c.length; } }
  try { await cache?.put(url, new Response(bytes.slice().buffer, { headers: { 'content-type': 'application/octet-stream' } })); } catch { /* Speicher voll: nächstes Mal neu laden */ }
  return bytes;
}
export async function isCached(): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  const c = await caches.open(CACHE).catch(() => null);
  return !!(await c?.match(TRIPOSR_BASE + 'triplane_q8.onnx.data'));
}
export async function clearCache() { if (typeof caches !== 'undefined') await caches.delete(CACHE); }

type Ort = typeof import('onnxruntime-web');
type Sess = Awaited<ReturnType<Ort['InferenceSession']['create']>>;
let sessions: Promise<{ ort: Ort; enc: Sess; dec: Sess; gpu: boolean }> | null = null;

export async function loadTripoSR(onProgress?: (msg: string) => void) {
  sessions ??= (async () => {
    const ort = (await import('onnxruntime-web/webgpu')) as unknown as Ort;
    const gpu = typeof navigator !== 'undefined' && 'gpu' in navigator && !!(await (navigator as unknown as { gpu: { requestAdapter(): Promise<unknown> } }).gpu.requestAdapter().catch(() => null));
    const ep = gpu ? ['webgpu', 'wasm'] : ['wasm'];
    const mb = (n: number) => Math.round(n / 1e6);
    const graph = await fetchCached(TRIPOSR_BASE + 'triplane_q8.onnx');
    const data = await fetchCached(TRIPOSR_BASE + 'triplane_q8.onnx.data', (l, t) => onProgress?.(`KI-Modell laden … ${mb(l)} / ${mb(t || TRIPOSR_MB * 1e6)} MB`));
    const decB = await fetchCached(TRIPOSR_BASE + 'decoder.onnx');
    onProgress?.('KI-Modell starten …');
    const enc = await ort.InferenceSession.create(graph, { executionProviders: ep, externalData: [{ path: 'triplane_q8.onnx.data', data }] } as never);
    const dec = await ort.InferenceSession.create(decB, { executionProviders: ep });
    return { ort, enc, dec, gpu };
  })();
  try { return await sessions; } catch (e) { sessions = null; throw e; }
}

/** Foto (vorbereiteter Tensor) → Dichtegitter. */
export async function runTripoSR(tensor: Float32Array, res: number, onProgress?: (msg: string) => void) {
  const { ort, enc, dec, gpu } = await loadTripoSR(onProgress);
  onProgress?.(`Bild auswerten (${gpu ? 'Grafikkarte' : 'Prozessor – dauert einige Minuten'}) …`);
  const r = await enc.run({ [enc.inputNames[0]]: new ort.Tensor('float32', tensor, [1, 3, 512, 512]) });
  const tri = (r[enc.outputNames[0]] as { getData?: () => Promise<unknown>; data: unknown });
  const triData = new Float32Array((await (tri.getData ? tri.getData() : tri.data)) as Float32Array);
  const di = dec.outputNames.indexOf('density') >= 0 ? 'density' : dec.outputNames[0];
  const dens = await densityGrid(triData, res, async (f, n) => {
    const o = await dec.run({ [dec.inputNames[0]]: new ort.Tensor('float32', f.subarray(0, n * 120), [n, 120]) });
    const t = o[di] as { getData?: () => Promise<unknown>; data: unknown };
    return (await (t.getData ? t.getData() : t.data)) as Float32Array;
  }, (f) => onProgress?.(`Form berechnen … ${Math.round(f * 100)} %`));
  return { dens, tri: triData };
}
