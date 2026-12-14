import * as THREE from 'three';
import type { IndexedMesh } from '../mesh/types';

let renderer: THREE.WebGLRenderer | null = null;
const SIZE = 256;

/** Kleines Vorschaubild (WebP/PNG) aus einem Dreiecksnetz, Blick schräg von vorne wie im Slicer. */
export async function renderThumb(meshes: IndexedMesh[]): Promise<Blob | undefined> {
  try {
    renderer ??= new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
    renderer.setSize(SIZE, SIZE, false);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1d2127);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
    const dir = new THREE.DirectionalLight(0xffffff, 2.2);
    dir.position.set(1, -1.5, 2.5);
    scene.add(dir);
    const mat = new THREE.MeshStandardMaterial({ color: 0x3fcf7f, roughness: 0.6, metalness: 0.05, side: THREE.DoubleSide });
    const group = new THREE.Group();
    const geos: THREE.BufferGeometry[] = [];
    for (const m of meshes) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      g.computeVertexNormals();
      geos.push(g);
      group.add(new THREE.Mesh(g, mat));
    }
    scene.add(group);
    const box = new THREE.Box3().setFromObject(group);
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1);
    const cam = new THREE.PerspectiveCamera(35, 1, r / 100, r * 20);
    cam.up.set(0, 0, 1);
    const d = r / Math.sin(THREE.MathUtils.degToRad(35 / 2)) * 1.05;
    cam.position.copy(c).add(new THREE.Vector3(0.55, -0.85, 0.6).normalize().multiplyScalar(d));
    cam.lookAt(c);
    renderer.render(scene, cam);
    const blob = await new Promise<Blob | null>((res) => renderer!.domElement.toBlob(res, 'image/webp', 0.85));
    geos.forEach((g) => g.dispose());
    mat.dispose();
    return blob ?? undefined;
  } catch {
    return undefined;
  }
}

/** Außenmaße in mm */
export function bboxSize(meshes: IndexedMesh[]): [number, number, number] {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const m of meshes) {
    const p = m.positions;
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { const v = p[i + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
  }
  return [0, 1, 2].map((k) => Math.round((mx[k] - mn[k]) * 10) / 10) as [number, number, number];
}
