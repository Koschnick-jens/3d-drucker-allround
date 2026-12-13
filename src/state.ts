import type { IndexedMesh, MeshReport } from './mesh/types';
import { PRINTERS, type Printer } from './printers';

export interface Model { index: number; name: string; mesh: IndexedMesh; report: MeshReport; repaired: boolean }

type Fn = () => void;
const listeners = new Set<Fn>();
let model: Model | null = null;
let printerId = localStorageGet('kp-printer') ?? 'p1s';
let materialId: string | null = null;
let rotation: number[] | null = null;

function localStorageGet(k: string) { try { return sessionStorage.getItem(k); } catch { return null; } }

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
  setMaterial(id: string | null) { materialId = id; listeners.forEach((f) => f()); },
  on(f: Fn) { listeners.add(f); },
};

export const printerOptions = (selected: string) =>
  PRINTERS.map((p) => `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${p.name} (${p.volume.join('×')} mm)</option>`).join('');
