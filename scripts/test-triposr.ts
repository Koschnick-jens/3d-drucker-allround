// TripoSR-Hilfen ohne KI-Modell prüfen: Abtastung, Bildvorbereitung, Netz aus Dichtegitter.
import Module from 'manifold-3d';
import { sampleFeatures, gridPoints, meshFromDensity, cornerMask, prepare, RADIUS, densityGrid } from '../src/ai3d/triposr';
const w = await Module(); w.setup();
const ok = (c: boolean, m: string) => { if (!c) { console.error('FEHLER:', m); process.exit(1); } console.log('ok', m); };

// 1) Abtastung: Ebene q, Kanal c hat Wert = Pixel-x + 100·Pixel-y + 1000·q + c/100 → in der Pixelmitte exakt
const tri = new Float32Array(3 * 40 * 64 * 64);
for (let q = 0; q < 3; q++) for (let c = 0; c < 40; c++) for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) tri[((q * 40 + c) * 64 + y) * 64 + x] = x + 100 * y + 1000 * q + c / 100;
const pix = (i: number) => ((i + 0.5) / 64 * 2 - 1) * RADIUS; // Pixelmitte i → Koordinate
const f = sampleFeatures(tri, new Float32Array([pix(10), pix(20), pix(30)]));
ok(Math.abs(f[0] - (10 + 2000)) < 1e-3, 'Ebene (x,y) bei Pixel (10,20)');
ok(Math.abs(f[40 + 5] - (10 + 3000 + 1000 + 0.05)) < 1e-3, 'Ebene (x,z) Kanal 5');
ok(Math.abs(f[80] - (20 + 3000 + 2000)) < 1e-3, 'Ebene (y,z)');
const mid = sampleFeatures(tri, new Float32Array([(pix(10) + pix(11)) / 2, pix(20), pix(30)]));
ok(Math.abs(mid[0] - (10.5 + 2000)) < 1e-3, 'bilinear zwischen zwei Pixeln');
const far = sampleFeatures(tri, new Float32Array([5, 5, 5]));
ok(far.every((v) => v === 0), 'außerhalb = 0 (padding zeros)');

// 2) Netz aus Dichtegitter: Kugel r = 0.5 (Dichte 50 innen, linear) → Höhe 80 mm, Volumen ≈ Kugel
const res = 64;
const dens = await densityGrid(tri, res, async (_f, n) => new Float32Array(n), undefined, 9999); // Ablauf/Batches testen
ok(dens.length === 65 ** 3, 'Gitter (res+1)³');
const pts = gridPoints(res, 0, 65 ** 3), d = new Float32Array(65 ** 3);
for (let i = 0; i < d.length; i++) { const r = Math.hypot(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]); d[i] = 25 + (0.5 - r) * 100; }
const m = meshFromDensity(w, d, res, { height: 80 });
const bb = m.boundingBox(), vol = m.volume(), want = (4 / 3) * Math.PI * 40 ** 3;
ok(m.status() === 'NoError' && Math.abs(bb.max[2] - 80) < 0.01 && Math.abs(bb.min[2]) < 0.01, 'steht auf z = 0, 80 mm hoch');
ok(Math.abs(vol / want - 1) < 0.03, `Kugelvolumen ${(vol / 1000).toFixed(1)} cm³ ≈ ${(want / 1000).toFixed(1)} cm³`);

// 2b) Hohlkugel (Kern leer) wird massiv
const d2 = new Float32Array(d.length);
for (let i = 0; i < d2.length; i++) { const r = Math.hypot(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]); d2[i] = r < 0.5 && r > 0.3 ? 40 : 0; }
const m2 = meshFromDensity(w, d2, res, { height: 80 });
ok(Math.abs(m2.volume() / want - 1) < 0.03, 'Hohlraum im Kern gefüllt');

// 3) Hintergrund und Rahmen: rotes Quadrat 40×20 auf weißem 100×100
const W = 100, H = 100, rgba = new Uint8ClampedArray(W * H * 4).fill(255);
for (let y = 40; y < 60; y++) for (let x = 30; x < 70; x++) { const i = (y * W + x) * 4; rgba[i] = 200; rgba[i + 1] = 20; rgba[i + 2] = 20; }
const a = cornerMask(rgba, W, H);
ok(a.reduce((s, v) => s + (v ? 1 : 0), 0) === 800, 'Hintergrund per Ecken-Farbe entfernt');
const p = prepare(rgba, W, H, a);
// Objekt soll 85 % der Breite füllen: rote Pixel in Zeile 256 zählen
let red = 0; for (let i = 0; i < 512; i++) if (p.tensor[256 * 512 + i] > 0.7) red++;
ok(Math.abs(red / 512 - 0.85) < 0.02, `füllt ${(red / 512 * 100).toFixed(1)} % der Breite`);
ok(Math.abs(p.tensor[0] - 0.5) < 1e-6, 'Hintergrund mittelgrau');
