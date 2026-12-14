/** Werkzeuge zum Download – nur Links auf die offiziellen Seiten, nichts wird hier gehostet. */
interface Tool { name: string; icon: string; what: string; license: string; mac: boolean; win: boolean; linux: boolean; url: string; note?: string }
interface Group { title: string; tools: Tool[] }

const GROUPS: Group[] = [
  { title: 'Slicer', tools: [
    { name: 'Bambu Studio', icon: '🟢', what: 'Slicer für den P1S, Projekt-3MFs aus KoschiPrint öffnen.', license: 'AGPL-3.0', mac: true, win: true, linux: true, url: 'https://github.com/bambulab/BambuStudio/releases' },
    { name: 'OrcaSlicer', icon: '🐋', what: 'Slicer für P1S, K1 Max und Klipper-Drucker, viele Kalibrier-Tests.', license: 'AGPL-3.0', mac: true, win: true, linux: true, url: 'https://github.com/OrcaSlicer/OrcaSlicer/releases' },
  ] },
  { title: 'Dateien sortieren und Vorschaubilder', tools: [
    { name: 'STLVault', icon: '🗂️', what: 'Modellsammlung durchsuchen und taggen („Lightroom für STL“). Noch Vorabversion.', license: 'MIT', mac: true, win: true, linux: true, url: 'https://github.com/rubenwe/StlVault/releases' },
    { name: 'stl-thumb', icon: '🖼️', what: 'Vorschaubilder für STL/OBJ/3MF im Datei-Explorer bzw. per Kommandozeile (z. B. auf dem Server).', license: 'MIT', mac: false, win: true, linux: true, url: 'https://github.com/unlimitedbacon/stl-thumb/releases/latest', note: 'Keine Mac-Version.' },
  ] },
  { title: 'Reparieren, Scans und Meshes', tools: [
    { name: 'MeshLab', icon: '🔺', what: 'Meshes und Scans reparieren, glätten, vereinfachen, Poisson-Rekonstruktion.', license: 'GPL-3.0', mac: true, win: true, linux: true, url: 'https://github.com/cnr-isti-vclab/meshlab/releases' },
    { name: 'CloudCompare', icon: '☁️', what: 'Punktwolken und 3D-Scans bereinigen, ausrichten, vergleichen.', license: 'GPL-2.0', mac: true, win: true, linux: true, url: 'https://www.cloudcompare.org/release/' },
    { name: 'Instant Meshes', icon: '🕸️', what: 'Gleichmäßiges Remeshing für Scans und KI-Modelle.', license: 'BSD-3', mac: true, win: true, linux: true, url: 'https://github.com/wjakob/instant-meshes' },
    { name: 'Meshroom', icon: '📷', what: 'Fotogrammetrie: viele Fotos → 3D-Modell. Braucht eine NVIDIA-Grafikkarte.', license: 'MPL-2.0', mac: false, win: true, linux: true, url: 'https://github.com/alicevision/Meshroom/releases' },
  ] },
  { title: 'Konstruieren', tools: [
    { name: 'FreeCAD', icon: '📐', what: 'Parametrisches CAD für technische Teile.', license: 'LGPL-2.1', mac: true, win: true, linux: true, url: 'https://www.freecad.org/downloads.php' },
    { name: 'OpenSCAD', icon: '🧮', what: 'CAD per Code – ideal für parametrische Generatoren.', license: 'GPL-2.0', mac: true, win: true, linux: true, url: 'https://openscad.org/downloads.html' },
    { name: 'Blender', icon: '🟠', what: 'Modellieren, Sculpting, 3D-Print-Toolbox zum Prüfen.', license: 'GPL', mac: true, win: true, linux: true, url: 'https://www.blender.org/download/' },
  ] },
];

export function mountTools(root: HTMLElement) {
  const os = (ok: boolean) => (ok ? '✓' : '–');
  root.innerHTML = `<div class="scroll"><div class="wrap wide">
    <h2>🧰 Werkzeuge zum Download</h2>
    <p class="muted">Kostenlose Open-Source-Programme, die gut zu KoschiPrint passen. Die Links führen immer auf die offizielle Download- oder Release-Seite, damit du die aktuelle Version bekommst.</p>
    ${GROUPS.map((g) => `<h4 class="tgroup">${g.title}</h4><div class="tools">${g.tools.map((t) => `
      <div class="rec tool"><div class="rec-head"><h3>${t.icon} ${t.name}</h3><span class="badge">${t.license}</span></div>
        <p>${t.what}</p>
        <p class="muted">Mac ${os(t.mac)} · Windows ${os(t.win)} · Linux ${os(t.linux)}${t.note ? ' · ' + t.note : ''}</p>
        <a class="btn primary" href="${t.url}" target="_blank" rel="noopener">Zum Download ↗</a></div>`).join('')}</div>`).join('')}
    <p class="muted" style="margin-top:18px">Tipp: Deine heruntergeladenen Modelle kannst du in der <a href="#library">Modell-Bibliothek</a> sortieren lassen.</p>
  </div></div>`;
  return { refresh: () => {} };
}
