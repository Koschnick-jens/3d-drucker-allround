/** Indizierte Dreiecksnetz-Darstellung, wie sie zwischen Worker und UI ausgetauscht wird. */
export interface IndexedMesh {
  positions: Float32Array; // xyz je Vertex
  indices: Uint32Array; // 3 je Dreieck
}

export interface MeshReport {
  triangles: number;
  vertices: number;
  bbox: { min: [number, number, number]; max: [number, number, number]; size: [number, number, number] };
  volume: number; // mm³ (Betrag)
  area: number; // mm²
  shells: number;
  boundaryEdges: number; // offene Kanten (Löcher)
  nonManifoldEdges: number; // Kanten mit >2 Flächen
  flippedEdges: number; // Kanten, an denen die Orientierung wechselt
  invertedShells: number; // Shells mit negativem Volumen (komplett umgedreht)
  degenerateTriangles: number;
  duplicateTriangles: number;
  holes: number; // geschlossene Randschleifen
  overhangArea: number; // mm² mit Überhang > 45°
  watertight: boolean;
  /** Problem-Kanten als Linienpaare (xyz,xyz) zum Einfärben in der Vorschau */
  problemLines: Float32Array;
  /** Dreiecke mit Orientierungsfehler */
  flippedTris: Uint32Array;
}

export type Issue = { level: 'ok' | 'warn' | 'error'; text: string };
