// Three.js lab bench. Draws what the engine says; holds no chemistry of its own.
// Kept light so it runs on modest phones: no shadows, no ray tracing, capped pixel ratio.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Item, Readings } from "../engine/types";
import { assetUrl, recordFor } from "../data/inventory";
import { decorateScene } from "./architecture";
import { World, type InfoKey } from "./world";
import { Walker } from "./walk";
import { FLASK_H, TitrationRig, type VesselLook, flaskR } from "./titration-rig";
import { makeApparatus, setScreenText } from "./apparatus-models";
import { InteractOverlay, type Focus } from "./interact";

const INFO_NAMES: Record<InfoKey, string> = {
  eyewash: "Eyewash station",
  extinguisher: "Fire extinguisher",
  blanket: "Fire blanket",
  firstaid: "First aid kit",
  exit: "Emergency exit",
  fume: "Fume cupboard",
  notebook: "Lab notebook",
  shower: "Safety shower",
  spatula: "Spatula",
  forceps: "Forceps",
  splints: "Wooden splints",
  marker: "Marker pen",
  shards: "Broken glass",
  waste: "Chemical waste container",
  aircon: "Air conditioner",
  weather: "Room thermometer and barometer",
};
/** How far you can reach while walking (metres from the eye). */
const REACH = 2.4;
const BENCH_REACH = 3.2;
const GLINT_RANGE = 6.5;
import { INNER_R, TUBE_H, TubeRack, type TubeLook } from "./tube-rack";
import { cylinder, levelFor, lipLevel, onsetTilt, weirRateMlS, type Profile } from "../live/tilt";
import { BENCH_ORIGIN, BENCH_SCALE, BENCH_TOP, colliders, roomAt, SPOTS, type RoomId } from "./layout";
import { buildWorkstations, categoryOf, facingYaw, HAND_KIT, rotate, worldToLocal as worldToLocalP, WorkstationManager, type ActiveReason, type Footprint, type P2, type SpotKind, type WorkstationDef } from "./workstations";
import { capacity, fitsTier, planTidy, shelfPlaceFor, spotKindOf, storageLayout, type Capacity, type ShelfPlace, type TidyInput } from "./storage";

/** What Tidy Bench did, for the learner (Stage 4B). */
export interface TidyReport {
  ok: boolean;
  bench: string;
  message: string;
  moved: number;
  /** Left where they were because there was no free storage place. */
  left: { id: string; name: string; reason: string }[];
  /** In use: left alone (locked ones are never moved, even if the learner asks). */
  inUse: { id: string; name: string; reason: string; locked: boolean }[];
  /** True when the learner had confirmed moving things in use. */
  included: boolean;
}

export type { InfoKey };
export type ViewMode = "bench" | "walk";
export type CameraPreset = "bench" | "room" | "glassware" | "overhead" | "selected";
/** Something on the bench the learner can tap or hold. */
export type BenchTarget =
  | { kind: "item"; id: string }
  | { kind: "vessel"; id: VesselId }
  | { kind: "buretteTap" }
  | { kind: "buretteTube" }
  | { kind: "handTool"; id: string }
  | { kind: "info"; id: InfoKey }
  | { kind: "burner" }
  | { kind: "kit"; tool: ToolKey; name: string }
  | { kind: "station"; id: "balance" | "volflask" };

/** Fixed bench stations (bench units): the top-pan balance and the 250 cm³ volumetric flask. */
const STATION_POS: Record<"balance" | "volflask", [number, number, number]> = {
  balance: [1.95, 0, -0.85],
  volflask: [1.05, 0, -0.5],
};

/** Pipettes and measuring cylinders rest at the front right of your bench (bench units, x right, z towards you). */
const TOOL_REST: Record<string, { pos: [number, number, number]; lying?: boolean }> = {
  // Pipettes lie on their rests in front of the burette stand; cylinders stand between the stand and the bottles.
  pipette25: { pos: [-1.95, 0, 1.1] },
  pipette20: { pos: [-1.95, 0, 0.65] },
  cyl10: { pos: [-2.0, 0, -0.35] },
  cyl25: { pos: [-1.7, 0, -0.35] },
  cyl50: { pos: [-2.0, 0, 0.1] },
  cyl100: { pos: [-1.65, 0, 0.1] },
};

export type ToolKey = "heating" | "meters" | "separation" | "instruments";
export type TubeId = "tube0" | "tube1" | "tube2" | "tube3" | "tube4";
export type VesselId = "beaker" | "flask" | TubeId;
export const TUBE_IDS: TubeId[] = ["tube0", "tube1", "tube2", "tube3", "tube4"];
export const isTube = (id: string): id is TubeId => id.startsWith("tube");

/** Where the titration rig stands on your bench (bench units): front-left. */
const RIG_POS = new THREE.Vector3(-2.75, 0, 0.45);
/** Water bath position (bench units): front-right. */
const BATH_POS = new THREE.Vector3(2.6, 0, 1.0);
/** Heights (metres) of the heating kit, as built in apparatus-models. */
const HOTPLATE_H = 0.1;
const BATH_FLOOR = 0.03;

export type Place = "bench" | "hotplate" | "tripod" | "bath";
/** Where the hot plate waits on the bench when nothing stands on it (bench units). */
const HOTPLATE_PARK = new THREE.Vector3(-1.75, 0, 1.0);
/** Test-tube rack (bench units): front, left of the beaker. */
const RACK_POS = new THREE.Vector3(-0.85, 0, 1.3);

/** Bench-scene units (0.25 m) to world metres. */
const S = BENCH_SCALE;

/** Inventory GLBs are in metres; the bench is drawn at 1 unit ≈ 0.25 m so bottles stay readable on phones. */
const MODEL_SCALE = 4;
const loader = new GLTFLoader();

const BEAKER_POS = new THREE.Vector3(0, 0, 0.55);
/** Bench tray (right-hand end) where bottles carried from the stockroom stand: up to 6. */
export const TRAY_SLOTS = [
  new THREE.Vector3(2.3, 0, -0.5), new THREE.Vector3(2.85, 0, -0.5), new THREE.Vector3(3.35, 0, -0.5),
  new THREE.Vector3(2.3, 0, 0.15), new THREE.Vector3(2.85, 0, 0.15), new THREE.Vector3(3.35, 0, 0.15),
];
/** Where a stockroom bottle waits (hidden) while it is not on the bench. */
const OFF_BENCH = new THREE.Vector3(0, -50, 0);
const BEAKER_R = 0.42;
const BEAKER_H = 0.8;
const MAX_LIQUID_H = 0.72; // at 250 mL

interface PourAnim {
  group: THREE.Group;
  home: THREE.Vector3;
  /** Where the bottle starts from: its shelf spot, or wherever a drag-to-pour let go of it. */
  start: THREE.Vector3;
  t: number;
  poured: boolean;
  onPour: () => void;
  resolve: () => void;
  color: string;
  liquid: boolean;
  /** A solid moved with a spatula or forceps rather than tipped from its jar. */
  tool?: SolidTool;
  /** The jar's mouth (root units), where the tool takes its portion. */
  jar?: THREE.Vector3;
  form?: string;
}

export type SolidTool = "spatula" | "forceps";
/** Apparatus that can be slid to a new place on the bench. */
export type MovableKit = "hotplate" | "burner" | "bath";
/** Where a held vessel can be emptied: down the sink, or into the chemical-waste container. */
export type Drain = "sink" | "waste";
/** Anything a held vessel can be poured into. */
export type PourTarget = VesselId | Drain;
const isDrain = (t: PourTarget | null): t is Drain => t === "sink" || t === "waste";
/** The chemical-waste container on the wall bench (bench units). Each workstation's sink is in workstations.ts. */
const WASTE_POS = new THREE.Vector3(-2.72, 0, -0.45);
/** Forceps for pieces (ribbon, chips); a spatula for powders, granules and crystals. */
export const toolFor = (item: Pick<Item, "form">): SolidTool => (item.form === "ribbon" || item.form === "chips" ? "forceps" : "spatula");
/** The white tile at the front of the bench where the spatula and forceps rest (bench units). */
const TOOL_TILE_POS = new THREE.Vector3(0.78, 0, 1.45);

/** True when the object and all its parents are visible. */
function shown(o: THREE.Object3D | null): boolean {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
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

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A small engraved plate for a shelf or a cabinet. */
function plateTexture(text: string, bg = "#243746", fg = "#eef6ff") {
  const tex = canvasTexture(512, 96, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, 512, 96);
    g.strokeStyle = "rgba(255,255,255,.18)";
    g.lineWidth = 3;
    g.strokeRect(6, 6, 500, 84);
    g.fillStyle = fg;
    g.font = "600 34px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 256, 50, 470);
  });
  return tex;
}

/** A soft radial blob used as a cheap contact shadow. */
const softShadowTexture = canvasTexture(128, 128, (g) => {
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, "rgba(6,14,20,.55)");
  grad.addColorStop(0.45, "rgba(6,14,20,.22)");
  grad.addColorStop(1, "rgba(6,14,20,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
});

/** Dark resin worktop with a faint speckle so it does not read as a flat slab. */
const benchTopTexture = canvasTexture(512, 512, (g) => {
  g.fillStyle = "#29363f";
  g.fillRect(0, 0, 512, 512);
  let seed = 17;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * 512;
    const y = rnd() * 512;
    const a = 0.03 + rnd() * 0.09;
    g.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    g.fillRect(x, y, 1 + rnd() * 2, 1 + rnd() * 2);
  }
});
benchTopTexture.wrapS = benchTopTexture.wrapT = THREE.RepeatWrapping;
benchTopTexture.repeat.set(3, 2);

/** Glazed wall tiles for the splashback. */
const tileTexture = canvasTexture(512, 512, (g) => {
  g.fillStyle = "#eaf2f7";
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = "#c9d8e2";
  g.lineWidth = 3;
  for (let x = 0; x <= 512; x += 64) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, 512);
    g.stroke();
  }
  for (let y = 0; y <= 512; y += 64) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(512, y);
    g.stroke();
  }
  g.strokeStyle = "rgba(255,255,255,.6)";
  g.lineWidth = 1;
  for (let x = 0; x <= 512; x += 64) {
    g.beginPath();
    g.moveTo(x + 2, 0);
    g.lineTo(x + 2, 512);
    g.stroke();
  }
});
tileTexture.wrapS = tileTexture.wrapT = THREE.RepeatWrapping;
tileTexture.repeat.set(5, 2);


const contactShadowMaterial = new THREE.MeshBasicMaterial({
  map: softShadowTexture,
  transparent: true,
  opacity: 0.55,
  depthWrite: false,
});
const contactShadowGeometry = new THREE.PlaneGeometry(1, 1);
/** A cheap soft shadow that grounds a group without enabling expensive shadow maps. */
function addContactShadow(group: THREE.Object3D, width: number, depth: number, y = 0.002) {
  const shadow = new THREE.Mesh(contactShadowGeometry, contactShadowMaterial);
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(width, depth, 1);
  shadow.position.y = y;
  shadow.renderOrder = -1;
  group.add(shadow);
  return shadow;
}

export class LabScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  /** The detailed bench scene (0.25 m units), standing on your bench in the building. */
  private root = new THREE.Group();
  readonly world: World;
  readonly walker: Walker;
  mode: ViewMode = "bench";
  private stockIds = new Set<string>();
  private dragging = false;
  private lastDrag = { x: 0, y: 0 };
  /** Called when the walker enters another room, and when the mode changes. */
  onPlace: (room: RoomId | undefined, mode: ViewMode) => void = () => {};
  /** Called when a stockroom bottle or store apparatus is tapped while walking. */
  onWorldPick: (kind: "stock" | "apparatus", id: string, onBench: boolean) => void = () => {};
  private lastRoom: RoomId | undefined;
  /** Titration rig (retort stand, burette, tile, conical flask): shown as each part is collected. */
  readonly rig = new TitrationRig();
  activeVessel: VesselId = "beaker";
  private activeRing!: THREE.Mesh;
  onFlask: () => void = () => {};
  /** Heating kit (shown when collected) and where each vessel stands. */
  private hotplate = new THREE.Group();
  private hotplateTop!: THREE.MeshStandardMaterial;
  private tripod = new THREE.Group();
  private bath = new THREE.Group();
  private placeOf: Record<"beaker" | "flask", Place> = { beaker: "bench", flask: "bench" };
  readonly rack = (() => {
    const r = new TubeRack();
    r.group.userData.tool = "separation";
    return r;
  })();
  onTube: (k: number) => void = () => {};
  /** A tap on a piece of bench kit that has its own controls (hot plate, bath, meter probes, tube rack). */
  onTool: (tool: ToolKey) => void = () => {};
  /** Use a Phase 3 instrument station (open its card). */
  onAnalyser: (id: string) => void = () => {};
  /** Display names for instrument stations. */
  analyserName: (id: string) => string = (id) => id;
  /** Name and main action for a stockroom bottle or store item (main knows what is already on the bench). */
  describeWorld: (kind: "stock" | "apparatus", id: string) => { name: string; verb: string } = (_k, id) => ({ name: id, verb: "Take" });
  /** The main action on a stockroom bottle or store item: take it, or put it back. */
  onWorldTake: (kind: "stock" | "apparatus", id: string) => void = () => {};
  /**
   * Hands-on bench: main decides what a tap or a press-and-hold on a piece of equipment does
   * (pour, fill the burette, open its tap, fill a pipette...). benchTap returns true when it
   * handled the tap; otherwise the default action runs.
   */
  benchTap: (t: BenchTarget) => boolean = () => false;
  /** Can this be pressed and held (e.g. the burette tap, or a bottle while holding a cylinder)? */
  canHold: (t: BenchTarget) => boolean = () => false;
  /** Press-and-hold started (down = true) or ended. */
  benchHold: (t: BenchTarget, down: boolean) => void = () => {};
  /** Name and action shown when pointing at something on the bench (depends on what is in hand). */
  describeBench: (t: BenchTarget) => { name: string; verb: string } | null = () => null;
  private press: { target: BenchTarget; timer: number; held: boolean } | null = null;
  private toolRest = new Map<string, THREE.Group>();
  private stations = new Map<"balance" | "volflask", THREE.Group>();
  private boatSolid?: THREE.Mesh;
  private volLiquid?: { bulb: THREE.Mesh; neck: THREE.Mesh };
  private heldTool: string | null = null;
  private meniscusFocus = false;
  /**
   * Drag-to-pour: press a bottle on the bench, drag it over a vessel and let go. Main says which
   * vessels are on the bench (`canPourInto`) and carries the pour out (`onDragPour`, returning
   * false if it refused, so the bottle goes back to its place).
   */
  canPourInto: (id: VesselId) => boolean = () => true;
  onDragPour: (itemId: string, into: VesselId) => boolean = () => false;
  private bottleDrag: { itemId: string; g: THREE.Group; downX: number; downY: number; moved: boolean; target: VesselId | null; tool?: SolidTool } | null = null;
  private pourGuide?: THREE.Group;
  /** Game-style prompts, glints, reticle and pick-up feed over the canvas. */
  readonly ix: InteractOverlay;
  private itemNames = new Map<string, string>();
  private itemInfo = new Map<string, Item>();
  private naBall!: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private naFizz!: THREE.InstancedMesh;
  private naTrails!: THREE.InstancedMesh;
  private naTrailState: { life: number; x: number; z: number }[] = [];
  private naPos = new THREE.Vector3();
  private naVel = new THREE.Vector3();
  private naTurn = 0;
  private naTrailAcc = 0;
  /** The colour an indicator in the beaker turns where the sodium's alkali spreads, or null with none in it. */
  naTrailColor: string | null = null;
  private hoverFocus: Focus | null = null;
  private locked = false;
  private swallowClick = false;
  private ixTick = 0;
  private readonly finePointer = window.matchMedia("(pointer: fine)").matches;
  private beakerTarget = BEAKER_POS.clone();
  /** Where the beaker stands when it is on the bench: wherever it was last set down. */
  private beakerHome = BEAKER_POS.clone();
  /** Where the hot plate stands when nothing is clamped over it: wherever it was last slid to. */
  private hotplateHome = HOTPLATE_PARK.clone();
  /** pH and conductivity probes dipped into the working vessel. */
  private probes: { ph: THREE.Group; cond: THREE.Group } = { ph: new THREE.Group(), cond: new THREE.Group() };
  onBuretteTap: () => void = () => {};
  onBuretteTube: () => void = () => {};
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private bottles = new Map<string, THREE.Group>();
  private homes = new Map<string, THREE.Vector3>();
  /** A plain bottle for a practical that supplies an unidentified reagent (e.g. the teacher's acid). */
  private teacherBottle?: THREE.Group;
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
  private infoObjs: THREE.Object3D[] = [];
  /** Stage 7: the wall air conditioner and the room thermometer/barometer beside it. */
  private aircon!: THREE.Group;
  private acScreen!: { tex: THREE.CanvasTexture; g: CanvasRenderingContext2D };
  private acLamp!: THREE.MeshBasicMaterial;
  private acVanes!: THREE.Mesh;
  private acOn = false;
  private weather!: THREE.Group;
  private weatherScreen!: { tex: THREE.CanvasTexture; g: CanvasRenderingContext2D };
  private weatherKey = "";
  private burner = new THREE.Group();
  /** Camera move in progress (label close-up or back to the bench view). */
  private camTween: { from: [THREE.Vector3, THREE.Vector3]; to: [THREE.Vector3, THREE.Vector3]; t: number } | null = null;
  private benchView: [THREE.Vector3, THREE.Vector3] | null = null;

  /* Stage 4A: every bench surface is a workstation; the learner chooses where to work. */
  readonly benches = new WorkstationManager(buildWorkstations());
  /** Called when the active workstation changes (and once at the start). */
  onWorkstation: (ws: WorkstationDef, reason: ActiveReason) => void = () => {};
  /** A piece of equipment was carried to a new place (workstation ids; from is null if it was not on one). */
  onUnitMoved: (unit: string, name: string, from: string | null, to: string) => void = () => {};
  private activeMark!: THREE.Mesh;
  private sinkAnchor = new THREE.Object3D();
  private dropRing!: THREE.Mesh;
  private tilePos = TOOL_TILE_POS.clone();
  private handYaw = 0;
  private toolTile!: THREE.Mesh;
  private toolTag!: THREE.Mesh;
  private shownUnits = new Set<string>();
  private traySlot = new Map<string, number>();
  private handKitPending = false;
  private proxT = 0;
  private carry: {
    unit: string;
    name: string;
    objs: THREE.Object3D[];
    from: { ws: string | null; local: P2 | null };
    obstacles: THREE.Box3[];
    aim: { ws: string; local: P2 } | { why: string } | null;
  } | null = null;
  private flame = new THREE.Group();
  private flameLight = new THREE.PointLight("#ffb347", 0, 2.2);

  constructor(
    private host: HTMLElement,
    items: Item[],
    private onPick: (id: string) => void,
    public onBeaker: () => void,
    private onInfo: (key: InfoKey) => void = () => {},
    private onBurner: () => void = () => {},
  ) {
    // Ask for the faster graphics chip on machines that have two (most laptops).
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(this.maxPixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.localClippingEnabled = true; // a held vessel's liquid is clipped at its level surface
    host.appendChild(this.renderer.domElement);
    this.ix = new InteractOverlay(host);
    for (const i of items) {
      this.itemNames.set(i.id, i.name);
      this.itemInfo.set(i.id, i);
    }

    this.scene.background = new THREE.Color("#dfe8ef");
    this.root.position.set(BENCH_ORIGIN.x, BENCH_ORIGIN.y, BENCH_ORIGIN.z);
    this.root.scale.setScalar(S);
    this.scene.add(this.root);
    this.world = new World(items);
    this.scene.add(this.world.group);
    // Stage 2: sky, horizon haze and reflections for the building's glass, metal and floors.
    decorateScene(this.scene, this.renderer, this.world.building);
    this.walker = new Walker(colliders());

    this.camera = new THREE.PerspectiveCamera(46, 1, 0.02, 80);
    this.camera.position.copy(this.toWorld(0, 2.6, 6.4));

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(this.toWorld(0, 0.72, -0.45));
    this.controls.enablePan = false;
    this.controls.minDistance = 1.2 * S; // pinch/scroll in to read labels on the shelf
    this.controls.maxDistance = 9 * S;
    this.controls.maxPolarAngle = 1.48;
    this.controls.minAzimuthAngle = -1;
    this.controls.maxAzimuthAngle = 1;
    this.controls.enableDamping = true;

    this.buildRoom();
    this.buildBeaker();
    this.buildShelf(items);
    this.buildSolidTools();
    this.buildBurner();
    this.buildRig();
    this.buildHeatKit();
    this.buildProbes();
    this.rack.group.position.copy(RACK_POS);
    this.rack.group.scale.setScalar(1 / S);
    this.root.add(this.rack.group);
    this.initWorkstations();
    this.bindPointer();
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  private buildRoom() {
    // Stage 2: the bounce from below is cool grey to match the epoxy floors (it was warm brown,
    // which tinted every ceiling and soffit brown once the building had real ceilings).
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#aab2b8", 1.35));
    const sun = new THREE.DirectionalLight("#ffffff", 1.55);
    sun.position.set(2.5, 5, 3.5);
    this.scene.add(sun);
    // A cool fill from the window side and a warm ceiling wash give the bench depth without
    // the cost of a shadow map on modest phones.
    const fill = new THREE.DirectionalLight("#dceaff", 0.5);
    fill.position.set(-4, 3, 2);
    this.scene.add(fill);
    const warm = new THREE.PointLight("#ffe9c8", 0.7, 8, 2);
    warm.position.set(BENCH_ORIGIN.x, BENCH_ORIGIN.y + 1.85, BENCH_ORIGIN.z + 0.45);
    this.scene.add(warm);

    // Stage 2: the bench no longer builds its own walls, ceiling and lamps. It stands against
    // the building's real back wall (architecture.ts), under the lab's real ceiling.

    const bench = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 0.3, 3.4),
      new THREE.MeshStandardMaterial({ map: benchTopTexture, color: "#ffffff", roughness: 0.48, metalness: 0.05 }),
    );
    bench.position.set(0, -0.15, -0.1);
    this.root.add(bench);
    const edge = new THREE.Mesh(
      new THREE.BoxGeometry(7.24, 0.055, 0.07),
      new THREE.MeshStandardMaterial({ color: "#1d2831", roughness: 0.5 }),
    );
    edge.position.set(0, -0.02, 1.63);
    this.root.add(edge);

    // Tiled splashback strip and a metal trim.
    const tiles = new THREE.Mesh(
      new THREE.PlaneGeometry(7.3, 1.34),
      new THREE.MeshStandardMaterial({ map: tileTexture, color: "#ffffff", roughness: 0.38 }),
    );
    tiles.position.set(0, 0.67, -1.855);
    this.root.add(tiles);
    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(7.3, 0.035, 0.035),
      new THREE.MeshStandardMaterial({ color: "#9aaab6", metalness: 0.65, roughness: 0.28 }),
    );
    trim.position.set(0, 1.355, -1.82);
    this.root.add(trim);

    // Safety board on the right-hand wall.
    const posterTex = canvasTexture(512, 360, (g) => {
      g.fillStyle = "#f7fbfd";
      g.fillRect(0, 0, 512, 360);
      g.fillStyle = "#123a5c";
      g.fillRect(0, 0, 512, 86);
      g.fillStyle = "#ffffff";
      g.font = "700 38px system-ui, sans-serif";
      g.textAlign = "center";
      g.fillText("LAB SAFETY", 256, 56);
      g.fillStyle = "#1f6fd6";
      g.font = "600 25px system-ui, sans-serif";
      g.fillText("Goggles · Coat · Gloves", 256, 138);
      g.fillStyle = "#33424f";
      g.font = "22px system-ui, sans-serif";
      for (const [i, line] of ["Know the hazards before you pour.", "Keep the bench clear.", "Wash spills at once.", "Report every accident."].entries()) {
        g.fillText(line, 256, 185 + i * 37);
      }
      g.strokeStyle = "#b9c9d5";
      g.lineWidth = 4;
      g.strokeRect(6, 6, 500, 348);
    });
    const poster = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.92), new THREE.MeshBasicMaterial({ map: posterTex }));
    poster.position.set(2.95, 1.67, -1.84);
    this.root.add(poster);
    this.buildRoomKit();

    const firstAid = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.42, 0.12),
      new THREE.MeshStandardMaterial({ color: "#eef3f6", roughness: 0.6 }),
    );
    firstAid.position.set(-3.18, 1.02, -1.82);
    this.root.add(firstAid);
    const crossMat = new THREE.MeshBasicMaterial({ color: "#c62828" });
    const crossA = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.01), crossMat);
    crossA.position.set(-3.18, 1.02, -1.755);
    this.root.add(crossA);
    const crossB = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.24, 0.01), crossMat);
    crossB.position.set(-3.18, 1.02, -1.755);
    this.root.add(crossB);

    // A simplified periodic table over the shelf, like a teaching-lab wall chart.
    const tableTex = canvasTexture(768, 336, (g) => {
      g.fillStyle = "#fbfdff";
      g.fillRect(0, 0, 768, 336);
      g.fillStyle = "#123a5c";
      g.fillRect(0, 0, 768, 58);
      g.fillStyle = "#ffffff";
      g.font = "700 28px system-ui, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("PERIODIC TABLE", 384, 32);
      const tones = ["#dceaf7", "#e6f2e8", "#f8e7d6", "#efe2f4", "#e2eef0", "#f3ecd7"];
      const cols = 18;
      const rows = 7;
      const cellW = 37;
      const cellH = 31;
      const gap = 5;
      const left = (768 - (cols * cellW + (cols - 1) * gap)) / 2;
      const top = 82;
      const symbols = ["H", "He", "Li", "Be", "B", "C", "N", "O", "F", "Ne", "Na", "Mg", "Al", "Si", "P", "S", "Cl", "Ar", "K", "Ca", "Sc", "Ti", "V", "Cr", "Mn", "Fe", "Co", "Ni", "Cu", "Zn"];
      let n = 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          // Leave the familiar gap in the first row after hydrogen and helium.
          if (r === 0 && c > 1 && c < 12) continue;
          const x = left + c * (cellW + gap);
          const y = top + r * (cellH + gap);
          g.fillStyle = tones[(r + c) % tones.length];
          g.fillRect(x, y, cellW, cellH);
          g.strokeStyle = "rgba(40,66,84,.22)";
          g.lineWidth = 1;
          g.strokeRect(x + 0.5, y + 0.5, cellW - 1, cellH - 1);
          g.fillStyle = "rgba(22,48,66,.68)";
          g.font = "600 11px system-ui, sans-serif";
          g.fillText(symbols[n % symbols.length], x + cellW / 2, y + cellH / 2);
          n++;
        }
      }
      g.strokeStyle = "#b9c9d5";
      g.lineWidth = 4;
      g.strokeRect(6, 6, 756, 324);
    });
    const table = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.8), new THREE.MeshBasicMaterial({ map: tableTex }));
    table.position.set(0, 2.23, -1.74);
    this.root.add(table);

    // Cabinet face under the worktop.
    const cabinetMat = new THREE.MeshStandardMaterial({ color: "#d6dfe5", roughness: 0.7 });
    const cabinet = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.66, 0.08), cabinetMat);
    cabinet.position.set(0, -0.48, 1.65);
    this.root.add(cabinet);
    const handleMat = new THREE.MeshStandardMaterial({ color: "#8896a2", metalness: 0.7, roughness: 0.3 });
    for (const x of [-2.7, -1.35, 0, 1.35, 2.7]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.55, 0.022), new THREE.MeshStandardMaterial({ color: "#e4eaee", roughness: 0.62 }));
      door.position.set(x, -0.47, 1.7);
      this.root.add(door);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.024, 0.03), handleMat);
      handle.position.set(x, -0.28, 1.73);
      this.root.add(handle);
    }
    const toe = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.12, 0.05), new THREE.MeshStandardMaterial({ color: "#3a4650", roughness: 0.7 }));
    toe.position.set(0, -0.87, 1.63);
    this.root.add(toe);

    // A stainless sink on the free left-hand end of the bench.
    const steel = new THREE.MeshStandardMaterial({ color: "#aab6bf", metalness: 0.75, roughness: 0.28 });
    const sinkRim = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.055, 0.7), steel);
    sinkRim.position.set(-3.0, 0.014, 0.25);
    this.root.add(sinkRim);
    const basin = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.012, 0.5),
      new THREE.MeshStandardMaterial({ color: "#7d8b95", metalness: 0.65, roughness: 0.3 }),
    );
    basin.position.set(-3.0, 0.047, 0.25);
    this.root.add(basin);
    this.sinkBasin = basin;
    const tapBase = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.34, 16), steel);
    tapBase.position.set(-3.42, 0.2, -0.17);
    this.root.add(tapBase);
    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.36, 12), steel);
    spout.rotation.z = Math.PI / 2;
    spout.position.set(-3.25, 0.37, -0.17);
    this.root.add(spout);
    const spoutDown = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.13, 12), steel);
    spoutDown.position.set(-3.07, 0.31, -0.17);
    this.root.add(spoutDown);

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.27, 40),
      new THREE.MeshBasicMaterial({ color: "#2f7fe0", transparent: true, opacity: 0.85 }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.005;
    this.ring.visible = false;
    this.root.add(this.ring);

    this.infoObjs = this.world.infoObjs;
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

    // Sodium on water: a molten silver ball that skates about, fizzing, leaving coloured trails
    // where an indicator meets the alkali it makes.
    this.naBall = new THREE.Mesh(new THREE.SphereGeometry(0.045, 20, 14), new THREE.MeshStandardMaterial({ color: "#eef2f5", metalness: 0.9, roughness: 0.1, emissive: "#5b636b" }));
    this.naBall.visible = false;
    g.add(this.naBall);
    this.naFizz = new THREE.InstancedMesh(new THREE.SphereGeometry(0.008, 6, 4), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85 }), 24);
    this.naFizz.count = 24;
    g.add(this.naFizz);
    this.naTrails = new THREE.InstancedMesh(new THREE.CircleGeometry(0.03, 14), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false }), 70);
    this.naTrails.count = 70;
    this.naTrails.renderOrder = 2;
    for (let i = 0; i < 70; i++) {
      this.naTrails.setColorAt(i, new THREE.Color("#ffffff"));
      this.naTrailState.push({ life: 0, x: 0, z: 0 });
    }
    g.add(this.naTrails);
    this.hideNaExtras();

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
    addContactShadow(g, BEAKER_R * 3.4, BEAKER_R * 3.4);

    g.userData.isBeaker = true;
    this.beaker = g;
    this.root.add(g);

    const streamGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 8);
    streamGeo.translate(0, -0.5, 0);
    this.stream = new THREE.Mesh(streamGeo, new THREE.MeshBasicMaterial({ color: "#dff1ff", transparent: true, opacity: 0.7 }));
    this.stream.visible = false;
    this.root.add(this.stream);
  }

  private buildShelf(items: Item[]) {
    // Two-tier shelf behind the beaker: 4 items per tier keeps the bench narrow enough for phones.
    const wood = new THREE.MeshStandardMaterial({ color: "#c9ad88", roughness: 0.72 });
    const caseWood = new THREE.MeshStandardMaterial({ color: "#e2e7ea", roughness: 0.7 });
    const backPanel = new THREE.Mesh(new THREE.BoxGeometry(4.72, 1.78, 0.04), caseWood);
    backPanel.position.set(0, 0.87, -1.72);
    this.root.add(backPanel);
    for (const side of [-2.33, 2.33]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.82, 1.04), caseWood);
      panel.position.set(side, 0.88, -1.22);
      this.root.add(panel);
    }
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(4.74, 0.08, 1.08), caseWood);
    canopy.position.set(0, 1.79, -1.22);
    this.root.add(canopy);
    const lightMat = new THREE.MeshBasicMaterial({ color: "#f6fbff" });
    const signMatLower = new THREE.MeshBasicMaterial({ map: plateTexture("ACIDS · BASES · INDICATORS") });
    const signMatUpper = new THREE.MeshBasicMaterial({ map: plateTexture("BENCH REAGENTS") });

    const tiers = [
      { y: 0.5, z: -1.0 },
      { y: 1.32, z: -1.45 },
    ];
    for (const tier of tiers) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.06, 0.5), wood);
      plank.position.set(0, tier.y - 0.03, tier.z);
      this.root.add(plank);
      for (const side of [-2.3, 2.3]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, tier.y, 0.5), wood);
        leg.position.set(side, tier.y / 2 - 0.03, tier.z);
        this.root.add(leg);
      }
      const strip = new THREE.Mesh(new THREE.BoxGeometry(4.42, 0.018, 0.045), lightMat);
      strip.position.set(0, tier.y - 0.066, tier.z + 0.17);
      this.root.add(strip);
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(1.55, 0.095),
        tier.y < 1 ? signMatLower : signMatUpper,
      );
      sign.position.set(0, tier.y - 0.018, tier.z + 0.258);
      this.root.add(sign);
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
          ? OFF_BENCH.clone()
          : where === "bench"
            ? new THREE.Vector3(benchXs[n % benchXs.length], 0, -0.35)
            : new THREE.Vector3(tierXs[n % 5], tiers[where === "lower" ? 0 : 1].y, tiers[where === "lower" ? 0 : 1].z);
      // Stockroom bottles stay hidden (and unloaded) until carried to the bench tray.
      if (where === "stock") {
        g.visible = false;
        this.stockIds.add(item.id);
      }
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
      addContactShadow(g, 0.5, 0.42);
      g.userData.itemId = item.id;
      g.userData.height = h;
      this.bottles.set(item.id, g);
      this.homes.set(item.id, home);
      this.root.add(g);
    });
  }

  /**
   * Stand a stockroom bottle on bench-tray slot `slot` (0–5), or take it off the bench (null).
   * Its detailed model is fetched the first time it reaches the bench.
   */
  placeStock(id: string, slot: number | null): boolean {
    const g = this.bottles.get(id);
    if (!g || !this.stockIds.has(id)) return false;
    const u = `stock:${id}`;
    // Leaving its old place (shelf place or wall tray slot)
    this.releaseStockPlace(u);
    let home: THREE.Vector3;
    if (slot === null) home = OFF_BENCH.clone();
    else {
      const h = this.stockHome(id);
      if (!h) return false;
      home = h.pos;
      if (h.shelf) this.shelf.set(u, h.shelf);
      if (h.wallSlot !== undefined) this.wallTray[h.wallSlot] = id;
    }
    this.homes.set(id, home);
    g.position.copy(home);
    g.visible = slot !== null;
    if (slot === null) this.traySlot.delete(id);
    else this.traySlot.set(id, slot);
    g.userData.unit = `stock:${id}`;
    // Set out here and now: it will not be laid out again when the benches are checked.
    if (slot !== null) this.shownUnits.add(`stock:${id}`);
    this.syncUnits();
    if (g.visible && g.userData.pendingModel) {
      const load = g.userData.pendingModel as () => void;
      delete g.userData.pendingModel;
      load();
    }
    if (slot === null && this.selectedId === id) this.setSelected(null);
    return true;
  }

  private isStock(id: string) {
    return this.stockIds.has(id);
  }

  /** Hide/show a bench-shelf bottle without removing it from the inventory. */
  setBottleHidden(id: string, hidden: boolean) {
    const g = this.bottles.get(id);
    if (g) g.visible = !hidden;
  }

  /**
   * Show the teacher's unlabelled bottle in the slot normally used by the known acid.
   * Its concentration is not on the label; the practical card is the only source of the aim.
   */
  setTeacherBottle(show: boolean) {
    if (!this.teacherBottle) {
      const h = 0.5;
      const r = 0.17;
      const g = new THREE.Group();
      const glass = new THREE.MeshStandardMaterial({ color: "#e8f2fb", transparent: true, opacity: 0.85, roughness: 0.25 });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 28), glass);
      body.position.y = h / 2;
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.15, 0.1, 20), glass);
      neck.position.y = h + 0.05;
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075, 0.075, 0.07, 20),
        new THREE.MeshStandardMaterial({ color: "#1f2d3a" }),
      );
      cap.position.y = h + 0.13;
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(0.32, 0.13),
        new THREE.MeshBasicMaterial({ map: labelTexture("HCl (unknown)") }),
      );
      label.position.set(0, h * 0.45, r + 0.012);
      g.add(body, neck, cap, label);
      addContactShadow(g, 0.5, 0.42);
      g.position.copy(this.homes.get("hcl01") ?? new THREE.Vector3(-1.84, 0.5, -1.0));
      g.visible = false;
      this.teacherBottle = g;
      this.root.add(g);
    }
    this.teacherBottle.visible = show;
  }

  /** Screen position (CSS px within the canvas) of a stockroom bottle or apparatus, for tests. */
  screenOf(id: string): { x: number; y: number } | null {
    const o = this.world.stockBottles.get(id) ?? this.world.apparatus.get(id);
    if (!o) return null;
    const box = new THREE.Box3().setFromObject(o);
    const p = box.getCenter(new THREE.Vector3()).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }

  /** World position of a point given in the active workstation's local frame (bench units). */
  private toWorld(x: number, y: number, z: number) {
    const r = this.benches.toRoot(this.benches.active, { x, z });
    return new THREE.Vector3(r.x, y, r.z).multiplyScalar(S).add(new THREE.Vector3(BENCH_ORIGIN.x, BENCH_ORIGIN.y, BENCH_ORIGIN.z));
  }

  /** A root-frame point in the active (or given) workstation's local frame. */
  private local(p: { x: number; z: number }, ws = this.benches.active): P2 {
    return this.benches.toLocal(ws, { x: p.x, z: p.z });
  }

  /** A local point of the active (or given) workstation as a root-frame vector. */
  private rootOf(p: P2, y = 0, ws = this.benches.active): THREE.Vector3 {
    const r = this.benches.toRoot(ws, p);
    return new THREE.Vector3(r.x, y, r.z);
  }

  private get rigPos(): THREE.Vector3 {
    return this.rig.group.position;
  }
  private get rackPos(): THREE.Vector3 {
    return this.rack.group.position;
  }

  /** The default view of your bench, or of the titration rig when you work in the flask. */
  private benchCam(): [THREE.Vector3, THREE.Vector3] {
    // Positions in the active workstation's frame: the view is of the bench you are working at,
    // and only follows a vessel that stands there.
    const ws = this.benches.active;
    const here = (u: string) => this.benches.ownerOf(u) === ws;
    const rig = this.local(this.rigPos);
    const rack = this.local(this.rackPos);
    if (this.activeVessel === "flask" && this.rig.flask.visible && !this.beaker.visible && here("rig")) {
      return [this.toWorld(rig.x + 1.4, 2.0, rig.z + 4.8), this.toWorld(rig.x + 0.6, 1.0, rig.z - 0.1)];
    }
    if (this.activeVessel === "flask" && this.rig.flask.visible && here("rig")) {
      return [this.toWorld(rig.x + 0.9, 2.4, rig.z + 4.4), this.toWorld(rig.x, 1.25, rig.z - 0.1)];
    }
    if (isTube(this.activeVessel) && here("rack")) {
      return [this.toWorld(rack.x * 0.6, 1.7, rack.z + 3.2), this.toWorld(rack.x * 0.8, 0.45, rack.z - 0.3)];
    }
    if (this.activeVessel === "beaker" && this.placeOf.beaker !== "bench" && this.placeOf.beaker !== "hotplate" && here("beaker")) {
      const p = this.local(this.beakerTarget);
      const y = this.beakerTarget.y;
      return [this.toWorld(p.x * 0.8, 2.5 + y * 0.6, 5.0), this.toWorld(p.x * 0.8, 0.6 + y * 0.6, -0.3)];
    }
    // An island bench is long: centre the view on what stands there.
    if (this.benches.activeDef.kind === "island") {
      const xs = this.benches.arrangement(ws).map((o) => o.x);
      const cx = xs.length ? Math.max(-3, Math.min(3, (Math.min(...xs) + Math.max(...xs)) / 2)) : 0;
      return [this.toWorld(cx, 2.6, 6.4), this.toWorld(cx, 0.72, -0.45)];
    }
    return [this.toWorld(0, 2.6, 6.4), this.toWorld(0, 0.72, -0.45)];
  }

  /**
   * Move to a familiar view. Presets keep the camera outside the scene furniture and reset any
   * label/meniscus close-up so the normal orbit controls remain predictable afterwards.
   */
  setCameraPreset(preset: CameraPreset) {
    if (this.mode !== "bench") return;
    if (preset === "selected" && this.focusSelected()) return;
    this.benchView = null;
    this.meniscusFocus = false;
    this.controls.enabled = true;
    this.controls.maxPolarAngle = preset === "overhead" ? 1.56 : 1.48;
    this.controls.minDistance = preset === "glassware" ? 0.45 * S : 1.2 * S;
    let pos: THREE.Vector3;
    let target: THREE.Vector3;
    switch (preset) {
      case "room":
        pos = this.toWorld(0, 3.45, 9.0);
        target = this.toWorld(0, 0.9, -0.7);
        break;
      case "glassware": {
        const b = this.benches.ownerOf("beaker") === this.benches.active ? this.local(this.beakerTarget) : this.benches.activeDef.layout.spots.beaker;
        pos = this.toWorld(b.x - 0.35, 1.75, b.z + 3.15);
        target = this.toWorld(b.x, 0.52, b.z + 0.1);
        break;
      }
      case "overhead":
        pos = this.toWorld(0.05, 5.2, 0.45);
        target = this.toWorld(0, 0, -0.35);
        break;
      default:
        [pos, target] = this.benchCam();
    }
    this.startTween(pos, target, () => {
      if (preset !== "glassware") this.controls.minDistance = 1.2 * S;
    });
  }

  /** Close in on the selected bottle, or return false so the caller can fall back to bench. */
  focusSelected(): boolean {
    if (this.mode !== "bench" || !this.selectedId) return false;
    const g = this.bottles.get(this.selectedId);
    if (!g || !g.visible) return false;
    this.benchView = null;
    this.meniscusFocus = false;
    this.controls.enabled = true;
    this.controls.maxPolarAngle = 1.48;
    const box = new THREE.Box3().setFromObject(g);
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const dist = Math.max(0.6 * S, size.y * 1.45 + 0.2 * S);
    this.controls.minDistance = 0.3 * S;
    this.startTween(new THREE.Vector3(c.x, c.y + 0.08 * S, c.z + dist), c);
    return true;
  }

  /** Turn the selected bottle in place so its label can be read from the current angle. */
  rotateSelected(degrees: number) {
    if (this.mode !== "bench" || !this.selectedId) return;
    const g = this.bottles.get(this.selectedId);
    if (g && g.visible) g.rotation.y += THREE.MathUtils.degToRad(degrees);
  }

  /** Switch to walking (from wherever the camera is) or back to the bench. */
  setMode(mode: ViewMode) {
    if (mode === this.mode) return;
    // Whatever is in your hands goes back down before you work at a bench.
    if (mode === "bench" && this.carry && !this.putBackCarry()) {
      this.onKitRefused("Put down what you are carrying first.");
      return;
    }
    if (this.benchView) {
      this.benchView = null;
      this.controls.minDistance = 1.2 * S;
    }
    this.mode = mode;
    this.hoverFocus = null;
    this.ix.setFocus(null);
    this.ix.setReticle(mode === "walk");
    this.ix.setTouchButtons(mode === "walk" && !this.finePointer);
    if (mode === "bench") {
      this.ix.hideGlints();
      if (this.locked) document.exitPointerLock();
    }
    if (mode === "walk") {
      this.controls.enabled = false;
      this.camTween = null;
      // Step back from the bench you were working at, facing it
      const bench = this.benches.activeDef.stand;
      this.walker.x = bench.x;
      this.walker.z = bench.z;
      this.walker.yaw = bench.yaw;
      this.walker.pitch = -0.25;
      this.walker.enabled = true;
      this.camera.fov = this.camera.aspect < 0.9 ? 70 : 62;
      this.camera.updateProjectionMatrix();
    } else {
      this.walker.enabled = false;
      this.walker.cancelGlide();
      this.controls.enabled = true;
      this.applyOrbitLimits();
      this.resize();
      const [pos, target] = this.benchCam();
      this.startTween(pos, target);
    }
    this.onPlace(this.walker.room, mode);
  }

  /** Glide to a named spot ("bench" walks up to the active workstation, then switches to the bench view). */
  goTo(spotId: string) {
    if (spotId === "bench") return this.goToWorkstation(this.benches.active);
    const spot = SPOTS.find((p) => p.id === spotId);
    if (!spot) return;
    if (this.mode === "bench") this.setMode("walk");
    this.walker.glideTo(spot.x, spot.z, spot.yaw, spotId === "bench" ? () => this.setMode("bench") : undefined);
  }

  private buildRig() {
    this.rig.group.position.copy(RIG_POS);
    this.rig.group.scale.setScalar(1 / S); // the rig is built in metres
    this.rig.setParts({ burette: false, flask: false, tile: false });
    this.root.add(this.rig.group);
    // Green ring under the vessel you are working in
    this.activeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.56, 48),
      new THREE.MeshBasicMaterial({ color: "#2e9a4a", transparent: true, opacity: 0.7 }),
    );
    this.activeRing.rotation.x = -Math.PI / 2;
    this.activeRing.position.set(BEAKER_POS.x, 0.004, BEAKER_POS.z);
    this.activeRing.visible = false;
    this.root.add(this.activeRing);
  }

  private buildHeatKit() {
    const big = 1 / S; // apparatus models are in metres
    // Hot plate: the plate glows when it is on.
    const hp = makeApparatus("hotplate");
    hp.scale.setScalar(big);
    hp.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m && "metalness" in m && (o.userData.heatTop || m.metalness === 0.4)) {
        const own = m.clone();
        (o as THREE.Mesh).material = own;
        this.hotplateTop = own;
      }
    });
    this.hotplate.add(hp);
    for (const g of [this.hotplate, this.tripod, this.bath]) g.userData.tool = "heating";
    this.hotplate.visible = false;
    this.root.add(this.hotplate);
    // Tripod and gauze over the Bunsen burner, sized for the bench beaker.
    const tri = makeApparatus("tripod");
    tri.scale.set(big * 1.35, big * 1.05, big * 1.35);
    this.tripod.add(tri);
    this.tripod.position.copy(this.burner.position);
    this.tripod.visible = false;
    this.root.add(this.tripod);
    // Thermostatic water bath at the front right.
    const wb = makeApparatus("waterbath");
    wb.scale.set(big * 1.15, big, big * 1.1);
    this.bath.add(wb);
    this.bath.position.copy(BATH_POS);
    this.bath.visible = false;
    this.root.add(this.bath);
  }

  private buildProbes() {
    const mk = (body: string, tip: string) => {
      const g = new THREE.Group();
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.1, 12), new THREE.MeshStandardMaterial({ color: body, roughness: 0.5 }));
      rod.position.y = 0.55;
      const end = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), new THREE.MeshStandardMaterial({ color: tip, transparent: true, opacity: 0.8 }));
      const cable = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 1.1, 0), new THREE.Vector3(0.1, 1.35, -0.2), new THREE.Vector3(0.3, 1.2, -0.9)]), 12, 0.012, 6),
        new THREE.MeshStandardMaterial({ color: "#222" }),
      );
      g.add(rod, end, cable);
      g.visible = false;
      this.root.add(g);
      return g;
    };
    this.probes.ph = mk("#2b3a46", "#cfe8ff"); // glass bulb electrode
    this.probes.cond = mk("#9aa5ae", "#555"); // conductivity cell
    this.probes.ph.userData.tool = this.probes.cond.userData.tool = "meters";
  }

  /** Show the probes of the meters that have been collected (in the working vessel). */
  setProbes(p: { ph: boolean; cond: boolean }) {
    this.probes.ph.visible = p.ph;
    this.probes.cond.visible = p.cond;
  }

  private placeProbes() {
    const v = this.vesselAt(this.activeVessel);
    const tube = isTube(this.activeVessel);
    const r = this.activeVessel === "beaker" ? BEAKER_R * 0.55 : tube ? 0.0 : 0.06 / S * 0.25;
    const bottom = this.activeVessel === "beaker" ? this.beaker.position.y + 0.08 : tube ? 0.1 : this.rig.flask.position.y / S + 0.06;
    this.probes.ph.position.set(v.pos.x - r, bottom, v.pos.z - r * 0.3);
    this.probes.cond.position.set(v.pos.x + r, bottom, v.pos.z - r * 0.3);
    // Thin probes for the narrow flask neck
    const k = this.activeVessel === "flask" ? 0.6 : tube ? 0.28 : 1;
    this.probes.ph.scale.set(k, 1, k);
    this.probes.cond.scale.set(k, 1, k);
    // Only one probe fits in a test tube at a time
    if (tube) this.probes.cond.position.x += 0.12;
  }

  /** Show the heating kit that has been collected. */
  setHeatKit(k: { hotplate: boolean; tripod: boolean; bath: boolean }) {
    const was = this.hotplate.visible === k.hotplate && this.tripod.visible === k.tripod && this.bath.visible === k.bath;
    this.hotplate.visible = k.hotplate;
    this.tripod.visible = k.tripod;
    this.bath.visible = k.bath;
    if (!this.hotplate.userData.placed && !(this.carry?.unit === "hotplate")) this.hotplate.position.copy(this.hotplateHome); // where it was last slid to
    if (!was) this.syncUnits();
  }

  /** Stand a vessel on the bench, the hot plate, the tripod (beaker only) or in the water bath. */
  setPlace(id: "beaker" | "flask", place: Place) {
    this.placeOf[id] = place;
    const lift = HOTPLATE_H / S;
    // The flask stays clamped under the burette, so the hot plate is slid under the clamp for it.
    // The beaker is carried to the hot plate wherever the hot plate stands.
    if (this.placeOf.flask === "hotplate") {
      this.hotplate.position.set(this.rigPos.x, 0, this.rigPos.z);
      this.hotplate.userData.placed = true;
    } else {
      this.hotplate.userData.placed = false;
      this.hotplate.position.copy(this.hotplateHome);
    }
    if (id === "beaker") {
      const hp = this.hotplateHome;
      const bu = this.burner.position;
      const ba = this.bath.position;
      this.beakerTarget =
        place === "hotplate"
          ? new THREE.Vector3(hp.x, lift, hp.z)
          : place === "tripod"
            ? new THREE.Vector3(bu.x, 0.215 * 1.05 / S, bu.z)
            : place === "bath"
              ? new THREE.Vector3(ba.x, BATH_FLOOR / S, ba.z)
              : this.beakerHome.clone();
    } else {
      if (place === "bath") this.rig.place("away", 0, this.rootToRig(this.bath.position).setY(BATH_FLOOR));
      else this.rig.place("rig", place === "hotplate" ? HOTPLATE_H : 0);
    }
    this.syncUnits();
    // Keep the working vessel in view
    if (id === this.activeVessel && this.mode === "bench" && !this.benchView && id === "beaker") {
      const [pos, target] = this.benchCam();
      this.startTween(pos, target);
    }
  }

  /** Water-bath display (set temperature). */
  setBathDisplay(c: number) {
    setScreenText(this.bath, c.toFixed(1));
  }

  /** Hot plate glow (0 = off … 1 = high). */
  setHotplateLevel(level: number) {
    if (!this.hotplateTop) return;
    this.hotplateTop.emissive = new THREE.Color("#ff3b1f");
    this.hotplateTop.emissiveIntensity = level * 0.9;
  }

  /** Does the flask stand under the burette jet? */
  get flaskUnderBurette() {
    return this.rig.underBurette;
  }

  /** Show the rig parts that have been collected. */
  setRig(p: { beaker: boolean; burette: boolean; flask: boolean; tile: boolean }) {
    this.rig.setParts(p);
    this.beaker.visible = p.beaker;
    this.syncUnits();
    this.activeRing.visible = [p.beaker, p.flask, this.rack.group.visible].filter(Boolean).length > 1;
  }

  /** Choose the working vessel (pours, pipettes and readings go here). */
  setActiveVessel(id: VesselId) {
    const changed = id !== this.activeVessel;
    this.activeVessel = id;
    const at = this.vesselAt(id).pos;
    this.activeRing.position.set(at.x, 0.004, at.z);
    this.activeRing.scale.setScalar(id === "beaker" ? 1 : id === "flask" ? 0.42 : 0.16);
    // Only needed when there is a choice of vessel
    this.activeRing.visible = [this.rig.flask.visible, this.beaker.visible, this.rack.group.visible].filter(Boolean).length > 1;
    if (changed && this.mode === "bench" && !this.benchView) {
      const [pos, target] = this.benchCam();
      this.startTween(pos, target);
    }
  }

  /** Show the test-tube rack (once collected). */
  setTubes(visible: boolean) {
    const changed = this.rack.group.visible !== visible;
    this.rack.group.visible = visible;
    if (changed) this.syncUnits();
  }

  /** Bench-local position of a vessel and its rim height (bench units). */
  private vesselAt(id: VesselId): { pos: THREE.Vector3; top: number } {
    if (isTube(id)) {
      const k = Number(id.slice(4));
      const off = rotate({ x: this.rack.tubeX(k) / S, z: 0 }, this.rack.group.rotation.y);
      return { pos: this.rackPos.clone().setY(0).add(new THREE.Vector3(off.x, 0, off.z)), top: TUBE_H / S };
    }
    // A vessel in the learner's hand still has its place on the bench: the camera, the ring and
    // its readout stay there rather than following the hand.
    const held = this.vesselDrag?.moved && this.vesselDrag.id === id ? this.vesselDrag.homePos : null;
    const bp = id === "beaker" ? held ?? this.beaker.position : held ?? this.rig.flask.position;
    return id === "beaker"
      ? { pos: bp.clone().setY(0), top: BEAKER_H + bp.y }
      : { pos: this.rigToRoot(bp), top: (bp.y + FLASK_H) / S };
  }

  /* ---------- spatula and forceps: how solids get from the jar into a vessel ---------- */

  private tools!: Record<SolidTool, THREE.Group>;
  /** The part that rolls (spatula) or the two prongs (forceps). */
  private toolParts!: { roll: THREE.Group; prongs: [THREE.Object3D, THREE.Object3D]; mound: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>; chip: THREE.Mesh; ribbon: THREE.Mesh };
  private toolLoaded: SolidTool | null = null;
  private grains!: THREE.InstancedMesh;
  private grainState: { on: boolean; p: THREE.Vector3; v: THREE.Vector3; floor: number }[] = [];
  private dropping: { m: THREE.Mesh; v: THREE.Vector3; floor: number; spin: number }[] = [];

  private buildSolidTools() {
    const steel = new THREE.MeshStandardMaterial({ color: "#c9ced4", metalness: 0.85, roughness: 0.28 });
    const handleMat = new THREE.MeshStandardMaterial({ color: "#2b3138", roughness: 0.6 });
    const tile = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.025, 0.5), new THREE.MeshStandardMaterial({ color: "#f4f6f8", roughness: 0.4 }));
    tile.position.copy(TOOL_TILE_POS).setY(0.0125);
    tile.receiveShadow = true;
    this.root.add(tile);
    this.toolTile = tile;
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.12), new THREE.MeshBasicMaterial({ map: labelTexture("Spatula · Forceps"), transparent: true }));
    tag.rotation.x = -Math.PI / 2;
    tag.position.copy(TOOL_TILE_POS).add(new THREE.Vector3(0, 0.027, 0.2));
    this.root.add(tag);
    this.toolTag = tag;

    // Spatula: a flat steel blade with a shallow scoop at the tip (the origin) and a dark handle.
    const spatula = new THREE.Group();
    const roll = new THREE.Group();
    const scoop = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), steel);
    scoop.scale.set(1.15, 0.35, 0.8);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.012, 0.05), steel);
    blade.position.x = 0.28;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.34, 12), handleMat);
    handle.rotation.z = Math.PI / 2;
    handle.position.x = 0.66;
    const mound = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1 }));
    mound.scale.set(1.1, 0.55, 0.75);
    mound.position.y = -0.004;
    mound.visible = false;
    roll.add(scoop, blade, handle, mound);
    spatula.add(roll);
    spatula.userData.info = "spatula";

    // Forceps: two springy steel prongs joined at the back, tips at the origin.
    const forceps = new THREE.Group();
    const prong = () => {
      const g = new THREE.Group();
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.016, 0.018), steel);
      arm.position.x = 0.31;
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.024), new THREE.MeshStandardMaterial({ color: "#aeb4ba", metalness: 0.6, roughness: 0.55 }));
      grip.position.x = 0.38;
      g.add(arm, grip);
      return g;
    };
    const p1 = prong();
    const p2 = prong();
    const joint = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.07), steel);
    joint.position.x = 0.62;
    const chip = new THREE.Mesh(new THREE.DodecahedronGeometry(0.045, 0), new THREE.MeshStandardMaterial({ color: "#f2efe8", roughness: 0.9 }));
    const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.006, 0.035), new THREE.MeshStandardMaterial({ color: "#b9bcc2", metalness: 0.7, roughness: 0.35 }));
    ribbon.rotation.y = Math.PI / 2;
    chip.visible = ribbon.visible = false;
    forceps.add(p1, p2, joint, chip, ribbon);
    forceps.userData.info = "forceps";

    this.tools = { spatula, forceps };
    this.toolParts = { roll, prongs: [p1, p2], mound, chip, ribbon };
    for (const g of [spatula, forceps]) {
      g.traverse((o) => {
        o.castShadow = true;
        o.userData.info = g.userData.info; // any part of the tool tells you what it is
      });
      this.root.add(g);
    }
    this.setProngs(0.022);
    this.restTool("spatula");
    this.restTool("forceps");

    this.buildSplints();
    this.buildMarker();
    this.buildWasteCan();

    this.grains = new THREE.InstancedMesh(new THREE.SphereGeometry(0.011, 5, 4), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1 }), 60);
    this.grains.count = 60;
    for (let i = 0; i < 60; i++) this.grainState.push({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), floor: 0 });
    this.root.add(this.grains);
    this.hideGrains();
  }

  private restOf(tool: SolidTool) {
    return this.tilePos.clone().add(this.handOff(-0.38, 0.045, tool === "spatula" ? -0.09 : 0.1));
  }

  /** Put a tool back on its tile, empty. */
  private restTool(tool: SolidTool) {
    const g = this.tools[tool];
    g.position.copy(this.restOf(tool));
    g.rotation.set(0, this.handYaw, 0); // lies along the tile, turned with the bench
    this.toolParts.roll.rotation.x = 0;
    if (tool === "forceps") this.setProngs(0.022);
    this.loadTool(tool, null);
  }

  /** Tips of the forceps this far apart (each prong turns about the joint at the back). */
  private setProngs(gap: number) {
    // Each prong turns about the joint at x = 0.62 so its back end stays put and its tip moves out.
    const a = Math.atan2(gap / 2, 0.62);
    const [p0, p1] = this.toolParts.prongs;
    p0.rotation.y = a;
    p1.rotation.y = -a;
    p0.position.set(0.62 - 0.62 * Math.cos(a), 0, 0.62 * Math.sin(a));
    p1.position.set(0.62 - 0.62 * Math.cos(a), 0, -0.62 * Math.sin(a));
  }

  /** Load a tool with a portion of a solid (shown as a mound, a chip or a strip of ribbon), or empty it. */
  private loadTool(tool: SolidTool, item: Pick<Item, "form" | "color"> | null) {
    const { mound, chip, ribbon } = this.toolParts;
    if (tool === "spatula") {
      mound.visible = !!item;
      if (item) mound.material.color.set(item.color);
    } else {
      chip.visible = !!item && item.form === "chips";
      ribbon.visible = !!item && item.form === "ribbon";
      if (item) ((item.form === "ribbon" ? ribbon : chip).material as THREE.MeshStandardMaterial).color.set(item.color);
      this.setProngs(item ? (item.form === "ribbon" ? 0.008 : 0.07) : 0.022);
    }
    this.toolLoaded = item ? tool : this.toolLoaded === tool ? null : this.toolLoaded;
  }

  private hideGrains() {
    for (let i = 0; i < this.grainState.length; i++) {
      this.grainState[i].on = false;
      this.dummy.position.set(0, -99, 0);
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.grains.setMatrixAt(i, this.dummy.matrix);
    }
    this.grains.instanceMatrix.needsUpdate = true;
  }

  private stepToolAnim(a: PourAnim, dt: number) {
    const ease = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x));
    const g = a.group;
    const tool = a.tool!;
    const tgt = this.vesselAt(this.pourInto);
    const over = new THREE.Vector3(tgt.pos.x, tgt.top + 0.16, tgt.pos.z);
    const aboveJar = a.jar!.clone().add(new THREE.Vector3(0, 0.3, 0));
    const t = a.t;
    if (t < 0.5) {
      // Off the tile and over to the jar.
      g.position.lerpVectors(a.start, aboveJar, ease(t / 0.5));
      g.rotation.z = 0.35 * ease(t / 0.5);
    } else if (t < 0.8) {
      // Into the jar and out with a portion.
      const k = Math.sin(((t - 0.5) / 0.3) * Math.PI);
      g.position.copy(aboveJar).add(new THREE.Vector3(0, -0.3 * k, 0));
      if (t > 0.65 && this.toolLoaded !== tool) this.loadTool(tool, { form: a.form as Item["form"], color: a.color });
      if (t > 0.65 || a.start.distanceTo(aboveJar) < 0) a.start = aboveJar.clone();
    } else if (t < 1.4) {
      g.position.lerpVectors(aboveJar, over, ease((t - 0.8) / 0.6));
      g.rotation.z = 0.35;
      a.start = g.position.clone();
    } else if (t < 1.95) {
      // The drop: the spatula rolls so the powder slides off; the forceps open.
      g.position.lerpVectors(a.start, over, ease((t - 1.4) / 0.15));
      const k = (t - 1.4) / 0.55;
      const floor = this.surfaceRootY(this.pourInto);
      if (tool === "spatula") {
        this.toolParts.roll.rotation.x = -1.5 * ease(k * 1.6);
        if (k > 0.25 && k < 0.85) this.emitGrains(g.position, floor, a.color, dt);
      } else if (this.toolLoaded === tool && k > 0.2) {
        // Let go of the piece: it falls free of the prongs.
        const piece = a.form === "ribbon" ? this.toolParts.ribbon : this.toolParts.chip;
        const m = piece.clone() as THREE.Mesh;
        m.material = (piece.material as THREE.Material).clone();
        m.position.copy(g.position);
        m.visible = true;
        this.root.add(m);
        this.dropping.push({ m, v: new THREE.Vector3(0, -0.3, 0), floor: floor + 0.02, spin: (Math.random() - 0.5) * 6 });
        this.loadTool(tool, null);
        this.setProngs(0.09);
      }
      if (tool === "spatula" && k > 0.85 && this.toolLoaded === tool) this.loadTool(tool, null);
      if (!a.poured && k > 0.45) {
        a.poured = true;
        a.onPour();
        if (this.pourInto === "flask") this.rig.swirlFlask();
      }
    } else if (t < 2.55) {
      const k = ease((t - 1.95) / 0.6);
      g.position.lerpVectors(over, a.home, k);
      g.rotation.z = 0.35 * (1 - k);
      this.toolParts.roll.rotation.x = -1.5 * (1 - k);
      if (tool === "forceps") this.setProngs(0.09 - 0.068 * k);
    } else {
      this.restTool(tool);
      this.anim = null;
      a.resolve();
    }
  }

  /** Powder sliding off the spatula: a few grains each frame, falling into the vessel. */
  private emitGrains(from: THREE.Vector3, floor: number, color: string, dt: number) {
    (this.grains.material as THREE.MeshStandardMaterial).color.set(color);
    let n = Math.max(1, Math.round(dt * 70));
    for (const gs of this.grainState) {
      if (gs.on || n <= 0) continue;
      gs.on = true;
      gs.p.copy(from).add(new THREE.Vector3((Math.random() - 0.5) * 0.06, -0.02, (Math.random() - 0.5) * 0.05));
      gs.v.set((Math.random() - 0.5) * 0.15, -0.2 - Math.random() * 0.3, (Math.random() - 0.5) * 0.15);
      gs.floor = floor;
      n--;
    }
  }

  private stepSolids(dt: number) {
    let any = false;
    this.grainState.forEach((gs, i) => {
      if (!gs.on) return;
      any = true;
      gs.v.y -= 6 * dt;
      gs.p.addScaledVector(gs.v, dt);
      if (gs.p.y <= gs.floor) gs.on = false;
      this.dummy.position.copy(gs.on ? gs.p : new THREE.Vector3(0, -99, 0));
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(gs.on ? 1 : 0);
      this.dummy.updateMatrix();
      this.grains.setMatrixAt(i, this.dummy.matrix);
    });
    if (any) this.grains.instanceMatrix.needsUpdate = true;
    for (const d of [...this.dropping]) {
      d.v.y -= 6 * dt;
      d.m.position.addScaledVector(d.v, dt);
      d.m.rotation.x += d.spin * dt;
      if (d.m.position.y <= d.floor) {
        // In the vessel now: the vessel's own drawing of its contents takes over.
        this.root.remove(d.m);
        this.dropping.splice(this.dropping.indexOf(d), 1);
      }
    }
  }

  /* ---------- wooden splints: lit in the Bunsen flame, shaken out to glow, held at a vessel's mouth ---------- */

  /** Test the gas at a vessel's mouth with a lighted or glowing splint; null if the test could not be made (e.g. stoppered). */
  onSplintTest: (id: VesselId, splint: "lit" | "glowing", depth: number) => { outcome: string; splint: "lit" | "glowing" | "out"; text: string } | null = () => null;
  /** A splint effect at a screen point: a flame lit, blown out, a pop. */
  onSplintFx: (kind: "lit" | "blown" | "pop" | "out", x: number, y: number) => void = () => {};

  private splintPot!: THREE.Group;
  private splint!: THREE.Group;
  private splintParts!: { flame: THREE.Group; ember: THREE.Mesh; char: THREE.Mesh };
  private splintState: "fresh" | "lit" | "glowing" | "out" = "fresh";
  private splintLife = 0;
  private splintBoost = 0;
  private splintDrag: {
    downX: number; downY: number; moved: boolean; target: VesselId | null; inFlame: boolean; flameT: number; depth: number;
    shakeT: number; lastX: number; lastY: number; lastMs: number; done: number;
  } | null = null;
  private popBurst?: { m: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>; t: number };

  private buildSplints() {
    const wood = new THREE.MeshStandardMaterial({ color: "#d9b77e", roughness: 0.85 });
    // A small pot of splints at the right of the tile.
    const pot = new THREE.Group();
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.2, 20, 1, true), new THREE.MeshStandardMaterial({ color: "#e8eef2", roughness: 0.3, side: THREE.DoubleSide }));
    cup.position.y = 0.1;
    pot.add(cup);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const stick = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.36, 0.014), wood);
      stick.position.set(Math.cos(a) * 0.035, 0.2, Math.sin(a) * 0.035);
      stick.rotation.set(Math.sin(a) * 0.12, 0, -Math.cos(a) * 0.12);
      pot.add(stick);
    }
    pot.position.copy(TOOL_TILE_POS).add(new THREE.Vector3(0.38, 0.025, -0.05));
    pot.traverse((o) => {
      o.castShadow = true;
      o.userData.info = "splints";
      o.userData.splints = true;
    });
    this.root.add(pot);
    this.splintPot = pot;

    // The splint in your hand: tip at the origin, the stick running back along +x.
    const g = new THREE.Group();
    const stick = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.016, 0.016), wood);
    stick.position.x = 0.31;
    const char = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.018, 0.018), new THREE.MeshStandardMaterial({ color: "#2a1d14", roughness: 1 }));
    char.position.x = 0.03;
    char.visible = false;
    const ember = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8), new THREE.MeshBasicMaterial({ color: "#ff5a1f" }));
    ember.visible = false;
    const flame = new THREE.Group();
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.16, 14, 1, true), new THREE.MeshBasicMaterial({ color: "#ffb02e", transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    outer.position.y = 0.07;
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.08, 12, 1, true), new THREE.MeshBasicMaterial({ color: "#fff1b0", transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    inner.position.y = 0.04;
    flame.add(outer, inner);
    flame.visible = false;
    g.add(stick, char, ember, flame);
    g.visible = false;
    this.root.add(g);
    this.splint = g;
    this.splintParts = { flame, ember, char };
  }

  private setSplintState(s: "fresh" | "lit" | "glowing" | "out") {
    this.splintState = s;
    this.splintLife = s === "lit" ? 30 : s === "glowing" ? 15 : 0; // a splint burns down; an ember dies
    const { flame, ember, char } = this.splintParts;
    flame.visible = s === "lit";
    ember.visible = s === "glowing";
    char.visible = s !== "fresh";
  }

  private rootScreen(rootPos: THREE.Vector3): { x: number; y: number } | null {
    const p = this.root.localToWorld(rootPos.clone()).project(this.camera);
    if (p.z > 1) return null;
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }

  /** The Bunsen flame's tip, in bench units. */
  private flameRoot(): THREE.Vector3 {
    return this.root.worldToLocal(this.flame.localToWorld(new THREE.Vector3(0, 0.12, 0)));
  }

  private bindSplintDrag(el: HTMLCanvasElement) {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPt = new THREE.Vector3();
    el.addEventListener("pointerdown", (e) => {
      if (this.splintDrag?.done) {
        // Reaching for a new splint: the used one goes in the bin now.
        this.splint.visible = false;
        this.splintDrag = null;
      }
      if (this.mode !== "bench" || this.busy || this.anim || this.bottleDrag || this.vesselDrag || this.splintDrag) return;
      const hit = this.pick(e);
      if (!hit?.userData.splints) return;
      this.splintDrag = { downX: e.clientX, downY: e.clientY, moved: false, target: null, depth: 0, inFlame: false, flameT: 0, shakeT: 0, lastX: e.clientX, lastY: e.clientY, lastMs: performance.now(), done: 0 };
      this.controls.enabled = false;
    });
    el.addEventListener("pointermove", (e) => {
      const d = this.splintDrag;
      if (!d || d.done) return;
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.downX, e.clientY - d.downY) < 8) return;
        d.moved = true;
        this.setSplintState("fresh");
        this.splint.visible = true;
      }
      // Shaking a lit splint blows the flame out and leaves a glowing tip, as you would by hand.
      // Browsers merge pointer moves into one per frame, so measure the whole path the hand took.
      const now = performance.now();
      const ms = Math.max(1, now - d.lastMs);
      const pts = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
      let path = 0;
      let px = d.lastX;
      let py = d.lastY;
      for (const c of pts.length ? pts : [e]) {
        path += Math.hypot(c.clientX - px, c.clientY - py);
        px = c.clientX;
        py = c.clientY;
      }
      const speed = (path / ms) * 1000;
      if (this.splintState === "lit" && !d.inFlame && speed > 1200) {
        d.shakeT += ms / 1000;
        if (d.shakeT > 0.25) {
          this.setSplintState("glowing");
          d.shakeT = 0;
          const at = this.rootScreen(this.splint.position);
          if (at) this.onSplintFx("blown", at.x, at.y);
        }
      } else d.shakeT = Math.max(0, d.shakeT - (ms / 1000) * 0.5);
      d.lastX = e.clientX;
      d.lastY = e.clientY;
      d.lastMs = now;

      // In the burner flame?
      const flameAt = this.rootScreen(this.flameRoot());
      d.inFlame = !!flameAt && this.burner.visible && Math.hypot(flameAt.x - e.clientX, flameAt.y - e.clientY) < 70;
      // Or at a vessel's mouth?
      let best: VesselId | null = null;
      if (!d.inFlame) {
        let bestD = 110;
        for (const id of ["beaker", "flask", ...TUBE_IDS] as VesselId[]) {
          if (!this.canPourInto(id)) continue;
          const at = this.vesselScreen(id);
          if (!at) continue;
          const dist = Math.hypot(at.x - e.clientX, at.y - e.clientY);
          if (dist < bestD) {
            bestD = dist;
            best = id;
          }
        }
      }
      d.target = best;
      if (d.inFlame) {
        this.splint.position.copy(this.flameRoot()).add(new THREE.Vector3(0, -0.04, 0));
      } else if (best) {
        // Tip just inside the mouth; move down to lower it towards the liquid.
        const v = this.vesselAt(best);
        const mouth = this.vesselScreen(best)!;
        const surf = this.rootScreen(new THREE.Vector3(v.pos.x, this.surfaceRootY(best) + 0.05, v.pos.z));
        const span = surf ? Math.max(20, surf.y - mouth.y) : 60;
        d.depth = Math.min(1, Math.max(0, (e.clientY - mouth.y) / span));
        const yTop = v.top - 0.03;
        const yLow = Math.min(yTop, this.surfaceRootY(best) + 0.05);
        this.splint.position.set(v.pos.x, yTop + (yLow - yTop) * d.depth, v.pos.z);
      } else {
        const benchWorld = this.root.localToWorld(new THREE.Vector3(0, 0, 0));
        plane.constant = -benchWorld.y;
        this.ray(e);
        if (this.raycaster.ray.intersectPlane(plane, hitPt)) {
          const p = this.root.worldToLocal(hitPt.clone());
          this.splint.position.set(p.x, 0.6, p.z);
        }
      }
      this.splint.rotation.set(0, 0, 0.5);
      const name = best ? this.vesselName(best) : "Bunsen burner";
      const verb = d.inFlame
        ? this.flame.visible ? (this.splintState === "lit" ? "Lit. Take it out, or shake it to leave a glowing tip" : "Hold it in the flame to light it") : "The burner is off: light it first"
        : best
          ? this.splintState === "lit" ? `Let go to test the gas with the lighted splint${d.depth > 0.15 ? " (lowered in)" : ". Move down to lower it in"}`
          : this.splintState === "glowing" ? `Let go to test the gas with the glowing splint${d.depth > 0.15 ? " (lowered in)" : ""}`
          : this.splintState === "out" ? "This splint has gone out: take a fresh one"
          : "Light the splint in the burner flame first"
          : null;
      this.hoverFocus = verb ? { id: `splint-${name}-${verb}`, obj: d.inFlame ? this.burner : this.vesselObject(best!), key: d.inFlame ? "Hold" : "Release", name, verb, run: () => {} } : null;
      el.style.cursor = "grabbing";
    });
    const finish = (e: PointerEvent) => {
      const d = this.splintDrag;
      if (!d || d.done) return;
      this.hoverFocus = null;
      if (this.mode === "bench") this.controls.enabled = true;
      if (!d.moved) {
        this.splintDrag = null;
        return; // a tap: the pot tells you what it is
      }
      this.endDragUp(e);
      if (d.target && (this.splintState === "lit" || this.splintState === "glowing")) {
        const r = this.onSplintTest(d.target, this.splintState, d.depth);
        if (r) {
          const v = this.vesselAt(d.target);
          const mouth = new THREE.Vector3(v.pos.x, v.top, v.pos.z);
          const at = this.rootScreen(mouth);
          if (r.outcome === "pop") {
            this.startPop(mouth);
            if (at) this.onSplintFx("pop", at.x, at.y);
          } else if (r.outcome === "brighter") this.splintBoost = 1.2;
          if (r.splint === "out" && at) this.onSplintFx("out", at.x, at.y);
          if (r.splint === "lit" && this.splintState === "glowing" && at) this.onSplintFx("lit", at.x, at.y);
          this.setSplintState(r.splint);
          d.done = 1.4; // leave it at the mouth a moment so the result can be seen
          return;
        }
      }
      // Not used for a test: a used splint goes in the bin.
      this.splint.visible = false;
      this.splintDrag = null;
    };
    el.addEventListener("pointerup", finish, { capture: true });
    el.addEventListener("pointercancel", finish);
  }

  private startPop(at: THREE.Vector3) {
    if (!this.popBurst) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), new THREE.MeshBasicMaterial({ color: "#ffd27a", transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.root.add(m);
      this.popBurst = { m, t: 1 };
    }
    this.popBurst.m.position.copy(at).add(new THREE.Vector3(0, 0.05, 0));
    this.popBurst.t = 0;
  }

  private stepSplint(dt: number) {
    const d = this.splintDrag;
    const { flame, ember } = this.splintParts;
    if (this.splint.visible) {
      // Flames burn upwards whatever the stick's angle.
      flame.rotation.z = -this.splint.rotation.z;
      const flick = 1 + Math.sin(performance.now() * 0.03) * 0.08 + Math.random() * 0.06;
      const boost = this.splintBoost > 0 ? 1.7 : 1;
      flame.scale.set(boost, flick * boost, boost);
      this.splintBoost = Math.max(0, this.splintBoost - dt);
      (ember.material as THREE.MeshBasicMaterial).color.setHSL(0.04, 1, 0.45 + Math.sin(performance.now() * 0.012) * 0.08);
      if (d?.moved && d.inFlame && this.flame.visible && this.splintState !== "lit") {
        d.flameT += dt;
        if (d.flameT > 0.5) {
          this.setSplintState("lit");
          const at = this.rootScreen(this.splint.position);
          if (at) this.onSplintFx("lit", at.x, at.y);
        }
      } else if (d) d.flameT = 0;
      if (this.splintLife > 0) {
        this.splintLife -= dt;
        if (this.splintLife <= 0) this.setSplintState("out");
      }
      if (d?.done) {
        d.done -= dt;
        if (d.done <= 0) {
          this.splint.visible = false;
          this.splintDrag = null;
        }
      }
    }
    const p = this.popBurst;
    if (p && p.t < 1) {
      p.t += dt / 0.3;
      p.m.visible = p.t < 1;
      p.m.scale.setScalar(0.6 + p.t * 2.4);
      p.m.material.opacity = 0.9 * (1 - p.t);
    } else if (p) p.m.visible = false;
  }

  /* ---------- the sink and the waste container as places to empty a vessel ---------- */

  private sinkBasin!: THREE.Object3D;
  private wasteCan!: THREE.Group;

  private buildWasteCan() {
    const g = new THREE.Group();
    const hdpe = new THREE.MeshStandardMaterial({ color: "#eef1ea", roughness: 0.65 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.22, 0.56, 24), hdpe);
    body.position.y = 0.28;
    const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.21, 0.08, 24), hdpe);
    shoulder.position.y = 0.6;
    const funnel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.03, 0.17, 24, 1, true),
      new THREE.MeshStandardMaterial({ color: "#1d2329", roughness: 0.5, side: THREE.DoubleSide }),
    );
    funnel.position.y = 0.72;
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 256;
    const x = c.getContext("2d")!;
    x.fillStyle = "#ffd84a";
    x.fillRect(0, 0, 512, 256);
    x.strokeStyle = "#1d1d1d";
    x.lineWidth = 14;
    x.strokeRect(10, 10, 492, 236);
    x.fillStyle = "#1d1d1d";
    x.textAlign = "center";
    x.font = "bold 62px system-ui, sans-serif";
    x.fillText("LIQUID", 256, 90);
    x.fillText("CHEMICAL WASTE", 256, 160);
    x.font = "bold 30px system-ui, sans-serif";
    x.fillText("No sink disposal of these", 256, 215);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.2205, 0.2205, 0.2, 32, 1, true, -Math.PI / 2.2, Math.PI / 1.1), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
    label.position.y = 0.3; // the arc is centred on +z: the label faces the learner
    g.add(body, shoulder, funnel, label);
    g.position.copy(WASTE_POS);
    g.traverse((o) => {
      o.castShadow = true;
      o.userData.info = "waste";
    });
    this.root.add(g);
    this.wasteCan = g;
  }

  /** Where to aim a pour (bench units): its mouth's centre and height, and the floor a stream lands on. */
  private targetMouth(t: PourTarget): { pos: THREE.Vector3; top: number; floor: number } {
    if (t === "sink") return { pos: this.rootOf(this.benches.activeDef.layout.sink), top: 0.06, floor: 0.05 };
    if (t === "waste") return { pos: WASTE_POS.clone(), top: 0.8, floor: 0.68 };
    const v = this.vesselAt(t);
    return { pos: v.pos, top: v.top, floor: this.surfaceRootY(t) };
  }

  private targetScreen(t: PourTarget): { x: number; y: number } | null {
    if (!isDrain(t)) return this.vesselScreen(t);
    const m = this.targetMouth(t);
    return this.rootScreen(new THREE.Vector3(m.pos.x, m.top, m.pos.z));
  }

  /* ---------- the marker pen: write a label on any glassware ---------- */

  /** The marker was let go over a vessel: ask the learner what to write. */
  onLabelRequest: (id: VesselId, at: { x: number; y: number }) => void = () => {};

  private marker!: THREE.Group;
  private markerDrag: { downX: number; downY: number; moved: boolean; target: VesselId | null } | null = null;
  private glassLabels = new Map<VesselId, THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>>();

  private markerRest() {
    return this.tilePos.clone().add(this.handOff(-0.3, 0.05, 0.2));
  }

  private buildMarker() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.3, 14), new THREE.MeshStandardMaterial({ color: "#20242a", roughness: 0.45 }));
    body.rotation.z = Math.PI / 2;
    body.position.x = 0.2;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0265, 0.0265, 0.05, 14), new THREE.MeshStandardMaterial({ color: "#e9edf0", roughness: 0.5 }));
    band.rotation.z = Math.PI / 2;
    band.position.x = 0.2;
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.008, 0.05, 12), new THREE.MeshStandardMaterial({ color: "#20242a" }));
    cone.rotation.z = -Math.PI / 2;
    cone.position.x = 0.03;
    const nib = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), new THREE.MeshStandardMaterial({ color: "#050505" }));
    g.add(body, band, cone, nib);
    g.traverse((o) => {
      o.castShadow = true;
      o.userData.info = "marker";
      o.userData.marker = true;
    });
    g.position.copy(this.markerRest());
    this.root.add(g);
    this.marker = g;
  }

  /** Where a label sits on a vessel, in that vessel's own units, with the label's size. */
  private labelSpot(id: VesselId): { at: THREE.Vector3; w: number; h: number } {
    if (id === "beaker") return { at: new THREE.Vector3(0, BEAKER_H * 0.55, BEAKER_R + 0.006), w: 0.38, h: 0.13 };
    if (id === "flask") return { at: new THREE.Vector3(0, 0.055, flaskR(0.055) + 0.0012), w: 0.04, h: 0.014 };
    return { at: new THREE.Vector3(0, TUBE_H * 0.72, INNER_R + 0.0016), w: 0.024, h: 0.009 };
  }

  /** Write (or wipe, with "") a marker label on a vessel's glass. It goes where the vessel goes. */
  setVesselLabel(id: VesselId, text: string) {
    const old = this.glassLabels.get(id);
    if (old) {
      old.parent?.remove(old);
      old.material.map?.dispose();
      old.material.dispose();
      old.geometry.dispose();
      this.glassLabels.delete(id);
    }
    if (!text) return;
    const spot = this.labelSpot(id);
    const c = document.createElement("canvas");
    c.width = 384;
    c.height = 128;
    const x = c.getContext("2d")!;
    // A strip of white labelling tape with the words in black marker.
    x.fillStyle = "rgba(250, 250, 246, 0.92)";
    x.beginPath();
    x.roundRect(4, 10, 376, 108, 10);
    x.fill();
    x.fillStyle = "#121417";
    x.textAlign = "center";
    x.textBaseline = "middle";
    let size = 84;
    const font = (n: number) => `700 ${n}px "Segoe Print", "Bradley Hand", "Comic Sans MS", "Chalkboard SE", cursive`;
    x.font = font(size);
    while (x.measureText(text).width > 350 && size > 30) x.font = font((size -= 4));
    x.fillText(text, 192, 66);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(spot.w, spot.h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    m.position.copy(spot.at);
    m.renderOrder = 3;
    this.liftObject(id).add(m);
    this.glassLabels.set(id, m);
  }

  private bindMarkerDrag(el: HTMLCanvasElement) {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPt = new THREE.Vector3();
    el.addEventListener("pointerdown", (e) => {
      if (this.mode !== "bench" || this.busy || this.anim || this.bottleDrag || this.vesselDrag || this.splintDrag || this.markerDrag) return;
      const hit = this.pick(e);
      if (!hit?.userData.marker) return;
      this.markerDrag = { downX: e.clientX, downY: e.clientY, moved: false, target: null };
      this.controls.enabled = false;
    });
    el.addEventListener("pointermove", (e) => {
      const d = this.markerDrag;
      if (!d) return;
      if (!d.moved && Math.hypot(e.clientX - d.downX, e.clientY - d.downY) < 8) return;
      d.moved = true;
      let best: VesselId | null = null;
      let bestD = 110;
      for (const id of ["beaker", "flask", ...TUBE_IDS] as VesselId[]) {
        if (!this.canPourInto(id)) continue;
        const spot = this.labelSpot(id);
        const w = this.liftObject(id).localToWorld(spot.at.clone());
        const at = this.rootScreen(this.root.worldToLocal(w));
        if (!at) continue;
        const dist = Math.hypot(at.x - e.clientX, at.y - e.clientY);
        if (dist < bestD) {
          bestD = dist;
          best = id;
        }
      }
      d.target = best;
      if (best) {
        // Nib on the glass where the label goes.
        const spot = this.labelSpot(best);
        const w = this.liftObject(best).localToWorld(spot.at.clone().add(new THREE.Vector3(0, 0, 0.002)));
        this.marker.position.copy(this.root.worldToLocal(w));
        this.marker.rotation.set(0, -0.5, 0.45);
      } else {
        plane.constant = -this.root.localToWorld(new THREE.Vector3(0, 0, 0)).y;
        this.ray(e);
        if (this.raycaster.ray.intersectPlane(plane, hitPt)) {
          const p = this.root.worldToLocal(hitPt.clone());
          this.marker.position.set(p.x, 0.5, p.z);
        }
        this.marker.rotation.set(0, 0, 0.45);
      }
      this.hoverFocus = best ? { id: `label-${best}`, obj: this.vesselObject(best), key: "Release", name: this.vesselName(best), verb: "Let go to write a label on it", run: () => {} } : null;
      el.style.cursor = "grabbing";
    });
    const finish = (e: PointerEvent) => {
      const d = this.markerDrag;
      if (!d) return;
      this.markerDrag = null;
      this.hoverFocus = null;
      if (this.mode === "bench") this.controls.enabled = true;
      if (!d.moved) return; // a tap: the marker says what it is
      this.endDragUp(e);
      const target = d.target;
      this.marker.position.copy(this.markerRest());
      this.marker.rotation.set(0, 0, 0);
      if (target) this.onLabelRequest(target, { x: e.clientX, y: e.clientY });
    };
    el.addEventListener("pointerup", finish, { capture: true });
    el.addEventListener("pointercancel", finish);
  }

  /* ---------- sodium on water ---------- */

  private hideNaExtras() {
    this.dummy.position.set(0, -9, 0);
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < 24; i++) this.naFizz.setMatrixAt(i, this.dummy.matrix);
    for (let i = 0; i < 70; i++) this.naTrails.setMatrixAt(i, this.dummy.matrix);
    this.naFizz.instanceMatrix.needsUpdate = true;
    this.naTrails.instanceMatrix.needsUpdate = true;
  }

  /**
   * A piece of sodium floats (density 0.97), melts in the heat of its own reaction into a shiny
   * ball, and is pushed about by the hydrogen it gives off: short darts in new directions,
   * bouncing off the wall. Fizzing surrounds it; with an indicator in the water it draws trails
   * of colour that spread and fade into the liquid.
   */
  private stepSodium(dt: number, r: Readings, top: number) {
    const na = r.solids.na ?? 0;
    const on = na > 1e-6 && r.hasLiquid;
    const wasOn = this.naBall.visible;
    this.naBall.visible = on;
    if (!on) {
      if (wasOn) this.hideNaExtras();
      return;
    }
    const s = Math.max(0.3, Math.cbrt(na / 0.0022)); // the ball shrinks with what is left
    this.naBall.scale.set(s, s * 0.85, s);
    this.naTurn -= dt;
    if (this.naTurn <= 0) {
      this.naTurn = 0.12 + Math.random() * 0.35;
      const a = Math.random() * Math.PI * 2;
      const sp = 0.45 + Math.random() * 0.75;
      this.naVel.set(Math.cos(a) * sp, 0, Math.sin(a) * sp);
    }
    this.naPos.addScaledVector(this.naVel, dt);
    const wall = BEAKER_R - 0.08 - 0.045 * s;
    const d = Math.hypot(this.naPos.x, this.naPos.z);
    if (d > wall) {
      const nx = this.naPos.x / d;
      const nz = this.naPos.z / d;
      this.naPos.x = nx * wall;
      this.naPos.z = nz * wall;
      const dot = this.naVel.x * nx + this.naVel.z * nz;
      this.naVel.x -= 2 * dot * nx;
      this.naVel.z -= 2 * dot * nz;
    }
    const bob = Math.sin(performance.now() * 0.03) * 0.003;
    this.naBall.position.set(this.naPos.x, top + 0.02 * s + bob, this.naPos.z);
    this.naBall.rotation.y += dt * 9;

    // Fizz: a ring of tiny bubbles bursting at the ball's edge.
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = 0.045 * s * (0.9 + Math.random() * 0.7);
      this.dummy.position.set(this.naPos.x + Math.cos(a) * rr, top + 0.004 + Math.random() * 0.03, this.naPos.z + Math.sin(a) * rr);
      this.dummy.scale.setScalar(0.4 + Math.random() * 1.1);
      this.dummy.updateMatrix();
      this.naFizz.setMatrixAt(i, this.dummy.matrix);
    }
    this.naFizz.instanceMatrix.needsUpdate = true;

    // Trails: where the ball has been, the alkali it leaves colours the indicator; the colour
    // spreads and fades into the rest of the liquid.
    const liquidColor = this.liquid.material.color;
    if (this.naTrailColor) {
      this.naTrailAcc += dt;
      while (this.naTrailAcc > 0.04) {
        this.naTrailAcc -= 0.04;
        const slot = this.naTrailState.findIndex((t) => t.life <= 0);
        if (slot >= 0) this.naTrailState[slot] = { life: 2.4, x: this.naPos.x, z: this.naPos.z };
      }
    }
    const tc = new THREE.Color(this.naTrailColor ?? "#ffffff");
    const col = new THREE.Color();
    this.naTrailState.forEach((t, i) => {
      if (t.life > 0) t.life -= dt;
      const live = t.life > 0;
      const age = 1 - Math.max(0, t.life) / 2.4;
      this.dummy.position.set(t.x, top + 0.002, t.z);
      this.dummy.rotation.set(-Math.PI / 2, 0, 0);
      this.dummy.scale.setScalar(live ? (0.6 + age * 2.2) * s : 0);
      this.dummy.updateMatrix();
      this.naTrails.setMatrixAt(i, this.dummy.matrix);
      if (live) this.naTrails.setColorAt(i, col.copy(tc).lerp(liquidColor, age * 0.85));
    });
    this.naTrails.instanceMatrix.needsUpdate = true;
    if (this.naTrails.instanceColor) this.naTrails.instanceColor.needsUpdate = true;
    this.dummy.rotation.set(0, 0, 0);
  }

  /* ---------- glass that breaks: dropped, or cracked by a sudden change of temperature ---------- */

  /** A vessel broke (the scene has already shown it); `at` is where, on screen. */
  onVesselBroken: (id: VesselId, how: "dropped" | "shock", at: { x: number; y: number } | null) => void = () => {};
  /** The learner tapped broken glass: sweep it up. */
  onShardsTap: (id: VesselId) => void = () => {};

  private shards = new Map<VesselId, THREE.Group>();
  private cracks = new Map<VesselId, THREE.Mesh>();

  /** Take a vessel out of the scene (or put a fresh one back): off the camera's layer and the pointer's. */
  setVesselGone(id: VesselId, gone: boolean) {
    this.liftObject(id).traverse((o) => (gone ? o.layers.set(31) : o.layers.set(0)));
    if (!gone) {
      const c = this.cracks.get(id);
      if (c) {
        c.parent?.remove(c);
        this.cracks.delete(id);
      }
    }
  }

  /** Pieces of broken glass, scattered round a point (bench units); tap them to sweep up. */
  private spawnShards(id: VesselId, at: THREE.Vector3, spread: number) {
    this.clearShards(id);
    const g = new THREE.Group();
    // Broken glass catches the light: a bright edge-lit blue that shows on a pale floor or a dark bench.
    const glass = new THREE.MeshStandardMaterial({ color: "#a9d8ea", emissive: "#3d7d96", emissiveIntensity: 0.35, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.88, side: THREE.DoubleSide });
    const n = isTube(id) ? 10 : 18;
    for (let i = 0; i < n; i++) {
      const sz = (isTube(id) ? 0.045 : 0.09) * (0.5 + Math.random()) * Math.max(1, spread * 0.8);
      const tri = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(sz, 0, sz * (Math.random() - 0.5)),
        new THREE.Vector3(sz * Math.random(), 0, sz * (0.6 + Math.random() * 0.6)),
      ]);
      tri.computeVertexNormals();
      const m = new THREE.Mesh(tri, glass);
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.25 * spread;
      m.position.set(Math.cos(a) * r, 0.005 + Math.random() * 0.01, Math.sin(a) * r);
      m.rotation.set((Math.random() - 0.5) * 0.4, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.4);
      g.add(m);
    }
    // A wider invisible pad, so the pieces are easy to tap.
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.3 * spread, 0.3 * spread, 0.03, 16), new THREE.MeshBasicMaterial({ visible: false }));
    g.add(pad);
    // A small warning tag above the pieces, so nobody walks into them and they're easy to find.
    const c = document.createElement("canvas");
    c.width = 320;
    c.height = 96;
    const x = c.getContext("2d")!;
    x.fillStyle = "#ffd84a";
    x.beginPath();
    x.roundRect(4, 4, 312, 88, 18);
    x.fill();
    x.fillStyle = "#1d1d1d";
    x.font = "bold 40px system-ui, sans-serif";
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText(at.y < -0.5 ? "⚠ Glass on floor" : "⚠ Broken glass", 160, 50);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    tag.scale.set(0.5 * Math.max(1, spread * 0.8), 0.15 * Math.max(1, spread * 0.8), 1);
    if (at.y < -0.5) {
      // On the floor, out of the bench view: show the tag just inside the bench edge above where
      // the glass fell, so it can be seen (and tapped) without turning the camera.
      const c = this.benches.clampToSurface(this.benches.active, this.local(at), 0.15);
      const over = this.rootOf(c, 0.55);
      tag.position.copy(over.sub(at));
    } else tag.position.y = 0.35 * Math.max(1, spread);
    tag.renderOrder = 6;
    g.add(tag);
    g.position.copy(at);
    g.traverse((o) => {
      o.userData.shards = id;
      o.userData.info = "shards";
    });
    this.root.add(g);
    this.shards.set(id, g);
  }

  clearShards(id: VesselId) {
    const g = this.shards.get(id);
    if (!g) return;
    this.root.remove(g);
    this.shards.delete(id);
  }

  /**
   * A sudden change of temperature cracks the glass: a crack runs across it, the contents run
   * out, and a moment later it falls apart where it stands.
   */
  crackVessel(id: VesselId) {
    const obj = this.liftObject(id);
    const spot = this.labelSpot(id);
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const x = c.getContext("2d")!;
    x.strokeStyle = "rgba(255,255,255,0.95)";
    x.lineWidth = 3;
    const branch = (px: number, py: number, ang: number, len: number, depth: number) => {
      if (depth <= 0 || len < 8) return;
      const nx = px + Math.cos(ang) * len;
      const ny = py + Math.sin(ang) * len;
      x.beginPath();
      x.moveTo(px, py);
      x.lineTo(nx, ny);
      x.stroke();
      branch(nx, ny, ang + (Math.random() - 0.5) * 1.1, len * 0.7, depth - 1);
      if (Math.random() < 0.6) branch(nx, ny, ang + (Math.random() < 0.5 ? 1 : -1) * (0.6 + Math.random() * 0.6), len * 0.55, depth - 2);
    };
    for (let i = 0; i < 4; i++) branch(128, 128, (i / 4) * Math.PI * 2 + Math.random(), 46, 5);
    const tex = new THREE.CanvasTexture(c);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(spot.w * 1.6, spot.w * 1.6), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    m.position.copy(spot.at).add(new THREE.Vector3(0, 0, spot.w * 0.02));
    m.renderOrder = 4;
    obj.add(m);
    this.cracks.set(id, m);
    const scrAt = () => {
      const w = obj.localToWorld(spot.at.clone());
      return this.rootScreen(this.root.worldToLocal(w));
    };
    const first = scrAt();
    setTimeout(() => {
      const at = this.root.worldToLocal(obj.localToWorld(new THREE.Vector3(0, 0, 0)));
      this.setVesselGone(id, true);
      this.spawnShards(id, new THREE.Vector3(at.x, Math.max(at.y, 0) + 0.005, at.z), 0.9);
      this.onVesselBroken(id, "shock", scrAt() ?? first);
    }, 900);
    return first;
  }

  private bindShards(el: HTMLCanvasElement) {
    let down: { id: VesselId; x: number; y: number } | null = null;
    el.addEventListener("pointerdown", (e) => {
      if (this.mode !== "bench" || this.vesselDrag || this.bottleDrag || this.splintDrag || this.markerDrag) return;
      this.ray(e);
      const hits = this.raycaster.intersectObjects([...this.shards.values()], true);
      down = hits[0] ? { id: hits[0].object.userData.shards as VesselId, x: e.clientX, y: e.clientY } : null;
      if (down) e.stopImmediatePropagation();
    }, { capture: true });
    el.addEventListener("pointerup", (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8) {
        this.endDragUp(e);
        this.onShardsTap(down.id);
      }
      down = null;
    }, { capture: true });
  }

  /* ---------- picking up glassware and pouring it into another vessel ---------- */

  /** Why a vessel can't be picked up now (empty, stoppered, too hot…), or null if it can. */
  canLiftVessel: (id: VesselId) => string | null = () => "Not available.";
  /** The engine's volume in a vessel, cm³. */
  vesselVolume: (id: VesselId) => number = () => 0;
  /** Pour `ml` from one vessel into another at `rateMlS`; returns the volume that left the source. */
  onVesselPour: (from: VesselId, to: PourTarget, ml: number, rateMlS: number) => number = () => 0;
  /** A held pour has ended (the vessel was set down). */
  onVesselPourEnd: (from: VesselId, to: PourTarget) => void = () => {};
  /** The vessel is tipped right over a drain with its liquid gone: its solids slide out. */
  onTipOut: (from: VesselId, to: Drain) => void = () => {};
  onLiftRefused: (message: string) => void = () => {};

  private vesselDrag: {
    id: VesselId;
    obj: THREE.Object3D;
    homePos: THREE.Vector3;
    downX: number;
    downY: number;
    moved: boolean;
    target: PourTarget | null;
    tilt: number;
    lastY: number;
    tippedOut?: boolean;
    carry: THREE.Vector3; // where it is carried (root units) when not over a vessel
    pending: number; // cm³ poured since the last hand-over to the engine
    since: number;
    rate: number;
    pouredInto: Set<PourTarget>;
    releasing: number; // > 0 while it is being set back down
    releaseFrom?: { pos: THREE.Vector3; tilt: number };
    offBench?: boolean; // carried out past the bench's edge: let go and it falls
    /** Over a place it can be stood (a heater, a clear spot on the bench), or a reason it can't. */
    setDown?: { place: Place; at: THREE.Vector3 } | { blocked: string } | null;
    obstacles?: THREE.Box3[];
    falling?: { vel: THREE.Vector3; spin: THREE.Vector3 };
  } | null = null;
  private clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);

  /** The 3D object that moves when a vessel is picked up. */
  private liftObject(id: VesselId): THREE.Object3D {
    if (id === "beaker") return this.beaker;
    if (id === "flask") return this.rig.flask;
    return this.rack.slots[Number(id.slice(4))];
  }

  /** The inside of a vessel as it is drawn, in its own object's units. */
  private drawnProfile(id: VesselId): Profile {
    if (isTube(id)) return cylinder(INNER_R, 0.015, TUBE_H, INNER_R);
    if (id === "flask") return { r: (y) => flaskR(y) - 0.0004, y0: 0.0012, y1: FLASK_H, mouthR: flaskR(FLASK_H) - 0.0004 };
    return cylinder(BEAKER_R - 0.012, 0.006, BEAKER_H);
  }

  /** The drawn volume (object units³) of a vessel holding `ml`. */
  private drawnVolume(id: VesselId, ml: number): number {
    if (id === "beaker") return (ml / 250) * Math.PI * (BEAKER_R - 0.012) ** 2 * MAX_LIQUID_H;
    return ml * 1e-6; // tubes and the flask are built in true metres
  }

  /** The vessel's real inside, in metres, for the pour physics (the drawn beaker is stylised). */
  private realProfile(id: VesselId): Profile {
    if (id === "beaker") return cylinder(0.034, 0, 0.095); // a 250 cm³ low-form beaker
    return this.drawnProfile(id);
  }

  private liquidMaterial(id: VesselId): THREE.MeshStandardMaterial {
    if (id === "beaker") return this.liquid.material;
    if (id === "flask") return this.rig.flaskLiquidMaterial;
    return this.rack.liquidMaterial(Number(id.slice(4)));
  }

  private setHeld(id: VesselId, on: boolean) {
    if (id === "flask") this.rig.held = on;
    if (isTube(id)) this.rack.held = on ? Number(id.slice(4)) : -1;
    const m = this.liquidMaterial(id);
    m.clippingPlanes = on ? [this.clipPlane] : [];
    m.side = on ? THREE.DoubleSide : THREE.FrontSide;
    m.needsUpdate = true;
    const obj = this.liftObject(id);
    if (!on) this.setTilt(obj, 0);
  }

  private rootScaleOf(obj: THREE.Object3D): number {
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    obj.getWorldScale(a);
    this.root.getWorldScale(b);
    return a.x / b.x;
  }

  private placeInRoot(obj: THREE.Object3D, rootPos: THREE.Vector3) {
    obj.position.copy(obj.parent!.worldToLocal(this.root.localToWorld(rootPos.clone())));
  }

  /** Height (root units) of a vessel's liquid surface, where a stream lands. */
  private surfaceRootY(id: VesselId): number {
    if (id === "beaker") return this.beaker.position.y + this.liquid.position.y + (this.vesselVolume("beaker") > 0 ? this.liquid.scale.y : 0);
    if (id === "flask") return this.rig.flaskSurfaceY() / S + this.rigPos.y;
    return this.rackPos.y + this.rack.surfaceY(Number(id.slice(4))) / S;
  }

  private vesselName(id: VesselId) {
    return id === "beaker" ? "Beaker" : id === "flask" ? "Conical flask" : `Test tube ${Number(id.slice(4)) + 1}`;
  }

  private bindVesselDrag(el: HTMLCanvasElement) {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPt = new THREE.Vector3();
    el.addEventListener("pointerdown", (e) => {
      if (this.mode !== "bench" || this.busy || this.anim || this.bottleDrag || this.vesselDrag || this.kitDrag) return;
      const hit = this.pick(e);
      let t = hit && this.targetOf(hit);
      // A press on a heater with a vessel standing on it picks up the vessel, as a hand would.
      const standing = hit && this.vesselStandingOn(hit);
      if (standing) t = { kind: "vessel", id: standing };
      if (!t || t.kind !== "vessel" || this.canHold(t)) return;
      const obj = this.liftObject(t.id);
      if (!obj || !shown(obj)) return;
      this.vesselDrag = {
        id: t.id, obj, homePos: obj.position.clone(), downX: e.clientX, downY: e.clientY, moved: false, target: null,
        tilt: 0, lastY: e.clientY, carry: new THREE.Vector3(), pending: 0, since: 0, rate: 0, pouredInto: new Set(), releasing: 0,
      };
      this.controls.enabled = false;
    });
    el.addEventListener("pointermove", (e) => {
      const d = this.vesselDrag;
      if (!d || d.releasing) return;
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.downX, e.clientY - d.downY) < 8) return;
        const why = this.canLiftVessel(d.id);
        if (why) {
          this.vesselDrag = null;
          if (this.mode === "bench") this.controls.enabled = true;
          this.onLiftRefused(why);
          return;
        }
        d.moved = true;
        d.homePos = d.obj.position.clone();
        this.setHeld(d.id, true);
      }
      // Is it over another vessel's mouth? Once over one, it stays there while you tip it
      // (sliding up and down is the tipping); move well away sideways to leave.
      let best: PourTarget | null = null;
      // Where on the bench the pointer is: a heater right under it wins over a vessel's mouth
      // nearby, so the beaker can be stood on a hot plate parked beside the test-tube rack.
      const ground = this.groundPoint(e, plane, hitPt);
      const overHeater = !d.target && ground ? this.setDownAt(d, ground) : null;
      const heaterUnder = !!overHeater && "place" in overHeater && overHeater.place !== "bench";
      // An empty vessel is being moved, not poured: no pour targets for it.
      const empty = !(this.vesselVolume(d.id) > 0.05) && !this.vesselHasSolids(d.id);
      const candidates: PourTarget[] = empty ? [] : [...(["beaker", "flask", ...TUBE_IDS] as VesselId[]).filter((id) => id !== d.id && this.canPourInto(id)), "sink", "waste"];
      if (d.target) {
        // Over a vessel already: sliding up and down tips, so follow whichever mouth is nearest
        // sideways (the tubes in the rack stand close together); move well away to leave.
        let bestDx = 170;
        for (const id of candidates) {
          const at = this.targetScreen(id);
          if (!at || at.y - e.clientY > 260 || e.clientY - at.y > 60) continue;
          const dx = Math.abs(at.x - e.clientX) - (id === d.target ? 6 : 0); // a little stickiness
          if (dx < bestDx) {
            bestDx = dx;
            best = id;
          }
        }
      }
      if (!best) {
        let bestD = heaterUnder ? 45 : 120;
        for (const id of candidates) {
          const at = this.targetScreen(id);
          if (!at) continue;
          const dist = Math.hypot(at.x - e.clientX, at.y - e.clientY);
          if (dist < bestD) {
            bestD = dist;
            best = id;
          }
        }
      }
      if (best !== d.target) {
        // Arriving over a vessel: tip it to just short of pouring, as a careful hand does.
        d.tilt = best ? Math.max(0, onsetTilt(this.realProfile(d.id), this.vesselVolume(d.id) * 1e-6) - 0.07) : 0;
        d.target = best;
      } else if (best) {
        d.tilt = Math.min(1.75, Math.max(0, d.tilt + (d.lastY - e.clientY) * 0.0025)); // slide up to tip further
      }
      d.lastY = e.clientY;
      if (!best) {
        // Carried at pouring height over the bench, under the pointer.
        if (ground) {
          // In the active workstation's frame: off its surface, a vessel let go of falls.
          const surf = this.benches.activeDef.surface;
          const l = this.local(ground);
          d.offBench = l.x < surf.minX || l.x > surf.maxX || l.z < surf.minZ || l.z > surf.maxZ;
          // Past the edge you can only reach so far: an arm's length out from the bench.
          const reach = 0.7;
          l.x = Math.min(surf.maxX + reach, Math.max(surf.minX - reach, l.x));
          l.z = Math.min(surf.maxZ + reach, Math.max(surf.minZ - reach, l.z));
          const p = this.rootOf(l);
          // Held a hand's height above where it rested (not above where it is now, or it would climb).
          d.carry.set(p.x, (d.id === "beaker" ? d.homePos.y : 0) + 0.45, p.z);
          d.setDown = d.offBench ? null : this.setDownAt(d, p);
        }
      } else {
        d.offBench = false;
        d.setDown = null;
      }
      const sd = d.setDown;
      this.hoverFocus = !best && d.offBench
        ? { id: `drop-${d.id}`, obj: d.obj, key: "Careful", name: this.vesselName(d.id), verb: "Past the edge of the bench: let go here and it falls", run: () => {} }
        : !best && sd && "place" in sd
        ? {
            id: `set-${d.id}-${sd.place}`,
            obj: sd.place === "hotplate" ? this.hotplate : sd.place === "tripod" ? this.tripod : sd.place === "bath" ? this.bath : d.obj,
            key: "Set down",
            name: sd.place === "hotplate" ? "Hot plate" : sd.place === "tripod" ? "Tripod and gauze" : sd.place === "bath" ? "Water bath" : d.id === "flask" ? "Under the burette" : "Bench",
            verb: `Let go to stand the ${this.vesselName(d.id).toLowerCase()} here`,
            run: () => {},
          }
        : !best && sd && "blocked" in sd
        ? { id: `noroom-${d.id}`, obj: d.obj, key: "No room", name: this.vesselName(d.id), verb: sd.blocked, run: () => {} }
        : best
        ? {
            id: `pour-${best}`,
            obj: isDrain(best) ? (best === "sink" ? (this.benches.activeDef.kind === "wall" ? this.sinkBasin : this.sinkAnchor) : this.wasteCan) : this.vesselObject(best),
            key: "Tip",
            name: best === "sink" ? "Sink" : best === "waste" ? "Chemical waste" : this.vesselName(best),
            verb: isDrain(best) ? "Slide up to empty it. Tip right over and solids slide out too. Let go to set down" : "Slide up to pour, down to stop. Let go to set down",
            run: () => {},
          }
        : null;
      el.style.cursor = "grabbing";
    });
    el.addEventListener(
      "wheel",
      (e) => {
        const d = this.vesselDrag;
        if (!d?.moved || !d.target || d.releasing) return;
        e.preventDefault();
        d.tilt = Math.min(1.75, Math.max(0, d.tilt - e.deltaY * 0.0012));
      },
      { passive: false },
    );
    const finish = (e: PointerEvent) => {
      const d = this.vesselDrag;
      if (!d || d.releasing) return;
      this.hoverFocus = null;
      if (this.mode === "bench") this.controls.enabled = true;
      if (!d.moved) {
        this.vesselDrag = null;
        return; // a tap: leave it to the tap handler
      }
      this.endDragUp(e);
      this.flushVesselPour(d);
      for (const to of d.pouredInto) this.onVesselPourEnd(d.id, to);
      d.releasing = 0.0001;
      d.releaseFrom = { pos: d.obj.position.clone(), tilt: d.tilt };
      const sd = d.setDown;
      if (!d.target && !d.offBench && sd && "place" in sd && (d.id === "beaker" || d.id === "flask") && this.trySetDown(d, sd)) return;
      if (!d.target && d.offBench) {
        // Let go of in mid-air past the bench: it falls.
        d.falling = { vel: new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.4, 0.5), spin: new THREE.Vector3(3 + Math.random() * 3, Math.random() * 2, 2 + Math.random() * 3) };
      }
      d.target = null;
    };
    el.addEventListener("pointerup", finish, { capture: true });
    el.addEventListener("pointercancel", finish);
  }

  /* ---------- Stage 7: carrying glassware to a new place, sliding the heaters along the bench ---------- */

  /** A carried beaker or flask can be stood here: where it would go, or why there is no room. */
  onVesselSetDown: (id: "beaker" | "flask", place: Place) => boolean = () => false;
  /** Main says whether a vessel holds any solid (an empty-looking vessel with solids can still be tipped out). */
  vesselHasSolids: (id: VesselId) => boolean = () => false;
  /** Main says whether a heater may be moved now (null) or why not. */
  canMoveKit: (kit: MovableKit) => string | null = () => null;
  onKitMoved: (kit: MovableKit, at: { x: number; z: number }) => void = () => {};
  onKitRefused: (message: string) => void = () => {};
  private kitDrag: { kit: MovableKit; obj: THREE.Object3D; from: THREE.Vector3; downX: number; downY: number; moved: boolean; ok: boolean; obstacles: THREE.Box3[] } | null = null;
  private kitReturn: { obj: THREE.Object3D; to: THREE.Vector3; t: number; from: THREE.Vector3 } | null = null;

  private kitObject(kit: MovableKit): THREE.Object3D {
    return kit === "hotplate" ? this.hotplate : kit === "burner" ? this.burner : this.bath;
  }

  /** Footprint radius (bench units) of a vessel or a piece of kit standing on the bench. */
  private footprint(what: VesselId | MovableKit): number {
    if (what === "hotplate") return 0.52;
    if (what === "burner") return this.tripod.visible ? 0.5 : 0.24;
    if (what === "bath") return 0.78;
    return what === "beaker" ? BEAKER_R + 0.05 : 0.3;
  }

  /**
   * Everything standing on the bench top, as boxes in bench units: bottles, apparatus, the rack,
   * the sink and so on. Walls, the bench itself and flat markings are left out.
   */
  private benchObstacles(ignore: THREE.Object3D[]): THREE.Box3[] {
    const skip = new Set<THREE.Object3D>([...ignore, this.activeRing, this.ring, this.stream, this.probes.ph, this.probes.cond]);
    if (this.tripod.visible && ignore.includes(this.burner)) skip.add(this.tripod);
    const out: THREE.Box3[] = [];
    const inv = this.root.matrixWorld.clone().invert();
    for (const o of this.root.children) {
      if (skip.has(o) || !o.visible || !(o.layers.mask & 1)) continue;
      const box = new THREE.Box3().setFromObject(o);
      if (box.isEmpty()) continue;
      box.applyMatrix4(inv);
      const size = box.getSize(new THREE.Vector3());
      if (box.min.y < -0.08 || box.min.y > 0.35 || size.y < 0.03 || size.x > 3 || size.z > 3) continue;
      out.push(box);
    }
    return out;
  }

  /** Is a circle of radius r at p clear of the obstacles and inside the bench top? */
  private clearSpot(p: THREE.Vector3, r: number, obstacles: THREE.Box3[]): string | null {
    // On the active workstation's own surface, clear of its sink.
    const ws = this.benches.activeDef;
    const l = this.local(p);
    const s = ws.surface;
    if (l.x - r < s.minX || l.x + r > s.maxX || l.z - r < s.minZ || l.z + r > s.maxZ - 0.02) return "Too close to the edge of the bench: let go and it goes back";
    if (ws.exclusions.some((x) => l.x + r > x.minX && l.x - r < x.maxX && l.z + r > x.minZ && l.z - r < x.maxZ)) return "That is the sink: stand it on the worktop beside it. Let go and it goes back";
    for (const b of obstacles) {
      const cx = Math.max(b.min.x, Math.min(p.x, b.max.x));
      const cz = Math.max(b.min.z, Math.min(p.z, b.max.z));
      if (Math.hypot(p.x - cx, p.z - cz) < r) return "No room here: something is in the way. Let go and it goes back";
    }
    return null;
  }

  /** The point on the bench top (bench units) under the pointer, or null. */
  private groundPoint(e: PointerEvent, plane: THREE.Plane, hitPt: THREE.Vector3): THREE.Vector3 | null {
    plane.normal.set(0, 1, 0);
    plane.constant = -this.root.localToWorld(new THREE.Vector3(0, 0, 0)).y;
    this.ray(e);
    if (!this.raycaster.ray.intersectPlane(plane, hitPt)) return null;
    return this.root.worldToLocal(hitPt.clone()).setY(0);
  }

  /** The vessel standing on (or in) a heater, if the object is one. */
  private vesselStandingOn(o: THREE.Object3D): "beaker" | "flask" | null {
    const place: Place | null = o === this.hotplate ? "hotplate" : o === this.tripod ? "tripod" : o === this.bath ? "bath" : null;
    if (!place) return null;
    return this.placeOf.beaker === place ? "beaker" : this.placeOf.flask === place ? "flask" : null;
  }

  /** Where a carried beaker or flask would go if it were let go of at p (bench units). */
  private setDownAt(d: NonNullable<typeof this.vesselDrag>, p: THREE.Vector3): { place: Place; at: THREE.Vector3 } | { blocked: string } | null {
    if (d.id !== "beaker" && d.id !== "flask") return null;
    const near = (o: THREE.Object3D, r: number) => o.visible && Math.hypot(p.x - o.position.x, p.z - o.position.z) < r;
    const flaskOnHot = this.placeOf.flask === "hotplate";
    if (near(this.hotplate, 0.6) && !(d.id === "beaker" && flaskOnHot)) return { place: "hotplate", at: this.hotplate.position.clone() };
    if (d.id === "beaker" && near(this.tripod, 0.55)) return { place: "tripod", at: this.burner.position.clone() };
    if (near(this.bath, 0.75)) return { place: "bath", at: this.bath.position.clone() };
    if (d.id === "flask") {
      // The flask belongs in the clamp under the burette.
      return Math.hypot(p.x - this.rigPos.x, p.z - this.rigPos.z) < 0.7 ? { place: "bench", at: this.rigPos.clone().setY(0) } : null;
    }
    d.obstacles ??= this.benchObstacles([this.beaker]);
    const at = new THREE.Vector3(p.x, 0, p.z);
    const why = this.clearSpot(at, this.footprint("beaker"), d.obstacles);
    return why ? { blocked: why } : { place: "bench", at };
  }

  /** Stand the carried vessel where it was let go of; false if main refused (it then goes back). */
  private trySetDown(d: NonNullable<typeof this.vesselDrag>, sd: { place: Place; at: THREE.Vector3 }): boolean {
    const id = d.id as "beaker" | "flask";
    const prevHome = this.beakerHome.clone();
    if (id === "beaker" && sd.place === "bench") this.beakerHome.set(sd.at.x, 0, sd.at.z);
    if (!this.onVesselSetDown(id, sd.place)) {
      this.beakerHome.copy(prevHome);
      return false;
    }
    // Let go: it settles onto its new place from where the hand held it.
    this.setHeld(id, false);
    this.vesselDrag = null;
    this.stream.visible = false;
    this.syncUnits();
    return true;
  }

  /** Slide the hot plate, the Bunsen burner (with its tripod) or the water bath along the bench. */
  private bindKitDrag(el: HTMLCanvasElement) {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPt = new THREE.Vector3();
    el.addEventListener("pointerdown", (e) => {
      if (this.mode !== "bench" || this.busy || this.anim || this.bottleDrag || this.vesselDrag || this.kitDrag) return;
      const hit = this.pick(e);
      if (!hit) return;
      let o: THREE.Object3D | null = hit;
      while (o && o !== this.hotplate && o !== this.burner && o !== this.bath && o !== this.tripod) o = o.parent;
      if (!o) return;
      const kit: MovableKit = o === this.hotplate ? "hotplate" : o === this.bath ? "bath" : "burner";
      const obj = this.kitObject(kit);
      this.kitDrag = { kit, obj, from: obj.position.clone(), downX: e.clientX, downY: e.clientY, moved: false, ok: true, obstacles: [] };
      this.controls.enabled = false;
    });
    el.addEventListener("pointermove", (e) => {
      const d = this.kitDrag;
      if (!d) return;
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.downX, e.clientY - d.downY) < 10) return;
        const why = this.canMoveKit(d.kit);
        if (why) {
          this.kitDrag = null;
          if (this.mode === "bench") this.controls.enabled = true;
          this.onKitRefused(why);
          return;
        }
        d.moved = true;
        d.obstacles = this.benchObstacles([d.obj, ...(d.kit === "burner" ? [this.tripod] : [])]);
      }
      plane.constant = -this.root.localToWorld(new THREE.Vector3()).y;
      this.ray(e);
      if (!this.raycaster.ray.intersectPlane(plane, hitPt)) return;
      const r = this.footprint(d.kit);
      const cl = this.benches.clampToSurface(this.benches.active, this.local(this.root.worldToLocal(hitPt.clone())), r + 0.01);
      const p = this.rootOf(cl);
      d.obj.position.set(p.x, 0, p.z);
      if (d.kit === "burner") this.tripod.position.copy(this.burner.position);
      const why = this.clearSpot(p, r, d.obstacles);
      d.ok = !why;
      const name = d.kit === "hotplate" ? "Hot plate" : d.kit === "burner" ? "Bunsen burner" : "Water bath";
      this.hoverFocus = why
        ? { id: `kit-no-${d.kit}`, obj: d.obj, key: "No room", name, verb: why, run: () => {} }
        : { id: `kit-${d.kit}`, obj: d.obj, key: "Move", name, verb: "Let go to put it down here", run: () => {} };
      el.style.cursor = "grabbing";
    });
    const finish = (e: PointerEvent) => {
      const d = this.kitDrag;
      if (!d) return;
      this.kitDrag = null;
      if (this.mode === "bench") this.controls.enabled = true;
      if (!d.moved) return; // a tap: leave it to the tap handler
      this.endDragUp(e);
      this.hoverFocus = null;
      if (this.mode === "bench") this.controls.enabled = true;
      if (!d.ok) {
        this.kitReturn = { obj: d.obj, from: d.obj.position.clone(), to: d.from, t: 0 };
        return;
      }
      if (d.kit === "hotplate") this.hotplateHome.copy(d.obj.position);
      this.syncUnits();
      this.onKitMoved(d.kit, { x: d.obj.position.x, z: d.obj.position.z });
    };
    el.addEventListener("pointerup", finish, { capture: true });
    el.addEventListener("pointercancel", finish);
  }

  /** A heater let go of where there is no room slides back to where it was. */
  private stepKitReturn(dt: number) {
    const k = this.kitReturn;
    if (!k) return;
    k.t = Math.min(1, k.t + dt / 0.35);
    const e = k.t * k.t * (3 - 2 * k.t);
    k.obj.position.lerpVectors(k.from, k.to, e);
    if (k.obj === this.burner) this.tripod.position.copy(this.burner.position);
    if (k.t >= 1) this.kitReturn = null;
  }

  /** A wall-mounted split air conditioner, high on the back wall, and a room thermometer/barometer. */
  private buildRoomKit() {
    const screen = (w: number, h: number) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return { tex, g: c.getContext("2d")! };
    };
    // Air conditioner: a white casing with a louvre and a small display.
    const ac = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: "#f4f6f7", roughness: 0.45 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.27, 0.2), white);
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.92, 24, 1, false, Math.PI, Math.PI / 2), white);
    lip.rotation.z = Math.PI / 2;
    lip.position.set(0, -0.035, 0.0);
    this.acVanes = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.012, 0.07), new THREE.MeshStandardMaterial({ color: "#d9dee2", roughness: 0.5 }));
    this.acVanes.position.set(0, -0.125, 0.085);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.04, 0.01), new THREE.MeshStandardMaterial({ color: "#59636b", roughness: 0.7 }));
    slot.position.set(0, -0.112, 0.1);
    this.acScreen = screen(128, 64);
    const disp = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.06), new THREE.MeshBasicMaterial({ map: this.acScreen.tex }));
    disp.position.set(0.3, 0.035, 0.101);
    this.acLamp = new THREE.MeshBasicMaterial({ color: "#7a8288" });
    const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.009, 12), this.acLamp);
    lamp.position.set(0.39, 0.035, 0.102);
    const brand = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.025), new THREE.MeshBasicMaterial({ map: canvasTexture(256, 40, (g) => {
      g.fillStyle = "#f4f6f7";
      g.fillRect(0, 0, 256, 40);
      g.fillStyle = "#8d979e";
      g.font = "600 26px system-ui, sans-serif";
      g.textAlign = "center";
      g.fillText("COOLAIR", 128, 29);
    }) }));
    brand.position.set(-0.3, 0.04, 0.101);
    ac.add(body, lip, this.acVanes, slot, disp, lamp, brand);
    ac.position.set(-1.62, 2.38, -1.76);
    ac.traverse((o) => (o.userData.info = "aircon"));
    this.root.add(ac);
    this.aircon = ac;
    // Room thermometer and barometer: a small wall display with three lines.
    const wx = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.48, 0.04), new THREE.MeshStandardMaterial({ color: "#2f3a43", roughness: 0.5 }));
    this.weatherScreen = screen(512, 372);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.42), new THREE.MeshBasicMaterial({ map: this.weatherScreen.tex }));
    face.position.z = 0.021;
    wx.add(frame, face);
    wx.position.set(1.66, 2.25, -1.715); // beside the periodic table, above the shelf
    wx.traverse((o) => (o.userData.info = "weather"));
    this.root.add(wx);
    this.weather = wx;
    this.setRoomDisplay({ tempC: 25, kPa: 101.325, boilC: 100, acSetC: null, place: "Sea level" });
  }

  /** Show the room's conditions on the wall display and the air conditioner. */
  setRoomDisplay(r: { tempC: number; kPa: number; boilC: number; acSetC: number | null; place: string }) {
    const key = `${r.tempC.toFixed(1)}|${r.kPa.toFixed(1)}|${r.boilC.toFixed(1)}|${r.acSetC}|${r.place}`;
    if (key === this.weatherKey) return;
    this.weatherKey = key;
    const g = this.weatherScreen.g;
    g.fillStyle = "#0f1a14";
    g.fillRect(0, 0, 512, 372);
    g.fillStyle = "#8fb59c";
    g.font = "600 30px system-ui, sans-serif";
    g.fillText("ROOM", 28, 52);
    g.textAlign = "right";
    g.font = "26px system-ui, sans-serif";
    g.fillText(r.place, 484, 52);
    g.textAlign = "left";
    g.fillStyle = "#c8ffd9";
    g.font = "700 92px ui-monospace, monospace";
    g.fillText(`${r.tempC.toFixed(1)}°C`, 28, 156);
    g.font = "700 58px ui-monospace, monospace";
    g.fillText(`${r.kPa.toFixed(1)} kPa`, 28, 246);
    g.fillStyle = "#8fb59c";
    g.font = "28px system-ui, sans-serif";
    g.fillText(`Water boils at ${r.boilC.toFixed(1)} °C`, 28, 320);
    this.weatherScreen.tex.needsUpdate = true;
    const on = r.acSetC !== null;
    this.acOn = on;
    const a = this.acScreen.g;
    a.fillStyle = "#e9eef1";
    a.fillRect(0, 0, 128, 64);
    a.fillStyle = on ? "#1c7fd6" : "#b7c0c6";
    a.font = "700 40px ui-monospace, monospace";
    a.textAlign = "center";
    a.fillText(on ? `${r.acSetC}°` : "--", 64, 48);
    this.acScreen.tex.needsUpdate = true;
    this.acLamp.color.set(on ? "#3fd07a" : "#7a8288");
  }

  /** The louvre swings open while the air conditioner runs. */
  private stepAircon(dt: number) {
    const target = this.acOn ? -0.55 : 0;
    this.acVanes.rotation.x += (target - this.acVanes.rotation.x) * Math.min(1, dt * 3);
  }

  /** Put the movable apparatus back where it started (a fresh bench). */
  /**
   * Put the equipment standing on the active workstation back on its home spots there. Nothing on
   * any other workstation moves.
   */
  resetLayout() {
    const ws = this.benches.activeDef;
    const mine = this.benches.objectsOn(ws.id).filter((u) => !u.startsWith("stock:"));
    for (const u of mine) this.benches.release(u);
    for (const u of mine) {
      const want = ws.layout.spots[this.spotKind(u)];
      const at = ws.kind === "wall" ? want : this.benches.findFreeSpot(ws.id, want, this.unitFootprint(u), [u]) ?? want;
      this.moveUnitTo(u, ws.id, at, true);
    }
    this.setPlace("beaker", this.placeOf.beaker);
    this.setPlace("flask", this.placeOf.flask);
    this.syncUnits();
  }

  private flushVesselPour(d: NonNullable<typeof this.vesselDrag>) {
    if (!d.target || !(d.pending > 0)) {
      d.pending = 0;
      return;
    }
    const out = this.onVesselPour(d.id, d.target, d.pending, d.rate);
    if (out > 0) {
      d.pouredInto.add(d.target);
      if (d.target === "flask") this.rig.swirlFlask();
    }
    d.pending = 0;
    d.since = 0;
  }

  private stepVesselDrag(dt: number) {
    const d = this.vesselDrag;
    if (!d || !d.moved) {
      this.stream.visible = this.anim ? this.stream.visible : false;
      return;
    }
    const k = this.rootScaleOf(d.obj); // object units → root units
    const drawn = this.drawnProfile(d.id);
    const vol = this.vesselVolume(d.id);

    if (d.releasing && d.falling) {
      const f = d.falling;
      const cur = this.root.worldToLocal(d.obj.getWorldPosition(new THREE.Vector3()));
      f.vel.y -= 16 * dt; // bench units: about a metre's fall in half a second
      cur.addScaledVector(f.vel, dt);
      this.placeInRoot(d.obj, cur);
      d.obj.rotation.x += f.spin.x * dt;
      d.obj.rotation.z += f.spin.z * dt;
      const floor = this.root.worldToLocal(new THREE.Vector3(0, 0, 0)).y + 0.04;
      if (cur.y <= floor) {
        // Smash: the vessel is gone, its pieces lie on the floor where it landed.
        const at = new THREE.Vector3(cur.x, floor, cur.z);
        const scr = this.rootScreen(at);
        d.obj.rotation.set(0, 0, 0);
        d.obj.position.copy(d.homePos);
        this.setHeld(d.id, false);
        this.setVesselGone(d.id, true);
        this.spawnShards(d.id, at, 1.4);
        this.stream.visible = false;
        const id = d.id;
        this.vesselDrag = null;
        this.onVesselBroken(id, "dropped", scr);
      }
      return;
    }
    if (d.releasing) {
      // Set it back down where it came from, levelling as it goes.
      d.releasing += dt / 0.4;
      const x = Math.min(1, d.releasing);
      const e = x * x * (3 - 2 * x);
      d.obj.position.lerpVectors(d.releaseFrom!.pos, d.homePos, e);
      d.tilt = d.releaseFrom!.tilt * (1 - e);
      this.setTilt(d.obj, d.tilt);
      if (d.releasing >= 1) {
        d.obj.position.copy(d.homePos);
        this.setHeld(d.id, false);
        this.vesselDrag = null;
        this.stream.visible = false;
        return;
      }
    } else if (d.target) {
      // Hold it so the lip sits just above the other vessel's mouth.
      const t = this.targetMouth(d.target);
      const th = d.tilt;
      const lip = new THREE.Vector3(
        (-drawn.mouthR * Math.cos(th) - drawn.y1 * Math.sin(th)) * k,
        (-drawn.mouthR * Math.sin(th) + drawn.y1 * Math.cos(th)) * k,
        0,
      );
      const gap = d.target === "sink" ? 0.3 : isDrain(d.target) ? 0.1 : isTube(d.target) ? 0.08 : 0.12;
      this.placeInRoot(d.obj, new THREE.Vector3(t.pos.x, t.top + gap, t.pos.z).sub(lip));
      this.setTilt(d.obj, th);
    } else {
      // carried: ease towards the pointer, upright
      const cur = this.root.worldToLocal(d.obj.getWorldPosition(new THREE.Vector3()));
      cur.lerp(d.carry.lengthSq() > 0 ? d.carry : cur, Math.min(1, dt * 14));
      this.placeInRoot(d.obj, cur);
      d.tilt *= Math.max(0, 1 - dt * 10);
      this.setTilt(d.obj, d.tilt);
    }
    d.obj.updateMatrixWorld(true);

    // The pour: liquid runs over the lip at the weir rate for this tilt and volume.
    d.rate = d.target && !d.releasing ? weirRateMlS(this.realProfile(d.id), d.tilt, vol) : 0;
    if (d.rate > 0) {
      d.pending += Math.min(d.rate * dt, Math.max(0, vol - d.pending));
      d.since += dt;
      if (d.pending >= 0.5 || d.since >= 0.15) this.flushVesselPour(d);
    }
    // Over a drain, tipped right over with the liquid gone: whatever solid is left slides out.
    if (isDrain(d.target) && !d.releasing && !d.tippedOut && d.tilt > 1.45 && vol < 0.5) {
      d.tippedOut = true;
      d.pouredInto.add(d.target);
      this.onTipOut(d.id, d.target);
    }

    // Keep the liquid level: clip its brim-full body at the level surface. The drawn beaker is
    // stylised, so its level is held on the right side of the lip to agree with the real pour.
    const dv = this.drawnVolume(d.id, vol);
    let c = levelFor(drawn, d.tilt, dv);
    const lipC = lipLevel(drawn, d.tilt);
    if (d.rate > 0) c = Math.max(c, lipC + (drawn.y1 - drawn.y0) * 0.004);
    else c = Math.min(c, lipC - (drawn.y1 - drawn.y0) * 0.002);
    const onPlane = new THREE.Vector3(Math.sin(d.tilt) * c, Math.cos(d.tilt) * c, 0);
    this.clipPlane.constant = d.obj.localToWorld(onPlane).y;

    // The beaker's solids and bubbles are drawn upright: keep them out of sight while it is tipped.
    if (d.id === "beaker") {
      this.liquid.scale.y = BEAKER_H - 0.006;
      for (const o of [this.bubbles, this.precip, this.chips, this.ribbon, this.copper, this.naBall, this.naFizz, this.naTrails]) o.visible = false;
    }

    // The stream, from the lip down to the liquid (or the floor) of the vessel below.
    const show = d.rate > 0.05 && !!d.target;
    this.stream.visible = show;
    if (show) {
      const lipLocal = new THREE.Vector3(-drawn.mouthR - (drawn.y1 - drawn.y0) * 0.01, drawn.y1, 0);
      const from = this.root.worldToLocal(d.obj.localToWorld(lipLocal));
      const to = isDrain(d.target) ? this.targetMouth(d.target).floor : this.surfaceRootY(d.target!);
      this.stream.position.copy(from);
      this.stream.scale.set(
        Math.min(2.6, Math.max(0.45, Math.sqrt(d.rate / 4))),
        Math.max(0.04, from.y - to),
        Math.min(2.6, Math.max(0.45, Math.sqrt(d.rate / 4))),
      );
      this.stream.material.color.copy(this.liquidMaterial(d.id).color);
    }
  }

  /* ---------- rubber bungs: visible while a vessel is stoppered, and blown out by pressure ---------- */

  private bungs = new Map<VesselId, THREE.Mesh>();
  private flying: { m: THREE.Mesh; vel: THREE.Vector3; spin: THREE.Vector3; t: number; landed: boolean }[] = [];

  /** Radius of a vessel's mouth, in bench (root) units. */
  private mouthR(id: VesselId): number {
    if (isTube(id)) return 0.008 / S + 0.006;
    if (id === "flask") return 0.018 / S;
    return BEAKER_R;
  }

  private makeBung(id: VesselId): THREE.Mesh {
    const r = this.mouthR(id);
    // A tapered rubber bung: wider at the top, so it sits in the neck rather than falling in.
    // A beaker has no neck, so it gets a flat cover instead.
    const geo = id === "beaker"
      ? new THREE.CylinderGeometry(r * 1.04, r * 1.04, 0.035, 40)
      : new THREE.CylinderGeometry(r * 1.18, r * 0.86, Math.max(0.05, r * 1.15), 24);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: id === "beaker" ? 0x9aa7b2 : 0xa4472f, roughness: 0.85, transparent: true }));
    m.castShadow = true;
    m.userData.h = (geo.parameters as { height: number }).height;
    this.root.add(m);
    return m;
  }

  /** Show or remove the bung in a vessel's mouth (main keeps this in step with the engine's seal). */
  setStoppered(id: VesselId, on: boolean) {
    const has = this.bungs.get(id);
    if (on && !has) {
      const m = this.makeBung(id);
      const v = this.vesselAt(id);
      m.position.set(v.pos.x, v.top + m.userData.h * 0.22, v.pos.z);
      this.bungs.set(id, m);
    } else if (!on && has) {
      this.root.remove(has);
      this.bungs.delete(id);
    }
  }

  /** The gas pressure blows the bung out: it shoots up, tumbles and lands on the bench. */
  popStopper(id: VesselId) {
    let m = this.bungs.get(id);
    this.bungs.delete(id);
    if (!m) {
      // Nothing drawn yet (sealed and popped between two frames): make one at the mouth to throw.
      m = this.makeBung(id);
      const v = this.vesselAt(id);
      m.position.set(v.pos.x, v.top, v.pos.z);
    }
    const side = Math.random() < 0.5 ? -1 : 1;
    this.flying.push({
      m,
      // Bench units: up about a hand's height above the mouth, landing a short way off to the side.
      vel: new THREE.Vector3(side * (0.45 + Math.random() * 0.25), 3.1 + Math.random() * 0.4, 0.1 + Math.random() * 0.12),
      spin: new THREE.Vector3(6 + Math.random() * 4, Math.random() * 3, side * (5 + Math.random() * 4)),
      t: 0,
      landed: false,
    });
  }

  private stepBungs(dt: number) {
    const GRAVITY = 11; // in bench units, tuned so the flight takes about a second, as a real one does
    const bench = this.beaker.position.y; // the beaker stands on the bench top
    for (const f of [...this.flying]) {
      f.t += dt;
      if (!f.landed) {
        f.vel.y -= GRAVITY * dt;
        f.m.position.addScaledVector(f.vel, dt);
        f.m.rotation.x += f.spin.x * dt;
        f.m.rotation.y += f.spin.y * dt;
        f.m.rotation.z += f.spin.z * dt;
        const rest = bench + 0.04; // lying on its side on the bench top
        if (f.m.position.y <= rest && f.vel.y < 0) {
          f.m.position.y = rest;
          if (Math.abs(f.vel.y) > 0.8) {
            f.vel.y *= -0.32; // a small rubbery bounce
            f.vel.x *= 0.6;
            f.vel.z *= 0.6;
            f.spin.multiplyScalar(0.5);
          } else {
            f.landed = true;
            f.t = 0;
            f.m.rotation.set(Math.PI / 2, f.m.rotation.y, 0);
          }
        }
      } else if (f.t > 4) {
        // It has made its point; fade it away rather than litter the bench.
        const mat = f.m.material as THREE.MeshStandardMaterial;
        mat.opacity = Math.max(0, 1 - (f.t - 4) / 0.8);
        if (mat.opacity === 0) {
          this.root.remove(f.m);
          this.flying.splice(this.flying.indexOf(f), 1);
        }
      }
    }
  }

  /** A drop from the burette (onLand fires as it reaches the flask). */
  buretteDrop(color: string, onLand?: () => void) {
    this.rig.drop(color, onLand);
    this.rig.swirlFlask();
  }

  buretteRun(color: string, seconds: number) {
    this.rig.run(color, seconds);
    this.rig.swirlFlask();
  }

  /** Deliberate swirl of the conical flask (the guided practical asks for one after each addition). */
  swirl() {
    this.rig.swirlFlask();
  }

  /** Animate a pipette draining, or a cylinder being poured, into a vessel. */
  deliverWith(kind: "pipette" | "cylinder", into: VesselId, color: string): Promise<void> {
    const v = this.vesselAt(into);
    // Rig coordinates (metres, relative to the rig)
    const at = this.rootToRig(v.pos).setY(0);
    return new Promise((resolve) => this.rig.deliverWith(kind, at, v.top * S, color, resolve));
  }

  /** Bring your eye level to the burette meniscus (or back to the bench view). */
  focusMeniscus(scaleCm3: number): boolean {
    if (this.mode !== "bench") return false;
    if (this.benchView) {
      this.unfocusLabel();
      return false;
    }
    this.benchView = [this.camera.position.clone(), this.controls.target.clone()];
    this.meniscusFocus = true;
    const local = new THREE.Vector3(0, this.rig.meniscusY(Math.max(0, scaleCm3)), 0);
    const target = this.rig.group.localToWorld(local);
    this.controls.minDistance = 0.02;
    this.startTween(new THREE.Vector3(target.x, target.y, target.z + 0.09), target);
    return true;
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
    this.flameLight.visible = false; // until the burner is lit
    this.burner.add(base, barrel, collar, inlet, hose, this.flame, this.flameLight);
    this.burner.position.set(1.2, 0, 0.55);
    this.burner.userData.isBurner = true;
    this.root.add(this.burner);
  }

  /** Fly the camera to a bottle's front label (true when a close-up started). */
  focusLabel(id: string): boolean {
    const g = this.bottles.get(id);
    if (!g || this.busy || this.mode !== "bench") return false;
    this.meniscusFocus = false;
    if (!this.benchView) this.benchView = [this.camera.position.clone(), this.controls.target.clone()];
    const box = new THREE.Box3().setFromObject(g);
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const labelY = box.min.y + size.y * 0.38; // labels sit in the lower part of the body
    const target = new THREE.Vector3(c.x, labelY, c.z);
    const dist = Math.max(0.55 * S, size.y * 1.05 + 0.25 * S);
    this.controls.minDistance = 0.3 * S;
    this.startTween(new THREE.Vector3(c.x, labelY + 0.05 * S, c.z + dist), target);
    return true;
  }

  /** Return from a label close-up to the bench view. */
  unfocusLabel() {
    this.meniscusFocus = false;
    if (!this.benchView) return;
    const [pos, target] = this.benchView;
    this.benchView = null;
    this.startTween(pos, target, () => (this.controls.minDistance = 1.2 * S));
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
    this.flameLight.visible = on; // an unlit burner's light would still cost every pixel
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
        if (g.userData.itemId) this.bottleResized(`stock:${g.userData.itemId}`);
      },
      undefined,
      () => {
        // Keep the stand-in if the model cannot be fetched (e.g. opened from a file).
        (ghost.material as THREE.MeshStandardMaterial).opacity = 0.8;
      },
    );
  }

  /**
   * End a drag's pointer-up here so a tap handler does not also act on it, while still letting the
   * camera controls see it. Without that they keep the button "held", and later mouse movement
   * turns the camera, or a second press reads as a two-finger pinch.
   */
  private endDragUp(e: PointerEvent) {
    (this.controls as unknown as { _onPointerUp?: (ev: PointerEvent) => void })._onPointerUp?.(e);
    e.stopImmediatePropagation();
  }

  private bindPointer() {
    const el = this.renderer.domElement;
    this.bindBottleDrag(el);
    this.bindVesselDrag(el);
    this.bindKitDrag(el);
    this.bindSplintDrag(el);
    this.bindMarkerDrag(el);
    this.bindShards(el);
    el.addEventListener("pointerdown", (e) => {
      this.downAt = { x: e.clientX, y: e.clientY };
      this.lastDrag = { x: e.clientX, y: e.clientY };
      this.dragging = true;
      // Desktop walking: the first click captures the mouse for free look, like a first-person game.
      if (this.mode === "walk" && this.finePointer && e.pointerType === "mouse" && !this.locked) {
        this.swallowClick = true;
        void Promise.resolve(el.requestPointerLock?.()).catch(() => (this.swallowClick = false));
      }
    });
    window.addEventListener("pointerup", () => (this.dragging = false));
    el.addEventListener("pointerup", (e) => {
      if (this.swallowClick) {
        this.swallowClick = false;
        if (this.locked) return;
      }
      if (this.locked) {
        // Mouse is captured: act on what the reticle is on, or walk towards that spot.
        if (this.ix.focus) this.ix.focus.run();
        else {
          this.centreRay();
          this.walkAct(this.worldHit());
        }
        return;
      }
      if (Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 8) return; // it was a drag
      if (this.mode === "walk") {
        this.ray(e);
        return this.walkAct(this.worldHit());
      }
      const hit = this.pick(e);
      if (hit) this.tapTarget(hit);
    });
    // Press and hold on the bench (open the burette tap, pour into a measuring cylinder...).
    el.addEventListener("pointerdown", (e) => {
      if (this.mode !== "bench" || this.busy) return;
      const hit = this.pick(e);
      const t = hit && this.targetOf(hit);
      if (!t || !this.canHold(t)) return;
      this.controls.enabled = false; // holding is not a camera drag
      const press = { target: t, held: false, timer: 0 };
      press.timer = window.setTimeout(() => {
        press.held = true;
        this.benchHold(t, true);
      }, 220);
      this.press = press;
    });
    const endPress = () => {
      const p = this.press;
      if (!p) return false;
      this.press = null;
      clearTimeout(p.timer);
      if (this.mode === "bench") this.controls.enabled = true;
      if (p.held) this.benchHold(p.target, false);
      return p.held;
    };
    el.addEventListener("pointerup", (e) => {
      if (endPress()) this.endDragUp(e);
    }, { capture: true });
    el.addEventListener("pointercancel", endPress);
    el.addEventListener("pointerleave", () => void endPress());
    el.addEventListener("pointermove", (e) => {
      if (this.locked) {
        this.walker.look(e.movementX, e.movementY);
        return;
      }
      if (this.bottleDrag?.moved || this.vesselDrag?.moved || this.kitDrag?.moved || this.splintDrag?.moved || this.markerDrag?.moved) return; // carrying a bottle or vessel: the drag owns the prompt and cursor
      if (this.mode === "walk" && this.dragging) {
        this.walker.look(e.clientX - this.lastDrag.x, e.clientY - this.lastDrag.y);
        this.lastDrag = { x: e.clientX, y: e.clientY };
        el.style.cursor = "grabbing";
        return;
      }
      if (this.mode === "walk") {
        el.style.cursor = "crosshair";
        return;
      }
      const hit = this.pick(e);
      this.hoverFocus = hit && e.pointerType === "mouse" ? this.benchFocus(hit) : null;
      el.style.cursor = hit ? "pointer" : "grab";
    });
    el.addEventListener("pointerleave", () => (this.hoverFocus = null));
    document.addEventListener("pointerlockchange", () => {
      this.locked = document.pointerLockElement === el;
      this.host.classList.toggle("looking", this.locked);
      this.onLookLock(this.locked);
    });
    window.addEventListener("keydown", (e) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("input, textarea, select") || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const f = this.ix.focus;
      if (k === "e" && f) {
        e.preventDefault();
        f.run();
      } else if (k === "f" && f?.inspect) {
        e.preventDefault();
        f.inspect();
      } else if (k === "q" && this.mode === "bench") {
        e.preventDefault();
        this.setMode("walk");
      }
    });
  }

  /**
   * Drag-to-pour, the way a real bottle is handled: lift it off the bench, carry it over the
   * glass, tip it. The bottle follows the pointer at pouring height, leans towards the vessel
   * it is over, and a dashed line runs from its mouth to the vessel's mouth. A press that does
   * not move is still a tap, so tap-to-pick-up keeps working.
   */
  private bindBottleDrag(el: HTMLCanvasElement) {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPt = new THREE.Vector3();
    el.addEventListener("pointerdown", (e) => {
      if (this.mode !== "bench" || this.busy || this.anim || this.bottleDrag) return;
      const hit = this.pick(e);
      const id = hit?.userData.itemId as string | undefined;
      const g = id ? this.bottles.get(id) : undefined;
      if (!id || !g || !shown(g)) return;
      const t = this.targetOf(hit!);
      if (t && this.canHold(t)) return; // e.g. holding a cylinder: that press pours into it
      const info = this.itemInfo.get(id);
      if (info?.kind === "solid") {
        // A solid is never tipped from its jar: the spatula or forceps takes a portion and you carry that.
        const tool = toolFor(info);
        this.bottleDrag = { itemId: id, g: this.tools[tool], downX: e.clientX, downY: e.clientY, moved: false, target: null, tool };
      } else this.bottleDrag = { itemId: id, g, downX: e.clientX, downY: e.clientY, moved: false, target: null };
      this.controls.enabled = false;
    });
    el.addEventListener("pointermove", (e) => {
      const d = this.bottleDrag;
      if (!d) return;
      if (!d.moved && Math.hypot(e.clientX - d.downX, e.clientY - d.downY) < 8) return;
      if (!d.moved && d.tool) this.loadTool(d.tool, this.itemInfo.get(d.itemId)!);
      d.moved = true;
      const home = d.tool ? new THREE.Vector3(0, 0, 0) : this.homes.get(d.itemId)!;
      // Carry the bottle on a level plane at bench height, lifted to pouring height.
      const parent = d.g.parent!;
      const benchWorld = parent.localToWorld(home.clone());
      plane.constant = -benchWorld.y;
      this.ray(e);
      if (!this.raycaster.ray.intersectPlane(plane, hitPt)) return;
      const local = parent.worldToLocal(hitPt.clone());
      d.g.position.set(local.x, home.y + 0.5, local.z);
      // The vessel it pours into is the one whose mouth is nearest the pointer on screen: that is
      // what the eye aims at. (The bench-plane point lies behind a tall vessel's mouth.)
      let best: VesselId | null = null;
      let bestD = 120; // px
      for (const id of ["beaker", "flask", ...TUBE_IDS] as VesselId[]) {
        if (!this.canPourInto(id)) continue;
        const at = this.vesselScreen(id);
        if (!at) continue;
        const dist = Math.hypot(at.x - e.clientX, at.y - e.clientY);
        if (dist < bestD) {
          bestD = dist;
          best = id;
        }
      }
      if (d.tool) {
        // The tool's tip is its origin: hold it over the mouth, handle rising to the right.
        if (best) {
          const v = this.vesselAt(best);
          d.g.position.set(v.pos.x, v.top + 0.16, v.pos.z);
        }
        d.g.rotation.set(0, 0, 0.35);
        this.showPourGuide(d.g, best, d.g.position.clone());
      } else {
        if (best) {
          // Hold the bottle at the rim, leaning over so its mouth is just above the target's mouth.
          const v = this.vesselAt(best);
          d.g.position.set(v.pos.x + 0.42, v.top + 0.12, v.pos.z);
        }
        d.g.rotation.z = best ? 1.05 : 0;
        this.showPourGuide(d.g, best);
      }
      d.target = best;
      this.hoverFocus = best
        ? { id: `drop-${best}`, obj: this.vesselObject(best), key: "Release", name: this.vesselName(best), verb: d.tool ? `Let go to drop it in (${d.tool})` : "Let go to pour", run: () => {} }
        : null;
      el.style.cursor = "grabbing";
    });
    const finish = (e: PointerEvent) => {
      const d = this.bottleDrag;
      if (!d) return;
      this.bottleDrag = null;
      this.showPourGuide(d.g, null);
      this.hoverFocus = null;
      if (this.mode === "bench") this.controls.enabled = true;
      if (!d.moved) return; // a tap: leave it to the tap handler
      this.endDragUp(e);
      const back = () => {
        if (d.tool) return this.restTool(d.tool);
        d.g.position.copy(this.homes.get(d.itemId)!);
        d.g.rotation.z = 0;
      };
      if (!d.target || !this.onDragPour(d.itemId, d.target)) back();
    };
    el.addEventListener("pointerup", finish, { capture: true });
    el.addEventListener("pointercancel", finish);
  }

  /**
   * The pour guide: a dotted trail of beads from the bottle's mouth to the vessel's mouth, and a
   * ring on the mouth where the liquid will land (the reference shows dots and a droplet marker).
   * Beads rather than a GL line, because lines draw one pixel wide on most devices.
   */
  private showPourGuide(g: THREE.Group, to: VesselId | null, from?: THREE.Vector3) {
    const BEADS = 9;
    if (!this.pourGuide) {
      const guide = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: 0x5aa9ff, transparent: true, opacity: 0.9, depthTest: false });
      const bead = new THREE.SphereGeometry(0.022, 10, 8);
      for (let i = 0; i < BEADS; i++) guide.add(new THREE.Mesh(bead, mat));
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.014, 8, 40), mat);
      ring.rotation.x = Math.PI / 2;
      ring.name = "ring";
      guide.add(ring);
      guide.renderOrder = 10;
      guide.traverse((o) => (o.renderOrder = 10));
      guide.visible = false;
      g.parent!.add(guide);
      this.pourGuide = guide;
    }
    const guide = this.pourGuide;
    guide.visible = !!to;
    if (!to) return;
    const h: number = g.userData.height ?? 0.4;
    const mouth = from ?? new THREE.Vector3(0, h + 0.12, 0).applyEuler(g.rotation).add(g.position);
    const v = this.vesselAt(to);
    const target = new THREE.Vector3(v.pos.x, v.top, v.pos.z);
    // A gentle arc, as a stream of liquid would fall.
    for (let i = 0; i < BEADS; i++) {
      const k = (i + 1) / (BEADS + 1);
      const p = new THREE.Vector3().lerpVectors(mouth, target, k);
      p.y += Math.sin(k * Math.PI) * 0.06;
      guide.children[i].position.copy(p);
    }
    const ring = guide.getObjectByName("ring")!;
    ring.position.copy(target).add(new THREE.Vector3(0, 0.01, 0));
    const r = to === "beaker" ? 0.32 : isTube(to) ? 0.09 : 0.14;
    ring.scale.setScalar(r / 0.16);
  }

  /** The 3D object for a vessel, for framing it with the focus brackets. */
  private vesselObject(id: VesselId): THREE.Object3D {
    if (id === "beaker") return this.beaker;
    if (id === "flask") return this.rig.flask;
    return this.rack.slots[Number(id.slice(4))] ?? this.rack.group;
  }

  /** True while the learner is holding a vessel (picked up, pouring, or being set down). */
  get holdingVessel(): boolean {
    return !!this.vesselDrag?.moved || !!this.bottleDrag?.moved || !!this.splintDrag?.moved || !!this.markerDrag?.moved;
  }

  /** True while a bottle is on its way into a vessel (the pour animation is playing). */
  get pouring(): boolean {
    return !!this.anim;
  }

  /** Where a vessel's mouth is on screen, for the readout pinned beside it. */
  vesselScreen(id: VesselId): { x: number; y: number } | null {
    const v = this.vesselAt(id);
    const p = this.root.localToWorld(new THREE.Vector3(v.pos.x, v.top, v.pos.z)).project(this.camera);
    if (p.z > 1) return null;
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }

  /** Called when free look (pointer lock) starts or ends, so the HUD can show the right hints. */
  onLookLock: (on: boolean) => void = () => {};

  private centreRay() {
    this.pointer.set(0, 0);
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  /** The nearest usable thing (or floor) under the current ray while walking. */
  private worldHit(): { o: THREE.Object3D; point: THREE.Vector3; dist: number } | null {
    const hits = this.raycaster.intersectObjects([...this.world.targets, ...this.world.floor, this.root], true);
    for (const h of hits) {
      if (!shown(h.object)) continue;
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.stockId && !o.userData.apparatusId && !o.userData.info && !o.userData.analyser && !o.userData.myBench && !o.userData.workstationId && !o.userData.unit && !o.userData.floor && o !== this.root) o = o.parent;
      if (o) return { o, point: h.point, dist: h.distance };
    }
    return null;
  }

  /** A tap or click while walking: use something in reach, walk up to something further away, or walk to a floor spot. */
  private walkAct(hit: { o: THREE.Object3D; point: THREE.Vector3 } | null) {
    if (!hit) return;
    const { o, point } = hit;
    if (this.carry) {
      // A tap while carrying sets it down where you are aiming, if there is room.
      this.walkFocus()?.run();
      return;
    }
    if (o === this.root || o.userData.myBench || o.userData.workstationId) return this.goToWorkstation(this.wsOfHit(o, point));
    if (o.userData.unit) {
      const ws = this.benches.ownerOf(o.userData.unit as string) ?? this.wsOfHit(this.root, point);
      return this.goToWorkstation(ws);
    }
    if (o.userData.info) return this.onInfo(o.userData.info);
    if (o.userData.analyser) {
      const id = o.userData.analyser as string;
      const p = o.getWorldPosition(new THREE.Vector3());
      const stand = this.world.approach.get(`analyser:${id}`);
      if (Math.hypot(p.x - this.walker.x, p.z - this.walker.z) < 2.2 || !stand) return this.onAnalyser(id);
      this.walker.glideTo(stand.x, stand.z, stand.yaw, () => this.onAnalyser(id));
      return;
    }
    if (o.userData.floor) {
      if (!this.walker.glideTo(point.x, point.z)) this.onPlace(this.walker.room, "walk");
      return;
    }
    const kind = o.userData.stockId ? "stock" : "apparatus";
    const id = (o.userData.stockId ?? o.userData.apparatusId) as string;
    const onBench = !!o.userData.onBench;
    const p = o.getWorldPosition(new THREE.Vector3());
    const near = Math.hypot(p.x - this.walker.x, p.z - this.walker.z) < 1.7;
    const stand = this.world.approach.get(id);
    if (near || onBench || !stand) this.onWorldPick(kind, id, onBench);
    else this.walker.glideTo(stand.x, stand.z, stand.yaw, () => this.onWorldPick(kind, id, onBench));
  }

  /** What the reticle is on while walking, if it is within reach. */
  private walkFocus(): Focus | null {
    if (this.carry) return this.carryFocus();
    this.centreRay();
    const h = this.worldHit();
    if (!h || h.o.userData.floor) return null;
    const o = h.o;
    if (o === this.root || o.userData.myBench || o.userData.workstationId) {
      if (h.dist > BENCH_REACH) return null;
      const ws = this.wsOfHit(o, h.point);
      const d = this.benches.get(ws);
      const frame = this.world.targets.find((t) => t.userData.workstationId === ws) ?? o;
      const here = this.benches.objectsOn(ws).length;
      return {
        id: `ws-${ws}`,
        obj: frame,
        name: `${d.name}${ws === this.benches.active ? " (active)" : ""}`,
        verb: here ? `Use bench · ${here} item${here === 1 ? "" : "s"} here` : "Use bench",
        run: () => this.goToWorkstation(ws),
      };
    }
    if (o.userData.unit) {
      if (h.dist > REACH) return null;
      const u = o.userData.unit as string;
      const ws = this.benches.ownerOf(u);
      return {
        id: `unit-${u}`,
        obj: o,
        name: `${this.unitName(u)}${ws ? ` · ${this.benches.get(ws).name}` : ""}`,
        verb: "Pick up and carry",
        alt: ws ? "Use bench" : undefined,
        run: () => this.startCarry(u),
        inspect: ws ? () => this.goToWorkstation(ws) : undefined,
      };
    }
    if (h.dist > REACH) return null;
    if (o.userData.info) {
      const key = o.userData.info as InfoKey;
      return { id: `info-${key}`, obj: o, name: INFO_NAMES[key] ?? key, verb: "Inspect", run: () => this.onInfo(key) };
    }
    if (o.userData.analyser) {
      const id = o.userData.analyser as string;
      return { id: `an-${id}`, obj: o, name: this.analyserName(id), verb: "Use (teaching simulation)", run: () => this.onAnalyser(id) };
    }
    const kind = o.userData.stockId ? "stock" : "apparatus";
    const id = (o.userData.stockId ?? o.userData.apparatusId) as string;
    const d = this.describeWorld(kind, id);
    return {
      id: `${kind}-${id}`,
      obj: o,
      name: d.name,
      verb: d.verb,
      alt: "Inspect",
      run: () => this.onWorldTake(kind, id),
      inspect: () => this.onWorldPick(kind, id, !!o.userData.onBench),
    };
  }

  /* ---------- Stage 4B: storage and organisation, a layer over the Stage 4A placement ---------- */

  /** Bottles standing on a reagent shelf: which bench's half, which tier, where along it. */
  readonly shelf = new Map<string, { ws: string; tier: 0 | 1; x: number; diam: number }>();
  /** The wall bench's six tray slots (its original layout). */
  private wallTray: (string | null)[] = TRAY_SLOTS.map(() => null);
  /** Measured sizes (bench units), cached; re-measured when a bottle's detailed model arrives. */
  private sizes = new Map<string, { diam: number; h: number; hw: number; hd: number }>();
  private tidyTweens: { obj: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; t: number }[] = [];
  private capacityDirty = true;
  /** The last Tidy Bench input (for checks in debug builds and tests). */
  lastTidyInput: TidyInput | null = null;
  private caddy: { rim: THREE.Group; stand: THREE.Mesh } | null = null;
  /** Main says whether a piece of equipment is in use now, and whether moving it could disrupt the experiment. */
  unitInUse: (u: string) => { reason: string; locked: boolean } | null = () => null;
  /** Tidy Bench finished (or could not run). */
  onTidy: (r: TidyReport) => void = () => {};
  /** How much room the active bench has left (null at the wall bench, the shared area). */
  onCapacity: (ws: WorkstationDef, c: Capacity | null) => void = () => {};

  /**
   * An object's real size, measured once from its model's bounding box in its own frame (contact
   * shadows and invisible hit boxes left out), in bench units.
   */
  private measure(u: string): { diam: number; h: number; hw: number; hd: number } {
    const cached = this.sizes.get(u);
    if (cached) return cached;
    const o = this.unitObjs(u)[0];
    if (!o) return { diam: 0.4, h: 1, hw: 0.2, hd: 0.2 };
    o.updateMatrixWorld(true);
    const inv = o.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    const tmp = new THREE.Box3();
    const mtx = new THREE.Matrix4();
    o.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry || mesh.renderOrder === -1) return;
      const mat = mesh.material as THREE.Material;
      if (mat && mat.visible === false) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      tmp.copy(mesh.geometry.boundingBox!).applyMatrix4(mtx.multiplyMatrices(inv, mesh.matrixWorld));
      box.union(tmp);
    });
    if (box.isEmpty()) return { diam: 0.4, h: 1, hw: 0.2, hd: 0.2 };
    const size = box.getSize(new THREE.Vector3()).multiply(o.scale);
    const m = { diam: Math.max(size.x, size.z), h: size.y, hw: size.x / 2, hd: size.z / 2 };
    this.sizes.set(u, m);
    return m;
  }

  /** The footprint used for placement checks: the rack's real rectangle, a radius for round things. */
  private unitFootprint(u: string): Footprint {
    if (u === "rack") {
      const m = this.measure(u);
      return { hw: m.hw + 0.03, hd: m.hd + 0.03 };
    }
    return this.unitRadius(u);
  }

  private shelfPlacesOn(ws: string): ShelfPlace[] {
    return [...this.shelf.entries()].filter(([, p]) => p.ws === ws).map(([id, p]) => ({ id, tier: p.tier, x: p.x, diam: p.diam }));
  }

  /** A bottle leaves its shelf place or wall-tray slot (picked up, put away or moved). */
  private releaseStockPlace(u: string) {
    this.shelf.delete(u);
    const slot = this.wallTray.indexOf(u.slice(6));
    if (slot >= 0) this.wallTray[slot] = null;
  }

  /** Stand a bottle on a shelf place (animated or at once) and record it there. */
  private putOnShelf(u: string, ws: string, tier: 0 | 1, x: number, animate: boolean) {
    const def = this.benches.get(ws);
    const t = storageLayout(def)!.tiers[tier];
    const id = u.slice(6);
    const g = this.bottles.get(id);
    if (!g) return;
    const p = this.rootOf({ x, z: t.z }, t.y, ws);
    this.homes.set(id, p.clone());
    this.faceBottle(g, facingYaw(def));
    if (animate) this.tween(g, p);
    else g.position.copy(p);
    const m = this.measure(u);
    this.shelf.set(u, { ws, tier, x, diam: m.diam });
    this.benches.assign(u, ws, { x, z: t.z }, m.diam / 2, 0, "shelf");
  }

  /** A bottle's detailed model arrived: if it no longer fits its shelf place, move it to one that does. */
  private bottleResized(u: string) {
    this.sizes.delete(u);
    const sh = this.shelf.get(u);
    if (!sh) return;
    const m = this.measure(u);
    const def = this.benches.get(sh.ws);
    const lay = storageLayout(def);
    if (!lay) return;
    const others = this.shelfPlacesOn(sh.ws).filter((p) => p.id !== u);
    const mirror = Math.sign(def.layout.sink.x) || 1;
    const clash = others.some((p) => p.tier === sh.tier && Math.abs(p.x - sh.x) < (p.diam + m.diam) / 2 + 0.06);
    if (!clash && fitsTier(lay.tiers[sh.tier], m)) {
      sh.diam = m.diam;
      return;
    }
    const np = shelfPlaceFor(lay, others, { id: u, diam: m.diam, h: m.h }, mirror);
    if (np) this.putOnShelf(u, sh.ws, np.tier, np.x, true);
  }

  /**
   * Is there room at the active bench to set this out (a stockroom bottle, or a piece of
   * equipment)? The answer says why not, so the item can stay where it is (stockroom, store).
   */
  canSetOut(u: string): { ok: boolean; message: string } {
    const ws = this.benches.activeDef;
    const ok = { ok: true, message: "" };
    if (u.startsWith("stock:")) {
      if (this.shownUnits.has(u)) return ok;
      const id = u.slice(6);
      const lay = storageLayout(ws);
      if (!lay) return this.wallTray.includes(null) ? ok : { ok: false, message: `The ${this.benchName(ws.id)} tray is full (6 bottles). Put a bottle back in the stockroom first, or work at an island bench.` };
      const m = this.measure(u);
      const mirror = Math.sign(ws.layout.sink.x) || 1;
      if (shelfPlaceFor(lay, this.shelfPlacesOn(ws.id), { id: u, diam: m.diam, h: m.h }, mirror)) return ok;
      if (lay.reagentTray.some((p) => !this.benches.check(ws.id, p, m.diam / 2, [u]))) return ok;
      return { ok: false, message: `No room for the ${this.itemNames.get(id) ?? "bottle"} on ${this.benchName(ws.id)}: its reagent shelf and tray are full. It stays in the stockroom; put a bottle back first.` };
    }
    if (this.shownUnits.has(u) || ws.kind === "wall") return ok;
    const kind = spotKindOf(u);
    if (!kind) return ok;
    if (this.benches.findFreeSpot(ws.id, ws.layout.spots[kind], this.unitFootprint(u), [u])) return ok;
    return { ok: false, message: `No room for the ${this.unitName(u).toLowerCase()} on ${this.benchName(ws.id)}: the bench is full. It stays in the equipment store until there is space.` };
  }

  /** Is a piece of equipment in use (and would moving it disrupt the experiment)? */
  private usage(u: string): { reason: string; locked: boolean } | null {
    if (this.carry?.unit === u) return { reason: "In your hands", locked: true };
    const objs = this.unitObjs(u);
    if (this.kitDrag && objs.includes(this.kitDrag.obj)) return { reason: "Being moved", locked: true };
    if (u === "beaker" && this.vesselDrag?.id === "beaker") return { reason: "In your hand", locked: true };
    if (u === "rig" && this.vesselDrag?.id === "flask") return { reason: "The flask is in your hand", locked: true };
    if (u === "rack" && this.vesselDrag && isTube(this.vesselDrag.id)) return { reason: "A tube is in your hand", locked: true };
    if (u.startsWith("stock:")) {
      const g = this.bottles.get(u.slice(6));
      if ((this.anim && this.anim.group === g) || this.bottleDrag?.itemId === u.slice(6)) return { reason: "Being poured", locked: true };
    }
    return this.unitInUse(u);
  }

  /** The hand kit laid out at a bench, as footprints in its local frame (Tidy keeps clear of them). */
  private handKitFootprints(ws: WorkstationDef): { x: number; z: number; fp: Footprint }[] {
    const objs: THREE.Object3D[] = [this.toolTile, this.splintPot, ...this.toolRest.values()];
    if (this.caddy?.stand.visible) objs.push(this.caddy.stand);
    if (this.caddy?.rim.visible) objs.push(this.caddy.rim);
    const out: { x: number; z: number; fp: Footprint }[] = [];
    const inv = this.root.matrixWorld.clone().invert();
    for (const o of objs) {
      if (!o || !o.visible) continue;
      const b = new THREE.Box3().setFromObject(o).applyMatrix4(inv);
      if (b.isEmpty()) continue;
      const c = [
        this.local({ x: b.min.x, z: b.min.z }, ws.id),
        this.local({ x: b.max.x, z: b.max.z }, ws.id),
      ];
      const x0 = Math.min(c[0].x, c[1].x);
      const x1 = Math.max(c[0].x, c[1].x);
      const z0 = Math.min(c[0].z, c[1].z);
      const z1 = Math.max(c[0].z, c[1].z);
      out.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, fp: { hw: (x1 - x0) / 2, hd: (z1 - z0) / 2 } });
    }
    return out;
  }

  /**
   * Tidy Bench: organise the active island bench. A plan is made by the storage layer, checked
   * again against the Stage 4A records, and only then carried out through the existing move code.
   * Nothing in use moves (unless the learner confirmed, and never if moving it could disrupt the
   * experiment); nothing is created, removed, or emptied.
   */
  tidy(includeInUse = false): TidyReport {
    const def = this.benches.activeDef;
    const name = (id: string) => this.unitName(id);
    const report = (r: Partial<TidyReport>): TidyReport => {
      const out: TidyReport = { ok: false, bench: def.id, message: "", moved: 0, left: [], inUse: [], included: includeInUse, ...r };
      this.onTidy(out);
      return out;
    };
    const lay = storageLayout(def);
    if (!lay) return report({ message: "The wall bench is the shared area and keeps its own layout. Tidy Bench works at the island benches." });
    if (this.anim || this.vesselDrag || this.kitDrag || this.bottleDrag || this.carry || this.tidyTweens.length) return report({ message: "Finish what you are doing first, then tidy the bench." });
    this.layOutHandKit();
    this.root.updateMatrixWorld(true);
    const mine = this.benches.objectsOn(def.id);
    const worktop: TidyInput["worktop"] = [];
    const bottles: TidyInput["bottles"] = [];
    for (const u of mine) {
      const occ = this.benches.occupant(u)!;
      const use = this.usage(u);
      const m = this.measure(u);
      if (u.startsWith("stock:")) {
        const sh = this.shelf.get(u);
        bottles.push({ id: u, diam: m.diam, h: m.h, at: sh ? { tier: sh.tier, x: sh.x } : { x: occ.x, z: occ.z }, inUse: use?.reason ?? null, locked: use?.locked });
      } else {
        worktop.push({ id: u, x: occ.x, z: occ.z, fp: occ.box ?? occ.r, h: m.h, inUse: use?.reason ?? null, locked: use?.locked });
      }
    }
    const input: TidyInput = { ws: def, layout: lay, worktop, bottles, fixed: this.handKitFootprints(def), includeInUse };
    this.lastTidyInput = input;
    const plan = planTidy(input);
    const inUse = plan.inUse.map((x) => ({ ...x, name: name(x.id), locked: !!this.usage(x.id)?.locked }));
    // Pre-flight: every worktop move must also pass the Stage 4A placement check (all objects in
    // this plan set aside, as they are all being placed). If one fails, nothing moves.
    const scope = mine;
    for (const mv of plan.moves) {
      if ("tier" in mv.to) continue;
      const fp = mv.id.startsWith("stock:") ? this.measure(mv.id).diam / 2 : this.unitFootprint(mv.id);
      const why = this.benches.check(def.id, mv.to, fp, scope);
      if (why) return report({ inUse, message: `Tidy stopped before moving anything: the ${name(mv.id).toLowerCase()} would not fit its storage place (${why.message.toLowerCase()})` });
    }
    // Carry it out
    for (const mv of plan.moves) {
      if ("tier" in mv.to) {
        this.releaseStockPlace(mv.id);
        this.putOnShelf(mv.id, def.id, mv.to.tier, mv.to.x, true);
        continue;
      }
      const objs = this.unitObjs(mv.id);
      const before = objs.map((o) => o.position.clone());
      if (mv.id.startsWith("stock:")) {
        this.releaseStockPlace(mv.id);
        const id = mv.id.slice(6);
        const p = this.rootOf(mv.to, 0, def.id);
        this.homes.set(id, p.clone());
        this.benches.assign(mv.id, def.id, mv.to, this.measure(mv.id).diam / 2);
        objs[0].position.copy(p);
      } else this.moveUnitTo(mv.id, def.id, mv.to, false);
      if (mv.id === "beaker") continue; // the beaker glides to its new place by itself
      objs.forEach((o, i) => {
        const to = o.position.clone();
        o.position.copy(before[i]);
        this.tween(o, to);
      });
    }
    this.syncUnits();
    const left = plan.stay.filter((s) => s.reason !== "Already in its place").map((s) => ({ ...s, name: name(s.id) }));
    const n = plan.moves.length;
    const msg =
      (n ? `${def.name} tidied: ${n} item${n === 1 ? "" : "s"} put in ${n === 1 ? "its" : "their"} storage place${n === 1 ? "" : "s"}.` : `${def.name} is already tidy.`) +
      (inUse.length ? ` ${inUse.length} in use left as ${inUse.length === 1 ? "it is" : "they are"}.` : "") +
      (left.length ? ` ${left.length} had no free storage place and stayed where ${left.length === 1 ? "it is" : "they are"}.` : "");
    return report({ ok: true, moved: n, left, inUse, message: msg });
  }

  private tween(obj: THREE.Object3D, to: THREE.Vector3) {
    this.tidyTweens = this.tidyTweens.filter((t) => t.obj !== obj);
    this.tidyTweens.push({ obj, from: obj.position.clone(), to: to.clone(), t: 0 });
  }

  private stepTidyTweens(dt: number) {
    if (!this.tidyTweens.length) return;
    for (const tw of this.tidyTweens) {
      tw.t = Math.min(1, tw.t + dt / 0.45);
      const e = tw.t * tw.t * (3 - 2 * tw.t);
      tw.obj.position.lerpVectors(tw.from, tw.to, e);
      tw.obj.position.y += Math.sin(Math.PI * e) * 0.25; // a small lift, as a hand would
    }
    this.tidyTweens = this.tidyTweens.filter((t) => t.t < 1);
  }

  /** Recompute how much room the active bench has (after something was placed or moved). */
  private emitCapacity() {
    this.capacityDirty = false;
    const def = this.benches.activeDef;
    const lay = storageLayout(def);
    if (!lay) return this.onCapacity(def, null);
    const top = this.benches.arrangement(def.id).filter((o) => o.level !== "shelf").map((o) => ({ x: o.x, z: o.z, fp: (o.box ?? o.r) as Footprint }));
    this.onCapacity(def, capacity(def, lay, this.shelfPlacesOn(def.id), top, this.handKitFootprints(def)));
  }

  /** The current capacity of the active bench (for checks and the HUD). */
  capacityNow(): Capacity | null {
    const def = this.benches.activeDef;
    const lay = storageLayout(def);
    if (!lay) return null;
    const top = this.benches.arrangement(def.id).filter((o) => o.level !== "shelf").map((o) => ({ x: o.x, z: o.z, fp: (o.box ?? o.r) as Footprint }));
    return capacity(def, lay, this.shelfPlacesOn(def.id), top, this.handKitFootprints(def));
  }

  /**
   * The hand-kit caddy (learner-owned): a low polymer rim round the tool tile and splint pot, and a
   * stand for the measuring cylinders. It goes with the kit; at the wall bench the original layout
   * is kept, so it is hidden there.
   */
  private layOutCaddy(ws: WorkstationDef) {
    if (!this.caddy) {
      const pp = new THREE.MeshStandardMaterial({ color: "#e9edf0", roughness: 0.45 });
      const teal = new THREE.MeshStandardMaterial({ color: "#2a9d8f", roughness: 0.5 });
      const rim = new THREE.Group();
      const W = 1.62;
      const D = 0.74;
      const H = 0.07;
      const t = 0.035;
      for (const [w, d, x, z, m] of [
        [W, t, 0, -D / 2, pp],
        [W, t, 0, D / 2, teal],
        [t, D, -W / 2, 0, pp],
        [t, D, W / 2, 0, pp],
      ] as const) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), m);
        b.position.set(x, H / 2, z);
        rim.add(b);
      }
      rim.userData.handKit = "caddy";
      const stand = new THREE.Mesh(new THREE.BoxGeometry(1, 0.025, 1), pp);
      stand.userData.handKit = "cylinder-stand";
      this.root.add(rim, stand);
      this.caddy = { rim, stand };
    }
    const island = ws.kind === "island";
    const { rim, stand } = this.caddy;
    rim.visible = island;
    rim.position.copy(this.tilePos).add(this.handOff(0.12, 0, 0.0)).setY(0);
    rim.rotation.y = this.handYaw;
    // The cylinder stand sits under whichever cylinders the learner has.
    const cyl = ["cyl10", "cyl25", "cyl50", "cyl100"].map((id) => this.toolRest.get(id)).filter((g): g is THREE.Group => !!g && g.visible);
    stand.visible = island && cyl.length > 0;
    if (stand.visible) {
      const pts = ["cyl10", "cyl25", "cyl50", "cyl100"].map((id) => ws.layout.toolRest[id]).filter(Boolean);
      const xs = pts.map((p) => p.x);
      const zs = pts.map((p) => p.z);
      const c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
      stand.position.copy(this.rootOf(c, 0.0125, ws.id));
      stand.scale.set(Math.max(...xs) - Math.min(...xs) + 0.5, 1, Math.max(...zs) - Math.min(...zs) + 0.5);
      stand.rotation.y = this.handYaw;
    }
  }

  /* ---------- Stage 4A: workstations, equipment ownership and carrying ---------- */

  /** Equipment that belongs to the bench it is set out on (shared resources and the hand kit do not). */
  private static readonly KIT_UNITS = ["beaker", "rig", "hotplate", "burner", "bath", "rack"] as const;

  private initWorkstations() {
    this.root.add(this.sinkAnchor);
    // The active bench: a thin teal line along the front edge of its worktop.
    const mark = new THREE.Mesh(new THREE.BoxGeometry(1, 0.012, 0.006), new THREE.MeshBasicMaterial({ color: "#2a9d8f", toneMapped: false }));
    mark.name = "active-workstation";
    this.scene.add(mark);
    this.activeMark = mark;
    // Where a carried piece of equipment would be set down.
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 40), new THREE.MeshBasicMaterial({ color: "#2a9d8f", transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.renderOrder = 3;
    ring.visible = false;
    this.root.add(ring);
    this.dropRing = ring;
    this.beaker.userData.unit = "beaker";
    this.rig.group.userData.unit = "rig";
    this.hotplate.userData.unit = "hotplate";
    this.burner.userData.unit = "burner";
    this.tripod.userData.unit = "burner";
    this.bath.userData.unit = "bath";
    this.rack.group.userData.unit = "rack";
    // The learner always has the tool tile, spatula, forceps, marker and splints; pipettes and
    // cylinders join the kit when collected.
    for (const id of ["tool-tile", "spatula", "forceps", "marker", "splints"]) this.benches.setKitItem(id, true);
    for (const o of [this.toolTile, this.toolTag, this.tools.spatula, this.tools.forceps, this.marker, this.splintPot]) if (o) o.userData.handKit = true;
    // Shared resources on the wall bench: the bench-shelf reagents and the chemical-waste container.
    const shelf = [...this.bottles.entries()].filter(([id]) => !this.stockIds.has(id)).map(([, g]) => g.position);
    const mid = shelf.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, shelf.length));
    this.benches.addFixture("shelf-reagents", { x: mid.x, z: mid.z }, 0);
    this.benches.addFixture("waste", { x: WASTE_POS.x, z: WASTE_POS.z }, 0.35);
    this.benches.onActiveChange((ws, why) => this.workstationChanged(ws, why));
    this.workstationChanged(this.benches.activeDef, "start");
  }

  private workstationChanged(ws: WorkstationDef, why: ActiveReason) {
    this.sinkAnchor.position.copy(this.rootOf(ws.layout.sink, 0.05, ws.id));
    const c = this.benches.toRoot(ws.id, { x: 0, z: ws.front });
    const out = rotate({ x: 0, z: 0.004 }, ws.yaw);
    this.activeMark.position.set(BENCH_ORIGIN.x + c.x * S + out.x, BENCH_TOP - 0.016, BENCH_ORIGIN.z + c.z * S + out.z);
    this.activeMark.scale.x = ws.size.w;
    this.activeMark.rotation.y = ws.yaw;
    this.layOutHandKit();
    if (this.mode === "bench") this.applyOrbitLimits();
    this.capacityDirty = true;
    this.onWorkstation(ws, why);
  }

  /** The bench view orbits around the front of the active bench, whichever way it faces. */
  private applyOrbitLimits() {
    const yaw = this.benches.activeDef.yaw;
    this.controls.minAzimuthAngle = yaw - 1;
    this.controls.maxAzimuthAngle = yaw + 1;
  }

  /** An offset from the tool tile, turned with the bench. */
  private handOff(x: number, y: number, z: number): THREE.Vector3 {
    const r = rotate({ x, z }, this.handYaw);
    return new THREE.Vector3(r.x, y, r.z);
  }

  private toolRestPos(id: string): THREE.Vector3 {
    const ws = this.benches.get(this.benches.kitLaidOutAt);
    const p = ws.layout.toolRest[id];
    if (p) return this.rootOf(p, TOOL_REST[id]?.pos[1] ?? 0, ws.id);
    const rest = TOOL_REST[id];
    return new THREE.Vector3(...(rest?.pos ?? [0, 0, 0]));
  }

  /**
   * The learner's hand kit (the tool tile with the spatula, forceps and marker, the splint pot,
   * pipettes and measuring cylinders) is carried by the learner, not owned by a bench: it is laid
   * out at whichever bench they are working at. It waits while a tool is in use.
   */
  private layOutHandKit() {
    if (!this.toolTile || this.anim || this.toolLoaded || this.markerDrag || this.splintDrag || this.bottleDrag || this.vesselDrag) {
      this.handKitPending = true;
      return;
    }
    this.handKitPending = false;
    // The kit is the learner's: the same tools, laid out where the learner works now.
    const ws = this.benches.get(this.benches.kitLaidOutAt);
    this.handYaw = facingYaw(ws);
    this.tilePos = this.rootOf(ws.layout.spots.toolTile, 0, ws.id);
    this.toolTile.position.copy(this.tilePos).setY(0.0125);
    this.toolTile.rotation.y = ws.yaw;
    this.toolTag.position.copy(this.tilePos).add(this.handOff(0, 0.027, 0.2));
    this.toolTag.rotation.set(-Math.PI / 2, 0, ws.yaw);
    this.splintPot.position.copy(this.tilePos).add(this.handOff(0.38, 0.025, -0.05));
    this.restTool("spatula");
    this.restTool("forceps");
    if (this.marker) this.marker.position.copy(this.markerRest());
    for (const [id, g] of this.toolRest) {
      g.userData.rest = this.toolRestPos(id);
      g.rotation.y = this.handYaw;
    }
    this.setHeldTool(this.heldTool);
    this.layOutCaddy(ws);
  }

  private unitIds(): string[] {
    return [...LabScene.KIT_UNITS, ...[...this.stockIds].map((id) => `stock:${id}`)];
  }

  private spotKind(u: string): SpotKind {
    return u === "rack" ? "rack" : (u as SpotKind);
  }

  private unitObjs(u: string): THREE.Object3D[] {
    if (u.startsWith("stock:")) {
      const g = this.bottles.get(u.slice(6));
      return g ? [g] : [];
    }
    switch (u) {
      case "beaker":
        return [this.beaker];
      case "rig":
        return [this.rig.group];
      case "hotplate":
        return [this.hotplate];
      case "burner":
        return [this.burner, this.tripod];
      case "bath":
        return [this.bath];
      case "rack":
        return [this.rack.group];
      default:
        return [];
    }
  }

  private unitShown(u: string): boolean {
    if (u === "rig") return this.rig.stand.visible || this.rig.flask.visible || this.rig.tile.visible;
    if (u === "burner") return this.burner.visible;
    const o = this.unitObjs(u)[0];
    return !!o && o.visible && o.position.y > -10;
  }

  /** Footprint radius (bench units) of a piece of equipment standing on a bench. */
  private unitRadius(u: string): number {
    if (u.startsWith("stock:")) return 0.2;
    switch (u) {
      case "beaker":
        return this.footprint("beaker");
      case "rig":
        return 0.6;
      case "hotplate":
        return this.footprint("hotplate");
      case "burner":
        return this.tripod.visible ? 0.5 : 0.24;
      case "bath":
        return this.footprint("bath");
      case "rack":
        return 0.55;
      default:
        return 0.25;
    }
  }

  unitName(u: string): string {
    if (u.startsWith("stock:")) return this.itemNames.get(u.slice(6)) ?? "Reagent bottle";
    return (
      { beaker: "Beaker", rig: "Titration stand", hotplate: "Hot plate", burner: "Bunsen burner and tripod", bath: "Water bath", rack: "Test-tube rack" } as Record<string, string>
    )[u] ?? u;
  }

  /** Where a piece of equipment stands (root frame): a vessel on a heater stands where the heater is. */
  private unitRest(u: string): THREE.Vector3 | null {
    if (u === "beaker") return this.placeOf.beaker === "bench" ? this.beakerHome : this.beakerTarget;
    if (u.startsWith("stock:")) return this.homes.get(u.slice(6)) ?? null;
    const o = this.unitObjs(u)[0];
    // Still settling from the hand (or sliding back): it belongs where it is going.
    if (o && this.kitReturn?.obj === o) return this.kitReturn.to;
    return o?.position ?? null;
  }

  /** Move a piece of equipment to a spot on a workstation and record it there. */
  private moveUnitTo(u: string, ws: string, at: P2, instant: boolean) {
    const p = this.rootOf(at, 0, ws);
    // Its front (label, display, the side you work at) turned towards the learner at this bench.
    // An assembled apparatus (the titration stand with its burette, clamp and flask; the rack with
    // its tubes; the burner with its tripod) turns as one.
    const yaw = facingYaw(this.benches.get(ws));
    if (u === "beaker") {
      this.beakerHome.copy(p);
      if (this.placeOf.beaker === "bench") {
        this.beakerTarget.copy(p);
        if (instant) this.beaker.position.copy(p);
      }
    } else if (u === "rig") {
      this.rig.group.position.copy(p);
      this.rig.group.rotation.y = yaw;
      if (this.hotplate.userData.placed) this.hotplate.position.set(p.x, 0, p.z);
    } else if (u === "hotplate") {
      this.hotplateHome.copy(p);
      if (!this.hotplate.userData.placed) this.hotplate.position.copy(p);
      this.hotplate.rotation.y = yaw;
    } else if (u === "burner") {
      this.burner.position.copy(p);
      this.tripod.position.copy(p);
      this.burner.rotation.y = this.tripod.rotation.y = yaw;
    } else if (u === "bath") {
      this.bath.position.copy(p);
      this.bath.rotation.y = yaw;
    } else if (u === "rack") {
      this.rack.group.position.copy(p);
      this.rack.group.rotation.y = yaw;
    } else if (u.startsWith("stock:")) {
      const id = u.slice(6);
      this.homes.set(id, p.clone());
      const g = this.bottles.get(id);
      if (g) {
        g.position.copy(p);
        this.faceBottle(g, yaw);
      }
    }
    this.benches.assign(u, ws, at, this.unitFootprint(u));
  }

  /** Equipment just collected is set out on the active workstation, on its home spot or the nearest free one. */
  private settleUnit(u: string) {
    let ws = this.benches.activeDef;
    const want = ws.layout.spots[this.spotKind(u)];
    let at: P2 | null = ws.kind === "wall" ? want : this.benches.findFreeSpot(ws.id, want, this.unitFootprint(u), [u]);
    if (!at) {
      // Not reached in normal use: main asks canSetOut() before collecting, and refuses when the
      // bench is full (the item stays in the store). Kept as a last resort, and said aloud.
      const wall = this.benches.list.find((d) => d.kind === "wall")!;
      this.onKitRefused(`No room left on ${this.benchName(ws.id)} for the ${this.unitName(u).toLowerCase()}: it has been set out on ${this.benchName(wall.id)}.`);
      ws = wall;
      at = wall.layout.spots[this.spotKind(u)];
    }
    this.moveUnitTo(u, ws.id, at, true);
  }

  /**
   * Turn a reagent bottle so its label faces the learner. Its pour tilt is about the bench's
   * z axis whatever way it faces (Euler order ZYX), so tipping it still pours into the vessel.
   */
  private faceBottle(g: THREE.Object3D, yaw: number) {
    g.rotation.order = "ZYX";
    g.rotation.y = yaw;
  }

  /** Turn of an object's parents below the bench-scene root (stands and racks turn about y only). */
  private yawOf(o: THREE.Object3D | null): number {
    let y = 0;
    for (let p = o; p && p !== this.root; p = p.parent) y += p.rotation.y;
    return y;
  }

  /**
   * Tilt a held vessel about the bench's z axis, cancelling any turn of the stand or rack it sits
   * in, so pouring tips towards the target on every bench, near or far side.
   */
  private setTilt(obj: THREE.Object3D, t: number) {
    obj.rotation.order = "YXZ";
    obj.rotation.y = -this.yawOf(obj.parent);
    obj.rotation.z = t;
  }

  /** A point given in the titration stand's own frame (metres) in the bench-scene root frame. */
  private rigToRoot(v: { x: number; z: number }): THREE.Vector3 {
    const r = rotate(v, this.rig.group.rotation.y);
    return this.rigPos.clone().setY(0).add(new THREE.Vector3(r.x / S, 0, r.z / S));
  }

  /** A root-frame point relative to the titration stand, in the stand's own frame (metres). */
  private rootToRig(p: THREE.Vector3): THREE.Vector3 {
    const r = rotate({ x: (p.x - this.rigPos.x) * S, z: (p.z - this.rigPos.z) * S }, -this.rig.group.rotation.y);
    return new THREE.Vector3(r.x, p.y, r.z);
  }

  /**
   * Where a bottle from the stockroom is set out at the active bench. At an island: the first
   * place on its half of the reagent shelf that fits the bottle's real size, else a free place on
   * the worktop reagent tray, else nowhere (null: the bench has no room). At the wall bench: its
   * six tray slots, as before.
   */
  private stockHome(id: string): { pos: THREE.Vector3; shelf?: { ws: string; tier: 0 | 1; x: number; diam: number }; wallSlot?: number } | null {
    const ws = this.benches.activeDef;
    const g = this.bottles.get(id);
    const u = `stock:${id}`;
    if (g) this.faceBottle(g, facingYaw(ws));
    const lay = storageLayout(ws);
    if (!lay) {
      const slot = this.wallTray.indexOf(null);
      if (slot < 0) return null;
      return { pos: this.rootOf(ws.layout.tray[slot], 0, ws.id), wallSlot: slot };
    }
    const m = this.measure(u);
    const mirror = Math.sign(ws.layout.sink.x) || 1;
    const sp = shelfPlaceFor(lay, this.shelfPlacesOn(ws.id), { id: u, diam: m.diam, h: m.h }, mirror);
    if (sp) {
      const t = lay.tiers[sp.tier];
      return { pos: this.rootOf({ x: sp.x, z: t.z }, t.y, ws.id), shelf: { ws: ws.id, tier: sp.tier, x: sp.x, diam: m.diam } };
    }
    const tray = lay.reagentTray.find((p) => !this.benches.check(ws.id, p, m.diam / 2, [u]));
    return tray ? { pos: this.rootOf(tray, 0, ws.id) } : null;
  }

  /**
   * Bring the ownership records up to date with the scene: newly shown equipment is set out on the
   * active bench, hidden equipment (put away) leaves its bench, and everything else is recorded on
   * the bench it stands on. Called after anything is placed, never every frame.
   */
  private syncUnits() {
    for (const u of this.unitIds()) {
      if (this.carry?.unit === u) continue;
      if (!this.unitShown(u)) {
        if (this.shownUnits.delete(u)) this.benches.release(u);
        continue;
      }
      if (!this.shownUnits.has(u)) {
        this.shownUnits.add(u);
        if (!u.startsWith("stock:")) this.settleUnit(u);
      }
      // Stage 4B: a bottle on a reagent shelf belongs to the bench whose half of the shelf it is on.
      const sh = this.shelf.get(u);
      if (sh) {
        const t = storageLayout(this.benches.get(sh.ws))?.tiers[sh.tier];
        if (t) {
          this.benches.assign(u, sh.ws, { x: sh.x, z: t.z }, sh.diam / 2, 0, "shelf");
          continue;
        }
      }
      const p = this.unitRest(u);
      if (!p) continue;
      const ws = this.benches.wsAtRoot({ x: p.x, z: p.z });
      if (ws) this.benches.assign(u, ws, this.local(p, ws), this.unitFootprint(u));
      else this.benches.release(u);
    }
    this.capacityDirty = true;
  }

  /** Where a scene object is, for the inventory: on a bench, with the learner, or shared. */
  whereIs(id: string): string | null {
    const cat = categoryOf(id);
    if (cat === "shared") return "Wall bench (shared)";
    if (cat === "learner") return this.benches.kitItems.includes(id) || !(HAND_KIT as readonly string[]).includes(id) ? "With you (hand kit)" : null;
    if (this.carry?.unit === id) return "In your hands";
    const ws = this.benches.ownerOf(id);
    return ws ? `On ${this.benchName(ws)}` : null;
  }

  /** A workstation as named in a sentence: "the wall bench", "Bench 2B". */
  benchName(id: string = this.benches.active): string {
    const d = this.benches.get(id);
    return d.kind === "wall" ? `the ${d.name.toLowerCase()}` : d.name;
  }

  /** Which workstation a walking hit is on: its own target box, or the bench top under the hit point. */
  private wsOfHit(o: THREE.Object3D, point: THREE.Vector3): string {
    if (o.userData.workstationId) {
      const hit = this.benches.get(o.userData.workstationId as string);
      if (hit.kind !== "island") return hit.id;
      // An island is worked from the side you stand on, even when the reticle is past the spine.
      const me = { x: this.walker.x, z: this.walker.z };
      const side = this.benches.list.find((d) => d.island === hit.island && worldToLocalP(d, me).z > 0);
      return side?.id ?? hit.id;
    }
    const r = { x: (point.x - BENCH_ORIGIN.x) / S, z: (point.z - BENCH_ORIGIN.z) / S };
    return this.benches.wsNearRoot(r, 1.2) ?? this.benches.list[0].id;
  }

  /** Walk up to a workstation, make it the active one and work at it. */
  goToWorkstation(id: string) {
    if (!this.benches.has(id)) return;
    const d = this.benches.get(id);
    if (this.carry) {
      this.onKitRefused(`Set down the ${this.carry.name.toLowerCase()} first.`);
      return;
    }
    if (this.mode === "bench") {
      if (id === this.benches.active) return;
      this.setMode("walk");
    }
    const arrive = () => {
      this.benches.setActive(id, "explicit");
      this.setMode("bench");
    };
    if (Math.hypot(this.walker.x - d.stand.x, this.walker.z - d.stand.z) < 0.25) return arrive();
    if (!this.walker.glideTo(d.stand.x, d.stand.z, d.stand.yaw, arrive)) arrive();
  }

  /** Is a vessel standing on a heater on another bench? Returns why it cannot be put there, or null. */
  placeConflict(id: "beaker" | "flask", place: Place): string | null {
    if (place === "bench") return null;
    const vessel = id === "beaker" ? "beaker" : "rig";
    const kit = place === "tripod" ? "burner" : place;
    const a = this.benches.ownerOf(vessel);
    const b = this.benches.ownerOf(kit);
    if (!a || !b || a === b) return null;
    return `The ${this.unitName(kit).toLowerCase()} is on ${this.benchName(b)} and the ${id === "beaker" ? "beaker" : "conical flask"} is on ${this.benchName(a)}. Carry one of them to the other bench first.`;
  }

  /** Why a piece of equipment cannot be picked up now, or null. */
  private carryRefusal(u: string): string | null {
    if (this.anim || this.vesselDrag || this.kitDrag || this.bottleDrag) return "Finish what you are doing first.";
    if (u === "beaker") return this.canLiftVessel("beaker");
    if (u === "rig" && this.placeOf.flask !== "bench") return `Take the conical flask off the ${this.placeOf.flask === "hotplate" ? "hot plate" : "water bath"} first.`;
    if (u === "hotplate" || u === "burner" || u === "bath") return this.canMoveKit(u);
    return null;
  }

  /** Pick a piece of equipment up to carry it (while walking). Its contents and state are untouched. */
  private startCarry(u: string) {
    if (this.carry) return;
    const why = this.carryRefusal(u);
    if (why) {
      this.onKitRefused(why);
      return;
    }
    const objs = this.unitObjs(u);
    if (!objs.length) return;
    // Lifting the beaker off a heater takes it off the heat.
    if (u === "beaker" && this.placeOf.beaker !== "bench") this.onVesselSetDown("beaker", "bench");
    const occ = this.benches.occupant(u);
    if (u.startsWith("stock:")) this.releaseStockPlace(u);
    this.benches.hold(u);
    this.benches.lock(`carry:${u}`);
    this.carry = { unit: u, name: this.unitName(u), objs, from: { ws: occ?.ws ?? null, local: occ ? { x: occ.x, z: occ.z } : null }, obstacles: this.benchObstacles(objs), aim: null };
  }

  /** Carried equipment rides in front of the learner, a little below eye level. */
  private stepCarry(dt: number) {
    const c = this.carry;
    if (!c) {
      this.dropRing.visible = false;
      return;
    }
    const fwd = new THREE.Vector3();
    this.camera.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    const hand = this.camera.position.clone().addScaledVector(fwd, c.unit === "rig" ? 0.75 : 0.55);
    hand.y = Math.max(0.3, this.camera.position.y - (c.unit === "rig" ? 1.05 : 0.55));
    const p = new THREE.Vector3((hand.x - BENCH_ORIGIN.x) / S, (hand.y - BENCH_ORIGIN.y) / S, (hand.z - BENCH_ORIGIN.z) / S);
    if (c.unit === "beaker") this.beakerTarget.copy(p);
    else for (const o of c.objs) o.position.lerp(p, Math.min(1, dt * 12));
    // Show where it would go
    const aim = c.aim;
    if (aim && "ws" in aim) {
      const at = this.rootOf(aim.local, 0.01, aim.ws);
      const r = this.unitRadius(c.unit);
      this.dropRing.position.copy(at);
      this.dropRing.scale.setScalar(r);
      this.dropRing.visible = true;
    } else this.dropRing.visible = false;
  }

  /** Where the carried equipment would be set down: the bench top under the reticle, nearest free spot. */
  private carryAim(): { ws: string; local: P2 } | { why: string } | null {
    const c = this.carry!;
    this.centreRay();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BENCH_TOP);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(plane, hit)) return null;
    if (hit.distanceTo(this.camera.position) > BENCH_REACH) return null;
    const rp = { x: (hit.x - BENCH_ORIGIN.x) / S, z: (hit.z - BENCH_ORIGIN.z) / S };
    const ws = this.benches.wsNearRoot(rp, 0.4);
    if (!ws) return null;
    const r = this.unitRadius(c.unit);
    const want = this.benches.clampToSurface(ws, this.benches.toLocal(ws, rp), r + 0.01);
    // Nearest spot that is free of other equipment, the sink, and fixed things on the wall bench
    const fp = this.unitFootprint(c.unit);
    const free = (p: P2) => !this.benches.check(ws, p, fp, [c.unit]) && !this.obstacleAt(this.rootOf(p, 0, ws), r, c.obstacles);
    let spot: P2 | null = free(want) ? want : null;
    for (let ring = 1; !spot && ring <= 6; ring++) {
      const rad = ring * 0.15;
      for (let k = 0; k < 12 && !spot; k++) {
        const a = (k / 12) * Math.PI * 2;
        const p = this.benches.clampToSurface(ws, { x: want.x + Math.cos(a) * rad, z: want.z + Math.sin(a) * rad }, r + 0.01);
        if (free(p)) spot = p;
      }
    }
    return spot ? { ws, local: spot } : { why: `No room on ${this.benchName(ws)} here: something is in the way.` };
  }

  private obstacleAt(p: THREE.Vector3, r: number, obstacles: THREE.Box3[]): boolean {
    for (const b of obstacles) {
      const cx = Math.max(b.min.x, Math.min(p.x, b.max.x));
      const cz = Math.max(b.min.z, Math.min(p.z, b.max.z));
      if (Math.hypot(p.x - cx, p.z - cz) < r) return true;
    }
    return false;
  }

  private carryFocus(): Focus {
    const c = this.carry!;
    const aim = this.carryAim();
    c.aim = aim;
    if (aim && "ws" in aim) {
      return {
        id: `carry-set-${c.unit}-${aim.ws}`,
        obj: this.dropRing,
        key: "Set down",
        name: c.name,
        verb: `Set it down on ${this.benchName(aim.ws)}`,
        alt: "Put back",
        run: () => this.setDownCarry(),
        inspect: () => this.putBackCarry(),
      };
    }
    if (aim && "why" in aim) {
      return { id: `carry-noroom-${c.unit}`, obj: c.objs[0], key: "No room", name: c.name, verb: aim.why, alt: "Put back", run: () => this.onKitRefused(aim.why), inspect: () => this.putBackCarry() };
    }
    return { id: `carry-${c.unit}`, obj: c.objs[0], key: "Carrying", name: c.name, verb: "Aim at a bench top to set it down", alt: "Put back", run: () => {}, inspect: () => this.putBackCarry() };
  }

  /** Set the carried equipment down where the learner is aiming. False (and still carried) if there is no room. */
  private setDownCarry(): boolean {
    const c = this.carry;
    if (!c) return false;
    const aim = c.aim ?? this.carryAim();
    if (!aim || !("ws" in aim)) {
      this.onKitRefused(aim && "why" in aim ? aim.why : "Aim at a bench top to set it down.");
      return false;
    }
    return this.finishCarry(aim.ws, aim.local);
  }

  /** Put the carried equipment back where it came from (or the nearest free spot on that bench). */
  putBackCarry(): boolean {
    const c = this.carry;
    if (!c) return true;
    const r = this.unitRadius(c.unit);
    const tries: { ws: string; want: P2 }[] = [];
    if (c.from.ws && c.from.local) tries.push({ ws: c.from.ws, want: c.from.local });
    const active = this.benches.activeDef;
    tries.push({ ws: active.id, want: active.layout.spots[this.spotKind(c.unit)] ?? { x: 0, z: 0 } });
    for (const t of tries) {
      const spot = this.benches.findFreeSpot(t.ws, t.want, this.unitFootprint(c.unit), [c.unit]);
      if (spot) return this.finishCarry(t.ws, spot);
    }
    this.onKitRefused(`There is no room to put the ${c.name.toLowerCase()} down: set it down on another bench.`);
    return false;
  }

  private finishCarry(ws: string, at: P2): boolean {
    const c = this.carry!;
    const res = this.benches.place(c.unit, ws, at, this.unitFootprint(c.unit));
    if (!res.ok) {
      this.onKitRefused(res.message);
      return false;
    }
    const from = c.objs.map((o) => o.position.clone());
    this.carry = null;
    this.dropRing.visible = false;
    this.benches.unlock(`carry:${c.unit}`);
    this.moveUnitTo(c.unit, ws, at, false);
    // It settles from the hand onto the bench (the beaker settles by itself).
    if (c.unit !== "beaker") this.kitReturn = { obj: c.objs[0], from: from[0], to: c.objs[0].position.clone(), t: 0 };
    if (c.unit !== "beaker") c.objs[0].position.copy(from[0]);
    if (c.unit === "burner") this.tripod.position.copy(this.burner.position);
    this.benches.setActive(ws, "placement");
    this.syncUnits();
    this.onUnitMoved(c.unit, c.name, c.from.ws, ws);
    return true;
  }

  /** A tap on a bench object: main's hands-on logic first, then the default action. */
  private tapTarget(hit: THREE.Object3D) {
    const t = this.targetOf(hit);
    if (t && this.benchTap(t)) return;
    if (hit.userData.itemId) this.onPick(hit.userData.itemId);
    else if (hit.userData.buretteTap) this.onBuretteTap();
    else if (hit.userData.buretteTube) this.onBuretteTube();
    else if (hit.userData.isFlask) this.onFlask();
    else if (hit.userData.tube !== undefined) this.onTube(hit.userData.tube);
    else if (hit.userData.isBeaker) this.onBeaker();
    else if (hit.userData.info) this.onInfo(hit.userData.info);
    else if (hit.userData.isBurner) this.onBurner();
    else if (hit.userData.tool) this.onTool(hit.userData.tool);
  }

  /** What a picked bench object is, for main's hands-on logic. */
  targetOf(o: THREE.Object3D): BenchTarget | null {
    const u = o.userData;
    if (u.itemId) return { kind: "item", id: u.itemId };
    if (u.handTool) return { kind: "handTool", id: u.handTool };
    if (u.station) return { kind: "station", id: u.station };
    if (u.buretteTap) return { kind: "buretteTap" };
    if (u.buretteTube) return { kind: "buretteTube" };
    if (u.isFlask) return { kind: "vessel", id: "flask" };
    if (u.tube !== undefined) return { kind: "vessel", id: TUBE_IDS[u.tube as number] };
    if (u.isBeaker) return { kind: "vessel", id: "beaker" };
    if (u.info) return { kind: "info", id: u.info };
    if (u.isBurner) return { kind: "burner" };
    if (u.tool) {
      const name =
        o === this.hotplate ? "Hot plate" : o === this.tripod ? "Tripod and gauze" : o === this.bath ? "Water bath"
        : o === this.probes.ph ? "pH probe" : o === this.probes.cond ? "Conductivity cell" : u.tool === "separation" ? "Test-tube rack" : "Equipment";
      return { kind: "kit", tool: u.tool, name };
    }
    return null;
  }

  /** Show the pipettes and cylinders you have collected, resting on your bench. */
  setHandTools(ids: string[]) {
    for (const [id, rest] of Object.entries(TOOL_REST)) {
      let g = this.toolRest.get(id);
      const want = ids.includes(id);
      if (!g && !want) continue;
      if (!g) {
        const model = id.startsWith("pipette") ? makeApparatus("pipette") : makeApparatus("cylinder", Number(id.slice(3)));
        g = new THREE.Group();
        g.add(model);
        model.scale.setScalar(1 / S);
        if (rest.lying) {
          model.rotation.z = -Math.PI / 2;
          model.position.y = 0.05;
        }
        g.userData.rest = this.toolRestPos(id);
        g.position.copy(g.userData.rest);
        g.rotation.y = this.handYaw;
        g.userData.handTool = id;
        g.userData.handKit = id;
        // Generous invisible hit box: thin glassware is hard to tap on a phone.
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3()).max(new THREE.Vector3(0.35, 0.35, 0.35));
        const hit = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), new THREE.MeshBasicMaterial({ visible: false }));
        box.getCenter(hit.position);
        g.add(hit);
        this.root.add(g);
        this.toolRest.set(id, g);
      }
      g.visible = want;
      this.benches.setKitItem(id, want);
    }
    this.setHeldTool(this.heldTool);
    this.layOutCaddy(this.benches.get(this.benches.kitLaidOutAt));
  }

  /** Show the balance and volumetric flask when collected. */
  setStations(ids: ("balance" | "volflask")[]) {
    for (const id of ["balance", "volflask"] as const) {
      let g = this.stations.get(id);
      const want = ids.includes(id);
      if (!g && !want) continue;
      if (!g) {
        g = new THREE.Group();
        const model = makeApparatus(id);
        model.scale.setScalar(1 / S);
        g.add(model);
        if (id === "balance") {
          // Weighing boat on the pan, and the solid in it
          const boat = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.012, 20, 1, true), new THREE.MeshStandardMaterial({ color: "#f4f4f4", side: THREE.DoubleSide, roughness: 0.6 }));
          boat.position.set(0, 0.079, -0.03);
          const solid = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.9 }));
          solid.position.set(0, 0.074, -0.03);
          solid.visible = false;
          model.add(boat, solid);
          this.boatSolid = solid;
        } else {
          const mat = new THREE.MeshStandardMaterial({ color: "#dff1ff", transparent: true, opacity: 0.55, roughness: 0.2 });
          const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 1, 24), mat);
          const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.0072, 0.0072, 1, 12), mat);
          bulb.visible = neck.visible = false;
          model.add(bulb, neck);
          this.volLiquid = { bulb, neck };
        }
        // A shared resource: it stays on the wall bench (it is never set out on an island).
        g.position.set(...STATION_POS[id]);
        g.userData.station = id;
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3()).max(new THREE.Vector3(0.45, 0.45, 0.45));
        const hit = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), new THREE.MeshBasicMaterial({ visible: false }));
        box.getCenter(hit.position);
        g.add(hit);
        this.root.add(g);
        this.stations.set(id, g);
      }
      g.visible = want;
      if (want) this.benches.addFixture(id, { x: STATION_POS[id][0], z: STATION_POS[id][2] }, id === "balance" ? 0.45 : 0.25);
      else this.benches.removeFixture(id);
    }
  }

  /** Balance display text, and the solid shown in the weighing boat. */
  setBalance(text: string, solid: { color: string; massG: number } | null) {
    const g = this.stations.get("balance");
    if (!g) return;
    setScreenText(g, text);
    if (this.boatSolid) {
      this.boatSolid.visible = !!solid && solid.massG > 0;
      if (solid) {
        (this.boatSolid.material as THREE.MeshStandardMaterial).color.set(solid.color);
        this.boatSolid.scale.setScalar(Math.min(1.3, 0.35 + Math.cbrt(solid.massG) * 0.4));
      }
    }
  }

  /** Liquid in the volumetric flask: volume (cm³), where the mark is (cm³), colour. */
  setVolFlask(volumeMl: number, markMl: number, color: string, alpha: number) {
    const l = this.volLiquid;
    if (!l) return;
    const bulbFull = markMl - 10; // the last 10 cm³ fills the neck up to the mark
    const bh = 0.095 * Math.min(1, volumeMl / bulbFull);
    l.bulb.visible = volumeMl > 0.5;
    l.bulb.scale.y = Math.max(0.001, bh);
    l.bulb.position.y = 0.002 + bh / 2;
    const neckMl = volumeMl - bulbFull;
    l.neck.visible = neckMl > 0;
    const nh = Math.max(0.001, (neckMl / 10) * 0.08); // mark is 0.08 m above the bulb top
    l.neck.scale.y = nh;
    l.neck.position.y = 0.1 + nh / 2;
    for (const m of [l.bulb, l.neck]) {
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.color.set(color);
      mat.opacity = Math.max(0.35, Math.min(0.85, alpha + 0.3));
    }
  }

  /** Lift the tool you are holding off the bench (null = put it back). */
  setHeldTool(id: string | null) {
    this.heldTool = id;
    for (const [tid, g] of this.toolRest) {
      const rest = TOOL_REST[tid];
      const at = (g.userData.rest as THREE.Vector3 | undefined) ?? new THREE.Vector3(...rest.pos);
      g.position.set(at.x, tid === id ? 0.55 : at.y, at.z);
      g.rotation.z = tid === id && rest.lying ? 0.25 : 0;
    }
  }

  /** True while the view is at eye level with the burette meniscus. */
  get atEyeLevel(): boolean {
    return this.meniscusFocus && this.benchView !== null;
  }

  /** Prompt for something the mouse is over at the bench. */
  private benchFocus(o: THREE.Object3D): Focus | null {
    const u = o.userData;
    const t = this.targetOf(o);
    const d = t && this.describeBench(t);
    if (t && d) return { id: `${JSON.stringify(t)}|${d.verb}`, obj: o, key: "Click", name: d.name, verb: d.verb, run: () => this.tapTarget(o) };
    const key = "Click";
    const vesselVerb = (id: VesselId, what: string) => (this.activeVessel === id ? "Add the selected reagent" : `Work in the ${what}`);
    if (u.itemId) return { id: `item-${u.itemId}`, obj: o, key, name: this.itemNames.get(u.itemId) ?? u.itemId, verb: "Pick up to use", run: () => this.onPick(u.itemId) };
    if (u.buretteTap) return { id: "bur-tap", obj: o, key, name: "Burette tap", verb: "Let one drop through", run: () => this.onBuretteTap() };
    if (u.buretteTube) return { id: "bur-tube", obj: o, key, name: "Burette", verb: "Read at eye level", run: () => this.onBuretteTube() };
    if (u.isFlask) return { id: "flask", obj: o, key, name: "Conical flask", verb: vesselVerb("flask", "flask"), run: () => this.onFlask() };
    if (u.tube !== undefined) {
      const k = u.tube as number;
      return { id: `tube${k}`, obj: o, key, name: `Test tube ${k + 1}`, verb: vesselVerb(TUBE_IDS[k], "test tube"), run: () => this.onTube(k) };
    }
    if (u.isBeaker) return { id: "beaker", obj: o, key, name: "Beaker", verb: vesselVerb("beaker", "beaker"), run: () => this.onBeaker() };
    if (u.info) return { id: `info-${u.info}`, obj: o, key, name: INFO_NAMES[u.info as InfoKey] ?? u.info, verb: "Inspect", run: () => this.onInfo(u.info) };
    if (u.isBurner) return { id: "burner", obj: o, key, name: "Bunsen burner", verb: "Light or turn off", run: () => this.onBurner() };
    if (u.tool) {
      const name =
        o === this.hotplate ? "Hot plate" : o === this.tripod ? "Tripod and gauze" : o === this.bath ? "Water bath"
        : o === this.probes.ph ? "pH probe" : o === this.probes.cond ? "Conductivity cell" : u.tool === "separation" ? "Test-tube rack" : "Equipment";
      return { id: `tool-${name}`, obj: o, key, name, verb: "Use", run: () => this.onTool(u.tool) };
    }
    return null;
  }

  /** Every few frames: update the focus, glints and prompt position. */
  private updateInteract() {
    const el = this.renderer.domElement;
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (this.mode === "walk") {
      if (++this.ixTick % 3 === 0) {
        const f = this.walkFocus();
        this.ix.setFocus(f);
        this.updateGlints(f, w, h);
      }
    } else {
      this.ix.setFocus(this.finePointer ? this.hoverFocus : null);
    }
    this.ix.place(this.camera, w, h);
  }

  private glintPts: THREE.Vector3[] = [];
  private updateGlints(f: Focus | null, w: number, h: number) {
    const eye = this.camera.position;
    const cands: { p: THREE.Vector3; d: number }[] = [];
    for (const t of this.world.targets) {
      const u = t.userData;
      if (!(u.stockId || u.apparatusId || u.info || u.analyser) || u.onBench || t === f?.obj || !shown(t)) continue;
      const p = t.getWorldPosition(new THREE.Vector3());
      const d = p.distanceTo(eye);
      if (d < GLINT_RANGE && d > 0.4) cands.push({ p: p.setY(p.y + 0.05), d });
    }
    cands.sort((a, b) => a.d - b.d);
    this.glintPts = cands.map((c) => c.p);
    this.ix.placeGlints(this.glintPts, this.camera, w, h);
  }

  private ray(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  private pick(e: PointerEvent): THREE.Object3D | null {
    this.ray(e);
    // Raycasting does not skip hidden objects, so leave out stockroom bottles that are not on the bench.
    const kit = [this.hotplate, this.tripod, this.bath, this.probes.ph, this.probes.cond].filter((g) => g.visible);
    const tools = [...this.toolRest.values(), ...this.stations.values()].filter((g) => g.visible);
    const targets = [this.beaker, this.burner, this.rig.group, this.rack.group, ...kit, ...tools, ...[...this.bottles.values()].filter((g) => g.visible), ...this.infoObjs, this.tools.spatula, this.tools.forceps, this.splintPot, this.marker, this.wasteCan, this.aircon, this.weather];
    const hits = this.raycaster.intersectObjects(targets, true);
    // A meter probe stands inside the glass: let a tap on it win over the vessel wall in front.
    for (const h of hits) {
      if (!shown(h.object)) continue;
      for (let o: THREE.Object3D | null = h.object; o; o = o.parent) if (o === this.probes.ph || o === this.probes.cond) return o;
    }
    for (const h of hits) {
      if (!shown(h.object)) continue;
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.itemId && !o.userData.isBeaker && !o.userData.info && !o.userData.isBurner && !o.userData.isFlask && !o.userData.buretteTap && !o.userData.buretteTube && o.userData.tube === undefined && !o.userData.tool && !o.userData.handTool && !o.userData.station) o = o.parent;
      if (o) return o;
    }
    return null;
  }

  resize() {
    const w = this.host.clientWidth || 640;
    const h = this.host.clientHeight || 420;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // Pull back on narrow (portrait) screens so the whole shelf fits; wider view when walking.
    this.camera.fov = this.mode === "walk" ? (w / h < 0.9 ? 70 : 62) : w / h < 0.9 ? 54 : 46;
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
  pour(item: Item, onPour: () => void, into: VesselId = "beaker"): Promise<void> {
    const group = this.bottles.get(item.id)!;
    this.pourInto = into;
    if (item.kind === "solid") {
      const tool = toolFor(item);
      const g = this.tools[tool];
      const jarTop = group.position.clone().add(new THREE.Vector3(0, (group.userData.height ?? 0.4) + 0.05, 0));
      // Dragged here already loaded: start at the drop. Otherwise fetch a portion from the jar first.
      const held = this.toolLoaded === tool && g.position.distanceTo(this.restOf(tool)) > 0.05;
      return new Promise((resolve) => {
        this.anim = { group: g, home: this.restOf(tool), start: g.position.clone(), t: held ? 1.4 : 0, poured: false, onPour, resolve, color: item.color, liquid: false, tool, jar: jarTop, form: item.form };
        if (!held) this.loadTool(tool, null);
      });
    }
    return new Promise((resolve) => {
      this.anim = {
        group,
        home: this.homes.get(item.id)!.clone(),
        start: group.position.clone(),
        t: 0,
        poured: false,
        onPour,
        resolve,
        color: item.color,
        liquid: item.kind !== "solid",
      };
    });
  }

  private pourInto: VesselId = "beaker";

  private stepAnim(dt: number) {
    const a = this.anim;
    if (!a) return;
    a.t += dt;
    if (a.tool) return this.stepToolAnim(a, dt);
    const ease = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x));
    const tgt = this.vesselAt(this.pourInto);
    const above = new THREE.Vector3(tgt.pos.x + (this.pourInto === "flask" ? 0.45 : 0.55), tgt.top + (this.pourInto === "flask" ? 0.35 : 0.55), tgt.pos.z);
    const g = a.group;
    const h: number = g.userData.height;
    if (a.t < 0.55) {
      g.position.lerpVectors(a.start, above, ease(a.t / 0.55));
      g.rotation.z *= 0.85; // a drag-to-pour leaves the bottle already leaning; settle it

    } else if (a.t < 1.25) {
      g.position.copy(above);
      g.rotation.z = ease((a.t - 0.55) / 0.35) * 1.95;
      // stream from the mouth to the liquid surface
      const showStream = a.liquid && a.t > 0.8 && a.t < 1.2;
      this.stream.visible = showStream;
      if (showStream) {
        const mouth = new THREE.Vector3(0, h + 0.12, 0).applyEuler(g.rotation).add(g.position);
        const surface =
          this.pourInto === "beaker"
            ? this.beaker.position.y + this.liquid.position.y + this.liquid.scale.y
            : this.rig.flaskSurfaceY() / S + this.rigPos.y;
        this.stream.position.copy(mouth);
        this.stream.scale.y = Math.max(0.05, mouth.y - surface);
        this.stream.material.color.set(a.color);
      }
      if (!a.poured && a.t > 0.95) {
        a.poured = true;
        a.onPour();
        if (this.pourInto === "flask") this.rig.swirlFlask();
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
  /* ---------- keeping the frame rate up: drawing resolution follows how fast the device is ---------- */

  private readonly maxPixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  private perf = { last: 0, acc: 0, n: 0, good: 0, ratio: Math.min(window.devicePixelRatio || 1, 1.5) };

  /** The drawing resolution now, as a share of the screen's pixels (the debug panel shows it). */
  get renderScale(): number {
    return this.perf.ratio;
  }

  /**
   * About every 30 frames: if frames took longer than ~22 ms (under ~45 per second), draw at a
   * lower resolution; after a few seconds of quick frames, step back up. Drawing pixels is
   * what costs on phones and integrated graphics, so this is what keeps the lab smooth there.
   */
  private adaptQuality() {
    const p = this.perf;
    const now = performance.now();
    if (p.last) {
      const ms = now - p.last;
      if (ms < 250) {
        // (a longer gap is a switched tab or a stall, not the drawing)
        p.acc += ms;
        p.n++;
      }
    }
    p.last = now;
    if (p.n < 30) return;
    const avg = p.acc / p.n;
    p.acc = 0;
    p.n = 0;
    let r = p.ratio;
    if (avg > 22 && r > 0.6) {
      r = Math.max(0.6, r - 0.15);
      p.good = 0;
    } else if (avg < 14 && r < this.maxPixelRatio) {
      if (++p.good >= 3) {
        r = Math.min(this.maxPixelRatio, r + 0.1);
        p.good = 0;
      }
    } else p.good = 0;
    if (r !== p.ratio) {
      p.ratio = r;
      this.renderer.setPixelRatio(r);
      this.renderer.setSize(this.host.clientWidth || 640, this.host.clientHeight || 420);
    }
  }

  frame(dt: number, r: Readings, flask?: VesselLook, bur?: { filled: boolean; scale: number; color: string }, tubes?: TubeLook[]) {
    this.adaptQuality();
    if (flask && bur) this.rig.update(dt, flask, bur);
    if (tubes) this.rack.update(dt, tubes);
    if (!this.anim && this.vesselDrag?.id !== "beaker") this.beaker.position.lerp(this.beakerTarget, Math.min(1, dt * 4));
    this.stepKitReturn(dt);
    this.stepAircon(dt);
    if (this.probes.ph.visible || this.probes.cond.visible) this.placeProbes();
    if (this.activeRing.visible) {
      const at = this.vesselAt(this.activeVessel).pos;
      this.activeRing.position.set(at.x, 0.004, at.z);
    }
    if (this.camTween && this.mode === "bench") {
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
    this.stepBungs(dt);

    // Selected bottle hovers slightly
    for (const [id, g] of this.bottles) {
      if (this.anim?.group === g || (this.bottleDrag?.moved && this.bottleDrag.g === g)) continue;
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

    this.stepSodium(dt, r, top);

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
    if (this.mode === "walk") {
      this.walker.update(dt, this.camera);
      // Which bench is in use: checked a few times a second, not every frame.
      this.proxT += dt;
      if (this.proxT > 0.2) {
        this.proxT = 0;
        if (!this.carry) this.benches.updateProximity(this.walker.x, this.walker.z, this.walker.yaw, performance.now() / 1000);
      }
      this.stepCarry(dt);
      const room = this.walker.room;
      if (room !== this.lastRoom) {
        this.lastRoom = room;
        if (room === "stockroom") this.world.loadStockLabels();
        this.onPlace(room, "walk");
      }
    } else {
      this.controls.update();
    }
    this.stepVesselDrag(dt);
    this.stepSolids(dt);
    this.stepSplint(dt);
    if (this.handKitPending) this.layOutHandKit();
    this.stepTidyTweens(dt);
    if (this.capacityDirty) this.emitCapacity();
    this.updateInteract();
    this.renderer.render(this.scene, this.camera);
  }
}
