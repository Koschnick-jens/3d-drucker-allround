# KoschiPrint – 3D-Druck optimieren

Web-App für koschi-tester.de: Modelle prüfen, reparieren und für den Einsatzzweck optimieren, Generatoren, Drucker-Baukasten und Klipper-Configs. Läuft im Browser (keine Uploads auf einen Server) – einzige Ausnahme ist die Topologie-Optimierung: Sie schickt das Modell zur Berechnung an den Dienst `server/topo` (CalculiX + beso) auf koschi-tester.de, der es danach löscht.

## Stand (MVP)
- Upload STL, OBJ, 3MF (auch Bambu Studio / OrcaSlicer Projektdateien mit Komponenten)
- Prüfung: non-manifold edges, offene Kanten/Löcher, umgekehrte Flächen, doppelte/entartete Dreiecke, Shells, Überhänge, Passt-aufs-Bett (P1S, K1 Max, Mars 2, Photon Mono M7)
- Automatische Reparatur mit [manifold](https://github.com/elalish/manifold) (wasserdichtes Ergebnis, vereinigt überlappende Körper)
- 3D-Vorschau mit markierten Fehlern, Vorher/Nachher, Export als 3MF oder STL
- Modell-Bibliothek: Ordner einlesen (STL, OBJ, 3MF, G-Code, Resin, CAD), eigene Datenbank in IndexedDB, Vorschaubilder, Drucker/Material/Druckzeit aus Bambu-/Orca-Dateien, Doppelte per SHA-256, Tags/Notizen/Sterne, sortierte Kopie, JSON-Sicherung (`src/library`, Test: `npx tsx scripts/test-library.ts datei.3mf`)
- KI: Bild & Text zu 3D (`src/ai3d`): kostenlose Hugging-Face-Spaces mit Anleitung (ohne Hunyuan3D, EU-Lizenz), Bezahl-Dienste im Überblick; GLB-Import (`src/io/glb.ts`)
- Generatoren neu: Bild → Ausstecher/Stempel/Schild/Schablone (Marching Squares), Farbschicht-Bild (HueForge-Art), Text-Beschreibung → Generator (`src/generator/describe.ts`, Test: `npx tsx scripts/test-describe.ts`)
- Werkzeuge zum Download: Links auf offizielle Seiten freier Programme (`src/tools`)

## Entwicklung
```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # statische Dateien in dist/
npx tsx scripts/test-golum.ts pfad/zum/modell.3mf   # Prüfung + Reparatur in der Konsole
```

## Deploy
`dist/` ist rein statisch und läuft in jedem Unterordner (z. B. `koschi-tester.de/koschiprint/`). Inhalt von `dist/` per bestehendem Deploy-Skript hochladen.

## Lizenzen der Bausteine
three.js (MIT), manifold-3d (Apache-2.0), fflate (MIT). Serverteil Topologie-Optimierung: beso (LGPL-3.0, geändert), CalculiX (GPL-2.0) und Gmsh (GPL-2.0+) als eigenständige Programme, siehe THIRD-PARTY-NOTICES.txt.
