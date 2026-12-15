/** Menüpunkt „Lithophane-Maker“ – eigene Seite auf Basis der Generator-Seite. */
import { mountGenerator } from '../generator/page';
import { LITHO_GENS } from './gens';

export const mountLitho = (root: HTMLElement) => mountGenerator(root, {
  gens: LITHO_GENS, first: 'cyl', prefix: 'li', sample: 'photo',
  help: `<h4>So funktioniert ein Lithophane</h4><p class="muted">Dunkle Bildstellen werden dick, helle dünn – erst mit Licht dahinter erscheint das Bild.
    Faustregel: 0,8 mm (hell) bis 3 mm (dunkel), weißes PLA, 100 % Infill, 0,12 mm Schichten. Licht: Bambu Lab LED Lamp Kit 001, E14-LED (max. 5 W),
    LED-Teelicht oder 5-V-LED-Streifen – nie Glühlampen oder echte Kerzen.</p>
    <h4>Lichtsockel</h4><p class="muted">Der Kit-001-Ring (Ø 70 / 60 mm, 4 Rastnasen) ist an einem Kit-kompatiblen Schirm nachgemessen – vor einem großen Druck einmal einzeln testen.</p>`,
});
