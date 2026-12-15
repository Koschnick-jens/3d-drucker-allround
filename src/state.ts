import type { IndexedMesh, MeshReport } from './mesh/types';
import { PRINTERS, type Printer } from './printers';

export interface Model {
  index: number; name: string; mesh: IndexedMesh; report: MeshReport; repaired: boolean;
  /** Negativteile der 3MF (eingeschaltet, mit eingestellter Größe), z. B. vorbereitete Öffnungen für eine Fassung */
  negatives?: { name: string; mesh: IndexedMesh }[];
  /** Namen der Objekte der geladenen Datei, die in diesem Modell nicht stecken (andere Platten/Objekte) */
  siblings?: string[];
}

type Fn = () => void;
const listeners = new Set<Fn>();
let model: Model | null = null;
let printerId = localStorageGet('kp-printer') ?? 'p1s';
let materialId: string | null = localGet('kp-material');
let rotation: number[] | null = null;

function localStorageGet(k: string) { try { return sessionStorage.getItem(k); } catch { return null; } }
function localGet(k: string) { try { return localStorage.getItem(k); } catch { return null; } }

/** Gemeinsamer Zustand aller Module: aktuelles Modell, Drucker, gewähltes Material. */
export const store = {
  get model() { return model; },
  setModel(m: Model) { model = m; rotation = null; listeners.forEach((f) => f()); },
  /** Vom Einsatzzweck gewählte Ausrichtung (3x3) – Stützen und Infill rechnen damit weiter. */
  get rotation() { return rotation; },
  setRotation(r: number[] | null) { rotation = r; },
  get printer(): Printer { return PRINTERS.find((p) => p.id === printerId) ?? PRINTERS[0]; },
  setPrinter(id: string) { printerId = id; try { sessionStorage.setItem('kp-printer', id); } catch { /* egal */ } listeners.forEach((f) => f()); },
  get materialId() { return materialId; },
  /** Eigenes Filament/Harz (null = Empfehlung verwenden). Bleibt im Browser gespeichert. */
  setMaterial(id: string | null) { materialId = id; try { if (id) localStorage.setItem('kp-material', id); else localStorage.removeItem('kp-material'); } catch { /* egal */ } listeners.forEach((f) => f()); },
  on(f: Fn) { listeners.add(f); },
};

export const printerOptions = (selected: string) =>
  PRINTERS.map((p) => `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${p.name} (${p.volume.join('×')} mm)</option>`).join('');
