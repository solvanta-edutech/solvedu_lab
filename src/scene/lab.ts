// Three.js lab bench. Draws what the engine says; holds no chemistry of its own.
// Kept light so it runs on modest phones: no shadows, no ray tracing, capped pixel ratio.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Item, Readings } from "../engine/types";
import { buildRoom as buildLabRoom, type InfoKey } from "./room";
import { assetUrl, recordFor } from "../data/inventory";

/** Inventory GLBs are in metres; the bench is drawn at 1 unit ≈ 0.25 m so bottles stay readable on phones. */
const MODEL_SCALE = 4;
const loader = new GLTFLoader();

const BEAKER_POS = new THREE.Vector3(0, 0, 0.55);
/** Bench spot (right-hand end) where a bottle fetched from the stockroom stands. */
const STOCK_SLOT = new THREE.Vector3(2.05, 0, -0.35);
const BEAKER_R = 0.42;
const BEAKER_H = 0.8;
const MAX_LIQUID_H = 0.72; // at 250 mL

interface PourAnim {
  group: THREE.Group;
  home: THREE.Vector3;
  t: number;
  poured: boolean;
  onPour: () => void;
  resolve: () => void;
  color: string;
  liquid: boolean;
}

function labelTexture(text: string) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 96;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fffdf6";
  g.fillRect(0, 0, 256, 96);
  g.strokeStyle = "#6b6b6b";
  g.lineWidth = 4;
  g.strokeRect(2, 2, 252, 92);
  g.fillStyle = "#1d1d1f";
  g.font = "bold 30px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 128, 50, 236);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class LabScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private bottles = new Map<string, THREE.Group>();
  private homes = new Map<string, THREE.Vector3>();
  private selectedId: string | null = null;
  private beaker!: THREE.Group;
  private liquid!: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial>;
  private stream!: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private bubbles!: THREE.InstancedMesh;
  private bubbleState: { alive: boolean; x: number; y: number; z: number; v: number }[] = [];
  private bubbleAcc = 0;
  private precip!: THREE.InstancedMesh;
  private precipState: { x: number; y: number; z: number; rest: number }[] = [];
  private precipShown = 0;
  private ribbon!: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  private chips!: THREE.InstancedMesh;
  private copper!: THREE.Mesh;
  private anim: PourAnim | null = null;
  private dummy = new THREE.Object3D();
  private downAt = { x: 0, y: 0 };
  private ring!: THREE.Mesh;
  private wall!: THREE.Mesh;
  private infoObjs: THREE.Object3D[] = [];
  private burner = new THREE.Group();
  /** Camera move in progress (label close-up or back to the bench view). */
  private camTween: { from: [THREE.Vector3, THREE.Vector3]; to: [THREE.Vector3, THREE.Vector3]; t: number } | null = null;
  private benchView: [THREE.Vector3, THREE.Vector3] | null = null;
  private flame = new THREE.Group();
  private flameLight = new THREE.PointLight("#ffb347", 0, 2.2);

  constructor(
    private host: HTMLElement,
    items: Item[],
    private onPick: (id: string) => void,
    private onBeaker: () => void,
    private onInfo: (key: InfoKey) => void = () => {},
    private onBurner: () => void = () => {},
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color("#e9eef3");
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 50);
    this.camera.position.set(0, 2.5, 5.0);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.6, -0.3);
    this.controls.enablePan = false;
    this.controls.minDistance = 1.4; // pinch/scroll in to read labels on the shelf
    this.controls.maxDistance = 7;
    this.controls.maxPolarAngle = 1.45;
    this.controls.minAzimuthAngle = -1;
    this.controls.maxAzimuthAngle = 1;
    this.controls.enableDamping = true;

    this.buildRoom();
    this.buildBeaker();
    this.buildShelf(items);
    this.buildBurner();
    this.bindPointer();
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  private buildRoom() {
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#b9a58e", 1.6));
    const sun = new THREE.DirectionalLight("#ffffff", 1.4);
    sun.position.set(2, 5, 3);
    this.scene.add(sun);

    const bench = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 0.3, 3.4),
      new THREE.MeshStandardMaterial({ color: "#2f3b44", roughness: 0.55 }),
    );
    bench.position.set(0, -0.15, -0.1);
    this.scene.add(bench);

    this.wall = new THREE.Mesh(new THREE.PlaneGeometry(14, 7), new THREE.MeshStandardMaterial({ color: "#f4f6f8" }));
    this.wall.position.set(0, 3, -1.8);
    this.scene.add(this.wall);

    // Tiled splashback strip
    const tiles = new THREE.Mesh(
      new THREE.PlaneGeometry(7.2, 1.4),
      new THREE.MeshStandardMaterial({ color: "#d8e4ec", roughness: 0.4 }),
    );
    tiles.position.set(0, 0.7, -1.79);
    this.scene.add(tiles);

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.27, 40),
      new THREE.MeshBasicMaterial({ color: "#2f7fe0", transparent: true, opacity: 0.85 }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.005;
    this.ring.visible = false;
    this.scene.add(this.ring);

    this.infoObjs = buildLabRoom(this.scene, this.wall);
  }

  private buildBeaker() {
    const g = new THREE.Group();
    g.position.copy(BEAKER_POS);
    const glass = new THREE.MeshStandardMaterial({
      color: "#cfe8ff",
      transparent: true,
      opacity: 0.22,
      roughness: 0.05,
      metalness: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(BEAKER_R + 0.02, BEAKER_R, BEAKER_H, 48, 1, true), glass);
    wall.position.y = BEAKER_H / 2;
    const base = new THREE.Mesh(new THREE.CircleGeometry(BEAKER_R, 48), glass);
    base.rotation.x = -Math.PI / 2;
    base.position.y = 0.003;
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(BEAKER_R + 0.02, 0.008, 8, 48),
      new THREE.MeshStandardMaterial({ color: "#e6f3ff", transparent: true, opacity: 0.6 }),
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = BEAKER_H;
    // Graduation marks every 50 mL
    const marks = new THREE.Group();
    for (let i = 1; i <= 5; i++) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.006, 0.004),
        new THREE.MeshBasicMaterial({ color: "#5d7a94" }),
      );
      m.position.set(0, (MAX_LIQUID_H * i) / 5, BEAKER_R + 0.012);
      marks.add(m);
    }
    g.add(wall, base, rim, marks);

    const liquidGeo = new THREE.CylinderGeometry(BEAKER_R - 0.012, BEAKER_R - 0.012, 1, 48);
    liquidGeo.translate(0, 0.5, 0);
    this.liquid = new THREE.Mesh(
      liquidGeo,
      new THREE.MeshStandardMaterial({ color: "#dff1ff", transparent: true, opacity: 0.35, roughness: 0.1, depthWrite: false }),
    );
    this.liquid.position.y = 0.006;
    this.liquid.visible = false;
    g.add(this.liquid);

    this.ribbon = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.012, 0.05),
      new THREE.MeshStandardMaterial({ color: "#b9bcc2", metalness: 0.6, roughness: 0.35 }),
    );
    this.ribbon.position.set(-0.08, 0.02, 0.05);
    this.ribbon.rotation.y = 0.4;
    this.ribbon.visible = false;
    g.add(this.ribbon);

    this.copper = new THREE.Mesh(
      new THREE.CircleGeometry(0.12, 24),
      new THREE.MeshStandardMaterial({ color: "#9a4f24", roughness: 0.9 }),
    );
    this.copper.rotation.x = -Math.PI / 2;
    this.copper.position.set(0.05, 0.012, -0.05);
    this.copper.visible = false;
    g.add(this.copper);

    this.chips = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(0.05, 0),
      new THREE.MeshStandardMaterial({ color: "#f2efe8", roughness: 0.9 }),
      16,
    );
    this.chips.count = 0;
    g.add(this.chips);

    this.bubbles = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.02, 8, 6),
      new THREE.MeshStandardMaterial({ color: "#ffffff", transparent: true, opacity: 0.8 }),
      90,
    );
    for (let i = 0; i < 90; i++) this.bubbleState.push({ alive: false, x: 0, y: 0, z: 0, v: 0 });
    this.bubbles.count = 90;
    g.add(this.bubbles);

    this.precip = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.012, 6, 4),
      new THREE.MeshStandardMaterial({ color: "#8ec5f0", roughness: 1 }),
      220,
    );
    this.precip.count = 0;
    g.add(this.precip);

    const tag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.16),
      new THREE.MeshBasicMaterial({ map: labelTexture("Beaker 250 mL") }),
    );
    tag.position.set(0, 0.004, BEAKER_R + 0.3);
    tag.rotation.x = -Math.PI / 2;
    g.add(tag);

    g.userData.isBeaker = true;
    this.beaker = g;
    this.scene.add(g);

    const streamGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 8);
    streamGeo.translate(0, -0.5, 0);
    this.stream = new THREE.Mesh(streamGeo, new THREE.MeshBasicMaterial({ color: "#dff1ff", transparent: true, opacity: 0.7 }));
    this.stream.visible = false;
    this.scene.add(this.stream);
  }

  private buildShelf(items: Item[]) {
    // Two-tier shelf behind the beaker: 4 items per tier keeps the bench narrow enough for phones.
    const wood = new THREE.MeshStandardMaterial({ color: "#c8a77e", roughness: 0.8 });
    const tiers = [
      { y: 0.5, z: -1.0 },
      { y: 1.32, z: -1.45 },
    ];
    for (const tier of tiers) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.06, 0.5), wood);
      plank.position.set(0, tier.y - 0.03, tier.z);
      this.scene.add(plank);
      for (const side of [-2.3, 2.3]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, tier.y, 0.5), wood);
        leg.position.set(side, tier.y / 2 - 0.03, tier.z);
        this.scene.add(leg);
      }
    }
    // Slots: five per shelf tier, and a row on the bench in front of the shelf for solids.
    const tierXs = [-1.84, -0.92, 0, 0.92, 1.84];
    const benchXs = [-1.95, -1.3, 1.55];
    const used = { lower: 0, upper: 0, bench: 0, stock: 0 };
    items.forEach((item, i) => {
      const g = new THREE.Group();
      const where = item.shelf ?? (i < 5 ? "lower" : "upper");
      const n = used[where]++;
      const home =
        where === "stock"
          ? STOCK_SLOT.clone()
          : where === "bench"
            ? new THREE.Vector3(benchXs[n % benchXs.length], 0, -0.35)
            : new THREE.Vector3(tierXs[n % 5], tiers[where === "lower" ? 0 : 1].y, tiers[where === "lower" ? 0 : 1].z);
      // Stockroom bottles stay hidden (and unloaded) until fetched with showStock().
      if (where === "stock") g.visible = false;
      g.position.copy(home);
      const glass = new THREE.MeshStandardMaterial({
        color: item.color,
        transparent: true,
        opacity: item.kind === "liquid" ? 0.85 : 0.9,
        roughness: 0.25,
      });
      let h: number;
      let r: number;
      const rec = recordFor(item);
      if (rec) {
        // Real container from the inventory. A faint stand-in shows until the GLB loads.
        h = 0.6;
        r = 0.16;
        const ghost = new THREE.Mesh(
          new THREE.CylinderGeometry(r, r, h, 20),
          new THREE.MeshStandardMaterial({ color: "#dfe6ec", transparent: true, opacity: 0.35 }),
        );
        ghost.position.y = h / 2;
        g.add(ghost);
        // Served as self-contained glTF JSON (same model as the GLB in the asset bundle).
        const url = assetUrl(rec.asset_3d.file.replace(/\.glb$/, ".gltf.json"));
        if (where === "stock") g.userData.pendingModel = () => this.loadModel(g, ghost, url);
        else this.loadModel(g, ghost, url);
      } else if (item.kind === "solid") {
        h = 0.32;
        r = 0.2;
        const jar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 28), glass);
        jar.position.y = h / 2;
        const lid = new THREE.Mesh(
          new THREE.CylinderGeometry(0.21, 0.21, 0.06, 28),
          new THREE.MeshStandardMaterial({ color: "#2c3e50" }),
        );
        lid.position.y = h + 0.03;
        g.add(jar, lid);
      } else if (item.kind === "indicator") {
        h = 0.3;
        r = 0.11;
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.1, r, h, 20), glass);
        b.position.y = h / 2;
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), new THREE.MeshStandardMaterial({ color: "#c0392b" }));
        bulb.position.y = h + 0.1;
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 8), new THREE.MeshStandardMaterial({ color: "#eeeeee" }));
        tube.position.y = h + 0.03;
        g.add(b, tube, bulb);
      } else {
        h = 0.5;
        r = 0.17;
        const b = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 28), glass);
        b.position.y = h / 2;
        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.15, 0.1, 20), glass);
        neck.position.y = h + 0.05;
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.07, 20), new THREE.MeshStandardMaterial({ color: "#1f2d3a" }));
        cap.position.y = h + 0.13;
        g.add(b, neck, cap);
      }
      // Label stuck on the front of the container (inventory bottles carry their own GHS label)
      if (!rec) {
        const label = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.165), new THREE.MeshBasicMaterial({ map: labelTexture(item.label) }));
        label.position.set(0, h * 0.45, r + 0.012);
        g.add(label);
      }
      g.userData.itemId = item.id;
      g.userData.height = h;
      this.bottles.set(item.id, g);
      this.homes.set(item.id, home);
      this.scene.add(g);
    });
  }

  /**
   * Put one stockroom bottle in the stock slot on the bench (null clears the slot).
   * Its model is fetched the first time it is shown, so the stockroom costs nothing until used.
   */
  showStock(id: string | null) {
    for (const [bid, g] of this.bottles) {
      if (!this.isStock(bid)) continue;
      const show = bid === id;
      g.visible = show;
      if (show && g.userData.pendingModel) {
        const load = g.userData.pendingModel as () => void;
        delete g.userData.pendingModel;
        load();
      }
    }
  }

  private isStock(id: string) {
    return this.homes.get(id)?.equals(STOCK_SLOT) ?? false;
  }

  /** Bunsen burner beside the beaker. Tap it to light or turn it off. */
  private buildBurner() {
    const metal = new THREE.MeshStandardMaterial({ color: "#9aa3ab", metalness: 0.7, roughness: 0.35 });
    const dark = new THREE.MeshStandardMaterial({ color: "#2b2f33", roughness: 0.6 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.05, 28), dark);
    base.position.y = 0.025;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.52, 20), metal);
    barrel.position.y = 0.31;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.07, 20), metal);
    collar.position.y = 0.13;
    const inlet = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.18, 12), metal);
    inlet.rotation.z = Math.PI / 2;
    inlet.position.set(0.11, 0.09, 0);
    const hose = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.2, 0.09, 0), new THREE.Vector3(0.45, 0.03, -0.1), new THREE.Vector3(0.7, 0.03, -0.5),
      ]), 20, 0.022, 10),
      new THREE.MeshStandardMaterial({ color: "#c0392b", roughness: 0.8 }),
    );
    // Flame: pale blue inner cone inside a fainter outer cone (roaring blue flame, air hole open).
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.12, 16, 1, true), new THREE.MeshBasicMaterial({ color: "#3d7bff", transparent: true, opacity: 0.85, depthWrite: false }));
    inner.position.y = 0.06;
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.26, 16, 1, true), new THREE.MeshBasicMaterial({ color: "#8fb8ff", transparent: true, opacity: 0.35, depthWrite: false }));
    outer.position.y = 0.13;
    this.flame.add(inner, outer);
    this.flame.position.y = 0.57;
    this.flame.visible = false;
    this.flameLight.position.y = 0.75;
    this.burner.add(base, barrel, collar, inlet, hose, this.flame, this.flameLight);
    this.burner.position.set(1.2, 0, 0.55);
    this.burner.userData.isBurner = true;
    this.scene.add(this.burner);
  }

  /** Fly the camera to a bottle's front label (true when a close-up started). */
  focusLabel(id: string): boolean {
    const g = this.bottles.get(id);
    if (!g || this.busy) return false;
    if (!this.benchView) this.benchView = [this.camera.position.clone(), this.controls.target.clone()];
    const box = new THREE.Box3().setFromObject(g);
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const labelY = box.min.y + size.y * 0.38; // labels sit in the lower part of the body
    const target = new THREE.Vector3(c.x, labelY, c.z);
    const dist = Math.max(0.55, size.y * 1.05 + 0.25);
    this.controls.minDistance = 0.3;
    this.startTween(new THREE.Vector3(c.x, labelY + 0.05, c.z + dist), target);
    return true;
  }

  /** Return from a label close-up to the bench view. */
  unfocusLabel() {
    if (!this.benchView) return;
    const [pos, target] = this.benchView;
    this.benchView = null;
    this.startTween(pos, target, () => (this.controls.minDistance = 1.4));
  }

  get labelFocused() {
    return this.benchView !== null;
  }

  private tweenDone?: () => void;
  private startTween(pos: THREE.Vector3, target: THREE.Vector3, done?: () => void) {
    this.camTween = { from: [this.camera.position.clone(), this.controls.target.clone()], to: [pos, target], t: 0 };
    this.tweenDone = done;
  }

  setBurner(on: boolean) {
    this.flame.visible = on;
    this.flameLight.intensity = on ? 0.6 : 0;
  }

  /** Swap the stand-in for the real bottle model once it has loaded. */
  private loadModel(g: THREE.Group, ghost: THREE.Mesh, url: string) {
    loader.load(
      url,
      (gltf) => {
        const model = gltf.scene;
        model.scale.setScalar(MODEL_SCALE);
        const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
        model.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (m?.map) {
            // Labels are 4096 px wide: anisotropic filtering keeps small print sharp at an angle.
            m.map.anisotropy = maxAniso;
            m.map.needsUpdate = true;
          }
          if (m && m.transparent) {
            m.depthWrite = false; // glass and liquid: avoid sorting artefacts
            (o as THREE.Mesh).renderOrder = m.name === "liquid" ? 1 : 2;
          }
        });
        model.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(model); // measured before parenting: local height
        g.remove(ghost);
        g.add(model);
        g.userData.height = box.max.y;
      },
      undefined,
      () => {
        // Keep the stand-in if the model cannot be fetched (e.g. opened from a file).
        (ghost.material as THREE.MeshStandardMaterial).opacity = 0.8;
      },
    );
  }

  private bindPointer() {
    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", (e) => (this.downAt = { x: e.clientX, y: e.clientY }));
    el.addEventListener("pointerup", (e) => {
      if (Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 8) return; // it was a drag
      const hit = this.pick(e);
      if (!hit) return;
      if (hit.userData.itemId) this.onPick(hit.userData.itemId);
      else if (hit.userData.isBeaker) this.onBeaker();
      else if (hit.userData.info) this.onInfo(hit.userData.info);
      else if (hit.userData.isBurner) this.onBurner();
    });
    el.addEventListener("pointermove", (e) => {
      el.style.cursor = this.pick(e) ? "pointer" : "grab";
    });
  }

  private pick(e: PointerEvent): THREE.Object3D | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    // Raycasting does not skip hidden objects, so leave out stockroom bottles that are not on the bench.
    const targets = [this.beaker, this.burner, ...[...this.bottles.values()].filter((g) => g.visible), ...this.infoObjs];
    const hits = this.raycaster.intersectObjects(targets, true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.itemId && !o.userData.isBeaker && !o.userData.info && !o.userData.isBurner) o = o.parent;
      if (o) return o;
    }
    return null;
  }

  resize() {
    const w = this.host.clientWidth || 640;
    const h = this.host.clientHeight || 420;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // Pull back on narrow (portrait) screens so the whole shelf fits.
    this.camera.fov = w / h < 0.9 ? 52 : 42;
    this.camera.updateProjectionMatrix();
  }

  get busy() {
    return this.anim !== null;
  }

  setSelected(id: string | null) {
    this.selectedId = id;
    this.ring.visible = id !== null;
    if (id) {
      const home = this.homes.get(id)!;
      this.ring.position.set(home.x, home.y + 0.006, home.z);
    }
  }

  /** Animate pouring/adding the selected item; onPour fires at the moment it lands. */
  pour(item: Item, onPour: () => void): Promise<void> {
    const group = this.bottles.get(item.id)!;
    return new Promise((resolve) => {
      this.anim = {
        group,
        home: this.homes.get(item.id)!.clone(),
        t: 0,
        poured: false,
        onPour,
        resolve,
        color: item.color,
        liquid: item.kind !== "solid",
      };
    });
  }

  private stepAnim(dt: number) {
    const a = this.anim;
    if (!a) return;
    a.t += dt;
    const ease = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x));
    const above = new THREE.Vector3(BEAKER_POS.x + 0.55, BEAKER_H + 0.55, BEAKER_POS.z);
    const g = a.group;
    const h: number = g.userData.height;
    if (a.t < 0.55) {
      g.position.lerpVectors(a.home, above, ease(a.t / 0.55));
      g.rotation.z = 0;
    } else if (a.t < 1.25) {
      g.position.copy(above);
      g.rotation.z = ease((a.t - 0.55) / 0.35) * 1.95;
      // stream from the mouth to the liquid surface
      const showStream = a.liquid && a.t > 0.8 && a.t < 1.2;
      this.stream.visible = showStream;
      if (showStream) {
        const mouth = new THREE.Vector3(0, h + 0.12, 0).applyEuler(g.rotation).add(g.position);
        const surface = this.beaker.position.y + this.liquid.position.y + this.liquid.scale.y;
        this.stream.position.copy(mouth);
        this.stream.scale.y = Math.max(0.05, mouth.y - surface);
        this.stream.material.color.set(a.color);
      }
      if (!a.poured && a.t > 0.95) {
        a.poured = true;
        a.onPour();
      }
    } else if (a.t < 1.85) {
      this.stream.visible = false;
      g.rotation.z = (1 - ease((a.t - 1.25) / 0.3)) * 1.95;
      g.position.lerpVectors(above, a.home, ease((a.t - 1.25) / 0.6));
    } else {
      g.position.copy(a.home);
      g.rotation.z = 0;
      this.anim = null;
      a.resolve();
    }
  }

  /** Called every frame with the latest engine readings. */
  frame(dt: number, r: Readings) {
    if (this.camTween) {
      const tw = this.camTween;
      tw.t = Math.min(1, tw.t + dt / 0.7);
      const e = tw.t < 0.5 ? 2 * tw.t * tw.t : 1 - (-2 * tw.t + 2) ** 2 / 2; // ease in-out
      this.camera.position.lerpVectors(tw.from[0], tw.to[0], e);
      this.controls.target.lerpVectors(tw.from[1], tw.to[1], e);
      if (tw.t >= 1) {
        this.camTween = null;
        this.tweenDone?.();
      }
    }
    this.stepAnim(dt);

    // Selected bottle hovers slightly
    for (const [id, g] of this.bottles) {
      if (this.anim?.group === g) continue;
      const home = this.homes.get(id)!;
      const target = home.y + (id === this.selectedId ? 0.12 : 0);
      g.position.y += (target - g.position.y) * Math.min(1, dt * 10);
    }

    // Liquid level and colour
    const level = (r.volumeMl / 250) * MAX_LIQUID_H;
    this.liquid.visible = r.volumeMl > 0;
    this.liquid.scale.y += (Math.max(level, 0.001) - this.liquid.scale.y) * Math.min(1, dt * 6);
    this.liquid.material.color.lerp(new THREE.Color(r.liquidColor), Math.min(1, dt * 3));
    this.liquid.material.opacity += (r.liquidAlpha - this.liquid.material.opacity) * Math.min(1, dt * 3);
    const top = this.liquid.position.y + this.liquid.scale.y;

    // Magnesium ribbon shrinks; copper coats it
    const mgFrac = r.solids.mg / 0.004;
    this.ribbon.visible = r.solids.mg > 2e-5;
    this.ribbon.scale.set(Math.min(2.5, Math.max(0.1, mgFrac)), 1, 1);
    const cuFrac = Math.min(1, r.solids.cu / 0.003);
    this.ribbon.material.color.set("#b9bcc2").lerp(new THREE.Color("#9a4f24"), cuFrac);
    this.copper.visible = r.solids.cu > 1e-4 && r.solids.mg < 2e-5;
    this.copper.scale.setScalar(0.5 + cuFrac);

    // Marble chips
    const chipCount = Math.min(16, Math.ceil((r.solids.caco3 / 0.005) * 4 - 1e-6));
    this.chips.count = Math.max(0, chipCount);
    const chipScale = r.solids.caco3 > 0 ? 0.6 + 0.4 * Math.min(1, ((r.solids.caco3 / 0.005) * 4) / Math.max(1, chipCount)) : 1;
    for (let i = 0; i < this.chips.count; i++) {
      const a = i * 2.39996;
      const rad = 0.08 + (i % 4) * 0.06;
      this.dummy.position.set(Math.cos(a) * rad, 0.04, Math.sin(a) * rad);
      this.dummy.rotation.set(i, i * 0.7, 0);
      this.dummy.scale.setScalar(chipScale);
      this.dummy.updateMatrix();
      this.chips.setMatrixAt(i, this.dummy.matrix);
    }
    this.chips.instanceMatrix.needsUpdate = true;

    // Bubbles: spawn rate follows gas production from the engine
    this.bubbleAcc += r.hasLiquid ? Math.min(80, r.bubbleRate * 2.5e5) * dt : 0;
    for (const b of this.bubbleState) {
      if (this.bubbleAcc < 1) break;
      if (b.alive) continue;
      const a = Math.random() * Math.PI * 2;
      const rad = Math.random() * 0.25;
      Object.assign(b, { alive: true, x: Math.cos(a) * rad, y: 0.03, z: Math.sin(a) * rad, v: 0.25 + Math.random() * 0.3 });
      this.bubbleAcc -= 1;
    }
    this.bubbleAcc = Math.min(this.bubbleAcc, 5);
    this.bubbleState.forEach((b, i) => {
      if (b.alive) {
        b.y += b.v * dt;
        b.x += Math.sin(b.y * 30 + i) * 0.002;
        if (b.y > top) b.alive = false;
      }
      this.dummy.position.set(b.x, b.y, b.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(b.alive ? 0.6 + (b.y / Math.max(top, 0.01)) * 0.8 : 0);
      this.dummy.updateMatrix();
      this.bubbles.setMatrixAt(i, this.dummy.matrix);
    });
    this.bubbles.instanceMatrix.needsUpdate = true;

    // Precipitate particles drift down and settle
    (this.precip.material as THREE.MeshStandardMaterial).color.set(r.precipitateColor);
    const want = Math.min(220, Math.round(r.solids.precipitate * 44000));
    while (this.precipShown < want) {
      const a = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.random()) * 0.36;
      this.precipState[this.precipShown] = {
        x: Math.cos(a) * rad,
        y: 0.05 + Math.random() * Math.max(0.05, top - 0.08),
        z: Math.sin(a) * rad,
        rest: 0.015 + Math.random() * 0.03,
      };
      this.precipShown++;
    }
    if (want < this.precipShown) this.precipShown = want;
    this.precip.count = this.precipShown;
    for (let i = 0; i < this.precipShown; i++) {
      const p = this.precipState[i];
      p.y = Math.max(p.rest, p.y - dt * 0.02);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.precip.setMatrixAt(i, this.dummy.matrix);
    }
    this.precip.instanceMatrix.needsUpdate = true;

    if (this.flame.visible) {
      const k = 1 + 0.06 * Math.sin(performance.now() / 45) + 0.04 * Math.sin(performance.now() / 23);
      this.flame.scale.set(1, k, 1);
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
