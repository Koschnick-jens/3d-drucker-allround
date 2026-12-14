import { store, printerOptions } from '../state';
import { PURPOSES, recommend, type Needs } from './advisor';
import { nozzleAdvice, NOZZLE_RULES } from './data';
import { productsFor, brandCount, densityFor, SPOOLMAN_SOURCE } from './spoolman';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const range = (r?: number[]) => (!r ? '–' : r.length > 1 ? `${r[0]}–${r[1]}` : `${r[0]}`);

const needs: Needs = { purpose: 'deko', maxTemp: 35, load: 0, impact: 0, outdoor: false, flexible: false, looks: 3, chemicals: false, budget: 40, hasHardenedNozzle: false };
const LV = ['keine', 'gering', 'mittel', 'hoch'];

export function mountFilament(root: HTMLElement, goPurpose: () => void) {
  needs.hasHardenedNozzle = !!store.printer.hardenedNozzleStock;
  const render = () => {
    const pr = store.printer;
    const recs = recommend(needs, pr);
    root.innerHTML = `
    <div class="scroll"><div class="wrap">
      <h2>🧵 Filament-Berater</h2>
      <p class="muted">Wähle, wofür das Teil gedacht ist. Ich bewerte jedes Material und erkläre, warum es passt oder nicht.</p>
      <div class="form">
        <label>Drucker<select id="f-printer">${printerOptions(pr.id)}</select></label>
        <div class="chips">${PURPOSES.map((p) => `<button class="chip ${p.id === needs.purpose ? 'on' : ''}" data-p="${p.id}">${p.label}</button>`).join('')}</div>
        <div class="grid2">
          <label>Temperatur im Einsatz: <b>${needs.maxTemp} °C</b><input id="f-temp" type="range" min="20" max="140" step="5" value="${needs.maxTemp}"></label>
          <label>Budget bis: <b>${needs.budget} €/kg</b><input id="f-budget" type="range" min="15" max="90" step="5" value="${needs.budget}"></label>
          <label>Dauerlast: <b>${LV[needs.load]}</b><input id="f-load" type="range" min="0" max="3" value="${needs.load}"></label>
          <label>Schlag / Sturz: <b>${LV[needs.impact]}</b><input id="f-impact" type="range" min="0" max="3" value="${needs.impact}"></label>
          <label>Wichtigkeit Optik: <b>${LV[needs.looks]}</b><input id="f-looks" type="range" min="0" max="3" value="${needs.looks}"></label>
        </div>
        <div class="checks">
          <label><input type="checkbox" id="f-out" ${needs.outdoor ? 'checked' : ''}> Draußen / UV</label>
          <label><input type="checkbox" id="f-flex" ${needs.flexible ? 'checked' : ''}> Muss flexibel sein</label>
          <label><input type="checkbox" id="f-chem" ${needs.chemicals ? 'checked' : ''}> Kontakt mit Öl/Fett/Reiniger</label>
          ${pr.type === 'FDM' ? `<label><input type="checkbox" id="f-hard" ${needs.hasHardenedNozzle ? 'checked' : ''}> Gehärtete Düse vorhanden${pr.hardenedNozzleStock ? ' (ab Werk)' : ''}</label>` : ''}
        </div>
      </div>
      <div class="recs">${recs.map((r, i) => `
        <div class="rec ${r.fit}">
          <div class="rec-head"><span class="rank">${r.fit === 'no' ? '✕' : i + 1}</span><h3>${r.mat.name}</h3>
            <span class="badge ${r.fit}">${r.fit === 'top' ? 'Empfehlung' : r.fit === 'ok' ? 'geeignet' : 'ungeeignet'}</span>
            <span class="price">ca. ${r.mat.pricePerKg[0]}–${r.mat.pricePerKg[1]} €/kg</span></div>
          ${r.reasons.length ? `<ul class="why">${r.reasons.map((x) => `<li>✓ ${x}</li>`).join('')}</ul>` : ''}
          ${r.warnings.length ? `<ul class="warn">${r.warnings.map((x) => `<li>⚠ ${x}</li>`).join('')}</ul>` : ''}
          ${r.fit !== 'no' && i < 4 ? `<details ${r.fit === 'top' ? 'open' : ''}><summary>Details und Druckwerte</summary>
            <div class="det">
              ${r.mat.nozzle ? `<div><b>Düse</b> ${r.mat.nozzle[0]}–${r.mat.nozzle[1]} °C · <b>Bett</b> ${r.mat.bed![0]}–${r.mat.bed![1]} °C · <b>Gehäuse</b> ${r.mat.needsEnclosure ? 'nötig' : 'nicht nötig'}${r.mat.dryHours ? ` · <b>Trocknen</b> ${r.mat.dryHours}` : ''}</div>` : ''}
              ${(() => { const n = nozzleAdvice(r.mat, pr); return n ? `<div class="nozzle"><b>🔩 Düse</b> ${n.sizes} · am besten <b>${n.best}</b> · ${n.material}<div class="muted">${n.why}</div></div>` : ''; })()}
              ${(() => { const ps = productsFor(r.mat.id, pr.id === 'p1s' ? ['bambu'] : pr.id === 'k1max' ? ['creality', 'hyper'] : []); if (!ps.length) return ''; const maxN = pr.maxNozzle ?? 999;
                return `<div><b>🧾 Erhältlich (${brandCount(r.mat.id)} Marken, ${ps.length} Produkte)</b> <span class="muted">· Dichte ca. ${densityFor(r.mat.id).toLocaleString('de-DE')} g/cm³</span>
                <table class="stats prods">${ps.slice(0, 8).map((p) => `<tr><td>${esc(p.b)}</td><td>${esc(p.n)}</td><td>${range(p.t)} °C${p.t && p.t[0] > maxN ? ' ⚠' : ''}</td><td>Bett ${range(p.bed)} °C</td><td class="sw">${p.c.slice(0, 10).map((c) => `<i style="background:#${/^[0-9a-f]{6}$/i.test(c) ? c : '888'}"></i>`).join('')}${p.cn > 10 ? ` +${p.cn - 10}` : ''}</td></tr>`).join('')}</table>
                <details><summary>Alle ${ps.length} anzeigen</summary><table class="stats prods">${ps.slice(8).map((p) => `<tr><td>${esc(p.b)}</td><td>${esc(p.n)}</td><td>${range(p.t)} °C</td><td>Bett ${range(p.bed)} °C</td><td>${p.cn} Farben</td></tr>`).join('')}</table></details></div>`; })()}
              <div class="cols"><div><b>Vorteile</b><ul>${r.mat.pros.map((x) => `<li>${x}</li>`).join('')}</ul></div>
              <div><b>Nachteile</b><ul>${r.mat.cons.map((x) => `<li>${x}</li>`).join('')}</ul></div>
              <div><b>Tipps für deinen ${pr.name}</b><ul>${r.mat.tips.map((x) => `<li>${x}</li>`).join('')}</ul></div></div>
              <button class="btn primary" data-use="${r.mat.id}">Mit diesem Material optimieren →</button>
            </div></details>` : ''}
        </div>`).join('')}</div>
      ${pr.type === 'FDM' ? `<details class="rec"><summary><b>🔩 Düsen-Ratgeber: welche Größe, welches Material?</b></summary>
        <table class="stats"><tr><th>Düse</th><th>Schichthöhe</th><th>Wofür</th><th>Hinweis</th></tr>${NOZZLE_RULES.map((n) => `<tr><td>${n.d}</td><td>${n.layer}</td><td>${n.use}</td><td class="muted">${n.note}</td></tr>`).join('')}</table>
        <ul class="why"><li>✓ Faustregel: Schichthöhe höchstens ¾ der Düse, Linienbreite 100–120 % der Düse.</li>
        <li>✓ CF-, GF-, Glow-in-the-dark- und Metall-gefüllte Filamente sind abrasiv: gehärtete Düse ab 0,6 mm (0,6–1,0 mm). 0,4 mm verstopft durch Fasern und Pigmente auch gehärtet leicht und wird nicht empfohlen.</li>
        <li>✓ Gehärtete Düsen leiten Wärme schlechter – Temperatur 5–10 °C höher einstellen und Max. Volumenfluss leicht senken.</li>
        <li>✓ Nach dem Düsenwechsel im Slicer die passende Düse wählen und Flussdynamik/Pressure Advance neu kalibrieren.</li></ul></details>` : ''}
      <p class="muted">Produktliste aus ${SPOOLMAN_SOURCE}. Werte sind typische Herstellerangaben und schwanken je nach Marke. Preise sind Richtwerte.</p>
    </div></div>`;
    const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
    q<HTMLSelectElement>('#f-printer').onchange = (e) => { store.setPrinter((e.target as HTMLSelectElement).value); needs.hasHardenedNozzle = !!store.printer.hardenedNozzleStock; render(); };
    root.querySelectorAll<HTMLButtonElement>('.chip').forEach((b) => (b.onclick = () => { const p = PURPOSES.find((x) => x.id === b.dataset.p)!; Object.assign(needs, p.defaults, { purpose: p.id }); render(); }));
    const slide = (id: string, key: keyof Needs) => (q<HTMLInputElement>(id).onchange = (e) => { (needs as unknown as Record<string, number>)[key] = +(e.target as HTMLInputElement).value; render(); });
    slide('#f-temp', 'maxTemp'); slide('#f-budget', 'budget'); slide('#f-load', 'load'); slide('#f-impact', 'impact'); slide('#f-looks', 'looks');
    const check = (id: string, key: keyof Needs) => { const el = q<HTMLInputElement>(id); if (el) el.onchange = () => { (needs as unknown as Record<string, boolean>)[key] = el.checked; render(); }; };
    check('#f-out', 'outdoor'); check('#f-flex', 'flexible'); check('#f-chem', 'chemicals'); check('#f-hard', 'hasHardenedNozzle');
    root.querySelectorAll<HTMLButtonElement>('[data-use]').forEach((b) => (b.onclick = () => { store.setMaterial(b.dataset.use!); goPurpose(); }));
  };
  render();
  return { refresh: render };
}
