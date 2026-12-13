export interface Printer {
  id: string; name: string; type: 'FDM' | 'Resin'; volume: [number, number, number]; note: string;
  enclosed: boolean; maxNozzle?: number; maxBed?: number; hardenedNozzleStock?: boolean;
}

/** Jens' Drucker – Werte laut Herstellerangaben */
export const PRINTERS: Printer[] = [
  { id: 'p1s', name: 'Bambu Lab P1S', type: 'FDM', volume: [256, 256, 256], note: 'CoreXY, geschlossen, Input Shaping ab Werk', enclosed: true, maxNozzle: 300, maxBed: 100, hardenedNozzleStock: false },
  { id: 'k1max', name: 'Creality K1 Max', type: 'FDM', volume: [300, 300, 300], note: 'CoreXY, geschlossen, Klipper-basiert', enclosed: true, maxNozzle: 300, maxBed: 100, hardenedNozzleStock: true },
  { id: 'mars2', name: 'Elegoo Mars 2', type: 'Resin', volume: [129, 80, 160], note: 'MSLA 6" 2K', enclosed: true },
  { id: 'm7', name: 'Anycubic Photon Mono M7', type: 'Resin', volume: [223, 126, 230], note: 'MSLA 10,1" 14K', enclosed: true },
];
