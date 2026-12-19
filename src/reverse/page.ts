import { store } from '../state';
import { Viewer } from '../viewer';
import { download } from '../io/project3mf';
import { segment, holeHint, dirName, type Prim, type Segmentation, type Kind } from './fit';

const fmt = (n: number, d = 1) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Ab dieser Dreieckszahl rechnet die Erkennung erst auf Knopfdruck */
const AUTO_MAX = 400_000;
/** STEP mit mehr Flächen wird sehr groß und für CAD-Programme zäh */
const STEP_WARN = 60_000;

const COL: Record<Kind | 'hole', [number, number, number]> = {
  plane: [0.62, 0.68, 0.78], cylinder: [0.3, 0.75, 0.45], hole: [0.95, 0.55, 0.15], cone: [0.62, 0.4, 0.85], sphere: [0.25, 0.75, 0.85], free: [0.85, 0.66, 0.25],
};
const colorOf = (p: Prim) => (p.kind === 'cylinder' && p.hole ? COL.hole : COL[p.kind]);

function title(p: Prim) {
  const d = (p.radius ?? 0) * 2;
  switch (p.kind) {
    case 'plane': return `Ebene ${dirName(p.normal!)}`;
    case 'cylinder': return p.hole ? `Bohrung Ø ${fmt(d, 2)} mm` : `${(p.arc ?? 360) < 330 ? 'Rundung' : 'Zylinder'} Ø ${fmt(d, 2)} mm`;
    case 'cone': return `${p.hole ? 'Senkung' : 'Kegel'} ${fmt((p.angle ?? 0) * 2, 0)}° · Ø ${fmt(Math.min(p.radius!, p.radius2!) * 2, 2)}–${fmt(Math.max(p.radius!, p.radius2!) * 2, 2)} mm`;
    case 'sphere': return `${p.hole ? 'Kugelpfanne' : 'Kugel'} Ø ${fmt(d, 2)} mm`;
    default: return 'Freiform';
  }
}
function details(p: Prim) {
  const c = p.center ? `Mitte ${p.center.map((x) => fmt(x, 2)).join(' / ')}` : '';
  switch (p.kind) {
    case 'plane': return `${fmt(p.area, 0)} mm² · ${c}`;
    case 'cylinder': {
      const hint = p.hole ? holeHint((p.radius ?? 0) * 2) : '';
      const arc = (p.arc ?? 360) < 330 ? ` · Bogen ${p.arc}°` : '';
      return `Länge ${fmt(p.length ?? 0, 2)} mm · Achse ${dirName(p.axis!, true)}${arc} · ${c}${hint ? ` · <b>${esc(hint)}</b>` : ''}`;
    }
    case 'cone': return `Höhe ${fmt(p.length ?? 0, 2)} mm · Achse ${dirName(p.axis!, true)} · ${c}`;
    case 'sphere': return `${c}`;
    default: return `${fmt(p.area, 0)} mm², keine Grundform (organisch oder zu grob aufgelöst)`;
  }
}

/** Modul „Reverse Engineering“: Netz → Grundformen mit Maßen, STEP-Export. */
export function mountReverse(root: HTMLElement) {
  let seg: Segmentation | null = null;
  let edgeDeg = 30;
  let selected = -1;
  let lastModel: unknown = null;
  let msg = '', msgLevel: 'ok' | 'warn' | 'error' = 'ok';
  let filter: 'all' | Kind = 'all';

  root.innerHTML = `
    <div class="toolbar">
      <label>Kantenwinkel <select id="r-deg"><option value="20">20°</option><option value="30" selected>30°</option><option value="45">45°</option></select></label>
      <button id="r-run" class="btn">Erkennen</button>
      <span class="spacer"></span>
      <button id="r-md" class="btn" disabled>Maßblatt (.md)</button>
      <button id="r-step" class="btn primary" disabled>STEP herunterladen</button>
    </div>
    <div class="work">
      <div id="r-viewer" class="viewer"><div id="r-empty" class="drop">Noch kein Modell geladen.<br><small><a href="#repair">Unter „Prüfen &amp; Reparieren“ ein Bauteil laden</a></small></div>
        <div class="legend"><i style="background:rgb(158,173,199)"></i> Ebene &nbsp; <i style="background:rgb(77,191,115)"></i> Zylinder &nbsp; <i style="background:rgb(242,140,38)"></i> Bohrung &nbsp; <i style="background:rgb(158,102,217)"></i> Kegel &nbsp; <i style="background:rgb(64,191,217)"></i> Kugel &nbsp; <i style="background:rgb(217,168,64)"></i> Freiform</div></div>
      <div id="r-panel" class="panel"></div>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const viewer = new Viewer(q('#r-viewer'));
  const panel = q('#r-panel');

  const paint = () => {
    if (!seg) return;
    const s = seg;
    viewer.paintBy((t) => {
      const p = s.prims[s.triPrim[t]];
      if (!p) return null;
      const c = colorOf(p);
      if (selected >= 0 && p.id !== selected) return [c[0] * 0.45 + 0.3, c[1] * 0.45 + 0.3, c[2] * 0.45 + 0.3];
      if (p.id === selected) return [Math.min(1, c[0] * 1.2), Math.min(1, c[1] * 1.2), Math.min(1, c[2] * 1.2)];
      // Ebenen leicht unterschiedlich tönen, damit Nachbarflächen unterscheidbar sind
      const v = p.kind === 'plane' || p.kind === 'free' ? ((p.id * 37) % 7) * 0.025 - 0.07 : 0;
      return [c[0] + v, c[1] + v, c[2] + v];
    });
  };

  function run() {
    const m = store.model;
    if (!m) return;
    msg = 'Erkenne Grundformen …'; msgLevel = 'ok';
    draw();
    setTimeout(() => {
      try {
        const t0 = performance.now();
        seg = segment(m.mesh, { edgeDeg });
        selected = -1;
        msg = `Fertig in ${fmt((performance.now() - t0) / 1000, 1)} s.`;
      } catch (e) { seg = null; msg = `Erkennung fehlgeschlagen: ${esc(String((e as Error)?.message ?? e))}`; msgLevel = 'error'; }
      paint();
      draw();
    }, 30);
  }

  function counts(s: Segmentation) {
    const c = { plane: 0, cylinder: 0, hole: 0, cone: 0, sphere: 0, free: 0 };
    for (const p of s.prims) { if (p.kind === 'cylinder' && p.hole) c.hole++; else c[p.kind]++; }
    return c;
  }

  function draw() {
    const m = store.model;
    q('#r-empty').hidden = !!m;
    (q('#r-step') as HTMLButtonElement).disabled = !m;
    (q('#r-md') as HTMLButtonElement).disabled = !seg;
    (q('#r-run') as HTMLButtonElement).disabled = !m;
    if (!m) { panel.innerHTML = `<h3>Reverse Engineering</h3><p class="muted">Erkennt in einem STL/3MF die Grundformen: Ebenen, Bohrungen, Zylinder, Kegel/Senkungen und Kugeln – mit Maßen. Dazu ein STEP-Export für CAD-Programme (Fusion, FreeCAD, Onshape).</p>`; return; }
    const r = m.report;
    const warn = !r.watertight && !m.repaired ? `<div class="issue warn">Das Modell ist nicht wasserdicht. Für den STEP-Export bitte zuerst unter <a href="#repair">Prüfen &amp; Reparieren</a> reparieren.</div>` : '';
    let body = '';
    if (!seg) {
      body = r.triangles > AUTO_MAX
        ? `<p>Das Modell hat ${r.triangles.toLocaleString('de-DE')} Dreiecke. Die Erkennung kann einige Sekunden dauern – „Erkennen“ startet sie.</p>`
        : '<p class="muted">Noch nicht erkannt.</p>';
    } else {
      const c = counts(seg);
      const chips: [typeof filter, string, number][] = [['all', 'Alle', seg.prims.length], ['plane', 'Ebenen', c.plane], ['cylinder', 'Zylinder & Bohrungen', c.cylinder + c.hole], ['cone', 'Kegel', c.cone], ['sphere', 'Kugeln', c.sphere], ['free', 'Freiform', c.free]];
      const list = seg.prims.filter((p) => filter === 'all' || p.kind === filter)
        .sort((a, b) => (a.kind === 'free' ? 1 : 0) - (b.kind === 'free' ? 1 : 0) || rank(a) - rank(b) || b.area - a.area)
        .slice(0, 150);
      body = `
        <div class="kv"><span>Erkannt</span><b>${fmt(seg.coverage * 100, 0)} % der Oberfläche</b></div>
        <div class="kv"><span>Grundformen</span><b>${c.plane} Ebenen · ${c.hole} Bohrungen · ${c.cylinder} Zylinder/Rundungen · ${c.cone} Kegel · ${c.sphere} Kugeln</b></div>
        ${c.free ? `<div class="kv"><span>Freiform</span><b>${c.free} Bereiche</b></div>` : ''}
        <p class="muted small">Toleranz ${fmt(seg.tol, 3)} mm. Klick auf eine Fläche im Bild oder in der Liste zeigt sie an.</p>
        <div class="seg" id="r-filter">${chips.map(([k, t, n]) => `<button data-f="${k}" class="${filter === k ? 'active' : ''}" ${n ? '' : 'disabled'}>${t} (${n})</button>`).join('')}</div>
        <ul class="r-list">${list.map((p) => {
          const col = colorOf(p).map((x) => Math.round(x * 255)).join(',');
          return `<li data-p="${p.id}" class="${p.id === selected ? 'active' : ''}"><i style="background:rgb(${col})"></i><div><b>${title(p)}</b><br><small>${details(p)}</small></div></li>`;
        }).join('')}</ul>
        ${seg.prims.length > list.length ? `<p class="muted small">… und ${seg.prims.length - list.length} weitere.</p>` : ''}`;
    }
    panel.innerHTML = `
      <h3>Reverse Engineering</h3>
      <p class="muted small">${esc(m.name)} · ${r.triangles.toLocaleString('de-DE')} Dreiecke</p>
      ${warn}
      ${msg ? `<div class="issue ${msgLevel}">${msg}</div>` : ''}
      ${body}
      <h4>STEP-Export</h4>
      <p class="small">Ebene Flächen werden exakt als Ebenen mit geraden Kanten geschrieben – so lassen sie sich in Fusion, FreeCAD oder Onshape direkt verschieben, bemaßen und weiterkonstruieren. Rundungen (Bohrungen, Zylinder, Freiformen) bleiben facettiert. Die erkannten Maße oben helfen, sie im CAD sauber neu zu zeichnen (z. B. Bohrung löschen und mit dem Bohrungswerkzeug neu setzen).</p>
      ${r.triangles > STEP_WARN * 2 ? `<div class="issue warn">Viele Dreiecke: Die STEP-Datei wird groß und das CAD-Programm langsam. Für organische Modelle (Figuren) ist STEP kaum sinnvoll – dafür besser STL/3MF verwenden.</div>` : ''}`;
    panel.querySelectorAll<HTMLButtonElement>('#r-filter button').forEach((b) => (b.onclick = () => { filter = b.dataset.f as typeof filter; draw(); }));
    panel.querySelectorAll<HTMLElement>('.r-list li').forEach((li) => (li.onclick = () => select(+li.dataset.p!)));
  }
  const rank = (p: Prim) => ({ cylinder: p.hole ? 0 : 1, cone: 2, sphere: 3, plane: 4, free: 5 }[p.kind]);

  function select(id: number) {
    selected = selected === id ? -1 : id;
    paint();
    draw();
    panel.querySelector('.r-list li.active')?.scrollIntoView({ block: 'nearest' });
  }

  viewer.onPickTri((t) => { if (seg && seg.triPrim[t] >= 0) { filter = 'all'; select(seg.triPrim[t]); } });

  q<HTMLSelectElement>('#r-deg').onchange = (e) => { edgeDeg = +(e.target as HTMLSelectElement).value; if (store.model) run(); };
  q('#r-run').onclick = run;
  q('#r-md').onclick = () => {
    const m = store.model;
    if (!m || !seg) return;
    const lines = [`# Maßblatt: ${m.name}`, '', `Erkannt: ${fmt(seg.coverage * 100, 0)} % der Oberfläche (Toleranz ${fmt(seg.tol, 3)} mm). Koordinaten in mm wie im Modell.`, ''];
    const groups: [string, (p: Prim) => boolean][] = [['Bohrungen', (p) => p.kind === 'cylinder' && !!p.hole], ['Zylinder und Rundungen', (p) => p.kind === 'cylinder' && !p.hole], ['Kegel und Senkungen', (p) => p.kind === 'cone'], ['Kugeln', (p) => p.kind === 'sphere'], ['Ebenen', (p) => p.kind === 'plane']];
    const strip = (s: string) => s.replace(/<[^>]+>/g, '');
    for (const [h, f] of groups) {
      const ps = seg.prims.filter(f).sort((a, b) => b.area - a.area);
      if (!ps.length) continue;
      lines.push(`## ${h} (${ps.length})`, '');
      for (const p of ps.slice(0, 300)) lines.push(`- ${title(p)} – ${strip(details(p))}`);
      lines.push('');
    }
    download(new TextEncoder().encode(lines.join('\n')), `${m.name.replace(/\.[^.]+$/, '')}-massblatt.md`, 'text/markdown');
  };
  q('#r-step').onclick = async () => {
    const m = store.model;
    if (!m) return;
    msg = 'STEP wird geschrieben …'; msgLevel = 'ok'; draw();
    await new Promise((r) => setTimeout(r, 30));
    try {
      const { toSTEP } = await import('./step');
      const base = m.name.replace(/\.[^.]+$/, '');
      const res = toSTEP(m.mesh, base);
      download(new TextEncoder().encode(res.text), `${base}.step`, 'application/step');
      msg = `STEP gespeichert: ${res.faces.toLocaleString('de-DE')} Flächen, ${res.solids} Körper${res.voids ? `, ${res.voids} innere Hohlräume` : ''}, ${fmt(res.text.length / 1048576, 1)} MB.`
        + (res.faces > STEP_WARN ? ' Viele Flächen – das CAD-Programm braucht beim Öffnen etwas Zeit.' : '');
      msgLevel = res.faces > STEP_WARN ? 'warn' : 'ok';
    } catch (e) { msg = esc(String((e as Error)?.message ?? e)); msgLevel = 'error'; }
    draw();
  };

  return {
    refresh() {
      const m = store.model;
      if (m !== lastModel) {
        lastModel = m;
        seg = null; selected = -1; msg = ''; filter = 'all';
        if (m) {
          viewer.setPlate(store.printer.volume);
          viewer.show(m.mesh);
          if (m.report.triangles <= AUTO_MAX) run();
        }
      }
      draw();
    },
  };
}
