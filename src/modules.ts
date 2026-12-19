export interface AppModule { id: string; title: string; icon: string; ready: boolean; desc: string; plan: string[] }

export const MODULES: AppModule[] = [
  { id: 'repair', title: 'Prüfen & Reparieren', icon: '🩺', ready: true, desc: 'Modell laden, Fehler finden und automatisch reparieren.', plan: [] },
  { id: 'edit', title: 'Bearbeiten (Editor)', icon: '✏️', ready: true, desc: 'Flächen per Klick auswählen, löschen, Löcher schließen, Modell an beliebiger Ebene teilen.', plan: [] },
  { id: 'purpose', title: 'Einsatzzweck optimieren', icon: '🎯', ready: true, desc: 'Deko oder mechanisches Bauteil – Ausrichtung, Wände, Naht und Verstärkungen passend zum Zweck.', plan: ['Ausrichtung nach Oberfläche (Deko) oder Lastrichtung (Mechanik)', 'Wandanzahl, Top/Bottom und Naht-Position', 'Verstärkungszonen an Bohrungen und dünnen Stellen als Modifier'] },
  { id: 'topo', title: 'Topologie-Optimierung', icon: '🦴', ready: true, desc: 'Funktionsteil leichter machen: Lager, Kräfte und Bereiche markieren, die bleiben müssen. Der Server rechnet mit CalculiX und beso und liefert eine glatte STL.', plan: [] },
  { id: 'support', title: 'Stützen optimieren', icon: '🌲', ready: true, desc: 'Überhang-Analyse und leicht lösbare Stützen.', plan: ['Baum- vs. Normalstützen je Geometrie', 'Z-Abstand und Interface je Filament', 'Support-Blocker/-Enforcer in die 3MF schreiben'] },
  { id: 'infill', title: 'Infill je Bereich', icon: '🧱', ready: true, desc: 'Bereiche markieren und Infill-Muster und Dichte je Bereich festlegen.', plan: ['Automatische Erkennung von Schraubenlöchern und Lastpfaden', 'Modifier-Volumen mit eigenem Infill', 'Export für Bambu Studio und OrcaSlicer'] },
  { id: 'connect', title: 'Verbindungen einsetzen', icon: '🔗', ready: true, desc: 'Magnet-Taschen, Gewindeeinsätze, Passstifte, Schwalbenschwanz, Schnapphaken und Bajonett ins eigene Modell setzen oder Modell mit Passstiften teilen.', plan: [] },
  { id: 'reverse', title: 'Reverse Engineering', icon: '📐', ready: true, desc: 'Grundformen im Netz erkennen (Ebenen, Bohrungen, Zylinder, Kegel, Kugeln) mit Maßen und als STEP für CAD-Programme exportieren.', plan: [] },
  { id: 'lamp', title: 'Lampenbau', icon: '💡', ready: true, desc: 'Aus einer Figur eine Lampe machen: Fassung oder LEDs setzen, Platz und Wärme prüfen, Schalter, ESP32-Steuerung und Bodenplatte.', plan: [] },
  { id: 'lampgen', title: 'Lampen-Designer', icon: '🏮', ready: true, desc: 'Lampen per Text oder Regler erzeugen: Spirale, Wellen, Faltpapier, Low-Poly, Waben, Voronoi, Mond, Pilz – mit Fassungshalter, Sockel, Bodenplatte und Bauhilfe.', plan: [] },
  { id: 'litho', title: 'Lithophane-Maker', icon: '🖼️', ready: true, desc: 'Fotos als Lichtbilder: Platte, Herz, Leuchtrahmen, Zylinder/Prisma, Würfel aus 4 Platten, Kugel/Mond – mit Lichtsockel (Bambu Kit 001, E14, Teelicht, LED-Streifen).', plan: [] },
  { id: 'shadow', title: 'Schattenlampen-Designer', icon: '🕯️', ready: true, desc: 'Silhouette → Schablone, die mit einer Punkt-LED ein Schattenbild an die Wand wirft: Zylinder (rundum oder entzerrt auf eine Wand) oder Schatten-Box.', plan: [] },
  { id: 'relief', title: 'Relief-Maker', icon: '🗿', ready: true, desc: 'Reliefs aus Fotos: mit KI-Tiefe, aus der Helligkeit oder als rundes Medaillon mit Öse.', plan: [] },
  { id: 'slice', title: 'Slicen & G-Code', icon: '✂️', ready: true, desc: 'Probe-Slice im Browser (Kiri:Moto) und G-Code-Vorschau.', plan: [] },
  { id: 'library', title: 'Modell-Bibliothek', icon: '📚', ready: true, desc: 'Ordner einlesen, Vorschaubilder, Drucker/Material/Druckzeit erkennen, Doppelte finden, taggen und sortiert kopieren.', plan: [] },
  { id: 'filament', title: 'Filament-Berater', icon: '🧵', ready: true, desc: 'Empfehlung mit ausführlicher Begründung für FDM und Resin.', plan: ['Temperatur, Festigkeit, Zähigkeit, UV, Kriechen', 'Passend zu P1S und K1 Max (geschlossen)', 'Resin-Typen für Mars 2 und Photon Mono M7'] },
  { id: 'generator', title: 'Generatoren', icon: '✨', ready: true, desc: 'Eigene Teile erzeugen: Boxen, Halter, Zahnräder, Schilder, Kalibrierteile. (Lithophane und Reliefs haben eigene Menüpunkte.)', plan: ['Parametrische Generatoren (JSCAD/Manifold)', 'Später optional KI Text/Bild zu 3D'] },
  { id: 'builder', title: 'Drucker-Baukasten', icon: '🛠️', ready: true, desc: 'Eigenen Drucker zusammenstellen: Bauform, Vorgaben, Komponenten mit Preisen, Teileliste, Klipper.', plan: ['Bauform → Vorgaben → Komponente für Komponente (max. 10 Optionen)', 'Grafische Darstellung und Teileliste mit Bezugsquellen', 'Druckbare Teile und fertige printer.cfg'] },
  { id: 'klipper', title: 'Drucker & Klipper optimieren', icon: '⚙️', ready: true, desc: 'Vorhandenen Drucker wählen, Umbauten planen, Klipper-Config erzeugen.', plan: ['printer.cfg-Generator je Board', 'Input Shaper, Pressure Advance, Bed Mesh, Makros', 'Umbau-Vorschläge (Board, Verstärkungen)'] },
  { id: 'ai3d', title: 'KI: Bild & Text zu 3D', icon: '🤖', ready: true, desc: 'Kostenlose KI-Generatoren zum Testen (Hugging Face) mit Anleitung, dazu Bezahl-Dienste im Überblick.', plan: [] },
  { id: 'tools', title: 'Werkzeuge zum Download', icon: '🧰', ready: true, desc: 'Kostenlose Programme für Slicen, Reparieren, Scans und CAD.', plan: [] },
];

/** Menügruppen in Anzeigereihenfolge (jede Modul-ID genau einmal) */
export const MENU_GROUPS: { title: string; ids: string[] }[] = [
  { title: 'Modell vorbereiten', ids: ['repair', 'edit', 'purpose', 'topo', 'support', 'infill', 'connect', 'reverse'] },
  { title: 'Lampen & Licht', ids: ['lamp', 'lampgen', 'litho', 'shadow'] },
  { title: 'Erzeugen', ids: ['relief', 'generator', 'ai3d'] },
  { title: 'Drucken', ids: ['slice', 'filament', 'library'] },
  { title: 'Drucker', ids: ['builder', 'klipper', 'tools'] },
];
