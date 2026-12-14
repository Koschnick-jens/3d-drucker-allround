// Text → Generator testen: npx tsx scripts/test-describe.ts
import { describe } from '../src/generator/describe';
for (const s of ['Box 80x50x30 Wand 2', 'Zahnrad Modul 1,5 mit 30 Zähnen Bohrung 5', 'L-Winkel 40 M5 ohne Rippe', 'Schild "Werkstatt" 120x40', 'Fuß 40 mm 15 hoch', 'Ausstecher 70 mm', 'Stempel breite 50', '3 Farben Bild', 'Lagergehäuse 608', 'quatsch']) console.log(s, '→', JSON.stringify(describe(s)));
