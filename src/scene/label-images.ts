/**
 * What the lab fetches after it opens: bottle models and label pictures, nearest first.
 *
 * Every bottle wears a small label (1024 px wide, about 40 kB, 1.8 MB of graphics memory). The full
 * label (4096 px, about 300 kB, 28 MB) is fetched only when the screen shows more than the small one
 * holds, and is let go again afterwards, so a phone never has more than a few of them.
 */

import * as THREE from "three";
import type { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { assetUrl, recordFor, type ChemicalRecord } from "../data/inventory";
import type { Item } from "../engine/types";

/* ---------- the bottles on the shelf: asked for before the lab is built ---------- */

/** Paths of the small label (beside the models, from chemicals/tools/sync_to_apps.py) and of the web model. */
const smallUrl = (texture: string) => assetUrl(texture.replace(/^labels\/(.*)\.png$/, "models/$1.webp"));
export const modelUrl = (rec: ChemicalRecord) => assetUrl(rec.asset_3d.file.replace(/\.glb$/, ".gltf.json"));

const early = new Map<string, Promise<string>>();
const earlyPictures = new Map<string, HTMLImageElement>();

const fetchText = async (url: string) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.text();
};

/**
 * Ask for the shelf's bottles, the nearest first, before any of the lab is built: building it keeps a
 * slow phone busy for a second or two, and the connection would stand idle all that time.
 */
export function fetchShelf(items: Item[]) {
  const row = { bench: 0, lower: 1, upper: 2, stock: 3 };
  const shelf = items.filter((i) => i.shelf && i.shelf !== "stock").sort((a, b) => row[a.shelf!] - row[b.shelf!]);
  for (const i of shelf) {
    const rec = recordFor(i);
    if (!rec) continue;
    const text = fetchText(modelUrl(rec));
    text.catch(() => {}); // (dealt with where the bottle is made)
    early.set(modelUrl(rec), text);
    const img = new Image();
    img.src = smallUrl(rec.label.texture);
    earlyPictures.set(img.getAttribute("src")!, img);
  }
}

/** A bottle's model, from what is already on its way if it is. */
export function fetchModel(url: string): Promise<string> {
  const t = early.get(url);
  early.delete(url);
  return t ?? fetchText(url);
}

/* ---------- a queue: a few files at a time, the nearest thing first ---------- */

interface Job {
  far: () => number;
  run: () => Promise<unknown>;
}

export class LoadQueue {
  private readonly jobs: Job[] = [];
  private busy = 0;

  constructor(private readonly most = 12) {}

  /** Wait in line. `far` is asked again each time a place comes free: the camera may have moved. */
  add(far: () => number, run: () => Promise<unknown>) {
    this.jobs.push({ far, run });
  }

  /** Start what there is room for. Called once a batch is in line, so the nearest really goes first. */
  start() {
    while (this.busy < this.most && this.jobs.length) {
      let best = 0;
      let least = Infinity;
      this.jobs.forEach((j, i) => {
        const d = j.far();
        if (d < least) [best, least] = [i, d];
      });
      const [job] = this.jobs.splice(best, 1);
      this.busy++;
      const next = () => {
        this.busy--;
        this.start();
      };
      job.run().then(next, next);
    }
  }
}

/* ---------- which labels deserve the full picture ---------- */

export const SMALL_PX = 1024;

/** Screen pixels the whole width of a label would cover, seen straight on from `dist` metres. */
export function pixelsAcross(width: number, dist: number, fovDeg: number, screenPx: number): number {
  return (width * screenPx) / (2 * Math.tan((fovDeg * Math.PI) / 360) * Math.max(dist, 0.02));
}

/** The labels to show in full: more pixels on the screen than the small one has, most wanted first. */
export function wantFull(across: Map<string, number>, reading: string | null, most: number): string[] {
  const score = (k: string) => (k === reading ? Infinity : across.get(k)!);
  return [...across.keys()]
    .filter((k) => score(k) > SMALL_PX * 0.95)
    .sort((a, b) => score(b) - score(a))
    .slice(0, most);
}

/** How many full labels may be in memory at once (28 MB each). */
function fullLabels(): number {
  const gb = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  return gb === undefined || gb <= 4 ? (gb !== undefined && gb <= 2 ? 1 : 2) : 3;
}

interface Label {
  worn: { mesh: THREE.Mesh; width: number }[];
  small?: THREE.Texture;
  asked: boolean;
  full?: THREE.Texture;
  loading: boolean;
  /** When the full picture was last wanted (ms). */
  wanted: number;
  /** Looks in a row at which it was wanted: a camera flying past does not start a download. */
  looks: number;
}

type Mat = THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;

const LOOK_MS = 200;
const KEEP_MS = 4000;

export class LabelImages {
  readonly queue = new LoadQueue();
  /** Shown until the small label arrives: plain paper. One for all. */
  private readonly paper: THREE.Texture;
  private readonly labels = new Map<string, Label>();
  private readonly most = fullLabels();
  private readonly aniso: number;
  private reading: string | null = null;
  private last = 0;
  private readonly at = new THREE.Vector3();
  private readonly ndc = new THREE.Vector3();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly camera: THREE.PerspectiveCamera,
    /** A label changed: the picture has to be drawn again. */
    private readonly changed: () => void,
  ) {
    this.aniso = renderer.capabilities.getMaxAnisotropy();
    this.paper = new THREE.DataTexture(new Uint8Array([250, 250, 248, 255]), 1, 1);
    this.paper.colorSpace = THREE.SRGBColorSpace;
    this.paper.needsUpdate = true;
  }

  /** Bottle models name their label, but the lab hangs it: the glTF loader gets the paper at once. */
  takeOver(loader: GLTFLoader) {
    loader.register((parser) => {
      // The loader's own WebP reader is asked first, and would fetch the picture a second time.
      for (const t of parser.json.textures ?? []) delete t.extensions;
      return { name: "EDULABS_labels", loadTexture: () => Promise.resolve(this.paper) };
    });
  }

  /** How far a thing is from the eye, for the queue. */
  distance(o: THREE.Object3D): number {
    return o.getWorldPosition(this.at).distanceTo(this.camera.position);
  }

  private label(texture: string): Label {
    let l = this.labels.get(texture);
    if (!l) this.labels.set(texture, (l = { worn: [], asked: false, loading: false, wanted: 0, looks: 0 }));
    return l;
  }

  /** Put the small picture of a label in the queue. `texture` is the record's path (labels/LBL-….png). */
  ask(texture: string, far: () => number) {
    const l = this.label(texture);
    if (l.asked) return;
    l.asked = true;
    this.queue.add(far, async () => {
      // Without the small one, the full one will do.
      l.small = await this.picture(smallUrl(texture)).catch(() => this.picture(assetUrl(texture)));
      this.show(l);
    });
  }

  /**
   * Hang a label on a mesh. `width` is the width in metres of the whole label, front and rear.
   * The picture keeps glTF's way up (flipY off).
   */
  wear(mesh: THREE.Mesh, texture: string, width: number) {
    const l = this.label(texture);
    l.worn.push({ mesh, width });
    this.show(l);
    this.ask(texture, () => this.distance(mesh));
  }

  /** The learner has asked to read this label (null: has finished): fetch it in full straight away. */
  read(texture: string | null) {
    this.reading = texture;
    this.last = 0;
  }

  /** Called every frame; looks five times a second at which labels are near enough to need the full picture. */
  update() {
    const now = performance.now();
    if (now - this.last < LOOK_MS) return;
    this.last = now;
    const screen = this.renderer.domElement.clientHeight * Math.min(window.devicePixelRatio || 1, 2);
    const across = new Map<string, number>();
    for (const [k, l] of this.labels) {
      let px = 0;
      for (const w of l.worn) if (this.inView(w.mesh)) px = Math.max(px, pixelsAcross(w.width, this.at.distanceTo(this.camera.position), this.camera.fov, screen));
      if (px || k === this.reading) across.set(k, px);
    }
    const want = wantFull(across, this.reading, this.most);
    for (const [k, l] of this.labels) {
      if (want.includes(k)) {
        l.wanted = now;
        l.looks++;
      } else {
        l.looks = 0;
        if (l.full && now - l.wanted > KEEP_MS) this.drop(l);
      }
    }
    for (const k of want) {
      const l = this.labels.get(k)!;
      if (l.full || l.loading || !l.worn.length || (l.looks < 2 && k !== this.reading)) continue;
      if (!this.makeRoom(want)) break;
      void this.fetchFull(k, l);
    }
  }

  /** Label pictures in graphics memory now, for the tests: small ones, full ones, and their megabytes. */
  get memory() {
    let small = 0;
    let full = 0;
    let mb = 0;
    const size = (t: THREE.Texture) => ((t.image as HTMLImageElement).width * (t.image as HTMLImageElement).height * 4 * (4 / 3)) / 1e6;
    for (const l of this.labels.values()) {
      if (l.small) (small++, (mb += size(l.small)));
      if (l.full) (full++, (mb += size(l.full)));
    }
    return { small, full, mb: Math.round(mb) };
  }

  /** (Leaves the middle of the label in `at`.) */
  private inView(mesh: THREE.Mesh): boolean {
    for (let o: THREE.Object3D | null = mesh; o; o = o.parent) if (!o.visible) return false;
    const g = mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    mesh.localToWorld(g.boundingBox!.getCenter(this.at));
    this.ndc.copy(this.at).project(this.camera);
    return Math.abs(this.ndc.x) < 1.1 && Math.abs(this.ndc.y) < 1.1 && this.ndc.z < 1;
  }

  /** True when one more full picture may be fetched; lets go of one that is no longer wanted if need be. */
  private makeRoom(want: string[]): boolean {
    const held = [...this.labels].filter(([, l]) => l.full || l.loading);
    if (held.length < this.most) return true;
    const spare = held.filter(([k, l]) => l.full && !want.includes(k)).sort((a, b) => a[1].wanted - b[1].wanted)[0];
    if (spare) this.drop(spare[1]);
    return !!spare;
  }

  private async fetchFull(key: string, l: Label) {
    l.loading = true;
    try {
      const t = await this.picture(assetUrl(key));
      // Turned away while it was on its way: do not spend the memory.
      if (performance.now() - l.wanted < KEEP_MS) {
        l.full = t;
        this.show(l);
      } else t.dispose();
    } catch {
      l.looks = -50; // no such file, or no connection: the small one stays, and it is tried again in ten seconds
    }
    l.loading = false;
  }

  private drop(l: Label) {
    const t = l.full;
    l.full = undefined;
    this.show(l);
    t?.dispose();
  }

  private show(l: Label) {
    const t = l.full ?? l.small ?? this.paper;
    if (t !== this.paper && l.worn.length) this.renderer.initTexture(t); // sent to the graphics card now, not in the middle of a frame
    for (const { mesh } of l.worn) {
      const m = mesh.material as Mat;
      if (m.map === t) continue;
      m.map = t;
      m.needsUpdate = true;
    }
    this.changed();
  }

  /** An <img>, not a bitmap: the browser may forget its decoded copy, and make it again if the graphics are lost. */
  private async picture(url: string): Promise<THREE.Texture> {
    const img = earlyPictures.get(url) ?? new Image();
    if (!earlyPictures.delete(url)) img.src = url;
    await img.decode();
    const t = new THREE.Texture(img);
    t.flipY = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = this.aniso;
    t.needsUpdate = true;
    return t;
  }
}
