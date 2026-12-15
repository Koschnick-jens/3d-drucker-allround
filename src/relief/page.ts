/** Menüpunkt „Relief-Maker“ – eigene Seite auf Basis der Generator-Seite. */
import { mountGenerator } from '../generator/page';
import { RELIEF_GENS } from './gens';

export const mountRelief = (root: HTMLElement) => mountGenerator(root, {
  gens: RELIEF_GENS, first: 'gray', prefix: 're', sample: 'photo',
  help: `<h4>KI: Foto → Relief</h4><p class="muted">„Relief mit KI-Tiefe“ nutzt Depth Anything V2 (Apache-2.0) direkt im Browser. Beim ersten Mal lädt der Browser das KI-Modell
    (ca. 25–100 MB) von Hugging Face; danach liegt es im Cache. Das Foto bleibt auf deinem Rechner.</p>`,
});
