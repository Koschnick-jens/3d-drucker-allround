import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import type { IndexedMesh } from './mesh/types';

/**
 * Ein einziger WebGL-Renderer für alle Ansichten: Browser erlauben nur ~16 WebGL-Kontexte.
 * Jede Ansicht hat eine eigene 2D-Zeichenfläche (für Maus und Größe); gezeichnet wird im
 * gemeinsamen Renderer und das Bild hineinkopiert – nur solange die Ansicht sichtbar ist.
 */
let shared: THREE.WebGLRenderer | null = null;
const sharedRenderer = () => {
  if (!shared) { shared = new THREE.WebGLRenderer({ antialias: true }); shared.setPixelRatio(Math.min(devicePixelRatio, 2)); }
  return shared;
};

/** 3D-Vorschau mit Druckbett, Z nach oben wie im Slicer. */
export class Viewer {
  private renderer: { domElement: HTMLCanvasElement };
  private ctx: CanvasRenderingContext2D;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private model = new THREE.Group();
  private plate = new THREE.Group();
  private problems: THREE.LineSegments | null = null;
  private offset = new THREE.Vector3();
  private tc: TransformControls | null = null;
  private tcObj = new THREE.Object3D();
  private tcBusy = false;
  private xrayOn = false;
  private tcCb: ((pos: [number, number, number], n: [number, number, number]) => void) | null = null;

  constructor(private el: HTMLElement) {
    THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
    const cv = document.createElement('canvas');
    cv.style.display = 'block';
    this.renderer = { domElement: cv };
    this.ctx = cv.getContext('2d')!;
    el.appendChild(cv);
    this.scene.background = new THREE.Color(0x1d2127);
    this.camera = new THREE.PerspectiveCamera(40, 1, 1, 5000);
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(300, -350, 280);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x445566, 1.6);
    this.scene.add(this.hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 2.2);
    dir.position.set(200, -300, 500); this.dirLight = dir;
    this.scene.add(dir, this.plate, this.model);
    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();
    const loop = () => { requestAnimationFrame(loop); this.draw(); };
    loop();
  }

  private resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight || 1;
    const pr = Math.min(devicePixelRatio, 2), cv = this.renderer.domElement;
    cv.width = Math.max(1, Math.round(w * pr)); cv.height = Math.max(1, Math.round(h * pr));
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Ein Bild zeichnen – verborgene Ansichten (andere Menüseite) rechnen nicht mit. */
  private draw() {
    const cv = this.renderer.domElement;
    if (!cv.isConnected || cv.offsetParent === null || !this.el.clientWidth) return;
    this.controls.update();
    const r = sharedRenderer();
    const w = this.el.clientWidth, h = this.el.clientHeight || 1;
    const sz = r.getSize(new THREE.Vector2());
    if (sz.x !== w || sz.y !== h) r.setSize(w, h, false);
    r.render(this.scene, this.camera);
    this.ctx.clearRect(0, 0, cv.width, cv.height);
    this.ctx.drawImage(r.domElement, 0, 0, cv.width, cv.height);
  }

  /**
   * Verschiebe-/Dreh-Griff (Gizmo) an einem Punkt. n = Richtung, in die +Z des Griffs zeigt.
   * cb liefert nach jedem Ziehen die neue Lage. null blendet den Griff aus.
   */
  gizmo(at: { pos: [number, number, number]; n: [number, number, number] } | null, mode: 'translate' | 'rotate' = 'translate', cb?: (pos: [number, number, number], n: [number, number, number]) => void) {
    if (!this.tc) {
      this.tc = new TransformControls(this.camera, this.renderer.domElement);
      this.tc.setSize(0.8);
      this.tc.addEventListener('dragging-changed', (e) => {
        const d = (e as unknown as { value: boolean }).value;
        this.controls.enabled = !d;
        if (d) this.tcBusy = true;
        else {
          // Klick-Auswertung nach dem Ziehen kurz sperren
          setTimeout(() => (this.tcBusy = false), 50);
          const p = this.tcObj.position.clone().sub(this.offset);
          const n = new THREE.Vector3(0, 0, 1).applyQuaternion(this.tcObj.quaternion).normalize();
          this.tcCb?.([p.x, p.y, p.z], [n.x, n.y, n.z]);
        }
      });
      this.scene.add(this.tcObj, this.tc.getHelper());
    }
    this.tcCb = cb ?? null;
    if (!at) { this.tc.detach(); this.tc.getHelper().visible = false; return; }
    this.tcObj.position.set(at.pos[0], at.pos[1], at.pos[2]).add(this.offset);
    this.tcObj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...at.n).normalize());
    this.tc.setMode(mode);
    this.tc.setSpace(mode === 'rotate' ? 'local' : 'world');
    this.tc.attach(this.tcObj);
    this.tc.getHelper().visible = true;
  }

  /** Rechtsklick auf das Modell: Punkt, Normale und Bildschirmposition (für ein Kontextmenü). */
  onContext(cb: (pos: [number, number, number], n: [number, number, number], x: number, y: number) => void) {
    const dom = this.renderer.domElement;
    dom.addEventListener('contextmenu', (e) => {
      const target = this.model.children[0];
      if (!target) return;
      e.preventDefault();
      const r = dom.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
      const hit = ray.intersectObject(target, false)[0];
      if (!hit || !hit.face) return;
      const p = hit.point.clone().sub(this.offset), n = hit.face.normal.clone();
      if (n.dot(ray.ray.direction) > 0) n.negate();
      cb([p.x, p.y, p.z], [n.x, n.y, n.z], e.clientX - r.left, e.clientY - r.top);
    });
  }

  /** Linienzüge (Paare von Punkten) im Modellsystem, z. B. Messkonturen. */
  addLines(segs: Float32Array, color: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(segs, 3));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, depthTest: false }));
    l.position.copy(this.offset);
    l.renderOrder = 13;
    this.model.add(l);
  }

  /** Wie onPick, liefert zusätzlich die Dreiecksnummer und die gedrückten Zusatztasten. */
  onPickTri(cb: (tri: number, pos: [number, number, number], n: [number, number, number], ev: PointerEvent) => void) {
    const dom = this.renderer.domElement;
    let down: [number, number] | null = null;
    dom.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
    dom.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const target = this.model.children[0];
      if (!target) return;
      const r = dom.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
      const hit = ray.intersectObject(target, false)[0];
      if (!hit || !hit.face || hit.faceIndex == null) return;
      const p = hit.point.clone().sub(this.offset), n = hit.face.normal.clone();
      cb(hit.faceIndex, [p.x, p.y, p.z], [n.x, n.y, n.z], e);
    });
  }

  /** Färbt ausgewählte Dreiecke blau, ohne die Geometrie neu aufzubauen. */
  paint(sel: Uint8Array | null) {
    const m = this.model.children[0] as THREE.Mesh | undefined;
    if (!m) return;
    const col = m.geometry.getAttribute('color') as THREE.BufferAttribute;
    const a = col.array as Float32Array;
    const nt = a.length / 9;
    for (let t = 0; t < nt; t++) {
      const on = sel && sel[t];
      const r = on ? 0.25 : 0.85, g = on ? 0.55 : 0.66, b = on ? 0.95 : 0.25;
      for (let k = 0; k < 3; k++) { const o = (t * 3 + k) * 3; a[o] = r; a[o + 1] = g; a[o + 2] = b; }
    }
    col.needsUpdate = true;
  }

  /** Färbt jedes Dreieck nach einer Funktion ein (null = Grundfarbe), ohne die Geometrie neu aufzubauen. */
  paintBy(color: (tri: number) => [number, number, number] | null) {
    const m = this.model.children[0] as THREE.Mesh | undefined;
    if (!m) return;
    const col = m.geometry.getAttribute('color') as THREE.BufferAttribute;
    const a = col.array as Float32Array;
    const nt = a.length / 9;
    for (let t = 0; t < nt; t++) {
      const c = color(t) ?? [0.85, 0.66, 0.25];
      for (let k = 0; k < 3; k++) { const o = (t * 3 + k) * 3; a[o] = c[0]; a[o + 1] = c[1]; a[o + 2] = c[2]; }
    }
    col.needsUpdate = true;
  }

  /** Entfernt Hilfskörper (Overlays) wieder, das Modell bleibt. */
  clearOverlays() {
    while (this.model.children.length > 1) this.model.remove(this.model.children[this.model.children.length - 1]);
  }

  /** Klick auf die Modelloberfläche (ohne Ziehen): Punkt und Flächennormale in Modellkoordinaten. */
  onPick(cb: (pos: [number, number, number], n: [number, number, number]) => void) {
    const dom = this.renderer.domElement;
    let down: [number, number] | null = null;
    dom.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
    dom.addEventListener('pointerup', (e) => {
      if (e.button !== 0 || this.tcBusy || (this.tc && this.tc.axis)) return;
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const target = this.model.children[0];
      if (!target) return;
      const r = dom.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
      const hit = ray.intersectObject(target, false)[0];
      if (!hit || !hit.face) return;
      const p = hit.point.clone().sub(this.offset), n = hit.face.normal.clone();
      if (n.dot(ray.ray.direction) > 0) n.negate();
      cb([p.x, p.y, p.z], [n.x, n.y, n.z]);
    });
  }

  setPlate(size: [number, number, number]) {
    this.plate.clear();
    const [w, d] = size;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color: 0x2b3138, roughness: 0.9 }));
    plane.position.z = -0.05;
    this.plate.add(plane);
    const grid = new THREE.GridHelper(Math.max(w, d), Math.round(Math.max(w, d) / 10), 0x4a525c, 0x353b43);
    grid.rotation.x = Math.PI / 2;
    this.plate.add(grid);
    const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(...size)), new THREE.LineBasicMaterial({ color: 0x3d6b8c, transparent: true, opacity: 0.35 }));
    box.position.z = size[2] / 2;
    this.plate.add(box);
  }

  /** Zusätzliche, halbtransparente Körper (Modifier, Erzwinger) im selben Koordinatensystem wie das Modell. */
  addOverlay(meshes: IndexedMesh[], color: number, opacity = 0.35, depthTest = false) {
    for (const m of meshes) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest }));
      mesh.position.copy(this.offset);
      mesh.renderOrder = 5;
      this.model.add(mesh);
    }
  }

  addPoints(pts: Float32Array, color: number, size = 8) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ color, size, sizeAttenuation: false, depthTest: false }));
    p.position.copy(this.offset);
    p.renderOrder = 12;
    this.model.add(p);
  }

  /** Färbt Dreiecke frei ein: Liste aus [Dreiecke, Farbe]. */
  showColored(mesh: IndexedMesh, groups: [Uint32Array, [number, number, number]][], recenter = true) {
    this.show(mesh, undefined, undefined, recenter);
    const m = this.model.children[0] as THREE.Mesh;
    const col = m.geometry.getAttribute('color') as THREE.BufferAttribute;
    for (const [tris, c] of groups) for (const t of tris) for (let k = 0; k < 3; k++) col.setXYZ(t * 3 + k, c[0], c[1], c[2]);
    col.needsUpdate = true;
  }

  /** Röntgenansicht: Modell halbdurchsichtig, Innenteile (Overlays) bleiben sichtbar. */
  xray(on: boolean) {
    this.xrayOn = on;
    const m = this.model.children[0] as THREE.Mesh | undefined;
    if (m) this.applyXray(m);
    for (const c of this.model.children) if (c.userData.solid) this.applyXray(c as THREE.Mesh);
  }
  private hemi!: THREE.HemisphereLight;
  private dirLight!: THREE.DirectionalLight;
  private glowLights: THREE.PointLight[] = [];
  /**
   * „Licht an“: dunkle Szene, Figur leuchtet von innen. Grobe Näherung für lichtdurchlässiges Filament:
   * Helligkeit je Punkt fällt mit dem Abstand zur Lichtquelle (Streulänge L) und mit der Wandstärke (Dämpfung).
   */
  glow(on: { sources: { pos: [number, number, number]; power: number; color: number }[]; spread: number; trans: number; tint: number } | null) {
    for (const l of this.glowLights) this.scene.remove(l);
    this.glowLights = [];
    const targets = this.model.children.filter((c, i) => (i === 0 || c.userData.solid) && (c as THREE.Mesh).isMesh) as THREE.Mesh[];
    if (!on) {
      this.scene.background = new THREE.Color(0x1d2127); this.hemi.intensity = 1.6; this.dirLight.intensity = 2.2;
      for (const m of targets) if (m.userData.litMat) {
        const g = m.geometry as THREE.BufferGeometry;
        if (m.userData.litCol) g.setAttribute('color', m.userData.litCol); else g.deleteAttribute('color');
        m.material = m.userData.litMat; delete m.userData.litMat; delete m.userData.litCol;
      }
      return;
    }
    this.scene.background = new THREE.Color(0x07080a); this.hemi.intensity = 0.05; this.dirLight.intensity = 0.04;
    const tint = new THREE.Color(on.tint);
    for (const m of targets) {
      const g = m.geometry as THREE.BufferGeometry, pos = g.getAttribute('position') as THREE.BufferAttribute, nrm = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
      const col = new Float32Array(pos.count * 3);
      const cs = on.sources.map((s) => ({ p: s.pos, k: s.power, c: new THREE.Color(s.color) }));
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        let r = 0, gg = 0, b = 0;
        for (const s of cs) {
          const dx = x - s.p[0], dy = y - s.p[1], dz = z - s.p[2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-3;
          // Licht trifft die Wand von innen: Flächen, die von der Quelle weg nach außen zeigen, leuchten am stärksten
          let facing = 1; if (nrm) facing = 0.55 + 0.45 * Math.max(0, (nrm.getX(i) * dx + nrm.getY(i) * dy + nrm.getZ(i) * dz) / d);
          const e = s.k * on.trans * facing * Math.exp(-d / on.spread) / (1 + (d / (on.spread * 1.5)) ** 2);
          r += e * s.c.r; gg += e * s.c.g; b += e * s.c.b;
        }
        const t = (v: number) => 1 - Math.exp(-v * 2.2); // weich begrenzen
        col[i * 3] = 0.03 + t(r) * tint.r; col[i * 3 + 1] = 0.03 + t(gg) * tint.g; col[i * 3 + 2] = 0.035 + t(b) * tint.b;
      }
      if (!m.userData.litMat) { m.userData.litMat = m.material; m.userData.litCol = g.getAttribute('color') ?? null; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      m.material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    }
    for (const s of on.sources.slice(0, 4)) {
      const L = new THREE.PointLight(s.color, 400 * s.power, 0, 2);
      L.position.set(s.pos[0], s.pos[1], s.pos[2]).add(this.offset);
      this.scene.add(L); this.glowLights.push(L);
    }
  }
  /** Festes (gedrucktes) Teil zusätzlich zum Hauptmodell, folgt der Röntgen-Ansicht. */
  addSolid(m: IndexedMesh, color = 0xd9a840) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
    g.setIndex(new THREE.BufferAttribute(m.indices, 1));
    const ng = g.toNonIndexed(); ng.computeVertexNormals();
    const mesh = new THREE.Mesh(ng, new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.05, side: THREE.DoubleSide }));
    mesh.userData.solid = true;
    mesh.position.copy(this.offset);
    this.applyXray(mesh);
    this.model.add(mesh);
  }
  /** Hauptmodell ein-/ausblenden (Klicks treffen es weiterhin). */
  setMainVisible(v: boolean) { const m = this.model.children[0]; if (m) m.visible = v; }
  /** Beschriftung im 3D-Bild (immer sichtbar, feste Bildschirmgröße). */
  addLabel(text: string, pos: [number, number, number], color = '#ffffff') {
    const cv = document.createElement('canvas'), ctx = cv.getContext('2d')!;
    const fs = 44; ctx.font = `600 ${fs}px system-ui, sans-serif`;
    const tw = Math.ceil(ctx.measureText(text).width) + 28;
    cv.width = tw; cv.height = fs + 22;
    ctx.font = `600 ${fs}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(15,18,24,0.78)'; ctx.beginPath(); ctx.roundRect(0, 0, cv.width, cv.height, 14); ctx.fill();
    ctx.fillStyle = color; ctx.textBaseline = 'middle'; ctx.fillText(text, 14, cv.height / 2 + 2);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false }));
    const h = 0.021; sp.scale.set((h * cv.width) / cv.height, h, 1);
    sp.center.set(0.5, -0.2);
    sp.position.set(pos[0], pos[1], pos[2]).add(this.offset);
    sp.renderOrder = 30;
    this.model.add(sp);
  }
  private applyXray(m: THREE.Mesh) {
    const mat = m.material as THREE.MeshStandardMaterial;
    mat.transparent = this.xrayOn; mat.opacity = this.xrayOn ? 0.22 : 1; mat.depthWrite = !this.xrayOn;
    mat.needsUpdate = true;
  }

  show(mesh: IndexedMesh, problemLines?: Float32Array, flippedTris?: Uint32Array, recenter = true, blueTris?: Uint32Array) {
    this.model.clear();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
    g.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
    g.computeBoundingBox();
    const bb = g.boundingBox!;
    if (recenter) this.offset.set(-(bb.min.x + bb.max.x) / 2, -(bb.min.y + bb.max.y) / 2, -bb.min.z);
    // Fehlerhafte Dreiecke rot einfärben
    const ng = g.toNonIndexed();
    ng.computeVertexNormals();
    const colors = new Float32Array(ng.attributes.position.count * 3).fill(0.85);
    for (let i = 0; i < colors.length; i += 3) { colors[i] = 0.85; colors[i + 1] = 0.66; colors[i + 2] = 0.25; }
    if (blueTris) for (const t of blueTris) for (let k = 0; k < 3; k++) colors.set([0.25, 0.55, 0.95], (t * 3 + k) * 3);
    if (flippedTris) for (const t of flippedTris) for (let k = 0; k < 3; k++) colors.set([0.9, 0.15, 0.15], (t * 3 + k) * 3);
    ng.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const m = new THREE.Mesh(ng, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide }));
    this.applyXray(m);
    m.position.copy(this.offset);
    this.model.add(m);
    if (problemLines && problemLines.length) {
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.BufferAttribute(problemLines, 3));
      this.problems = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xff2d2d, depthTest: false }));
      this.problems.renderOrder = 10;
      this.problems.position.copy(this.offset);
      this.model.add(this.problems);
      // Marker, damit auch einzelne Kanten in großen Modellen sichtbar sind
      const n = problemLines.length / 6;
      const mid = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) mid[i * 3 + k] = (problemLines[i * 6 + k] + problemLines[i * 6 + 3 + k]) / 2;
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', new THREE.BufferAttribute(mid, 3));
      const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xff2d2d, size: 7, sizeAttenuation: false, depthTest: false }));
      pts.renderOrder = 11;
      pts.position.copy(this.offset);
      this.model.add(pts);
    }
    if (recenter) {
      const s = bb.getSize(new THREE.Vector3());
      const r = Math.max(s.x, s.y, s.z);
      this.controls.target.set(0, 0, s.z / 2);
      this.camera.position.set(r * 1.3, -r * 1.6, r * 1.2 + s.z / 2);
    }
    g.dispose();
  }
}
