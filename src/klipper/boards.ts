import raw from './boards.json';

/** Pinbelegung je Board, extrahiert aus Klipper config/generic-*.cfg (GPL-3.0, nur Pin-Zuordnungen). */
export interface DriverPins { step: string; dir: string; enable: string; endstop?: string; uart?: string; tx?: string; addr?: string; cs?: string; spi?: string }
export interface BoardPins {
  drivers: DriverPins[];
  heaters: { pin: string; sensor: string }[];
  bed: { pin: string; sensor: string } | null;
  fans: string[];
  probe: { sensor: string; control?: string } | null;
  spiSoft: { sclk: string; mosi: string; miso: string } | null;
  spiCs: { cs: string; bus?: string }[];
}

export interface Board {
  id: string; name: string; mcu: string; drivers: number;
  /** Treiber fest verlötet (nur TMC2209 UART möglich). */
  onboardDrivers?: boolean;
  price: [number, number];
  /** Hinweis für make menuconfig – sinngemäß aus dem Kopf der Klipper-Vorlage. */
  flash: string;
  note: string;
  pins: BoardPins;
}

const P = raw as unknown as Record<string, BoardPins>;

const META: Omit<Board, 'pins'>[] = [
  { id: 'generic-bigtreetech-skr-pico-v1.0', name: 'BTT SKR Pico v1.0', mcu: 'RP2040', drivers: 4, onboardDrivers: true, price: [20, 30], flash: 'RP2040, Kommunikation über USB (oder UART zum Pi).', note: 'Klein und günstig, 4× TMC2209 fest verbaut. Ideal für kleine CoreXY-Drucker (z. B. Voron 0) oder einfache Bettschubser.' },
  { id: 'generic-bigtreetech-skr-mini-e3-v3.0', name: 'BTT SKR Mini E3 v3.0', mcu: 'STM32G0B1', drivers: 4, onboardDrivers: true, price: [25, 35], flash: 'STM32G0B1, „8KiB bootloader“, USB.', note: 'Direkter Ersatz für Ender-3-Boards, 4× TMC2209 fest verbaut, nur ein Z-Treiber (zweiter Z-Motor nur parallel).' },
  { id: 'generic-bigtreetech-manta-m5p', name: 'BTT Manta M5P', mcu: 'STM32G0B1', drivers: 5, price: [30, 45], flash: 'STM32G0B1, „8KiB bootloader“, „8 MHz crystal“, USB (PA11/PA12) oder CAN (PD0/PD1).', note: 'Steckplatz für CB1/CM4 – Board und Klipper-Rechner in einem. 5 Treiber-Steckplätze.' },
  { id: 'generic-bigtreetech-skr-3', name: 'BTT SKR 3 / 3 EZ', mcu: 'STM32H743 oder STM32H723', drivers: 5, price: [40, 55], flash: 'Chip prüfen (H743 oder H723), „128KiB bootloader“, „25MHz clock“.', note: '5 Treiber, schneller H7-Chip. Gut für Bettschubser mit zwei Z-Motoren.' },
  { id: 'generic-bigtreetech-manta-m8p-v1.1', name: 'BTT Manta M8P v1.1', mcu: 'STM32G0B1', drivers: 8, price: [55, 75], flash: 'STM32G0B1, „8KiB bootloader“, „8 MHz crystal“, USB (PA11/PA12) oder CAN (PD12/PD13).', note: '8 Treiber plus CB1/CM4-Steckplatz. Passt für CoreXY mit 3–4 Z-Motoren.' },
  { id: 'generic-bigtreetech-octopus-v1.1', name: 'BTT Octopus v1.1', mcu: 'STM32F446 oder STM32F429', drivers: 8, price: [45, 60], flash: 'Chip prüfen: F446 → „32KiB bootloader“, „12MHz crystal“; F429 → „32KiB bootloader“, „8MHz crystal“.', note: '8 Treiber, 4 Heizausgänge. Der Klassiker für Voron 2.4.' },
  { id: 'generic-bigtreetech-octopus-pro-v1.1', name: 'BTT Octopus Pro v1.1', mcu: 'STM32H723', drivers: 8, price: [60, 80], flash: 'STM32H723, „128KiB bootloader“, „25MHz crystal“.', note: 'Wie Octopus, aber H723 und Motorspannung bis 60 V (für TMC5160 HV). Nicht mit Octopus-Konfigs mischen.' },
  { id: 'generic-bigtreetech-octopus-max-ez', name: 'BTT Octopus Max EZ', mcu: 'STM32H723', drivers: 10, price: [80, 110], flash: 'STM32H723, „128KiB bootloader“, „25 MHz crystal“, USB (PA11/PA12) oder CAN (PD0/PD1).', note: '10 EZ-Treiberplätze, viele Lüfter. Für große Drucker und Mehrfach-Z.' },
  { id: 'generic-fysetc-spider', name: 'Fysetc Spider', mcu: 'STM32F446', drivers: 8, price: [40, 55], flash: 'STM32F446, „extra low-level configuration“, „12MHz crystal“. Flash nach 0x08000000.', note: '8 Treiber, Voron-tauglich, günstiger als Octopus.' },
  { id: 'generic-mks-robin-nano-v3', name: 'MKS Robin Nano v3', mcu: 'STM32F407', drivers: 5, price: [30, 45], flash: 'STM32F407, „48KiB bootloader“, „USB for communication“.', note: 'Häufig in Fertigdruckern verbaut. In der Klipper-Vorlage ohne UART-Pins – Treiber laufen standalone.' },
  { id: 'generic-bigtreetech-skr-v1.4', name: 'BTT SKR v1.4 / 1.4 Turbo', mcu: 'LPC1768 / LPC1769', drivers: 5, price: [25, 40], flash: 'LPC1768 bzw. LPC1769 (Turbo).', note: 'Älteres Board, funktioniert gut, aber für Neubauten lieber Manta oder Octopus.' },
];

export const BOARDS: Board[] = META.map((m) => ({ ...m, pins: P[m.id] }));
export const EBB: BoardPins = P['sample-bigtreetech-ebb-canbus-v1.2'];
export const shopLinks = (q: string) => [
  { label: 'Amazon', url: `https://www.amazon.de/s?k=${encodeURIComponent(q)}` },
  { label: 'AliExpress', url: `https://www.aliexpress.com/wholesale?SearchText=${encodeURIComponent(q)}` },
];
