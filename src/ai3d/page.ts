/** KI: Bild & Text zu 3D – TripoSR direkt im Browser, kostenlose Hugging-Face-Spaces mit Anleitung und Bezahl-Dienste im Überblick. */
import { mountBrowserAi } from './browser';
interface Space { name: string; what: string; by: string; license: string; url: string; input: 'Bild' | 'Text'; note?: string }
interface Paid { name: string; what: string; free: string; paid: string; license: string; url: string }

// Bewusst ohne Hunyuan3D: dessen Lizenz schließt die EU ausdrücklich aus.
const SPACES: Space[] = [
  { name: 'TRELLIS.2', by: 'Microsoft', what: 'Aktuell beste freie Qualität, Mesh mit Farben/Material.', license: 'MIT', input: 'Bild', url: 'https://huggingface.co/spaces/microsoft/TRELLIS.2', note: 'Sehr gefragt, GLB-Export klappt nicht immer – dann TRELLIS nehmen.' },
  { name: 'TRELLIS', by: 'Microsoft (Community)', what: 'Sehr gute Formen, zuverlässiger GLB-Export.', license: 'MIT', input: 'Bild', url: 'https://huggingface.co/spaces/trellis-community/TRELLIS' },
  { name: 'TripoSG', by: 'VAST', what: 'Saubere, geschlossene Geometrie – gut für den Druck.', license: 'MIT', input: 'Bild', url: 'https://huggingface.co/spaces/VAST-AI/TripoSG' },
  { name: 'Stable Fast 3D', by: 'Stability AI', what: 'Sehr schnell (Sekunden), einfache Formen.', license: 'Stability Community (frei bis 1 Mio. $ Umsatz)', input: 'Bild', url: 'https://huggingface.co/spaces/stabilityai/stable-fast-3d' },
  { name: 'InstantMesh', by: 'Tencent ARC', what: 'Erzeugt erst mehrere Ansichten, dann das Mesh.', license: 'Apache-2.0', input: 'Bild', url: 'https://huggingface.co/spaces/TencentARC/InstantMesh', note: 'Älter, läuft nicht immer.' },
  { name: 'FLUX.1 schnell', by: 'Black Forest Labs', what: 'Text → Bild. Das Bild danach in TRELLIS/TripoSG geben = Text zu 3D.', license: 'Apache-2.0', input: 'Text', url: 'https://huggingface.co/spaces/black-forest-labs/FLUX.1-schnell' },
];

// Stand der Preise: 1. November 2026 (Vergleich 3daistudio.com, Meshy-Doku) – können sich ändern.
const PAID: Paid[] = [
  { name: 'Meshy (Meshy 7 / 6)', what: 'Bild- und Text-zu-3D, Texturen, Remesh, direkter Export für den Druck.', free: '100 Credits/Monat ohne Karte (≈ 4–5 Modelle; Bild-zu-3D 20–25 Credits)', paid: 'Pro ca. 20 $/Monat, 1.000 Credits', license: 'Gratis-Modelle CC BY 4.0 (Namensnennung), bezahlt frei', url: 'https://www.meshy.ai/' },
  { name: 'Tripo', what: 'Bild-, Mehrbild- und Text-zu-3D, gute Geometrie.', free: 'Gratis-Credits, Modelle aber öffentlich und nicht kommerziell', paid: 'Pro ca. 20 $/Monat (jährlich), 3.000 Credits', license: 'kommerziell nur bezahlt', url: 'https://www.tripo3d.ai/' },
  { name: 'Rodin (Hyper3D)', what: 'Sehr detaillierte Modelle, auch aus mehreren Fotos.', free: 'nur Vorschau', paid: 'Creator ca. 30 $/Monat, 30 Credits', license: 'beim Anbieter prüfen', url: 'https://hyper3d.ai/' },
  { name: '3D AI Studio', what: 'Sammelt mehrere Modelle (u. a. TRELLIS, Rodin) unter einer Oberfläche.', free: 'Gratis-Credits jeden Monat', paid: 'Basic ca. 19 $/Monat, 1.000 Credits', license: 'beim Anbieter prüfen', url: 'https://www.3daistudio.com/' },
];

export function mountAi3d(root: HTMLElement, open?: (f: File) => void) {
  let tab: 'browser' | 'free' | 'paid' = 'browser';
  root.innerHTML = `<div class="scroll"><div class="wrap wide">
      <h2>🤖 KI: Bild & Text zu 3D</h2>
      <p class="muted">Fotos oder Beschreibungen in 3D-Modelle verwandeln. „Im Browser“ rechnet TripoSR direkt auf deinem Rechner – das Foto verlässt ihn nicht. Ergebnisse aus den Spaces (GLB) lädst du in <a href="#repair">Prüfen & Reparieren</a>.</p>
      <div class="seg tabs"><button data-tab="browser">Im Browser (TripoSR)</button><button data-tab="free">Kostenlose Spaces</button><button data-tab="paid">Bezahl-Dienste</button></div>
      <div id="ai-browser"></div><div id="ai-body"></div>
    </div></div>`;
  const body = root.querySelector('#ai-body') as HTMLElement, br = root.querySelector('#ai-browser') as HTMLElement;
  const browser = mountBrowserAi(br, open);
  const render = () => {
    root.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    br.hidden = tab !== 'browser';
    body.innerHTML = tab === 'free' ? free() : tab === 'paid' ? paid() : '';
    if (tab === 'browser') browser.refresh();
  };
  root.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab as typeof tab; render(); }));

  const free = () => `
    <div class="kgrid">
      <div>
        <h3>So nutzt du es kostenlos</h3>
        <ol class="steps-list">
          <li><b>Kostenloses Konto anlegen</b> auf <a href="https://huggingface.co/join" target="_blank" rel="noopener">huggingface.co/join</a> – E-Mail und Passwort, dann die Bestätigungs-Mail anklicken. Keine Kreditkarte nötig.</li>
          <li><b>Angemeldet bleiben.</b> Ohne Konto gibt es 2 Minuten Grafikkarten-Zeit pro Tag, mit kostenlosem Konto 5 Minuten. Ein Modell braucht meist 20–60 Sekunden – also einige Versuche täglich. Das Kontingent füllt sich 24 Stunden nach der ersten Nutzung wieder auf.</li>
          <li><b>Space öffnen</b> (Liste rechts). Oben rechts muss dein Name stehen, sonst „Sign in“ klicken.</li>
          <li><b>Bild hochladen</b> und „Generate“ klicken. Bei Wartezeit steht man in einer Warteschlange – einfach offen lassen.</li>
          <li><b>GLB herunterladen</b> („Extract GLB“ / „Download“).</li>
          <li><b>In KoschiPrint laden:</b> <a href="#repair">Prüfen & Reparieren</a> → „Modell laden“ → GLB wählen → „Automatisch reparieren“ → 3MF speichern. KoschiPrint stellt das Modell aufrecht und skaliert es auf 100 mm – die echte Größe im Slicer einstellen.</li>
        </ol>
        <h3>Text zu 3D</h3>
        <p>Erst mit <b>FLUX.1 schnell</b> ein Bild erzeugen, dann dieses Bild in TRELLIS oder TripoSG geben. Gute Beschreibung: <i>„a single [Objekt], full body, side view, plain white background, studio lighting, no shadow“</i>.</p>
        <h3>Tipps für gute Ergebnisse</h3>
        <ul class="why">
          <li>✓ Ein einzelnes Objekt, ruhiger heller Hintergrund, ganze Form sichtbar.</li>
          <li>✓ Zeichnungen und Studiofotos klappen besser als Handyfotos mit Umgebung.</li>
          <li>✓ Die Rückseite wird geraten – flache Deko (Relief, Lithophane) geht zuverlässiger mit den <a href="#generator">Generatoren</a>, die laufen direkt im Browser.</li>
          <li>✓ Danach immer reparieren lassen: KI-Modelle haben oft Löcher oder lose Teile.</li>
        </ul>
        <div class="issue warn">Datenschutz: Deine Bilder werden an Hugging Face (USA) übertragen. Keine Fotos von Personen oder Privatem hochladen.</div>
        <p class="muted">Hunyuan3D fehlt hier mit Absicht: Seine Lizenz schließt die EU aus.</p>
      </div>
      <div>
        <h3>Kostenlose Spaces</h3>
        <div class="recs">${SPACES.map((s) => `
          <div class="rec"><div class="rec-head"><h3>${s.input === 'Text' ? '✍️' : '🖼️'} ${s.name}</h3><span class="badge">${s.input} → ${s.input === 'Text' ? 'Bild' : '3D'}</span><span class="badge">${s.license}</span></div>
            <p>${s.what} <span class="muted">(${s.by})</span></p>
            ${s.note ? `<p class="muted">${s.note}</p>` : ''}
            <a class="btn primary" href="${s.url}" target="_blank" rel="noopener">Space öffnen ↗</a></div>`).join('')}
        </div>
        <p class="muted">Spaces sind Demos der Entwickler: Sie können ausgelastet, pausiert oder zeitweise kaputt sein. Dann einfach einen anderen nehmen.</p>
      </div>
    </div>`;

  const paid = () => `
    <p class="muted" style="margin-top:14px">Wenn die kostenlosen Spaces nicht reichen: Diese Dienste liefern meist schneller und mit Texturen. Preise Stand November 2026, bitte beim Anbieter prüfen.</p>
    <div class="tools">${PAID.map((p) => `
      <div class="rec tool"><div class="rec-head"><h3>${p.name}</h3></div>
        <p>${p.what}</p>
        <table class="stats"><tr><td>Gratis</td><td>${p.free}</td></tr><tr><td>Bezahlt ab</td><td>${p.paid}</td></tr><tr><td>Nutzungsrechte</td><td>${p.license}</td></tr></table>
        <a class="btn primary" href="${p.url}" target="_blank" rel="noopener">Zur Website ↗</a></div>`).join('')}
    </div>
    <div class="issue warn" style="margin-top:14px">Bei Gratis-Plänen gehören die Modelle oft nicht dir allein (öffentlich, nur nicht-kommerziell oder mit Namensnennung). Für Verkauf oder MakerWorld-Uploads die Lizenz prüfen.</div>`;

  render();
  return { refresh: () => { if (tab === 'browser') browser.refresh(); } };
}
