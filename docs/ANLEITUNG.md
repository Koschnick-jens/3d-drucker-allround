# KoschiPrint – Anleitung

Stand: Version 1.0.41 (Dezember 2026) · https://koschi-tester.de/koschiprint/

KoschiPrint läuft komplett in deinem Browser. Deine Modelle verlassen den Rechner nicht – einzige Ausnahme ist die
**Topologie-Optimierung**, die auf dem eigenen Koschi-Server rechnet (nur nach deinem Klick, Daten werden danach gelöscht).

---

## So ist die App aufgebaut

- **Links das Menü** mit allen Werkzeugen, in Gruppen: *Modell vorbereiten*, *Lampen & Licht*, *Erzeugen*,
  *Drucken*, *Drucker* (Reihenfolge wie in dieser Anleitung). Am Handy ist das Menü eingeklappt: oben rechts
  **☰** öffnet es, daneben steht, auf welcher Seite du bist.
- **Ganz oben im Menü steht das geladene Modell.** Mit **„Laden“** daneben lädst du ein neues Modell von jeder
  Seite aus und bleibst auf der Seite.
- **Bauplatten:** Hat eine 3MF aus Bambu Studio oder OrcaSlicer mehrere Platten, stehen darunter Knöpfe
  **„Platte 1“, „Platte 2“ …** (in Klammern die Zahl der Objekte, der Plattenname erscheint beim Daraufzeigen).
  Ein Klick lädt die Platte – liegen mehrere Objekte darauf, alle zusammen. Einzelne Objekte der Platte wählst du
  unter **Prüfen & Reparieren** im Auswahlfeld oben; **„Ganze Platte“** nimmt alle zusammen, und jedes Objekt
  lässt sich dort per Haken weglassen.
- **Mitte die 3D-Ansicht:** linke Maustaste = drehen, rechte Maustaste = verschieben, Mausrad = zoomen.
- **Rechts das Panel** mit Einstellungen, Hinweisen und Ergebnissen.
- **„Mein Material“** (unten links im Menü): Wählst du hier ein Filament, rechnen alle Module damit. Bei
  „Empfehlung verwenden“ schlägt jedes Modul selbst ein passendes Material vor.
- **Das geladene Modell gilt für alle Module.** Ein Modul, das das Modell verändert, hat einen Knopf
  **„Für alle Module übernehmen“** – erst danach arbeiten die anderen Module mit dem neuen Stand.
- Zahlenfelder: Schieberegler ziehen oder Zahl eintippen und Enter drücken.

### Typischer Ablauf

1. **Prüfen & Reparieren** – Modell laden und reparieren
2. bei Bedarf **Bearbeiten** – schneiden, löschen, Löcher schließen
3. **Einsatzzweck optimieren** – Ausrichtung und Slicer-Werte
4. **Stützen** und **Infill je Bereich** – feiner einstellen
5. **Slicen & G-Code** – Probe-Slice oder 3MF für Bambu Studio / OrcaSlicer

Die Werkzeuge ab „Lampenbau“ und die Generatoren erzeugen eigene Teile und brauchen meist kein geladenes Modell.

---

## 1. 🩺 Prüfen & Reparieren

Findet Fehler im Modell (offene Kanten, Löcher, falsch herum zeigende Flächen, doppelte Dreiecke, Überschneidungen)
und repariert sie automatisch.

1. Oben den **Drucker** wählen (Bambu Lab P1S, Creality K1 Max, Elegoo Mars 2, Anycubic Photon Mono M7).
   Der Druckraum wird in der Ansicht als Kasten gezeigt.
2. **„Modell laden (STL, OBJ, 3MF)“** klicken oder die Datei in die Ansicht ziehen.
3. Rechts erscheint die **Modellprüfung**. Rote Linien in der Ansicht = Fehlerkanten bzw. falsch orientierte Flächen.
4. Bei einer 3MF mit mehreren Bauteilen: unter **„Bauteile der 3MF“** einzelne Teile ein- oder ausblenden;
   Negativ-Teile aus Bambu Studio werden erkannt.
5. **„Automatisch reparieren“** klicken. Das **Reparatur-Protokoll** zeigt, was gemacht wurde.
6. **„Vorher / Nachher“** schaltet zwischen Original und repariertem Modell um.
7. Optional **„Wandstärke prüfen“**: färbt zu dünne Stellen ein.
8. Ergebnis mit **„3MF speichern“** oder **„STL speichern“** sichern. Das reparierte Modell wird automatisch
   für alle anderen Module verwendet.

---

## 2. ✏️ Bearbeiten (Editor)

Kleine Änderungen direkt im Browser. Oben gibt es vier Reiter.

**🖱️ Flächen auswählen**
1. Auf das Modell klicken – die angeklickte zusammenhängende Fläche wird ausgewählt.
2. **Erweitern** / **Umkehren** / **Leeren** passen die Auswahl an.
3. Mit der Auswahl: **Löschen**, **Löschen + Loch schließen**, **Nur Auswahl behalten**, **Eben machen**,
   **Mulden füllen**, **Buckel abtragen**, **Glätten**, **absenken** / **anheben**.
4. **„Alle Löcher schließen“** wirkt auf das ganze Modell.

**✂️ Teilen an Ebene**
1. Lage und Richtung der Schnittebene einstellen (die Ebene wird in der Ansicht gezeigt).
2. **„Teilen“** – das Modell wird in zwei Teile geschnitten.

**🧊 Formen & Werkzeuge**
1. Eine Grundform wählen, Maße eingeben, **„Form einfügen“** bzw. **„Setzen“** und **„Anwenden“** (hinzufügen
   oder abziehen).
2. **Ganzes Modell:** **Spiegeln X/Y/Z**, **„Aufs Bett legen“**.

**⌨️ Text-Befehle**
1. Befehl in Worten eingeben, z. B. „skaliere auf 150 %“ oder „drehe um 90 Grad um X“.
2. Unter **„So verstanden“** prüfen, dann **„Ausführen“**.

Danach: **↶ Rückgängig** bei Bedarf, zum Schluss **„Für alle Module übernehmen“** oder als **STL / 3MF** speichern.

---

## 3. 🎯 Einsatzzweck optimieren

Schlägt Ausrichtung, Wände, Naht und Verstärkungen passend zum Zweck vor.

1. Modell muss geladen sein (Schritt 1).
2. Zweck wählen: **🎨 Deko / Optik** (schöne Oberfläche, Naht versteckt) oder **⚙️ Mechanisch** (Festigkeit).
3. Bei Mechanisch die **Hauptlast-Richtung** angeben – das Teil wird so gedreht, dass die Last nicht quer zu den
   Schichten wirkt.
4. Rechts stehen **Ausrichtung**, **Material** und **Slicer-Einstellungen (Bambu Studio / OrcaSlicer)** mit Begründung.
5. **„Einstellungen kopieren“** (für den Slicer) oder **„Ausgerichtet als 3MF“** herunterladen.

---

## 4. 🦴 Topologie-Optimierung

Macht Funktionsteile leichter: Material wird dort entfernt, wo es nicht trägt. Rechnet auf dem Koschi-Server
(CalculiX + beso) und liefert eine geglättete STL.

1. Funktionsteil in **Prüfen & Reparieren** laden (muss wasserdicht sein).
2. **1. Markieren** – am schnellsten mit **„🪄 Flächen automatisch erkennen“**: KoschiPrint sucht Bohrungen,
   Zapfen und Außenflächen, fasst Lochbilder zu Befestigungen zusammen und setzt den besten Vorschlag
   (Lager, Kraft mit Richtung, übrige Bohrungen bleiben erhalten). Unter **„Vorschlag“** stehen weitere Varianten
   (andere Seite fest, andere Kraftrichtung). Lager und Kraft wirken zusätzlich auf einen Ring um die Bohrungen –
   wie eine Unterlegscheibe. Den **Betrag der Kraft** immer selbst prüfen (vorgegeben sind 100 N).
   Von Hand: Pinsel wählen und auf das Modell malen (Pinselgröße mit „Pinsel (Radius)“):
   - **🔵 Lager (fest):** wo das Teil befestigt ist (Schraubenlöcher, Auflage).
   - **🔴 Kraft:** wo die Last angreift; Richtung und Größe einstellen. Mit **„+ weitere Kraft“** mehrere Lasten.
     Auswahl „ebene Fläche“ oder „gewölbte Fläche bis zur Kante (z. B. Bohrung)“.
   - **🟢 Bleibt erhalten:** Bereiche, die nicht ausgedünnt werden dürfen (Bohrungen, Passflächen).
   - **✖ Radieren** entfernt Markierungen; „Lager/Erhalten löschen“, „Kraft entfernen“ setzen zurück.
3. **2. Einstellungen** – Material und Ziel (wie viel Material übrig bleiben soll) wählen.
4. **3. Optimieren** – Genauigkeit wählen: **grob** (empfohlen, ~5–15 min), **mittel** (~20–60 min, braucht viel
   Speicher), **fein** (über 1 h, nur kleine Teile). Immer zuerst mit **grob** rechnen. Dann **„⚙️ Optimieren“**. Ein **Fortschrittsbalken** zeigt Arbeitsschritt, Iteration
   (z. B. „Iteration 26 von ca. 51“), Prozent, Laufzeit und – nach den ersten Iterationen – die geschätzte Restzeit. **Abbrechen** ist jederzeit möglich.
5. Ergebnis mit **„Vorher / Nachher“** vergleichen, dann **STL / 3MF** herunterladen oder
   **„Für alle Module übernehmen“** – dann steht das Ergebnis auch unter **Prüfen & Reparieren** als eigener
   Eintrag („aus anderem Modul übernommen“) zum Prüfen und Speichern bereit.

Hinweis: Das Modell wird nur nach dem Klick auf „Optimieren“ übertragen und nach dem Abholen gelöscht
(spätestens nach einer Stunde).

---

## 5. 🌲 Stützen optimieren

1. Modell geladen haben.
2. Die Überhang-Analyse färbt Stellen ein, die Stützen brauchen.
3. Rechts: **Empfehlung (Bambu Studio / OrcaSlicer)** – Baum- oder Normalstützen, Z-Abstand, Interface passend
   zum Filament – und Tipps unter **„So lösen sich Stützen leichter“**.
4. **„Projekt-3MF mit Stützen-Einstellungen“** herunterladen und im Slicer öffnen.

---

## 6. 🧱 Infill je Bereich

Unterschiedliche Füllung in verschiedenen Höhen/Bereichen.

1. Vorgabe wählen: **⚙️ Mechanik-Vorgabe** oder **🎨 Deko-Vorgabe**.
2. **Grund-Infill (ganzes Teil):** Muster und Dichte einstellen.
3. **„+ Höhen-Zone hinzufügen“:** Von–bis-Höhe, Muster und Dichte für diese Zone.
4. **Verstärkungs-Zonen:** Bohrungen und Lastpfade werden automatisch erkannt und verstärkt; **„Warum so?“**
   erklärt die Wahl.
5. **„Projekt-3MF mit Infill-Zonen“** herunterladen – die Zonen kommen als Modifier in Bambu Studio / OrcaSlicer an.

---

## 7. 🔗 Verbindungen einsetzen

Magnet-Taschen, Gewindeeinsätze, Passstifte, Schwalbenschwanz, Schnapphaken, Bajonett – direkt ins eigene Modell.

**🔗 Elemente einsetzen**
1. Element und Maße wählen.
2. **„Setzen“** und auf die gewünschte Stelle am Modell klicken. Unter **„Gesetzt“** stehen alle Elemente;
   **„Alle entfernen“** setzt zurück.

**✂️ Teilen mit Passstiften**
1. Schnittebene festlegen, Stiftanzahl und Spiel wählen.
2. Das Modell wird geteilt, beide Hälften bekommen passende Stifte/Löcher.

**🧱 Bodenplatte**
1. Verbindungsart der Platte wählen (z. B. Schnapphaken, Schrauben).
2. Das Modell wird unten ausgehöhlt und bekommt eine passende Bodenplatte.

Ergebnis unter **„Ergebnis“** prüfen, **Drucktipp** lesen, als **STL / 3MF** herunterladen.

---

## 8. 💡 Lampenbau

Macht aus einer Figur eine Lampe: Leuchtmittel/LEDs setzen, Platz und Wärme prüfen, Schalter, Steuerung, Bodenplatte.

1. Figur in **Prüfen & Reparieren** laden und reparieren.
2. Schnellster Weg: **„🪄 Automatisch bestücken“** – sucht den Platz, wählt Leuchtmittel, ESP32, USB-C und
   Touch-Sensor und erklärt jede Entscheidung. Alles ist ein Vorschlag und lässt sich ändern.
   - Hat die Figur eine **Kugel** (z. B. Kristallkugel), erscheint **„💡 Lampe ersetzt die Kugel“**: eine
     Kugel-Leuchte (z. B. E14 G45) sitzt an ihrer Stelle, unten ein flacher Deckel mit Kabelraum.
   - Hat die 3MF einen vorbereiteten **Lampenplatz aus Negativ-Teilen**, erscheint **„💡 Lampenplatz übernehmen“**.
   - **Liegt die Figur in Drucklage** (kopfüber oder auf dem Rücken), stellt sie das automatische Bestücken
     zuerst auf. Rückgängig: Rechtsklick auf die Figur → **„↺ Ursprüngliche Lage“**. Eigene Standfläche:
     Rechtsklick → **„⬇️ Diese Fläche als Boden“**.
   - **Flache Wandbilder** (kaum Tiefe, glatte Rückseite) werden erkannt: innen ist kein Platz für Licht. Die
     App schlägt stattdessen Hinterleuchtung vor (Lithophane-Maker → „LED-Rahmen“ oder LED-Streifen hinten).
   - **Sehr feine Modelle** (über 600 000 Dreiecke, z. B. Scans) werden vorher vereinfacht – Abweichung
     höchstens 0,02 mm, im Druck nicht sichtbar. Sonst reicht der Speicher im Browser nicht.
   - Hat die Datei **mehrere Objekte** (z. B. Figur + Fuß + Schirm einer fertigen Tischlampe), arbeitet der
     Lampenbau nur mit dem gewählten Objekt; ein Hinweis nennt die anderen Teile.
3. Oder Schritt für Schritt über die nummerierten Abschnitte:
   - **1 · Leuchtmittel:** Art (Fassung E14/E27/GU10…, LED-Ring, LED-Streifen, Bambu Kit 001 …) und Variante
     wählen, dann **„📍 Platz automatisch finden“** oder **„👉 Jetzt auf die Figur klicken“**.
     Für LED-Streifen: Typ, Breite, Spannung und Führung einstellen; die Einführöffnung (Breite × Länge) wird
     verdeckt unten gesetzt.
   - **2 · Wärme & Material:** Temperaturschätzung, passende Lüftungsart und Material-Check.
   - **3 · Schalter:** Schalterart wählen und Stelle anklicken.
   - **4 · Steuerung:** ESP32 (WLED/ESPHome), USB-Buchse und deren Lage. **„⬇ ESP-Programm“** lädt die
     passende Konfiguration.
   - **5 · Figur & Bodenplatte:** Bodenplatte, Verbindungsart und Kabelausgang (rechts/hinten/links/vorne).
     **„Platz, Maßstab & Druckraum prüfen“** prüft alles auf einmal.
   - **6 · Lampe erzeugen:** **„Lampe erzeugen“**.
4. Ansicht: **Ebenen** ein-/ausblenden, **Röntgen** zeigt das Innere, **„💡 Licht an“** simuliert das Leuchten
   (Filament daneben wählen). **↶ Zurück / Vor ↷** für Schritte.
5. **„📄 Anleitung“** erzeugt eine Bau- und Verdrahtungsanleitung, **„3MF herunterladen“** alle Teile.

⚠️ 230-V-Anschlüsse nur durch eine Elektrofachkraft; nur LED-Leuchtmittel verwenden.

---

## 9. 🏮 Lampen-Designer

Lampen per Text oder Regler neu erzeugen – mit Fassungshalter, Sockel und Bodenplatte.

1. Oben beschreiben, z. B. „Tischlampe Spiralschirm 20 cm GU10 PETG“ oder „Lithophane Zylinder 12 cm Kit 001“,
   und **„Erzeugen“** – oder ein Beispiel anklicken. Unter **„Verstanden“** steht, was erkannt wurde.
2. **Bauform:** Art (Tisch-, Hänge-, Nachtlampe), Oberfläche (Glatt, Spirale, Wellen, Faltpapier, Low-Poly,
   Waben, Voronoi, Mond, Pilz, **Lithophane (Foto)**) und Form (Zylinder, Kegel, Trichter, Bauch, Glocke, Kugel).
3. Maße und Muster mit den Reglern anpassen; **„🎲 Neu würfeln“** bei Zufallsmustern.
4. Bei **Lithophane (Foto):** **„📷 Foto wählen“** (am besten ein breites Panorama) oder **„🧪 Beispielbild“**.
5. **Licht & Sockel:** Leuchtmittel und Variante (auch **Bambu Lab LED Lamp Kit 001** mit Aufnahmering),
   Sockelhöhe, Bodenplatte, Material.
6. Rechts: Wärme-Schätzung, Material-Check, Einkaufsliste, Druckhinweise und Warnungen.
7. **„3MF (alle Teile)“**, **„Schirm als STL“** oder **„Als Modell übernehmen“** (z. B. für Slicen).

Tipp Kit 001: Den Sockel mit dem Aufnahmering zuerst einzeln drucken und die LED-Einheit probehalber eindrehen.

---

## 10. 🖼️ Lithophane-Maker

Fotos werden zu Lichtbildern: dunkle Stellen dick, helle dünn – das Bild erscheint erst mit Licht dahinter.

1. Oben die Form wählen:
   - **Platte / Herz / Kreis** (Form 0–3, flach oder gebogen, mit Rahmen und Standfuß)
   - **LED-Rahmen (Leuchtbild)** – Bild vorne, Lichtkasten für einen LED-Streifen dahinter
   - **Zylinder- / Prisma-Lampe** – rund oder 4- bis 8-eckig, Bild läuft rundum
   - **Würfel aus 4 Platten** – Platten stecken in Nuten von Boden- und Deckelrahmen
   - **Kugel / Mond / Erde** – Bild als Rundum-Karte (Seitenverhältnis 2:1)
2. **„📷 Bild wählen“** oder **„🧪 Beispielbild“** zum Ausprobieren.
3. Maße, **Min./Max. Dicke** (Standard 0,8 / 3 mm) und **Auflösung** einstellen.
4. **Lichtsockel:** 0 ohne · 1 Bambu Kit 001 · 2 E14 · 3 LED-Teelicht · 4 LED-Streifen.
5. **Ansicht:** 0 = zusammengebaut, 1 = Druckanordnung (alle Teile nebeneinander auf dem Bett).
6. Rechts unten die **Licht-Vorschau**: so ungefähr sieht das Bild beleuchtet aus.
7. **STL** oder **3MF herunterladen**.

Drucken: weißes PLA, 0,12 mm Schichten, 100 % Infill, langsam, Lithophane aufrecht. Nur LED-Licht verwenden.

---

## 11. 🕯️ Schattenlampen-Designer

Aus einer Schwarz-Weiß-Silhouette wird eine Schablone, die mit einer kleinen LED ein Schattenbild an die Wand wirft.
Schwarz im Bild = Material = Schatten, Weiß = ausgeschnitten = Licht.

1. Form wählen:
   - **Schatten-Zylinder** – LED auf einem Stab in der Mitte.
     **Projektion 0 = rundum** (Bild läuft um den ganzen Raum) oder **1 = auf eine Wand** (Bild wird für die Wand
     entzerrt; dafür den **Abstand zur Wand** und die **LED-Höhe** einstellen).
   - **Schatten-Box** – flache Schablone im Fuß, LED dahinter; Vergrößerung über „Abstand LED ↔ Platte“ und
     „Abstand Platte ↔ Wand“.
2. **„📷 Bild wählen“** (klare Silhouette, keine Graustufen) oder **„🧪 Beispielbild“**.
3. **Schwelle** (ab wann ein Pixel schwarz zählt) und **Umkehren** bei Bedarf.
4. **Stegbreite für Inseln:** Lose Teile (z. B. Buchstaben-Innenräume) werden automatisch mit kurzen Stegen
   angebunden, winzige Splitter entfernt. Rechts steht, wie viele Inseln angebunden wurden.
5. Rechts unten das **zurückgerechnete Schattenbild** an der Wand – so prüfst du, ob alles passt.
6. **STL / 3MF herunterladen**.

Licht: klare 5-mm-LED (nicht diffus) – je kleiner die Lichtquelle, desto schärfer der Schatten. Lampe mit der
Naht-Seite nach hinten aufstellen. Drucken: dunkles mattes PLA, mind. 3 Wände bzw. 100 % Infill.

---

## 12. 🗿 Relief-Maker

Reliefs aus Fotos zum Hinlegen oder Aufhängen.

1. Art wählen:
   - **Relief mit KI-Tiefe** – die KI „Depth Anything V2“ schätzt, was vorne und hinten ist. Läuft im Browser,
     das Foto wird nicht hochgeladen; beim ersten Mal lädt der Browser das KI-Modell (ca. 25–100 MB) von Hugging Face.
   - **Relief aus Helligkeit** – ohne KI: hell = hoch. Gut für Logos, Zeichnungen, Höhenkarten.
   - **Medaillon** – rund, mit Rand und Öse; Höhe aus Helligkeit oder (Schalter) KI-Tiefe.
2. **„📷 Bild wählen“** oder **„🧪 Beispielbild“**.
3. **Breite / Durchmesser**, **Grundplatte**, **Relieftiefe**, **Glätten** und ggf. **Höhe umkehren** einstellen.
4. **STL / 3MF herunterladen**.

Tipp: liegend drucken, 0,12–0,16 mm Schichten; Farbwechsel nach Höhe im Slicer wirkt besonders schön.

---

## 13. ✂️ Slicen & G-Code

Probe-Slice direkt im Browser (Kiri:Moto) mit G-Code-Vorschau.

1. Modell geladen haben.
2. **Schichthöhe**, **Wände**, **Infill** und **Muster**, **Stützen**, **Geschwindigkeit**, **Düse** einstellen
   (Material kommt aus „Mein Material“).
3. **„Modell slicen“** – unter **„Ergebnis“** stehen Druckzeit, Filamentverbrauch und Schichten.
4. **„G-Code öffnen“** zeigt die Bahnen, **„G-Code herunterladen“** speichert ihn.

Für den eigentlichen Druck auf dem Bambu P1S ist Bambu Studio meist besser – nutze dafür die 3MF-Exporte der
anderen Module.

---

## 14. 🧵 Filament-Berater

Empfiehlt das passende Material mit ausführlicher Begründung (FDM und Resin).

1. **Drucker** wählen.
2. Anforderungen einstellen: **Temperatur im Einsatz**, **Dauerlast**, **Schlag / Sturz**, **Wichtigkeit Optik**,
   **Budget bis** (€/kg).
3. Die Liste zeigt die besten Materialien mit **Vorteilen**, **Nachteilen**, Einstellungen (Düse, Bett, Gehäuse,
   **Trocknen**) und **„Erhältlich“** (Marken und Produkte).
4. **„🔩 Düsen-Ratgeber“** hilft bei Düsengröße und -material.
5. **„Mit diesem Material optimieren →“** setzt das Material für alle Module.

---

## 15. ✨ Generatoren

Eigene Teile ohne CAD erzeugen: Box mit Deckel, L-Winkel, Stirnzahnrad, Schild mit Text, Lagergehäuse,
Kabelclip, Fuß/Dämpfer, Schnapphaken, Klick-Stift, Schwalbenschwanz, Toleranztest und die zehn
Bodenverbindungen für Lampensockel einzeln zum Ausprobieren.
(Lithophane und Reliefs haben eigene Menüpunkte.)

1. Oben links die **Gruppe** wählen (*Boxen & Halter*, *Mechanik*, *Steck- & Klickverbindungen*,
   *Kalibrierung*, *Bodenverbindungen (Lampensockel)*), daneben den Generator.
2. Maße und Optionen einstellen (bei „Schild“ auch den Text). Live-Hinweise warnen z. B. vor zu starker Dehnung
   beim Schnapphaken.
3. Größe, Volumen und Gewicht stehen unter **„Modell“**, darunter der **Drucktipp**.
4. **STL** oder **„3MF herunterladen“**; **„Standardwerte“** setzt zurück.

---

## 16. 🛠️ Drucker-Baukasten

Eigenen Drucker zusammenstellen – Schritt für Schritt.

1. **Schritt 1 … n:** Bauform wählen, dann Vorgaben (Bauraum, Geschwindigkeit), dann Komponente für Komponente
   (je bis zu 10 Optionen mit Preisspanne) – jeweils **„wählen“**, dann **„Weiter →“** (zurück mit **„← Zurück“**).
2. Am Ende: **Teileliste** mit Summe, **„Teileliste als CSV“**, Liste der **druckbaren Teile**.
3. **„printer.cfg für diesen Drucker erzeugen →“** springt in den Klipper-Konfigurator.

---

## 17. ⚙️ Drucker & Klipper optimieren

Klipper-Konfiguration für einen vorhandenen oder selbst gebauten Drucker.

1. Unter **„Meine Drucker“** einen Drucker wählen oder neu anlegen (**Name**).
2. **Bauform**, **Bauraum X × Y × Z**, **Board**, **Toolhead-Board**, **Schrittmotor-Treiber**, **Extruder**,
   **Z-Antrieb / Z-Motoren**, **Z-Sensor** samt **Sensor-Versatz**, **Thermistoren**, **Riemenrad** und
   **Oberfläche** eintragen.
3. Optional **Input Shaper (ADXL345)** aktivieren.
4. Die App berechnet **Motorströme**, **max. Geschwindigkeit** und **Beschleunigung**.
5. **„printer.cfg erzeugen“** → **Kopieren** oder **Herunterladen**. Darunter stehen **Verkabelung** und
   **Inbetriebnahme** Schritt für Schritt (Makros, Bed Mesh, Pressure Advance).

---

## 18. 📐 Reverse Engineering

Für technische Teile (Halter, Gehäuse, Ersatzteile), die nur als STL vorliegen.

- **Erkennen:** Die Seite zerlegt die Oberfläche in Grundformen – Ebenen, Bohrungen, Zylinder/Rundungen, Kegel/Senkungen und Kugeln – und zeigt sie farbig. Bis 400.000 Dreiecke läuft das automatisch, darüber auf Knopfdruck.
- **Maße:** Die Liste nennt Durchmesser, Länge, Achse und Mittelpunkt. Bei Bohrungen steht ein Hinweis wie „Durchgang M3“ oder „Gewindeeinsatz M3“. Ein Klick auf eine Fläche im Bild oder in der Liste hebt sie hervor.
- **Kantenwinkel:** Ab diesem Knick gelten zwei Flächen als getrennt (Standard 30°).
- **Maßblatt (.md):** alle erkannten Formen mit Maßen als Textdatei.
- **STEP:** Ebene Flächen werden exakt als Ebenen mit geraden Kanten geschrieben, damit man sie in Fusion, FreeCAD oder Onshape verschieben und weiterkonstruieren kann. Rundungen bleiben facettiert; mit den Maßen aus der Liste lassen sie sich im CAD sauber neu setzen. Das Modell muss geschlossen sein (vorher reparieren). Für Figuren ist STEP nicht sinnvoll.

## Datenschutz kurz

- Alles läuft im Browser; Modelle und Fotos bleiben auf deinem Rechner.
- Ausnahmen: **Topologie-Optimierung** (eigener Server, nach dem Abholen gelöscht) und das **KI-Modell** des
  Relief-Makers, das beim ersten Nutzen von Hugging Face geladen wird (dein Bild wird nicht übertragen).
- Im Browser gespeichert werden nur Einstellungen, keine Modelle:
  - für die Dauer des Tabs (sessionStorage): der gewählte Drucker (`kp-printer`) und, während eine Optimierung
    läuft, deren Auftragsnummer (`kp-topo-job`);
  - dauerhaft (localStorage), bis du sie im Browser löschst: das unter „Mein Material“ gewählte Filament
    (`kp-material`, nur wenn du eins wählst) und welche Ebenen im Lampenbau sichtbar sind (`kp-lamp-layers`).
- Ausführlich: Datenschutzerklärung auf koschi-tester.de.

---

*Genannte Marken (z. B. Bambu Lab, Bambu Studio, OrcaSlicer, Creality, Elegoo, Anycubic) gehören ihren Inhabern. KoschiPrint ist ein privates Projekt ohne Verbindung zu den Herstellern.*
