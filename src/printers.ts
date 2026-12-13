export interface Printer { id: string; name: string; type: 'FDM' | 'Resin'; volume: [number, number, number]; note: string }

/** Jens' Drucker – Bauvolumen laut Herstellerangaben */
export const PRINTERS: Printer[] = [
  { id: 'p1s', name: 'Bambu Lab P1S', type: 'FDM', volume: [256, 256, 256], note: 'CoreXY, geschlossen – ABS/ASA/PETG/PLA, Input Shaping ab Werk' },
  { id: 'k1max', name: 'Creality K1 Max', type: 'FDM', volume: [300, 300, 300], note: 'CoreXY, geschlossen, Klipper-basiert' },
  { id: 'mars2', name: 'Elegoo Mars 2', type: 'Resin', volume: [129, 80, 160], note: 'MSLA 6" 2K' },
  { id: 'm7', name: 'Anycubic Photon Mono M7', type: 'Resin', volume: [223, 126, 230], note: 'MSLA 10,1" 14K' },
];
