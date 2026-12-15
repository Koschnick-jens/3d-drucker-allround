---
name: koschiprint-modul
description: Neues Modul (Menüpunkt mit eigener Seite) in KoschiPrint anlegen oder ein bestehendes korrekt einhängen – mit allen vier Eintragsstellen und der üblichen Seitenstruktur (Toolbar, 3D-Ansicht, Panel, refresh). Einsetzen, wenn ein neuer Menüpunkt, ein neues Werkzeug oder eine neue Seite in KoschiPrint gebaut werden soll.
---

# Neues KoschiPrint-Modul

## Die vier Eintragsstellen (alle nötig, sonst fehlt die Seite oder lädt nicht neu)
1. **`src/modules.ts`** – Eintrag in `MODULES` an der passenden Stelle der Menüreihenfolge:
   `{ id: '<id>', title: '<Titel>', icon: '<Emoji>', ready: true, desc: '<ein Satz>', plan: [] }`
2. **`index.html`** – leere Seite neben den anderen:
   `<section id="page-<id>" class="page" hidden></section>`
3. **`src/main.ts`** – Import `import { mount<Name> } from './<ordner>/page';` und
   `const <name> = mount<Name>($('page-<id>'));` bei den anderen `mount…`-Aufrufen.
4. **`src/main.ts` in `route()`** – `'<id>'` in die Liste `pages` aufnehmen **und**
   `if (mod.id === '<id>') requestAnimationFrame(() => <name>.refresh());` ergänzen.

## Seitenaufbau (Vorlage: `template-page.ts` neben dieser Datei; Vorbilder: `src/infill/page.ts`, `src/topo/page.ts`)
- `mount<Name>(root)` schreibt einmal `root.innerHTML` mit `.toolbar` (Buttons, `.seg`-Umschalter),
  `.work` mit `.viewer` (3D) und `.panel` (Einstellungen, Hinweise), legt `new Viewer(...)` an
  und gibt `{ refresh() }` zurück.
- `refresh()` prüft, ob sich `store.model` geändert hat (nur dann neu rechnen) und zeichnet Panel und Ansicht.
- Modell kommt aus `store.model` (`mesh`, `report`, `name`); ist es nicht wasserdicht und nicht repariert,
  auf „Prüfen & Reparieren“ verweisen. Ergebnisse mit `store.setModel(...)` „für alle Module übernehmen“.
- Hilfen: `Viewer` (`show`, `showColored`, `paintBy`, `addOverlay`, `addLines`, `onPickTri`),
  `src/edit/ops.ts` (`grow`, `triNeighbors`, `triNormals`), `src/io/export.ts` (`toBinarySTL`, `to3MF`),
  `src/io/project3mf.ts` (`download`, `toProject3MF`), `src/wasm.ts` (manifold).
- **Sicherheit:** Alles, was aus dem Modellnamen, vom Server oder aus Eingaben in `innerHTML` landet,
  durch `esc()` schicken.
- **Datenschutz:** KoschiPrint läuft im Browser. Neue Speicher (localStorage/sessionStorage/IndexedDB),
  Uploads oder externe Dienste nur nach Rückfrage, dann in der Datenschutzerklärung
  (`~/Köder-cloud/koschi-startseite/gateway-server.js`) und im Fußtext von `index.html` nachziehen
  und den Agenten `recht-pruefer` einsetzen.
- Texte auf Deutsch, Zahlen mit `toLocaleString('de-DE')`.

## Prüfen
- `npx tsc --noEmit` (läuft auch automatisch per Hook nach jeder Änderung an `src/`).
- `npm run dev` und das Modul im Browser öffnen: Menüpunkt da? Seite erscheint? Wechsel zwischen
  Modulen und zurück lädt korrekt (refresh)? Mit geladenem und ohne Modell testen.
- Für Rechenlogik ein Prüfskript `scripts/test-<id>.ts` (Muster: `scripts/test-edit.ts`, läuft mit `npx tsx`).
