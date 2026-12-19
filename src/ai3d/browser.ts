/** „Im Browser (TripoSR)“: Foto → freistellen → TripoSR → geschlossenes Netz → STL/3MF oder weiter in „Prüfen & Reparieren“. */
import { Viewer } from '../viewer';
import { manifold } from '../wasm';
import { toBinarySTL, to3MF } from '../io/export';
import { download } from '../io/project3mf';
import type { IndexedMesh } from '../mesh/types';
import { cornerMask, prepare, runTripoSR, meshFromDensity, indexed, isCached, clearCache, TRIPOSR_MB } from './triposr';

const fmt = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });

/** KI-Freistellen mit BiRefNet lite (MIT) über transformers.js – lädt beim ersten Mal ca. 180 MB. */
let birefnet: Promise<{ model: (i: unknown) => Promise<{ output_image: unknown }>; proc: (i: unknown) => Promise<{ pixel_values: unknown }> }> | null = null;
async function aiMask(img: ImageBitmap, onProgress: (m: string) => void): Promise<Uint8Array> {
  const T = await import('@huggingface/transformers');
  birefnet ??= (async () => {
    const id = 'onnx-community/BiRefNet_lite-ONNX';
    const gpu = 'gpu' in navigator;
    const progress_callback = (e: { status?: string; progress?: number }) => { if (e.status === 'progress' && e.progress != null) onProgress(`Freistell-KI laden … ${Math.round(e.progress)} %`); };
    const model = await T.AutoModel.from_pretrained(id, { dtype: 'fp32', device: gpu ? 'webgpu' : 'wasm', progress_callback } as never);
    const proc = await T.AutoProcessor.from_pretrained(id, {} as never);
    return { model: model as never, proc: proc as never };
  })();
  try {
    const { model, proc } = await birefnet;
    onProgress('Objekt freistellen …');
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d')!.drawImage(img, 0, 0);
    const raw = T.RawImage.fromCanvas(c);
    const { pixel_values } = await proc(raw);
    const { output_image } = await model({ input_image: pixel_values });
    const t = (output_image as { [k: number]: { sigmoid(): { mul(n: number): { to(t: string): unknown } } } })[0].sigmoid().mul(255).to('uint8');
    const mask = await T.RawImage.fromTensor(t as never).resize(img.width, img.height);
    const a = new Uint8Array(img.width * img.height);
    for (let i = 0; i < a.length; i++) a[i] = mask.data[i * mask.channels];
    return a;
  } catch (e) { birefnet = null; throw e; }
}

export function mountBrowserAi(root: HTMLElement, open?: (f: File) => void) {
  let bitmap: ImageBitmap | null = null, rgba: Uint8ClampedArray | null = null, alpha: Uint8Array | null = null, hasAlpha = false;
  let mode: 'auto' | 'corner' | 'ai' = 'auto', tol = 0.12, res = 160, height = 80, turn: [number, number, number] = [0, 0, 0];
  let dens: Float32Array | null = null, densRes = 0, mesh: IndexedMesh | null = null, busy = '', err = '', cached = false, name = 'triposr';
  root.innerHTML = `<div class="work" style="height:640px;margin-top:12px">
      <div id="ai-viewer" class="viewer"><div id="ai-busy" class="busy" hidden><div class="spinner"></div><span id="ai-busy-msg"></span></div></div>
      <div id="ai-panel" class="panel"></div></div>`;
  const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const viewer = new Viewer(q('#ai-viewer'));
  viewer.setPlate([256, 256, 256]);
  const prev = document.createElement('canvas'); prev.width = prev.height = 512; prev.style.cssText = 'width:100%;max-width:256px;border-radius:6px;display:block;margin:6px 0';
  const say = (m: string) => { busy = m; q('#ai-busy').hidden = !m; q('#ai-busy-msg').textContent = m; };

  function mask() {
    if (!rgba || !bitmap) return;
    if (mode === 'auto' ? hasAlpha : false) { alpha = new Uint8Array(bitmap.width * bitmap.height); for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3]; }
    else if (mode !== 'ai' || !alpha) alpha = cornerMask(rgba, bitmap.width, bitmap.height, tol);
  }
  function showPrev() {
    if (!rgba || !bitmap || !alpha) return;
    try { const p = prepare(rgba, bitmap.width, bitmap.height, alpha); prev.getContext('2d')!.putImageData(new ImageData(p.preview, 512, 512), 0, 0); err = ''; }
    catch (e) { err = (e as Error).message; }
  }
  async function remesh() {
    if (!dens) return;
    const w = await manifold();
    const m = meshFromDensity(w, dens, densRes, { height, turn });
    mesh = indexed(m);
    viewer.show(mesh, undefined, undefined, true);
  }
  async function generate() {
    if (!rgba || !bitmap || !alpha || busy) return;
    err = '';
    try {
      const p = prepare(rgba, bitmap.width, bitmap.height, alpha);
      const r = await runTripoSR(p.tensor, res, say);
      dens = r.dens; densRes = res;
      say('Netz erzeugen …');
      await remesh();
      cached = true;
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      err = /fetch|network|Failed|huggingface/i.test(msg) ? `KI-Modell konnte nicht geladen werden (${msg}). Internetverbindung und Zugriff auf huggingface.co prüfen.` : msg;
    }
    say(''); panel();
  }

  function panel() {
    const box = q('#ai-panel');
    box.innerHTML = `<h3>📷 Foto → 3D (TripoSR)</h3>
      <p class="muted">Läuft komplett auf deinem Rechner. Beim ersten Mal lädt der Browser das KI-Modell (${TRIPOSR_MB} MB) von Hugging Face, danach liegt es im Cache${cached ? ' (✓ bereits geladen)' : ''}. Am schnellsten mit Grafikkarte (Chrome/Edge mit WebGPU); ohne dauert es einige Minuten.</p>
      <div class="btnrow"><label class="btn ${bitmap ? '' : 'primary'}">${bitmap ? 'Anderes Foto' : '📷 Foto wählen'}<input type="file" id="ai-img" accept="image/*" hidden></label></div>
      ${bitmap ? `<h4>1. Freistellen</h4>
        <div class="seg"><button data-m="auto" class="${mode === 'auto' ? 'on' : ''}">${hasAlpha ? 'Transparenz des PNG' : 'Automatisch'}</button><button data-m="corner" class="${mode === 'corner' ? 'on' : ''}">Ecken-Farbe</button><button data-m="ai" class="${mode === 'ai' ? 'on' : ''}">KI (≈ 180 MB)</button></div>
        ${mode !== 'ai' && !(mode === 'auto' && hasAlpha) ? `<label class="inline"><b>Toleranz Hintergrund</b><input type="range" id="ai-tol" min="0.03" max="0.4" step="0.01" value="${tol}"><span class="muted">${fmt(tol * 100)} %</span></label>` : ''}
        <div id="ai-prev"></div><p class="muted">So sieht die KI das Bild: Objekt mittig auf Grau. Ist Hintergrund übrig, Toleranz erhöhen oder „KI“ nehmen.</p>
        <h4>2. Erzeugen</h4>
        <label class="inline"><b>Feinheit</b><select id="ai-res">${[96, 128, 160, 192, 256].map((r) => `<option value="${r}" ${r === res ? 'selected' : ''}>${r}³ ${r <= 128 ? '(schnell)' : r >= 256 ? '(fein, langsam)' : ''}</option>`).join('')}</select></label>
        <div class="btnrow"><button class="btn primary" id="ai-go" ${busy ? 'disabled' : ''}>✨ 3D-Modell erzeugen</button></div>` : ''}
      ${err ? `<div class="issue error">${err.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>` : ''}
      ${mesh ? `<h4>3. Ergebnis</h4>
        <label class="inline"><b>Höhe</b><input type="number" id="ai-h" min="10" max="250" step="1" value="${height}"><span class="muted">mm</span></label>
        <div class="btnrow"><button class="btn" data-t="z">↻ 90° drehen</button><button class="btn" data-t="x">⤵ nach vorn kippen</button><button class="btn" data-t="y">⤵ zur Seite kippen</button></div>
        <p class="muted">${fmt(mesh.indices.length / 3)} Dreiecke, geschlossen. Die Rückseite hat die KI geraten.</p>
        <div class="btnrow"><button class="btn primary" id="ai-open">In „Prüfen & Reparieren“ öffnen</button><button class="btn" id="ai-stl">STL</button><button class="btn" id="ai-3mf">3MF</button></div>` : ''}
      <h4>Tipps</h4><ul class="why"><li>✓ Ein Objekt, ganz im Bild, ruhiger einfarbiger Hintergrund – oder ein freigestelltes PNG.</li><li>✓ Leicht schräg von vorn fotografiert klappt besser als genau von der Seite.</li><li>✓ Feine Details (Finger, Schrift) gehen verloren – für Figuren mit vielen Details eher die Spaces nehmen.</li></ul>
      <p class="muted">TripoSR: MIT (Stability AI & Tripo), ONNX-Fassung cgb/triposr-onnx-webgpu; Freistellen: BiRefNet lite (MIT).</p>
      ${cached ? '<button class="linkbtn" id="ai-clear">KI-Modell aus dem Browser-Cache löschen</button>' : ''}`;
    if (bitmap && q('#ai-prev')) q('#ai-prev').appendChild(prev);
    const fi = q<HTMLInputElement>('#ai-img');
    fi.onchange = async () => {
      const f = fi.files?.[0]; if (!f) return;
      name = f.name.replace(/\.[^.]+$/, '') || 'triposr';
      bitmap = await createImageBitmap(f);
      // große Fotos verkleinern (Freistellen und Vorbereiten bleiben schnell)
      const sc = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
      const c = document.createElement('canvas'); c.width = Math.round(bitmap.width * sc); c.height = Math.round(bitmap.height * sc);
      c.getContext('2d')!.drawImage(bitmap, 0, 0, c.width, c.height);
      bitmap = await createImageBitmap(c);
      rgba = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      hasAlpha = false; for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 250) { hasAlpha = true; break; }
      mode = 'auto'; alpha = null; mask(); showPrev(); panel();
    };
    root.querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => (b.onclick = async () => {
      mode = b.dataset.m as typeof mode;
      if (mode === 'ai' && bitmap) {
        try { alpha = await aiMask(bitmap, say); err = ''; } catch (e) { err = 'Freistellen fehlgeschlagen: ' + ((e as Error).message ?? e); mode = 'corner'; alpha = null; mask(); }
        say('');
      } else { alpha = null; mask(); }
      showPrev(); panel();
    }));
    const t = root.querySelector<HTMLInputElement>('#ai-tol');
    if (t) t.onchange = () => { tol = +t.value; alpha = null; mask(); showPrev(); panel(); };
    const rs = root.querySelector<HTMLSelectElement>('#ai-res'); if (rs) rs.onchange = () => (res = +rs.value);
    const go = root.querySelector<HTMLButtonElement>('#ai-go'); if (go) go.onclick = () => { void generate(); };
    const h = root.querySelector<HTMLInputElement>('#ai-h'); if (h) h.onchange = async () => { height = Math.min(250, Math.max(10, +h.value || 80)); await remesh(); panel(); };
    root.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => (b.onclick = async () => {
      const k = b.dataset.t; turn = [turn[0] + (k === 'x' ? 90 : 0), turn[1] + (k === 'y' ? 90 : 0), turn[2] + (k === 'z' ? 90 : 0)];
      await remesh(); panel();
    }));
    const stl = root.querySelector<HTMLButtonElement>('#ai-stl'); if (stl) stl.onclick = () => mesh && download(toBinarySTL(mesh), name + '-3d.stl', 'model/stl');
    const m3 = root.querySelector<HTMLButtonElement>('#ai-3mf'); if (m3) m3.onclick = () => mesh && download(to3MF(mesh, name), name + '-3d.3mf');
    const op = root.querySelector<HTMLButtonElement>('#ai-open'); if (op) op.onclick = () => { if (mesh && open) open(new File([toBinarySTL(mesh) as BlobPart], name + '-3d.stl')); };
    const cl = root.querySelector<HTMLButtonElement>('#ai-clear'); if (cl) cl.onclick = async () => { await clearCache(); cached = false; panel(); };
  }
  void isCached().then((c) => { cached = c; panel(); });
  panel();
  return { refresh: () => { if (mesh) viewer.show(mesh, undefined, undefined, false); } };
}
