import type { Printer } from '../printers';
import { nozzleAdvice, type Material } from '../filament/data';
import type { OrientCandidate, Use } from './orient';
import type { MeshReport } from '../mesh/types';

export interface Setting { group: string; name: string; value: string; why: string }

/**
 * Slicer-Empfehlungen (Bezeichnungen wie in Bambu Studio / OrcaSlicer).
 * Basis: Hersteller-Defaults für 0,4-mm-Düse, angepasst an Einsatzzweck, Geometrie und Material.
 */
export function recommendSettings(use: Use, printer: Printer, mat: Material | undefined, o: OrientCandidate, r: MeshReport): Setting[] {
  const s: Setting[] = [];
  const add = (group: string, name: string, value: string, why: string) => s.push({ group, name, value, why });
  const ovPct = r.area ? (o.overhang / r.area) * 100 : 0;
  const slender = o.height / Math.sqrt(Math.max(o.footprint, 1));
  const contactPct = o.footprint ? (o.contact / o.footprint) * 100 : 0;
  const organic = r.triangles > 100000; // hochaufgelöste Scans/Sculpts

  if (printer.type === 'Resin') {
    add('Ausrichtung', 'Kippwinkel', '30–45° zur Platte', 'Kleinere Schälkräfte pro Schicht, weniger Saugnapfeffekt, Schichtlinien auf Rundungen fallen weniger auf.');
    add('Ausrichtung', 'Sichtseite', 'nach oben / von der Platte weg', 'Stützenspuren landen auf der Rückseite.');
    add('Hohl', 'Aushöhlen', use === 'deko' && o.height > 25 ? 'ja, Wand 2–2,5 mm' : 'nein (massiv)', use === 'deko' ? 'Spart Harz und reduziert Ablösekräfte. Bei kleinen Teilen lohnt es nicht.' : 'Funktionsteile massiv drucken, damit sie belastbar bleiben.');
    add('Hohl', 'Ablauflöcher', '2 Stück, Ø 3–4 mm nahe der Platte', 'Ohne Löcher bleibt flüssiges Harz eingeschlossen und kann das Teil später sprengen.');
    add('Stützen', 'Dichte / Kontaktspitze', use === 'deko' ? 'mittel, Spitze 0,3–0,4 mm' : 'hoch, Spitze 0,5 mm', 'Feine Spitzen hinterlassen kaum Spuren auf Figuren. Schwere Teile brauchen dickere Spitzen.');
    add('Belichtung', 'Schichthöhe', use === 'deko' ? '0,03–0,05 mm' : '0,05 mm', 'Dünne Schichten = feinere Details auf Gesichtern und Texturen.');
    add('Nachbearbeitung', 'Waschen / Härten', mat?.id === 'resin-ww' ? 'Wasser, dann 2–4 min UV' : 'IPA 2× 3 min, dann 2–4 min UV', 'Zu langes Härten macht das Teil spröde.');
    return s;
  }

  // ---------- FDM ----------
  if (use === 'deko') {
    add('Qualität', 'Schichthöhe', organic ? '0,12 mm' : '0,16 mm', 'Feinere Schichten lassen Rundungen und Details glatter wirken. 0,12 mm bei organischen Figuren, 0,16 mm als Kompromiss für die Zeit.');
    add('Qualität', 'Naht-Position', organic ? 'Hinten (oder Naht malen)' : 'Ausgerichtet / Hinten', 'Die Naht soll auf der unsichtbaren Seite liegen. Bei Figuren hilft das Naht-Malwerkzeug.');
    add('Stärke', 'Wandschleifen', '3', 'Genug für eine saubere, geschlossene Oberfläche ohne durchscheinendes Infill.');
    add('Stärke', 'Infill', o.height > 80 ? '10 %, Gyroid' : '10 %, Blitz (Lightning)', 'Deko trägt keine Last. Blitz-Infill stützt nur die Decken und spart viel Zeit und Material. Bei hohen Teilen ist Gyroid stabiler.');
    add('Stärke', 'Obere / untere Schichten', '5 / 4', 'Verhindert durchscheinendes Infill auf flachen Oberseiten.');
    add('Geschwindigkeit', 'Außenwand', '60–80 mm/s', 'Langsame Außenwand gibt die schönste Oberfläche, besonders bei Silk.');
  } else {
    add('Qualität', 'Schichthöhe', '0,20 mm', 'Dickere Schichten verbinden sich besser (mehr Kontaktfläche), damit wird das Teil fester und ist schneller fertig.');
    add('Qualität', 'Linienbreite', '0,45–0,5 mm', 'Breitere Linien erhöhen die Festigkeit spürbar, ohne die Druckzeit stark zu verlängern.');
    add('Stärke', 'Wandschleifen', '4–6', 'Festigkeit kommt vor allem aus den Wänden, nicht aus dem Infill. Mehr Wände machen auch Schraubenlöcher deutlich belastbarer.');
    add('Stärke', 'Infill', '40 %, Gyroid (oder Kubisch)', 'Gyroid ist in alle Richtungen gleich fest und verzieht sich kaum. Über 50 % lohnt meist nur bei Druckbelastung.');
    add('Stärke', 'Obere / untere Schichten', '6 / 5', 'Dicke Deckel schützen vor Durchbrechen bei Druckbelastung.');
    add('Stärke', 'Modifier um Bohrungen', '100 % Infill, Ø +6 mm um jedes Loch', 'Schraubenlöcher und Lagersitze bekommen massiven Kern – verhindert Ausreißen. In Bambu Studio/Orca: Rechtsklick → Modifier → Zylinder.');
    add('Geschwindigkeit', 'Max. Volumenfluss', mat ? `${mat.id.startsWith('pla') ? '15–18' : mat.id === 'tpu' ? '3,6' : '10–14'} mm³/s` : 'Herstellerprofil', 'Etwas langsamer = heißeres Filament pro Schicht = bessere Schichthaftung.');
    if (mat?.nozzle) add('Filament', 'Düsentemperatur', `${mat.nozzle[1] - 5} °C (oberes Ende)`, 'Höhere Temperatur verbessert die Schichthaftung, das ist bei Mechanik der Schwachpunkt.');
  }

  // Stützen
  if (ovPct > 0.5) {
    add('Stützen', 'Typ', organic || use === 'deko' ? 'Baum (organisch / Tree)' : 'Normal (Snug) oder Baum', organic || use === 'deko' ? 'Baumstützen berühren die Oberfläche nur punktuell und lassen sich bei Figuren sauber abbrechen.' : 'Bei geraden Überhängen trägt „Snug“ gleichmäßiger, Baum spart Material.');
    add('Stützen', 'Schwellwinkel', '30–35°', 'Leichte Schrägen druckt der Drucker selbst, so werden weniger Stützen nötig und es bleiben weniger Spuren.');
    add('Stützen', 'Oberer Z-Abstand', mat?.id === 'petg' || mat?.id === 'petg-cf' ? '0,25 mm (oder Schnittstelle aus PLA)' : '0,2 mm (= 1 Schicht)', 'Dieser Spalt macht Stützen leicht lösbar. PETG klebt stark, deshalb mehr Abstand oder PLA als Trennschicht über das AMS.');
    add('Stützen', 'Schnittstellenlagen oben', '2–3, Abstand 0,2 mm', 'Glatte Unterseite am Teil, Stütze löst sich in einem Stück.');
    add('Stützen', 'Nur auf Bauplatte', organic ? 'aus' : 'ein, wenn möglich', 'Stützen, die auf dem Modell stehen, hinterlassen Spuren auf der Oberfläche.');
  } else {
    add('Stützen', 'Stützen', 'aus', `Nur ${ovPct.toFixed(1)} % Überhang in dieser Ausrichtung – kommt ohne Stützen aus.`);
  }

  // Haftung
  if (contactPct < 15 || slender > 3) add('Haftung', 'Rand (Brim)', '5–8 mm, äußerer Rand', `Wenig Auflage (${contactPct.toFixed(0)} % der Grundfläche) bzw. hohes, schmales Teil – Brim verhindert Ablösen und Umkippen.`);
  else add('Haftung', 'Rand (Brim)', 'Auto', 'Genug Auflagefläche.');

  if (mat?.needsEnclosure) add('Filament', 'Gehäuse', 'geschlossen, Lüfter 0–20 %', `${mat.name} verzieht sich bei Zugluft – Haube/Tür zu lassen.`);
  if (mat && !mat.needsEnclosure && mat.id.startsWith('pla')) add('Filament', 'Gehäuse', 'Deckel/Tür leicht öffnen', 'PLA mag keinen Hitzestau – sonst Verstopfung im Extruder (häufig bei P1S und K1 Max).');
  const nz = mat ? nozzleAdvice(mat, printer) : null;
  if (nz && printer.type === 'FDM') add('Filament', 'Düse', `${nz.best}, ${nz.material}`, nz.why);
  if (mat?.dryHours) add('Filament', 'Trocknen', mat.dryHours, 'Feuchtes Filament gibt Blasen, Fäden und schwache Schichten.');
  return s;
}
