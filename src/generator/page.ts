import { GENS, setFontSource, type Gen, type ImgInput } from './parts';
import { depthMap } from './image3d';
import { describe } from './describe';
import fontUrl from '@fontsource/roboto/files/roboto-latin-700-normal.woff?url';

setFontSource(() => fetch(fontUrl).then((r) => r.arrayBuffer()));
import { manifold, toIndexed } from '../wasm';
import { Viewer } from '../viewer';
import { store } from '../state';
import { toBinarySTL, to3MF } from '../io/export';
import { download } from '../io/project3mf';
import type { IndexedMesh } from '../mesh/types';

const fmt = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function mountGenerator(root: HTMLElement) {
  let gen: Gen = GENS.find((g) => g.id === 'box') ?? GENS[0];
  const vals: Record<string, Record<string, number>> = {};
  const texts: Record<string, Record<string, string>> = {};
  let mesh: IndexedMesh | null = null;
  let info = '';
  let seq = 0;
  let img: ImgInput | null = null;
  let imgUrl = '';
  let descMsg: { ok: boolean; text: string } | null = null;

  root.innerHTML = `
    <div class="toolbar">
      <div class="chips" id="g-list">${GENS.map((g) => `<button class="chip" data-gen="${g.id}">${g.icon} ${g.name}</button>`).join('')}</div>
      <span class="spacer"></span>
      <button id="g-stl" class="btn" disabled>STL</button><button id="g-3mf" class="btn primary" disabled>3MF herunterladen</button>
    </div>
    <div class="toolbar"><label style="flex:1"><span style="white-space:nowrap">✍️ Beschreiben</span><input id="g-desc" class="txt" placeholder="z. B. Box 80x50x30 Wand 2 · Zahnrad Modul 1,5 mit 30 Zähnen · Schild &quot;Werkstatt&quot; 120x40 · Ausstecher 70 mm"></label><button id="g-go" class="btn">Erzeugen</button></div>
    <div class="work">
      <div id="g-viewer" class="viewer"><div id="g-busy" class="busy" hidden><div class="spinner"></div><span id="g-busy-msg">Erzeuge Modell …</span></div></div>
      <div id="g-panel" class="panel"></div>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const viewer = new Viewer(q('#g-viewer'));

  const p = () => (vals[gen.id] ??= Object.fromEntries(gen.params.map((x) => [x.key, x.def])));
  const t = () => (texts[gen.id] ??= Object.fromEntries((gen.text ?? []).map((x) => [x.key, x.def])));

  async function build() {
    const my = ++seq;
    q('#g-busy').hidden = false;
    try {
      const w = await manifold();
      if (gen.image && !img) { mesh = null; info = ''; q('#g-busy').hidden = true; panel(); return; }
      if (gen.image === 'relief' && img && !img.depth) img.depth = await depthMap(img.blob, (msg) => (q('#g-busy-msg').textContent = msg));
      if (my !== seq) return;
      q('#g-busy-msg').textContent = 'Erzeuge Modell …';
      const m = await gen.build(w, p(), t(), img ?? undefined);
      if (my !== seq) return;
      mesh = toIndexed(m);
      const bb = m.boundingBox();
      const size = [0, 1, 2].map((i) => bb.max[i] - bb.min[i]);
      info = `${fmt(size[0], 1)} × ${fmt(size[1], 1)} × ${fmt(size[2], 1)} mm · ${fmt(m.volume() / 1000, 1)} cm³ · ca. ${fmt((m.volume() / 1000) * 1.24, 0)} g PLA (Vollmaterial)`;
      viewer.show(mesh, undefined, undefined, true);
      q<HTMLButtonElement>('#g-stl').disabled = q<HTMLButtonElement>('#g-3mf').disabled = false;
    } catch (e) {
      mesh = null; const msg = (e as Error).message ?? String(e); info = `Fehler: ${/fetch|network|Failed/i.test(msg) && gen.image === 'relief' ? 'KI-Modell konnte nicht geladen werden – Internetverbindung und Zugriff auf huggingface.co prüfen.' : msg}`;
    }
    if (my === seq) { q('#g-busy').hidden = true; panel(); }
  }

  function panel() {
    root.querySelectorAll<HTMLButtonElement>('[data-gen]').forEach((b) => b.classList.toggle('on', b.dataset.gen === gen.id));
    q('#g-panel').innerHTML = `${descMsg ? `<div class="issue ${descMsg.ok ? 'ok' : 'warn'}">${esc(descMsg.text)}</div>` : ''}<h3>${gen.icon} ${gen.name}</h3><p class="muted">${gen.desc}</p>
      ${gen.image ? `<label class="btn">${img ? 'Anderes Foto' : '📷 Foto wählen'}<input type="file" id="g-img" accept="image/*" hidden></label>${imgUrl ? `<img class="thumb" src="${imgUrl}" alt="">` : ''}
        ${gen.image === 'relief' ? '<p class="muted">Beim ersten Mal lädt der Browser das KI-Modell (ca. 25–100 MB) von Hugging Face; danach liegt es im Cache. Das Foto bleibt auf deinem Rechner.</p>' : ''}` : ''}
      ${(gen.text ?? []).map((x) => `<label class="inline"><b>${x.label}</b><input class="txt" data-t="${x.key}" value="${esc(t()[x.key])}" maxlength="40"></label>`).join('')}
      ${gen.params.map((x) => `<label class="inline"><b>${x.label}</b><input type="range" data-p="${x.key}" min="${x.min}" max="${x.max}" step="${x.step}" value="${p()[x.key]}"><input type="number" data-n="${x.key}" min="${x.min}" max="${x.max}" step="${x.step}" value="${p()[x.key]}">${x.unit ? `<span class="muted">${x.unit}</span>` : ''}</label>`).join('')}
      <h4>Modell</h4><p class="${info.startsWith('Fehler') ? 'issue error' : 'muted'}">${esc(info) || '…'}</p>
      ${(() => { const n = gen.note?.(p()); return n ? `<div class="issue ${n.level}">${n.text}</div>` : ''; })()}
      <h4>Drucktipp</h4><p class="muted">${gen.tip}</p>
      <button class="btn" id="g-reset">Standardwerte</button>
      <h4>KI: Foto → 3D</h4><p class="muted">„Relief aus Foto“ nutzt Depth Anything V2 direkt im Browser. Rundum-Modelle aus Foto oder Text: siehe <a href="#ai3d">KI: Bild & Text zu 3D</a>.</p>`;
    const set = (k: string, v: number) => { p()[k] = v; const r = q<HTMLInputElement>(`[data-p="${k}"]`), n = q<HTMLInputElement>(`[data-n="${k}"]`); if (r) r.value = String(v); if (n) n.value = String(v); build(); };
    q('#g-panel').querySelectorAll<HTMLInputElement>('[data-p]').forEach((el) => (el.oninput = () => { const n = q<HTMLInputElement>(`[data-n="${el.dataset.p}"]`); n.value = el.value; }, el.onchange = () => set(el.dataset.p!, +el.value)));
    q('#g-panel').querySelectorAll<HTMLInputElement>('[data-n]').forEach((el) => (el.onchange = () => set(el.dataset.n!, Math.min(+el.max, Math.max(+el.min, +el.value)))));
    q('#g-panel').querySelectorAll<HTMLInputElement>('[data-t]').forEach((el) => (el.onchange = () => { t()[el.dataset.t!] = el.value; build(); }));
    const fi = root.querySelector<HTMLInputElement>('#g-img');
    if (fi) fi.onchange = async () => {
      const f = fi.files?.[0]; if (!f) return;
      if (imgUrl) URL.revokeObjectURL(imgUrl);
      imgUrl = URL.createObjectURL(f);
      img = { bitmap: await createImageBitmap(f), blob: f };
      build();
    };
    q('#g-reset').onclick = () => { delete vals[gen.id]; delete texts[gen.id]; panel(); build(); };
  }

  root.querySelectorAll<HTMLButtonElement>('[data-gen]').forEach((b) => (b.onclick = () => { gen = GENS.find((g) => g.id === b.dataset.gen)!; info = ''; descMsg = null; panel(); build(); }));
  const runDesc = () => {
    const r = describe(q<HTMLInputElement>('#g-desc').value);
    if ('error' in r) { descMsg = { ok: false, text: r.error }; panel(); return; }
    gen = GENS.find((g) => g.id === r.gen)!;
    const clamped = Object.fromEntries(Object.entries(r.params).filter(([k]) => gen.params.some((x) => x.key === k)).map(([k, v]) => { const x = gen.params.find((y) => y.key === k)!; return [k, Math.min(x.max, Math.max(x.min, v))]; }));
    vals[gen.id] = { ...Object.fromEntries(gen.params.map((x) => [x.key, x.def])), ...clamped };
    if (r.texts) texts[gen.id] = { ...Object.fromEntries((gen.text ?? []).map((x) => [x.key, x.def])), ...r.texts };
    descMsg = { ok: true, text: 'Erkannt: ' + r.summary + ' – Werte unten feinjustieren.' };
    info = ''; panel(); build();
  };
  q('#g-go').onclick = runDesc;
  q<HTMLInputElement>('#g-desc').onkeydown = (e) => { if (e.key === 'Enter') runDesc(); };
  const fname = () => `${gen.id}-${Object.values(p()).slice(0, 3).join('x')}`;
  q('#g-stl').onclick = () => mesh && download(toBinarySTL(mesh), fname() + '.stl', 'model/stl');
  q('#g-3mf').onclick = () => mesh && download(to3MF(mesh, gen.name), fname() + '.3mf');

  let started = false;
  return {
    refresh() {
      viewer.setPlate(store.printer.type === 'FDM' ? store.printer.volume : [256, 256, 256]);
      if (!started) { started = true; panel(); build(); } else if (mesh) viewer.show(mesh, undefined, undefined, false);
    },
  };
}
