// Three.js lab bench. Draws what the engine says; holds no chemistry of its own.
// Kept light so it runs on modest phones: no shadows, no ray tracing, capped pixel ratio.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GestureController, listenForGestures, type Gesture, type Point, type PointerSample } from "../input/gestures";
import { benchOwnsKey, isTyping, keyIntent, type KeyIntent } from "../input/keys";
import { dispenseOf, Hand, hasCap, heldReason, heldTap, ScrollTilt, tapPicksUp, type Dispense, type TapOn } from "../interaction/held";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Item, Readings } from "../engine/types";
import { VesselError, VesselRegistry, type BuiltInVesselId, type TubeId, type VesselId } from "../engine/vessels";
import { recordFor } from "../data/inventory";
import { fetchModel, fetchShelf, LabelImages, modelUrl } from "./label-images";
import { decorateScene } from "./architecture";
import { TAP_ONLY, fuseStill } from "./still";
import { Shade, beech, block, brushed, joined, plyBoard, resin, sheen, tileRelief, tiles } from "./surfaces";
import { periodicTable, safetyPoster } from "./wallcharts";
import { World, type InfoKey } from "./world";
import { Walker } from "./walk";
import { Stage, shadowFlags } from "./stage";
import { FLASK_H, TitrationRig, type VesselLook, flaskR } from "./titration-rig";
import { bunsenBody, makeApparatus, setScreenText } from "./apparatus-models";
import { makeFlame, makePop } from "./flame";
import { bend, BRASS, CHROME, fuse, HOLE, live, plastic, ribbedHose, roundedBox, SATIN, softRing, STEEL, turned, wood } from "./parts";
import { InteractOverlay, type Focus } from "./interact";
import { CUP_TAP, tapSpecs, WaterTaps } from "./taps";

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
  fallen: "Glass on the floor",
  waste: "Chemical waste container",
  aircon: "Air conditioner",
  weather: "Room thermometer and barometer",
};
/** How far you can reach while walking (metres from the eye). */
const REACH = 2.4;
const BENCH_REACH = 3.2;
const GLINT_RANGE = 6.5;
import { PpeStation, STATION_AT } from "./ppe-station";
import { gearVerb, GEAR_NAME } from "./gear-motion";
import type { PPEKey } from "../features/safety";
import { INNER_R, TUBE_H, TubeRack, type TubeLook } from "./tube-rack";
import { asGlass, asLiquid, backToFront, dressBottle, groundMark, type GroundMark, glassMaterial, glassWalls, IN_LIQUID, LIQUID, liquidGeometry, liquidMaterial, pane, PRINT, printed, settle, turned as turnedGlass } from "./glass";
import { cylinder, levelFor, lipLevel, onsetTilt, volumeBelow, weirRateMlS, type Profile } from "../live/tilt";
import { BACK_WALL_FACE, BENCH_ORIGIN, BENCH_SCALE, BENCH_TOP, colliders, roomAt, SPOTS, type RoomId } from "./layout";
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
  | { kind: "waterTap"; id: string }
  | { kind: "burner" }
  | { kind: "kit"; tool: ToolKey; name: string }
  | { kind: "station"; id: "balance" | "volflask" }
  /** The sink or the waste container, while the hand holds an instrument with something in it. */
  | { kind: "drain"; to: Drain };

/** Fixed bench stations (bench units): the top-pan balance and the 250 cm³ volumetric flask. */
const STATION_POS: Record<"balance" | "volflask", [number, number, number]> = {
  balance: [3.0, 0, -1.24], // beside the shelf, behind the reagent tray
  volflask: [1.05, 0, -0.5],
};

/** Pipettes and measuring cylinders rest at the front right of your bench (bench units, x right, z towards you). */
const TOOL_REST: Record<string, { pos: [number, number, number]; lying?: boolean }> = {
  // Pipettes lie in the clear strip in front of the bottles; cylinders stand in a row at the back left, the smallest in front.
  pipette25: { pos: [-1.29, 0, -0.02] },
  pipette20: { pos: [-1.345, 0, 0.25] },
  cyl10: { pos: [-3.42, 0, -0.32] },
  cyl25: { pos: [-3.42, 0, -0.64] },
  cyl50: { pos: [-3.42, 0, -1.0] },
  cyl100: { pos: [-3.38, 0, -1.42] },
};

export type ToolKey = "heating" | "meters" | "separation" | "instruments";
export type { TubeId, VesselId };
export const TUBE_IDS: TubeId[] = ["tube0", "tube1", "tube2", "tube3", "tube4"];
/** One of the five in the rack. */
export const isTube = (id: string): id is TubeId => (TUBE_IDS as string[]).includes(id);
/** The vessels the scene builds and draws itself. */
const isBuiltIn = (id: string): id is BuiltInVesselId => id === "beaker" || id === "flask" || isTube(id);

/** What the scene needs to handle a further registered vessel (Stage B3). */
export interface VesselBody {
  /** Its glass, in metres, upright on its own y axis. Its position is where it stands, in bench units. */
  object: THREE.Object3D;
  /** The inside of the glass, in metres, in the object's own frame. */
  inside: Profile;
  /** Its liquid: a mesh at the object's origin with a material of its own. The scene shapes it to the level. */
  liquid?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
}
/** A body on the bench: `widest` is its greatest inner radius (m), `ml` what its liquid is drawn for. */
type ExtraVessel = VesselBody & { widest: number; ml: number; held: boolean };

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
/** Where a piece of equipment stands: on a worktop, or on a tier of the reagent shelf. */
export interface UnitPlace {
  id: string;
  ws: string;
  x: number;
  z: number;
  tier?: 0 | 1;
}
/** Where a held vessel can be emptied: down the sink, or into the chemical-waste container. */
export type Drain = "sink" | "waste";
/** Anything a held vessel can be poured into. */
/** The answer of `onVesselPour` when a rule stopped the pour. */
export const STOPPED = -1;
export type PourTarget = VesselId | Drain;
const isDrain = (t: PourTarget | null): t is Drain => t === "sink" || t === "waste";
/** The chemical-waste container on the wall bench (bench units). Each workstation's sink is in workstations.ts. */
const WASTE_POS = new THREE.Vector3(-2.76, 0, -1.4);
/** Forceps for pieces (ribbon, chips); a spatula for powders, granules and crystals. */
export const toolFor = (item: Pick<Item, "form">): SolidTool => (item.form === "ribbon" || item.form === "chips" ? "forceps" : "spatula");
/** The white tile at the front of the bench where the spatula and forceps rest (bench units). */
const TOOL_TILE_POS = new THREE.Vector3(0.78, 0, 1.45);

/** Pressed steel sheet, seen from both sides. */
const SHEET = SATIN.clone();
SHEET.side = THREE.DoubleSide;

const ringShapes = new Map<number, THREE.BufferGeometry>();
/** The ring round a vessel of this radius (bench units). */
function activeRingFor(r: number): THREE.BufferGeometry {
  let g = ringShapes.get(r);
  if (!g) ringShapes.set(r, (g = softRing(r + 0.07, 0.02, 0.05)));
  return g;
}

/** A strip of ribbon as it comes off the reel: a slight curl and twist along its length. */
function ribbonStrip(len: number, width: number) {
  return bend(new THREE.BoxGeometry(len, 0.007, width, 18, 1, 1), (v) => {
    const u = v.x / len;
    v.y += Math.cos(u * 9) * 0.006 + v.z * Math.sin(u * 5) * 0.12;
    v.z += Math.sin(u * 4 + 0.6) * 0.012;
  });
}

/** A broken chip of stone, r in radius: flat faces, no two alike. */
function stone(r: number) {
  return bend(new THREE.IcosahedronGeometry(r, 1), (v) => {
    const n = Math.sin(v.x * 71 + 1.3) * Math.sin(v.y * 83 + 0.4) * Math.sin(v.z * 67 + 2.1);
    v.multiplyScalar(0.98 + 0.42 * n);
    v.y *= 0.82;
    v.x *= 1.12;
  });
}

/** A low, lumpy heap lying in its own x-y plane (z up), as a loose deposit settles. */
function heap(r: number, h: number) {
  return bend(new THREE.RingGeometry(0.001, r, 22, 5), (v) => {
    const d = Math.hypot(v.x, v.y) / r;
    const a = Math.atan2(v.y, v.x);
    const k = 1 + 0.16 * Math.sin(a * 3 + 1) + 0.09 * Math.sin(a * 7);
    v.z = h * (1 - d * d) * (0.7 + 0.3 * Math.sin(v.x * 90) * Math.sin(v.y * 77 + 1));
    v.x *= k;
    v.y *= k;
  });
}

/** Less movement: the device's setting, or the lab's own. */
let lessMotion: MediaQueryList | null = null;
const reducedMotion = () => (lessMotion ??= matchMedia("(prefers-reduced-motion: reduce)")).matches || document.body.classList.contains("reduced-motion");

/** True when the object and all its parents are visible. */
function shown(o: THREE.Object3D | null): boolean {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
}

/** A small printed card: white, a thin rule, words as large as they fit. */
function labelTexture(text: string, w = 768, h = 288) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fbfaf4";
  g.fillRect(0, 0, w, h);
  g.strokeStyle = "#8a9299";
  g.lineWidth = h * 0.014;
  g.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h * 0.9);
  g.fillStyle = "#17222c";
  g.font = `600 ${Math.round(h * 0.36)}px system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, w / 2, h * 0.52, w - h * 0.24);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** A small engraved plate for a shelf, in the shape of the plate itself (16 to 1). */
function plateTexture(text: string, bg = "#1c3a56", fg = "#ffffff") {
  return canvasTexture(1280, 80, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, 1280, 80);
    g.fillStyle = "rgba(255,255,255,.22)";
    g.fillRect(0, 0, 1280, 3);
    g.fillStyle = "rgba(0,0,0,.35)";
    g.fillRect(0, 77, 1280, 3);
    g.fillStyle = fg;
    g.font = "700 50px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 640, 43, 1200);
  });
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

const contactShadowMaterial = new THREE.MeshBasicMaterial({
  map: softShadowTexture,
  transparent: true,
  opacity: 0.55,
  depthWrite: false,
});
const contactShadowGeometry = new THREE.PlaneGeometry(1, 1);
/** Just inside the volumetric flask's bulb (apparatus-models) at height y, in metres. */
function volBulbR(y: number): number {
  const p = [[0.028, 0.002], [0.0438, 0.03], [0.0388, 0.07], [0.0072, 0.0985]];
  const i = Math.max(1, p.findIndex((q) => q[1] >= y));
  const [a, b] = [p[i - 1], p[i]];
  return a[0] + (b[0] - a[0]) * Math.min(1, Math.max(0, (y - a[1]) / (b[1] - a[1])));
}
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

/** A reagent bottle in the hand (by mouse or touchpad). */
interface HeldReagent {
  id: string;
  g: THREE.Group;
  style: Dispense;
  /** The inside, in metres, and the liquid in it (cm³). Bottles do not run out in this lab. */
  inside: Profile;
  vol: number;
  target: VesselId | null;
  tilt: number;
  lastY: number;
  carry: THREE.Vector3;
  pending: number;
  since: number;
  rate: number;
  levelling?: boolean;
  pouring?: boolean;
  /** Seconds of squeezing still to run, and until the next drop. */
  squeeze: number;
  nextDrop: number;
  releasing: number;
  from?: { pos: THREE.Vector3; tilt: number };
}

export class LabScene {
  private renderer: THREE.WebGLRenderer;
  /** Light, shadows, and when to draw. */
  readonly stage: Stage;
  private scene = new THREE.Scene();
  /** The detailed bench scene (0.25 m units), standing on your bench in the building. */
  private root = new THREE.Group();
  readonly world: World;
  readonly walker: Walker;
  mode: ViewMode = "bench";
  private stockIds = new Set<string>();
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
  private hotplateLamp?: THREE.MeshStandardMaterial;
  private tripod = new THREE.Group();
  private bath = new THREE.Group();
  private placeOf: Record<"beaker" | "flask", Place> = { beaker: "bench", flask: "bench" };
  readonly rack = (() => {
    const r = new TubeRack();
    r.group.userData.tool = "separation";
    return r;
  })();
  onTube: (k: number) => void = () => {};
  /** A tap on a vessel added with `addVesselBody`. */
  onVessel: (id: VesselId) => void = () => {};
  private bodies = new Map<VesselId, ExtraVessel>();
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
  private bottleDrag: { itemId: string; g: THREE.Group; moved: boolean; target: VesselId | null; tool?: SolidTool } | null = null;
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
  private liquid!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private beakerMark!: GroundMark;
  private beakerTag!: THREE.Mesh;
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

  /** The lab coat, goggles and gloves on the wall. What is worn is main's to say (see `gear.set`). */
  readonly gear = new PpeStation(() => reducedMotion());
  /** The learner tapped a piece of safety gear. */
  onGear: (k: PPEKey) => void = () => {};
  /** The view a narrow screen opens with, until the learner goes on to the bench. */
  private gearView: THREE.Vector3 | null = null;

  /** Label pictures, and the order in which bottles are fetched. */
  readonly labels: LabelImages;

  constructor(
    private host: HTMLElement,
    items: Item[],
    private onPick: (id: string) => void,
    public onBeaker: () => void,
    private onInfo: (key: InfoKey) => void = () => {},
    private onBurner: () => void = () => {},
    private readonly glass: VesselRegistry,
  ) {
    fetchShelf(items);
    // Ask for the faster graphics chip on machines that have two (most laptops).
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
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
    decorateScene(this.scene);
    this.walker = new Walker(colliders());

    this.camera = new THREE.PerspectiveCamera(46, 1, 0.02, 80);
    this.camera.position.copy(this.toWorld(0, 2.6, 6.4));
    this.stage = new Stage(this.renderer, this.scene, this.camera, this.root, host);
    this.labels = new LabelImages(this.renderer, this.camera, () => this.stage.wake());
    this.labels.takeOver(loader);
    this.renderer.setTransparentSort(backToFront(this.renderer, this.camera));
    this.world.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) shadowFlags(o as THREE.Mesh, !/ceil|wall|roof|shell|glass/i.test(o.name));
    });
    this.world.settle();
    this.stage.sight = this.world.sight;
    this.raycaster.layers.enable(TAP_ONLY);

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
    // The bench, shelf and wall fittings never move: drawn joined. (What moves or is tapped by name has userData, or comes later.)
    const still = this.root.children.filter((o) => (o as THREE.Mesh).isMesh && o.visible && !Object.keys(o.userData).length);
    for (const o of still) shadowFlags(o as THREE.Mesh);
    fuseStill(this.root, still);
    this.buildSolidTools();
    this.buildBurner();
    this.buildRig();
    this.buildHeatKit();
    this.buildProbes();
    this.rack.group.position.copy(RACK_POS);
    this.rack.group.scale.setScalar(1 / S);
    this.root.add(this.rack.group);
    this.initWorkstations();
    // Metres, inside the bench scene, which is what the stage watches for movement.
    this.waterTaps = new WaterTaps(tapSpecs(this.world.furniture.taps, this.benches.list.find((d) => d.kind === "wall")!.layout.sink));
    this.waterTaps.group.scale.setScalar(1 / S);
    this.waterTaps.group.position.set(-BENCH_ORIGIN.x, -BENCH_ORIGIN.y, -BENCH_ORIGIN.z).divideScalar(S);
    this.root.add(this.waterTaps.group);
    this.world.sight.add(this.waterTaps.group);
    this.gear.group.scale.setScalar(STATION_AT.size / S); // built in metres
    this.gear.group.position.set((STATION_AT.x - BENCH_ORIGIN.x) / S, (STATION_AT.y - BENCH_ORIGIN.y) / S, (BACK_WALL_FACE - BENCH_ORIGIN.z) / S);
    this.root.add(this.gear.group);
    this.bindInput();
    this.resize();
    this.openOnGear();
    window.addEventListener("resize", () => this.resize());
    // Once the shelf is up: ready what is not in view yet. A liquid cut off at its level, as it is drawn while
    // its vessel is held, can only be readied by drawing one: a speck of it, for a moment.
    window.setTimeout(() => {
      this.stage.warm();
      const held = liquidMaterial();
      held.clippingPlanes = [this.clipPlane];
      held.side = THREE.DoubleSide;
      const speck = new THREE.Mesh(this.liquid.geometry, held);
      speck.scale.setScalar(1e-5);
      speck.frustumCulled = false;
      speck.raycast = () => {};
      this.root.add(speck);
      window.setTimeout(() => this.root.remove(speck), 1500);
    }, 3500);
  }

  private buildRoom() {
    // Stage 2: the bench no longer builds its own walls, ceiling and lamps. It stands against
    // the building's real back wall (architecture.ts), under the lab's real ceiling.

    // The worktop, and the slightly raised lip along its front edge.
    const bench = joined(
      [block(7.2, 0.3, 3.4, 0, -0.15, -0.1, 0.014, 1.68), block(7.24, 0.055, 0.07, 0, -0.02, 1.63, 0.012, 1.68)],
      new THREE.MeshStandardMaterial({ map: resin(), color: "#3f4e59", roughness: 0.42, roughnessMap: sheen() }),
    );
    this.root.add(bench);

    // Tiled splashback strip (100 mm glazed tiles) and a metal trim.
    const splash = new THREE.PlaneGeometry(7.3, 1.34);
    const su = splash.getAttribute("uv");
    for (let i = 0; i < su.count; i++) su.setXY(i, su.getX(i) * 4, su.getY(i) * 0.75); // 16 tiles by 3
    const tiled = new THREE.Mesh(
      splash,
      new THREE.MeshStandardMaterial({ map: tiles(), color: "#f2f8ff", normalMap: tileRelief(), normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.16 }),
    );
    tiled.position.set(0, 0.67, -1.855);
    this.root.add(tiled);
    const trim = new THREE.Mesh(
      block(7.3, 0.035, 0.035, 0, 1.355, -1.82, 0.01),
      new THREE.MeshStandardMaterial({ color: "#c4cdd4", metalness: 0.7, roughness: 0.3 }),
    );
    this.root.add(trim);

    // Safety board on the right-hand wall.
    const posterTex = safetyPoster();
    const poster = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.92), new THREE.MeshBasicMaterial({ map: posterTex }));
    poster.position.set(2.95, 1.845, -1.84); // standing on the trim, clear of the tiles
    this.root.add(poster);
    this.buildRoomKit();

    const firstAid = new THREE.Mesh(
      block(0.42, 0.42, 0.12, 0, 0, 0, 0.02),
      new THREE.MeshStandardMaterial({ color: "#f6f9fb", roughness: 0.42 }),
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

    // The periodic table over the shelf, like a teaching-lab wall chart.
    const tableTex = periodicTable();
    const table = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.8), new THREE.MeshBasicMaterial({ map: tableTex }));
    table.position.set(0, 2.23, -1.74);
    this.root.add(table);

    // Drawers under the worktop: laminate fronts with a dark gap round each, set back under the
    // worktop's edge in line with the cupboards below them.
    const dark = new THREE.MeshStandardMaterial({ color: "#2f383f", roughness: 0.8 });
    this.root.add(joined([block(7.18, 0.66, 0.08, 0, -0.48, 1.55, 0.004), block(7.18, 0.14, 0.05, 0, -0.88, 1.56, 0.004)], dark));
    const fronts: THREE.BufferGeometry[] = [];
    const bars: THREE.BufferGeometry[] = [];
    for (let i = -2; i <= 2; i++) {
      const x = i * 1.436;
      fronts.push(block(1.42, 0.62, 0.028, x, -0.49, 1.606, 0.008, 2.4));
      bars.push(block(0.4, 0.026, 0.03, x, -0.27, 1.678, 0.012));
      for (const e of [-0.16, 0.16]) bars.push(block(0.02, 0.018, 0.05, x + e, -0.27, 1.645, 0.004));
    }
    this.root.add(joined(fronts, new THREE.MeshStandardMaterial({ color: "#f3f6f9", roughness: 0.52, roughnessMap: sheen() })));
    this.root.add(joined(bars, new THREE.MeshStandardMaterial({ color: "#c3cbd1", metalness: 0.75, roughness: 0.3 })));

    // A stainless cup sink at the front left-hand corner, clear of the titration stand.
    const steel = new THREE.MeshStandardMaterial({ color: "#d3dade", map: brushed(), metalness: 0.75, roughness: 0.4, roughnessMap: brushed() });
    const sinkRim = new THREE.Mesh(block(0.54, 0.055, 1.0, 0, 0, 0, 0.014, 1.2), steel);
    const sink = this.benches.list.find((d) => d.kind === "wall")!.layout.sink;
    sinkRim.position.set(sink.x, 0.014, sink.z);
    this.root.add(sinkRim);
    // The bowl is a picture of one, seen from above: the bench scene sets things down on it.
    const bowlTex = canvasTexture(380, 200, (g) => {
      g.fillStyle = "#6f7b84";
      g.fillRect(0, 0, 380, 200);
      const side = (x0: number, y0: number, x1: number, y1: number, c: string) => {
        const f = g.createLinearGradient(x0, y0, x1, y1);
        f.addColorStop(0, c);
        f.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = f;
        g.fillRect(0, 0, 380, 200);
      };
      side(0, 0, 0, 62, "rgba(10,16,20,.72)");
      side(0, 0, 54, 0, "rgba(10,16,20,.6)");
      side(380, 0, 340, 0, "rgba(10,16,20,.35)");
      side(0, 200, 0, 172, "rgba(225,234,240,.55)");
      g.fillStyle = "#aab4bb";
      g.beginPath();
      g.arc(190, 108, 21, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#1a2126";
      for (let i = 0; i < 7; i++) {
        const a = (i / 6) * Math.PI * 2;
        g.beginPath();
        g.arc(190 + (i < 6 ? Math.cos(a) * 11 : 0), 108 + (i < 6 ? Math.sin(a) * 11 : 0), 3.6, 0, Math.PI * 2);
        g.fill();
      }
    });
    const basin = new THREE.Mesh(
      new THREE.BoxGeometry(0.84, 0.012, 0.4),
      new THREE.MeshStandardMaterial({ map: bowlTex, metalness: 0.35, roughness: 0.34 }),
    );
    basin.position.set(sink.x, 0.047, sink.z);
    basin.rotation.y = -Math.PI / 2;
    this.root.add(basin);
    this.sinkBasin = basin;
    const tapBase = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.34, 16), steel);
    tapBase.position.set(sink.x, 0.2, sink.z - 0.58);
    this.root.add(tapBase);
    // What the tap's lever turns on (the lever itself moves: taps.ts).
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, CUP_TAP.lever - 0.36, 12), steel);
    stem.position.set(sink.x, (CUP_TAP.lever + 0.36) / 2, sink.z - CUP_TAP.back);
    this.root.add(stem);
    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.36, 12), steel);
    spout.rotation.x = Math.PI / 2;
    spout.position.set(sink.x, 0.37, sink.z - 0.4);
    this.root.add(spout);
    const spoutDown = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.13, 12), steel);
    spoutDown.position.set(sink.x, 0.31, sink.z - 0.23);
    this.root.add(spoutDown);

    this.root.add(this.benchShade());

    this.ring = new THREE.Mesh(
      softRing(0.245, 0.022, 0.04),
      new THREE.MeshBasicMaterial({ color: "#2f7fe0", vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.005;
    this.ring.visible = false;
    this.root.add(this.ring);

    this.infoObjs = this.world.infoObjs;
  }

  /** Baked shade where the bench, its shelf, the tiles and the drawers meet (bench units). */
  private benchShade(): THREE.Mesh {
    const s = new Shade();
    const y = 0.004;
    // On the worktop: along the tiles either side of the shelf, and under the shelf.
    for (const x of [-3.6, 2.37]) s.strip([x, y, -1.8], [1.23, 0, 0], [0, 0, 0.5], 0.5);
    s.strip([-2.3, y, -1.7], [4.6, 0, 0], [0, 0, 1.35], 0.72);
    for (const e of [-1, 1]) {
      s.strip([e * 2.29, y, -1.7], [0, 0, 1], [-e * 0.5, 0, 0], 0.4);
      s.strip([e * 2.366, y, -1.75], [0, 0, 1.05], [e * 0.3, 0, 0], 0.45);
    }
    // On the case's back panel: below each board and the canopy, above each board, and at the sides.
    const back = -1.697;
    for (const [at, down, k] of [
      [1.75, 0.3, 0.5],
      [1.26, 0.5, 0.55],
      [0.44, 0.4, 0.5],
    ])
      s.strip([-2.29, at, back], [4.58, 0, 0], [0, -down, 0], k);
    for (const at of [0.01, 1.32]) s.strip([-2.29, at, back], [4.58, 0, 0], [0, 0.22, 0], 0.4);
    for (const e of [-1, 1]) s.strip([e * 2.29, 0, back], [0, 1.75, 0], [-e * 0.4, 0, 0], 0.4);
    // Along the back of the upper board.
    s.strip([-2.27, 1.3215, -1.69], [4.54, 0, 0], [0, 0, 0.2], 0.4);
    // On the tiles: above the worktop and beside the case.
    for (const x of [-3.6, 2.37]) s.strip([x, 0, -1.851], [1.23, 0, 0], [0, 0.22, 0], 0.4);
    for (const e of [-1, 1]) s.strip([e * 2.37, 0, -1.851], [0, 1.34, 0], [e * 0.4, 0, 0], 0.45);
    // Under the worktop's edge, on the drawer fronts.
    s.strip([-3.59, -0.18, 1.6215], [7.18, 0, 0], [0, -0.22, 0], 0.5);
    return s.mesh("bench-shade");
  }

  private buildBeaker() {
    const g = new THREE.Group();
    g.position.copy(BEAKER_POS);
    // Low-form beaker: thick base with a rounded heel, rolled rim, and a spout on the side it pours from.
    const mid = BEAKER_H / 2;
    const glass = turnedGlass(
      [
        [0, 0.001, 0, 0.12], [BEAKER_R - 0.004, 0.0005, 0.035, 0.75], [BEAKER_R, 0.09, 0.02], [BEAKER_R, BEAKER_H - 0.05, 0.03],
        [BEAKER_R + 0.024, BEAKER_H - 0.008, 0.01, 0.55], [BEAKER_R + 0.022, BEAKER_H + 0.007, 0.007, 0.9], [BEAKER_R + 0.006, BEAKER_H + 0.006, 0.006, 0.7], [BEAKER_R - 0.012, BEAKER_H - 0.05, 0, 0],
      ],
      60,
      { from: BEAKER_H - 0.13, out: 0.055, wide: 0.24 },
      2,
    );
    // Its size for finding room on the bench stays that of the round rim, without the spout.
    glass.boundingBox = new THREE.Box3(new THREE.Vector3(-0.448, 0, -0.448), new THREE.Vector3(0.448, BEAKER_H + 0.008, 0.448));
    // The scale: its lines are where the flat of the surface comes to at that volume.
    const levelY = (ml: number) => 0.006 + (ml / 250) * MAX_LIQUID_H;
    const scale = printed(() => BEAKER_R + 0.0015, 0.05, 0.76, 0.3, 1.06, [576, 1280], (x, yOf) => {
      x.textBaseline = "middle";
      for (let ml = 25; ml <= 250; ml += 25) {
        const y = yOf(levelY(ml));
        const long = ml % 50 === 0;
        x.fillRect(20, y - 4, long ? 170 : 100, 8);
        x.font = "600 62px Arial, sans-serif";
        if (long && ml < 250) x.fillText(String(ml), 214, y + 3);
      }
      x.font = "700 96px Arial, sans-serif";
      x.fillText("250 ml", 214, yOf(levelY(250)) + 22);
      x.font = "500 40px Arial, sans-serif";
      x.fillText("APPROX.", 218, yOf(levelY(250)) + 104);
    });
    g.add(...glassWalls(glass, g, mid), pane(scale, g, PRINT, mid));

    this.liquid = pane(
      new THREE.Mesh(liquidGeometry({ r: () => BEAKER_R - 0.012, y0: 0, y1: 1, climb: 0.003, edge: 0.02, floor: 0.045, floorM: 0.008, seg: 60 }), liquidMaterial()),
      g,
      LIQUID,
      mid,
    );
    this.liquid.position.y = 0.006;
    this.liquid.visible = false;
    g.add(this.liquid);

    this.ribbon = new THREE.Mesh(
      ribbonStrip(0.34, 0.05),
      new THREE.MeshStandardMaterial({ color: "#b9bcc2", metalness: 0.75, roughness: 0.32 }),
    );
    this.ribbon.position.set(-0.08, 0.02, 0.05);
    this.ribbon.rotation.y = 0.4;
    this.ribbon.visible = false;
    g.add(this.ribbon);

    this.copper = new THREE.Mesh(
      heap(0.12, 0.022),
      new THREE.MeshStandardMaterial({ color: "#9a4f24", metalness: 0.25, roughness: 0.75, flatShading: true }),
    );
    this.copper.rotation.x = -Math.PI / 2;
    this.copper.position.set(0.05, 0.012, -0.05);
    this.copper.visible = false;
    g.add(this.copper);

    this.chips = new THREE.InstancedMesh(
      stone(0.05),
      new THREE.MeshStandardMaterial({ color: "#f2efe8", roughness: 0.7, flatShading: true }),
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
    for (let i = 0; i < 70; i++) {
      this.naTrails.setColorAt(i, new THREE.Color("#ffffff"));
      this.naTrailState.push({ life: 0, x: 0, z: 0 });
    }
    g.add(this.naTrails);
    this.hideNaExtras();

    // A bubble is clear, with a bright edge.
    this.bubbles = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.013, 12, 8),
      asGlass(new THREE.MeshStandardMaterial({ color: "#ffffff", opacity: 0.22, roughness: 0.1 }), { edgeColor: "#ffffff", edge: 1, shine: 2 }),
      90,
    );
    for (let i = 0; i < 90; i++) this.bubbleState.push({ alive: false, x: 0, y: 0, z: 0, v: 0 });
    this.bubbles.count = 90;
    g.add(this.bubbles);

    this.precip = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.0125, 0),
      new THREE.MeshStandardMaterial({ color: "#8ec5f0", roughness: 1 }),
      220,
    );
    this.precip.count = 0;
    g.add(this.precip);
    // Their outline is worked out once, while they are still empty, and then the drawing takes them to be
    // out of sight for good: chips and precipitate would never show. Always draw them.
    for (const o of [this.chips, this.precip, this.bubbles, this.naFizz, this.naTrails]) o.frustumCulled = false;

    const tag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.16),
      new THREE.MeshStandardMaterial({ map: labelTexture("Beaker 250 mL"), roughness: 0.6 }),
    );
    tag.position.set(0, 0.004, BEAKER_R + 0.3);
    tag.rotation.x = -Math.PI / 2;
    g.add(tag);
    this.beakerTag = tag;
    for (const o of [this.naTrails, this.naFizz, this.bubbles]) pane(o, g, IN_LIQUID, mid);
    this.beakerMark = groundMark(g, BEAKER_R);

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
    // Two-tier shelf behind the beaker. Open at the top: the bottles of the upper row stand taller
    // than its sides, so a board over them would cut through their necks.
    const T = 0.012; // edges are taken off by 3 mm
    this.root.add(
      joined(
        [
          block(4.72, 1.78, 0.04, 0, 0.87, -1.72, T, 2.4),
          block(0.07, 1.82, 1.04, -2.33, 0.88, -1.22, T, 2.4),
          block(0.07, 1.82, 1.04, 2.33, 0.88, -1.22, T, 2.4),
        ],
        new THREE.MeshStandardMaterial({ color: "#f0f4f7", roughness: 0.55, roughnessMap: sheen() }),
      ),
    );
    const tiers = [
      { y: 0.5, z: -1.0 },
      { y: 1.32, z: -1.45 },
    ];
    const boards: THREE.BufferGeometry[] = [];
    const lamps: THREE.BufferGeometry[] = [];
    tiers.forEach((tier, t) => {
      boards.push(plyBoard(4.6, 0.06, 0.5, T, 4.9, t * 0.37).translate(0, tier.y - 0.03, tier.z));
      for (const side of [-2.3, 2.3]) {
        const leg = plyBoard(tier.y - 0.06, 0.06, 0.5, 0.008, 4.9, 0.2 + t * 0.3 + side * 0.1);
        boards.push(leg.rotateZ(Math.PI / 2).translate(side, tier.y / 2 - 0.03, tier.z));
      }
      lamps.push(new THREE.BoxGeometry(4.42, 0.018, 0.045).translate(0, tier.y - 0.066, tier.z + 0.17));
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(1.55, 0.095),
        new THREE.MeshBasicMaterial({ map: plateTexture(t ? "BENCH REAGENTS" : "ACIDS · BASES · INDICATORS") }),
      );
      sign.position.set(0, tier.y - 0.018, tier.z + 0.258);
      this.root.add(sign);
    });
    this.root.add(joined(boards, new THREE.MeshStandardMaterial({ map: beech(), roughness: 0.56 })));
    this.root.add(joined(lamps, new THREE.MeshBasicMaterial({ color: "#f6fbff" })));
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
        g.userData.real = rec.container.dimensions_mm;
        // Real container from the inventory. A faint stand-in shows until the GLB loads.
        h = 0.6;
        r = 0.16;
        const ghost = new THREE.Mesh(
          new THREE.CylinderGeometry(r, r, h, 32),
          asGlass(new THREE.MeshStandardMaterial({ color: "#e6ecef", opacity: 0.2, roughness: 0.35 }), { shine: 0.6 }),
        );
        ghost.position.y = h / 2;
        g.add(ghost);
        // Served as glTF JSON (the same parts as the GLB in the asset bundle); its label comes on its own.
        const url = modelUrl(rec);
        const fetch = () => {
          const far = () => this.labels.distance(g);
          this.labels.queue.add(far, () => this.loadModel(g, ghost, url));
          this.labels.ask(rec.label.texture, far);
        };
        if (where === "stock") g.userData.pendingModel = () => (fetch(), this.labels.queue.start());
        else fetch();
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
      g.userData.ground = addContactShadow(g, 0.5, 0.42);
      g.userData.itemId = item.id;
      g.userData.height = h;
      this.bottles.set(item.id, g);
      this.homes.set(item.id, home);
      this.root.add(g);
    });
    this.root.updateMatrixWorld(true);
    this.labels.queue.start(); // nearest bottle first, while the rest of the lab is being built
  }

  /**
   * Stand a stockroom bottle on bench-tray slot `slot` (0–5), or take it off the bench (null).
   * Its detailed model is fetched the first time it reaches the bench.
   */
  placeStock(id: string, slot: number | null): boolean {
    const g = this.bottles.get(id);
    if (!g || !this.stockIds.has(id)) return false;
    const u = `stock:${id}`;
    this.closeCaps(id);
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
    if (hidden) {
      if (this.reagent?.id === id) this.hand.putBack();
      this.closeCaps(id); // its cap goes with it
    }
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
      // A clear glass bottle, two thirds full of a colourless acid.
      const glass = turnedGlass([[0, 0.001, 0, 0.2], [r, 0, 0.02, 0.7], [r, h - 0.03, 0.09], [0.07, h + 0.05, 0.04], [0.068, h + 0.12, 0, 0.5]], 48);
      const acid = pane(new THREE.Mesh(liquidGeometry({ r: () => r - 0.008, y0: 0.012, y1: h * 0.7, climb: 0.0016, edge: 0.012 }), liquidMaterial("#e8f2fb", 0.3)), g, LIQUID);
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
      g.add(...glassWalls(glass, g), acid, cap, label);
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
   * A phone held upright shows only the middle of the bench, and held sideways its buttons cover the
   * left of the wall. There the lab opens turned towards the safety gear, which hangs left of the
   * shelf; `leaveGear` then turns to the bench.
   */
  private openOnGear() {
    const upright = this.camera.aspect < 1.1;
    if (!upright && this.host.clientHeight > 480) return;
    this.camera.position.copy(upright ? this.toWorld(-2, 2.6, 6.4) : this.toWorld(-5.4, 2, 4.7));
    this.controls.target.copy(upright ? this.toWorld(-3.95, 0.86, -0.45) : this.toWorld(-5.4, 1.5, -0.45));
    this.gearView = this.camera.position.clone();
  }

  /** On to the bench, unless the learner has turned the view themselves. */
  leaveGear() {
    const here = this.gearView && this.mode === "bench" && !this.camTween && this.camera.position.distanceTo(this.gearView) < 0.02;
    this.gearView = null;
    if (here) this.startTween(...this.benchCam());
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
    this.freeCamera();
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
    this.freeCamera();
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
    this.gestures.cancel("abort"); // whatever is in the hand at the bench goes back
    this.hand.putBack();
    this.keyFocus = this.touched = null;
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
      this.freeCamera();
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
      activeRingFor(BEAKER_R),
      new THREE.MeshBasicMaterial({ color: "#2ea04d", vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.activeRing.rotation.x = -Math.PI / 2;
    this.activeRing.position.set(BEAKER_POS.x, 0.004, BEAKER_POS.z);
    this.activeRing.visible = false;
    this.activeRing.renderOrder = -0.5; // on the bench, under all glass
    this.root.add(this.activeRing);
  }

  private buildHeatKit() {
    const big = 1 / S; // apparatus models are in metres
    // Hot plate: the plate glows when it is on.
    const hp = makeApparatus("hotplate");
    hp.scale.setScalar(big);
    hp.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m && (o.userData.heatTop || o.userData.heatLamp)) {
        const own = m.clone();
        (o as THREE.Mesh).material = own;
        if (o.userData.heatTop) this.hotplateTop = own;
        else this.hotplateLamp = own;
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
    const mk = (body: string, tip: string, glassBulb: boolean) => {
      const g = new THREE.Group();
      const shell = plastic(body, 0.42);
      // Shaft, a collar where it meets the grip, and a rounded cap. Wireless: the working vessel can
      // stand anywhere, and a lead of one shape would run through whatever is behind it.
      g.add(turned([[0.026, 0.045], [0.03, 0.05], [0.03, 0.78], [0.0345, 0.785], [0.035, 0.8], [0.035, 1.06], [0.031, 1.085], [0.02, 1.1], [0, 1.105]], shell, 18));
      if (glassBulb) {
        const bulb = new THREE.MeshStandardMaterial({ color: tip, transparent: true, opacity: 0.55, roughness: 0.04, depthWrite: false });
        g.add(turned([[0, -0.045], [0.026, -0.036], [0.04, -0.012], [0.042, 0.004], [0.034, 0.028], [0.026, 0.045]], bulb, 18));
        // the silver wire and reference inside it
        g.add(turned([[0, -0.012], [0.007, -0.01], [0.007, 0.05]], STEEL, 8));
        g.add(turned([[0.0305, 0.09], [0.0312, 0.095], [0.0312, 0.12], [0.0305, 0.125]], plastic("#e9edf0", 0.5), 18));
      } else {
        // An open cell: two plates behind a slot in the sleeve.
        g.add(turned([[0.02, -0.045], [0.029, -0.045], [0.03, -0.04], [0.03, 0.05], [0.02, 0.05]], shell, 18));
        g.add(turned([[0, -0.03], [0.021, -0.03], [0.021, 0.045]], plastic(tip, 0.6), 10));
        for (const s of [-1, 1]) {
          const slot = roundedBox(0.024, 0.055, 0.004, HOLE, 0.0018);
          slot.position.set(0, 0.002, s * 0.0292);
          g.add(slot);
        }
      }
      fuse(g);
      g.visible = false;
      this.root.add(g);
      return g;
    };
    this.probes.ph = mk("#2b3a46", "#cfe8ff", true); // glass bulb electrode
    this.probes.cond = mk("#9aa5ae", "#555", false); // conductivity cell
    this.probes.ph.userData.tool = this.probes.cond.userData.tool = "meters";
  }

  /** Show the probes of the meters that have been collected (in the working vessel). */
  setProbes(p: { ph: boolean; cond: boolean }) {
    this.probes.ph.visible = p.ph;
    this.probes.cond.visible = p.cond;
  }

  private placeProbes() {
    const v = this.vesselAt(this.activeVessel);
    const b = this.extra(this.activeVessel);
    if (b) {
      const mouth = b.inside.mouthR / S;
      const y = b.object.position.y + b.inside.y0 / S + 0.06;
      const thin = Math.min(1, mouth * 8);
      this.probes.ph.position.set(v.pos.x - mouth * 0.45, y, v.pos.z);
      this.probes.cond.position.set(v.pos.x + mouth * 0.45, y, v.pos.z);
      this.probes.ph.scale.set(thin, 1, thin);
      this.probes.cond.scale.set(thin, 1, thin);
      return;
    }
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
    if (this.hotplateLamp) this.hotplateLamp.emissiveIntensity = level > 0 ? 1 : 0;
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
    this.activeRing.visible = [p.beaker, p.flask, this.rack.group.visible, ...this.extrasShown()].filter(Boolean).length > 1;
  }

  private extrasShown(): boolean[] {
    return [...this.bodies.values()].map((b) => b.object.visible);
  }

  /** Choose the working vessel (pours, pipettes and readings go here). */
  setActiveVessel(id: VesselId) {
    if (!this.inScene(id)) return;
    const changed = id !== this.activeVessel;
    this.activeVessel = id;
    const at = this.vesselAt(id).pos;
    this.activeRing.position.set(at.x, 0.004, at.z);
    const b = this.extra(id);
    // Its line is as wide round a test tube as round the beaker, so it is never hard to see.
    this.activeRing.geometry = activeRingFor(BEAKER_R * (b ? Math.max(0.16, b.widest / S / BEAKER_R) : id === "beaker" ? 1 : id === "flask" ? 0.42 : 0.16));
    // Only needed when there is a choice of vessel
    this.activeRing.visible = [this.rig.flask.visible, this.beaker.visible, this.rack.group.visible, ...this.extrasShown()].filter(Boolean).length > 1;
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

  /* ---------- Stage B3: registered vessels beyond the seven the scene builds itself ---------- */

  /**
   * Stand a further registered vessel on the bench. Throws a VesselError, and changes nothing, if it cannot.
   * It can be handled, but the benches do not keep a place for it yet: Tidy Bench and newly collected
   * equipment do not know that it is there, and it does not go on the heaters. That comes with Stage C.
   */
  addVesselBody(id: VesselId, body: VesselBody) {
    if (isBuiltIn(id) || this.bodies.has(id)) throw new VesselError(`Vessel "${id}" already has a body in the scene.`);
    if (this.glass.entry(id).use !== "bench") throw new VesselError(`Vessel "${id}" is looked after by its own station.`);
    const { y0, y1, r } = body.inside;
    let widest = 0;
    for (let i = 0; i <= 16; i++) widest = Math.max(widest, r(y0 + ((y1 - y0) * i) / 16));
    const b: ExtraVessel = { ...body, widest, ml: 0, held: false };
    b.object.userData.vessel = id;
    b.object.scale.setScalar(1 / S);
    this.root.add(b.object);
    if (b.liquid) pane(asLiquid(b.liquid.material) && b.liquid, b.object, LIQUID, (y0 + y1) / 2);
    this.bodies.set(id, b);
    this.shapeLiquid(b);
    this.setActiveVessel(this.activeVessel); // there may now be a choice of vessel to mark
  }

  /** The liquid drawn in a vessel added with `addVesselBody`. The seven are drawn by `frame`. */
  /** False: its equipment is not on the bench. */
  showVessel(id: VesselId, look: VesselLook | false) {
    const b = this.bodies.get(id);
    if (!b) return;
    b.object.visible = !!look;
    if (!look || !b.liquid) return;
    b.liquid.material.color.set(look.color);
    b.liquid.material.opacity = look.alpha;
    if (look.volumeMl === b.ml) return;
    b.ml = look.volumeMl;
    this.shapeLiquid(b);
  }

  /** Fill the inside up to the level; to the brim in the hand, where `stepVesselDrag` clips it. */
  private shapeLiquid(b: ExtraVessel) {
    if (!b.liquid) return;
    b.liquid.visible = b.ml > 0;
    const { y0, y1, r } = b.inside;
    const top = b.held ? y1 : levelFor(b.inside, 0, b.ml * 1e-6);
    b.liquid.geometry.dispose();
    b.liquid.geometry = liquidGeometry({ r, y0, y1: Math.max(top, y0 + 1e-4), rows: 24, climb: 0.0013, edge: 0.0022, seg: 48 });
  }

  /** The body of an added vessel; undefined for the seven, which have their own code. */
  private extra(id: VesselId): ExtraVessel | undefined {
    if (isBuiltIn(id)) return undefined;
    const b = this.bodies.get(id);
    if (!b) throw new VesselError(`Vessel "${id}" has no body in the scene.`);
    return b;
  }

  /** Can the scene show this vessel? Main may ask about one that is registered but has no body. */
  private inScene(id: VesselId): boolean {
    return isBuiltIn(id) || this.bodies.has(id);
  }

  /** The general glassware that is in the scene, in the registry's order. */
  private benchVessels(): VesselId[] {
    return this.glass.ids().filter((id) => this.inScene(id));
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
    const b = this.extra(id);
    if (b) {
      const at = held ?? b.object.position;
      return { pos: at.clone().setY(0), top: at.y + b.inside.y1 / S };
    }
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
    const grip = plastic("#2b3138", 0.5);
    const tile = roundedBox(1.0, 0.025, 0.5, plastic("#f4f6f8", 0.22), 0.009);
    tile.position.copy(TOOL_TILE_POS).setY(0.0125);
    this.root.add(tile);
    this.toolTile = tile;
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.085), new THREE.MeshStandardMaterial({ map: labelTexture("Spatula · Forceps", 1024, 218), roughness: 0.6 }));
    tag.rotation.x = -Math.PI / 2;
    tag.position.copy(TOOL_TILE_POS).add(new THREE.Vector3(0.265, 0.0262, 0.2));
    this.root.add(tag);
    this.toolTag = tag;

    // Spatula: a pressed steel blade with a shallow scoop at the tip (the origin) and a dark handle.
    const spatula = new THREE.Group();
    const roll = new THREE.Group();
    const scoop = new THREE.Mesh(new THREE.SphereGeometry(0.06, 20, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), SHEET);
    scoop.scale.set(1.15, 0.35, 0.8);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.0028, 5, 24).rotateX(Math.PI / 2), STEEL);
    lip.scale.set(1.15, 1, 0.8);
    // The blade narrows from the scoop to a round shank.
    const blade = new THREE.Mesh(
      bend(new THREE.BoxGeometry(0.46, 0.012, 0.05, 10, 1, 2), (v) => {
        const u = v.x / 0.46 + 0.5;
        v.z *= 1 - 0.55 * Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.5);
        v.y *= 0.7 + 0.8 * u;
      }),
      SATIN,
    );
    blade.position.x = 0.28;
    const handle = turned([[0, -0.17], [0.014, -0.17], [0.0225, -0.158], [0.0255, -0.1], [0.022, 0], [0.025, 0.12], [0.022, 0.158], [0.013, 0.17], [0, 0.171]], grip, 16);
    handle.rotation.z = -Math.PI / 2;
    handle.position.x = 0.66;
    const ferrule = turned([[0.0115, 0], [0.017, 0.002], [0.0185, 0.03], [0.0185, 0.034]], CHROME, 14);
    ferrule.rotation.z = -Math.PI / 2;
    ferrule.position.x = 0.465;
    const mound = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1 }));
    bend(mound.geometry, (v) => v.multiplyScalar(1 + 0.09 * Math.sin(v.x * 120) * Math.sin(v.z * 140 + 1)));
    mound.scale.set(1.1, 0.55, 0.75);
    mound.position.y = -0.004;
    mound.visible = false;
    roll.add(scoop, lip, blade, handle, ferrule, live(mound));
    fuse(roll);
    spatula.add(roll);
    spatula.userData.info = "spatula";

    // Forceps: two springy steel prongs joined at the back, tips at the origin.
    const forceps = new THREE.Group();
    const prong = (side: 1 | -1) => {
      const g = new THREE.Group();
      // Bows outwards in the middle, and tapers to a fine tip.
      const bow = (x: number) => side * 0.017 * Math.sin(Math.min(1, x / 0.6) * Math.PI);
      const arm = new THREE.Mesh(
        bend(new THREE.BoxGeometry(0.62, 0.016, 0.018, 16, 1, 1), (v) => {
          const x = v.x + 0.31;
          const u = x / 0.62;
          v.y *= 0.5 + 2.1 * Math.sin(Math.min(1, u * 1.1 + 0.05) * Math.PI * 0.62);
          v.z = v.z * (0.32 + 0.3 * u) + bow(x);
        }),
        SATIN,
      );
      arm.position.x = 0.31;
      g.add(arm);
      return g;
    };
    const p1 = prong(1);
    const p2 = prong(-1);
    const joint = roundedBox(0.06, 0.03, 0.026, SATIN, 0.006);
    joint.position.x = 0.615;
    const chip = new THREE.Mesh(stone(0.045), new THREE.MeshStandardMaterial({ color: "#f2efe8", roughness: 0.75, flatShading: true }));
    const ribbon = new THREE.Mesh(ribbonStrip(0.16, 0.035), new THREE.MeshStandardMaterial({ color: "#b9bcc2", metalness: 0.75, roughness: 0.32 }));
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

    this.grains = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.0115, 0), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1 }), 60);
    this.grains.count = 60;
    for (let i = 0; i < 60; i++) this.grainState.push({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), floor: 0 });
    this.grains.frustumCulled = false; // (see buildBeaker)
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
    this.grains.visible = any;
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
    moved: boolean; target: VesselId | null; inFlame: boolean; flameT: number; depth: number;
    shakeT: number; lastX: number; lastY: number; lastMs: number; done: number;
  } | null = null;
  private popBurst?: { m: THREE.Sprite; t: number };

  private buildSplints() {
    // A small pot of splints at the right of the tile, clear of the spatula's handle.
    const pot = new THREE.Group();
    pot.add(turned([[0, 0.004], [0.06, 0.004], [0.062, 0], [0.066, 0.004], [0.0755, 0.188], [0.0775, 0.192], [0.0775, 0.197], [0.075, 0.2], [0.071, 0.197], [0.062, 0.012], [0, 0.01]], plastic("#e8eef2", 0.28), 22));
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const stick = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.36 - (i % 3) * 0.012, 0.0095), wood());
      stick.position.set(Math.cos(a) * 0.035, 0.2, Math.sin(a) * 0.035);
      stick.rotation.set(Math.sin(a) * 0.12, a * 1.7, -Math.cos(a) * 0.12);
      pot.add(stick);
    }
    fuse(pot);
    pot.position.copy(TOOL_TILE_POS).add(new THREE.Vector3(0.38, 0.025, 0.09));
    pot.traverse((o) => {
      o.castShadow = true;
      o.userData.info = "splints";
      o.userData.splints = true;
    });
    this.root.add(pot);
    this.splintPot = pot;

    // The splint in your hand: tip at the origin, the stick running back along +x.
    const g = new THREE.Group();
    const stick = roundedBox(0.019, 0.62, 0.011, wood(), 0.002);
    stick.rotation.z = Math.PI / 2;
    stick.position.x = 0.31;
    // Burnt end: black, thinner at the tip, with a brown edge.
    const char = new THREE.Mesh(
      bend(new THREE.BoxGeometry(0.075, 0.021, 0.013, 6, 1, 1), (v) => {
        const u = v.x / 0.075 + 0.5;
        v.y *= 0.62 + 0.4 * u + 0.05 * Math.sin(u * 17);
        v.z *= 0.7 + 0.32 * u;
      }),
      new THREE.MeshStandardMaterial({ color: "#1d1511", roughness: 1 }),
    );
    char.position.x = 0.034;
    char.visible = false;
    const ember = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8), new THREE.MeshBasicMaterial({ color: "#ff5a1f" }));
    ember.visible = false;
    const flame = new THREE.Group();
    flame.add(makeFlame("wood", 0.04, 0.17));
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

  /** A splint from the pot: light it in the flame, shake it to a glow, hold it at a mouth to test the gas. */
  private grabSplint(): Gesture {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPt = new THREE.Vector3();
    const putAway = () => {
      // Not used for a test: a used splint goes in the bin.
      this.hoverFocus = null;
      this.splint.visible = false;
      this.splintDrag = null;
    };
    return {
      owner: "object",
      start: (p) => {
        this.splintDrag = { moved: true, target: null, depth: 0, inFlame: false, flameT: 0, shakeT: 0, lastX: p.x, lastY: p.y, lastMs: performance.now(), done: 0 };
        this.setSplintState("fresh");
        this.splint.visible = true;
      },
      drag: (p) => {
        const d = this.splintDrag;
        if (!d) return;
        // Shaking a lit splint blows the flame out and leaves a glowing tip, as you would by hand.
        // Browsers merge pointer moves into one per frame, so measure the whole path the hand took.
        const now = performance.now();
        const ms = Math.max(1, now - d.lastMs);
        let path = 0;
        let px = d.lastX;
        let py = d.lastY;
        for (const c of p.path) {
          path += Math.hypot(c.x - px, c.y - py);
          px = c.x;
          py = c.y;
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
        d.lastX = p.x;
        d.lastY = p.y;
        d.lastMs = now;

        // In the burner flame?
        const flameAt = this.rootScreen(this.flameRoot());
        d.inFlame = !!flameAt && this.burner.visible && Math.hypot(flameAt.x - p.x, flameAt.y - p.y) < 70;
        // Or at a vessel's mouth?
        let best: VesselId | null = null;
        if (!d.inFlame) {
          let bestD = 110;
          for (const id of this.benchVessels()) {
            if (!this.canPourInto(id)) continue;
            const at = this.vesselScreen(id);
            if (!at) continue;
            const dist = Math.hypot(at.x - p.x, at.y - p.y);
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
          d.depth = Math.min(1, Math.max(0, (p.y - mouth.y) / span));
          const yTop = v.top - 0.03;
          const yLow = Math.min(yTop, this.surfaceRootY(best) + 0.05);
          this.splint.position.set(v.pos.x, yTop + (yLow - yTop) * d.depth, v.pos.z);
        } else {
          const benchWorld = this.root.localToWorld(new THREE.Vector3(0, 0, 0));
          plane.constant = -benchWorld.y;
          this.ray(p);
          if (this.raycaster.ray.intersectPlane(plane, hitPt)) {
            const at = this.root.worldToLocal(hitPt.clone());
            this.splint.position.set(at.x, 0.6, at.z);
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
        this.renderer.domElement.style.cursor = "grabbing";
      },
      release: () => {
        const d = this.splintDrag;
        if (!d) return;
        this.hoverFocus = null;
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
        putAway();
      },
      cancel: putAway,
    };
  }

  private startPop(at: THREE.Vector3) {
    if (!this.popBurst) {
      const m = makePop();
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
      p.m.scale.setScalar(0.16 + Math.sqrt(p.t) * 0.55);
      p.m.material.opacity = 0.9 * (1 - p.t);
    } else if (p) p.m.visible = false;
  }

  /* ---------- water taps ---------- */

  private waterTaps!: WaterTaps;
  /** A tap was opened or closed: main says and records what follows from it. */
  onWaterTap: (id: string, open: boolean) => void = () => {};

  /** The tap at the sink of the bench in use. */
  get sinkTap(): string {
    const d = this.benches.activeDef;
    return d.kind === "wall" ? "wall" : `island-${d.island}`;
  }
  /** Where a tap is, in words: "at the wall bench". */
  waterTapPlace(id: string): string {
    return this.waterTaps.where(id);
  }

  turnWaterTap(id: string) {
    const open = this.waterTaps.toggle(id);
    // What the prompt says is now the other way round.
    const f = this.hoverFocus;
    if (f?.id.startsWith("water-")) this.hoverFocus = this.waterTapFocus(id);
    else if (f?.id === "pour-sink" && this.kept) this.hoverFocus = this.heldFocus(this.kept);
    this.onWaterTap(id, open);
  }

  private waterTapVerb = (id: string) => (this.waterTaps.isOpen(id) ? "Turn off the tap" : "Turn on the tap");

  private waterTapFocus(id: string, key = "Click"): Focus {
    return { id: `water-${id}`, obj: this.waterTaps.hit(id)!, key, name: "Water tap", verb: this.waterTapVerb(id), run: () => this.turnWaterTap(id) };
  }

  /** The tap of this bench, if the pointer is on it. `held` is what the hand holds in front of it, which does not hide it. */
  private waterTapUnder(p: Point, held?: THREE.Object3D): string | null {
    const id = this.sinkTap;
    const g = this.waterTaps.hit(id)!;
    this.ray(p);
    if (!this.raycaster.intersectObject(g, true).length) return null;
    const first = this.pick(p);
    if (first === g) return id;
    const within = (o: THREE.Object3D | null, top?: THREE.Object3D) => {
      for (; o && top; o = o.parent) if (o === top) return true;
      return false;
    };
    return within(first, held) ? id : null;
  }

  /** Walking: turn it from here, or walk up to it first. */
  private walkToWaterTap(id: string) {
    const at = this.waterTaps.hit(id)!.getWorldPosition(new THREE.Vector3());
    if (this.walker.room === "lab" && at.distanceTo(this.camera.position) < REACH) return this.turnWaterTap(id);
    const { x, z } = this.walker;
    const near = this.waterTaps.stands(id).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    for (const s of near) if (this.walker.glideTo(s.x, s.z, Math.atan2(s.x - at.x, s.z - at.z), () => this.turnWaterTap(id))) return;
  }

  /* ---------- the sink and the waste container as places to empty a vessel ---------- */

  private sinkBasin!: THREE.Object3D;
  private wasteCan!: THREE.Group;

  private buildWasteCan() {
    const g = new THREE.Group();
    const hdpe = plastic("#eceee6", 0.5);
    // A blow-moulded drum: rolled foot, two hoops, a rounded shoulder and a threaded neck.
    g.add(turned([[0, 0.012], [0.19, 0.012], [0.2, 0], [0.214, 0.004], [0.22, 0.02], [0.219, 0.15], [0.2235, 0.158], [0.2235, 0.172], [0.219, 0.18], [0.215, 0.43], [0.2195, 0.438], [0.2195, 0.452], [0.215, 0.46], [0.212, 0.54], [0.2, 0.578], [0.17, 0.606], [0.1, 0.63], [0.084, 0.637], [0.08, 0.645]], hdpe, 24));
    // screw collar that the funnel sits in
    const collar = new THREE.CylinderGeometry(0.092, 0.092, 0.045, 40, 1, true);
    bend(collar, (v) => {
      if (Math.round((Math.atan2(v.z, v.x) / Math.PI) * 20) % 2) v.multiply(new THREE.Vector3(0.95, 1, 0.95));
    });
    const ring = new THREE.Mesh(collar, plastic("#c0392b", 0.45));
    ring.position.y = 0.655;
    g.add(ring, turned([[0.092, 0.677], [0.086, 0.683], [0.04, 0.685]], plastic("#c0392b", 0.45), 20));
    // black funnel with a rolled lip, dark inside
    g.add(turned([[0.024, 0.66], [0.034, 0.688], [0.15, 0.792], [0.158, 0.8], [0.163, 0.803], [0.163, 0.807], [0.157, 0.808], [0.146, 0.798], [0.03, 0.694], [0.024, 0.68], [0, 0.68]], plastic("#22282e", 0.42), 22));
    // moulded carrying handle on each side of the shoulder
    for (const s of [-1, 1]) {
      const arc = new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.2, 0.572, -0.05), new THREE.Vector3(s * 0.205, 0.61, -0.04), new THREE.Vector3(s * 0.205, 0.61, 0.04), new THREE.Vector3(s * 0.2, 0.572, 0.05)]);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(arc, 7, 0.012, 6), hdpe));
    }
    fuse(g);
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 512;
    const x = c.getContext("2d")!;
    x.scale(2, 2);
    x.fillStyle = "#ffd84a";
    x.fillRect(0, 0, 512, 256);
    x.strokeStyle = "#1d1d1d";
    x.lineWidth = 14;
    x.strokeRect(10, 10, 492, 236);
    x.fillStyle = "#1d1d1d";
    x.textAlign = "center";
    x.font = "bold 46px system-ui, sans-serif";
    x.fillText("LIQUID", 256, 94);
    x.fillText("CHEMICAL WASTE", 256, 150);
    x.font = "bold 23px system-ui, sans-serif";
    x.fillText("No sink disposal of these", 256, 197);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.2215, 0.2215, 0.2, 32, 1, true, -Math.PI / 2.2, Math.PI / 1.1), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
    label.position.y = 0.3; // the arc is centred on +z: the label faces the learner
    g.add(label);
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
  private markerDrag: { moved: boolean; target: VesselId | null } | null = null;
  private glassLabels = new Map<VesselId, THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>>();

  private markerRest() {
    return this.tilePos.clone().add(this.handOff(-0.3, 0.05, 0.2));
  }

  private buildMarker() {
    const g = new THREE.Group();
    const black = plastic("#20242a", 0.38);
    const along = (m: THREE.Mesh) => {
      m.rotation.z = -Math.PI / 2; // turned upright, laid along +x
      g.add(m);
    };
    along(turned([[0.0085, 0.006], [0.0115, 0.03], [0.018, 0.045], [0.0205, 0.05], [0.0205, 0.066], [0.026, 0.07], [0.0265, 0.16]], black, 18));
    along(turned([[0.0268, 0.16], [0.0268, 0.29]], plastic("#e9edf0", 0.45), 18));
    along(turned([[0.0265, 0.29], [0.026, 0.335], [0.0225, 0.348], [0, 0.35]], black, 18));
    along(turned([[0.0269, 0.166], [0.0269, 0.176]], plastic("#2c6fbf", 0.45), 18));
    along(turned([[0, -0.007], [0.004, -0.005], [0.006, 0.006]], HOLE, 10));
    fuse(g);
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
    const b = this.extra(id);
    if (b) {
      const y = b.inside.y0 + (b.inside.y1 - b.inside.y0) * 0.55;
      const w = Math.min(0.095, Math.max(0.024, b.widest * 1.1));
      return { at: new THREE.Vector3(0, y, b.inside.r(y) + 0.003), w, h: w * 0.35 }; // clear of the glass's thickness
    }
    if (id === "beaker") return { at: new THREE.Vector3(0, BEAKER_H * 0.55, BEAKER_R + 0.006), w: 0.38, h: 0.13 };
    if (id === "flask") return { at: new THREE.Vector3(0, 0.055, flaskR(0.055) + 0.0012), w: 0.04, h: 0.014 };
    return { at: new THREE.Vector3(0, TUBE_H * 0.72, INNER_R + 0.0016), w: 0.024, h: 0.009 };
  }

  /** Write (or wipe, with "") a marker label on a vessel's glass. It goes where the vessel goes. */
  setVesselLabel(id: VesselId, text: string) {
    if (!this.inScene(id)) return;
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
    this.liftObject(id).add(pane(m, this.liftObject(id), PRINT, spot.at.y));
    this.glassLabels.set(id, m);
  }

  /** The marker pen: carry it to a glass and let go to write on it. */
  private grabMarker(): Gesture {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPt = new THREE.Vector3();
    const putBack = () => {
      this.markerDrag = null;
      this.hoverFocus = null;
      this.marker.position.copy(this.markerRest());
      this.marker.rotation.set(0, 0, 0);
    };
    return {
      owner: "object",
      start: () => {
        this.markerDrag = { moved: true, target: null };
      },
      drag: (p) => {
        const d = this.markerDrag;
        if (!d) return;
        let best: VesselId | null = null;
        let bestD = 110;
        for (const id of this.benchVessels()) {
          if (!this.canPourInto(id)) continue;
          const spot = this.labelSpot(id);
          const w = this.liftObject(id).localToWorld(spot.at.clone());
          const at = this.rootScreen(this.root.worldToLocal(w));
          if (!at) continue;
          const dist = Math.hypot(at.x - p.x, at.y - p.y);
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
          this.ray(p);
          if (this.raycaster.ray.intersectPlane(plane, hitPt)) {
            const at = this.root.worldToLocal(hitPt.clone());
            this.marker.position.set(at.x, 0.5, at.z);
          }
          this.marker.rotation.set(0, 0, 0.45);
        }
        this.hoverFocus = best ? { id: `label-${best}`, obj: this.vesselObject(best), key: "Release", name: this.vesselName(best), verb: "Let go to write a label on it", run: () => {} } : null;
        this.renderer.domElement.style.cursor = "grabbing";
      },
      release: (p) => {
        const target = this.markerDrag?.target;
        putBack();
        if (target) this.onLabelRequest(target, { x: p.x, y: p.y });
      },
      cancel: putBack,
    };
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
    this.naFizz.visible = this.naTrails.visible = false; // nothing to draw until there is sodium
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
    this.naFizz.visible = this.naTrails.visible = true;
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

  /* ---------- glass that is dropped ---------- */

  /**
   * A vessel fell to the floor. It lands whole, with what it holds: there is no measured model of an impact here, so
   * whether real glass would have broken is not guessed. With such a model, this is where it would be asked.
   */
  onVesselFallen: (id: VesselId) => void = () => {};
  /** The learner tapped a vessel on the floor: pick it up. */
  onFallenTap: (id: VesselId) => void = () => {};

  private fallen = new Map<VesselId, THREE.Group>();

  /** Take a vessel off its place in the scene (or put it back): off the camera's layer and the pointer's. */
  setVesselGone(id: VesselId, gone: boolean) {
    if (!this.inScene(id)) return;
    this.liftObject(id).traverse((o) => (gone ? o.layers.set(31) : o.layers.set(0)));
  }

  /** Stand a likeness of the vessel on the floor (bench units), under a tag that can be seen and tapped from the bench. */
  private layOnFloor(id: VesselId, at: THREE.Vector3) {
    this.clearFallen(id);
    const g = new THREE.Group();
    const obj = this.liftObject(id);
    // The parts point back at the vessel in their userData, which cannot be copied; the likeness needs none of it.
    const kept = new Map<THREE.Object3D, THREE.Object3D["userData"]>();
    obj.traverse((o) => {
      kept.set(o, o.userData);
      o.userData = {};
    });
    const glass = obj.clone(true);
    for (const [o, u] of kept) o.userData = u;
    glass.position.set(0, 0, 0);
    glass.scale.setScalar(this.rootScaleOf(obj));
    g.add(glass);
    // A wider invisible pad, so it is easy to tap.
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.03, 16), new THREE.MeshBasicMaterial({ visible: false }));
    g.add(pad);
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
    x.fillText("⚠ Glass on floor", 160, 50);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    tag.scale.set(0.56, 0.168, 1);
    // The floor is out of the bench view: the tag shows just inside the bench edge above where it fell.
    const edge = this.benches.clampToSurface(this.benches.active, this.local(at), 0.15);
    tag.position.copy(this.rootOf(edge, 0.55).sub(at));
    tag.renderOrder = 6;
    g.add(tag);
    g.position.copy(at);
    g.traverse((o) => {
      o.userData = { fallen: id, info: "fallen" };
    });
    this.root.add(g);
    this.fallen.set(id, g);
  }

  clearFallen(id: VesselId) {
    const g = this.fallen.get(id);
    if (!g) return;
    this.root.remove(g);
    this.fallen.delete(id);
  }

  /** A vessel on the floor under a press, if any: its tag lies in front of everything else for the hand. */
  private fallenUnder(p: Point): VesselId | null {
    if (!this.fallen.size) return null;
    this.ray(p);
    const hit = this.raycaster.intersectObjects([...this.fallen.values()], true)[0];
    return hit ? (hit.object.userData.fallen as VesselId) : null;
  }

  /* ---------- picking up glassware and pouring it into another vessel ---------- */

  /** Why a vessel can't be picked up now (empty, stoppered, too hot…), or null if it can. */
  canLiftVessel: (id: VesselId) => string | null = () => "Not available.";
  /** The engine's volume in a vessel, cm³. */
  vesselVolume: (id: VesselId) => number = () => 0;
  /** Pour `ml` from one vessel into another at `rateMlS`; returns the volume that left the source, or STOPPED. */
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
    /** Stays in the hand between presses (keep-holding). */
    kept?: boolean;
    /** The pour has been let go of: coming level, with nothing running out. */
    levelling?: boolean;
    /** Page Up or Page Down is held. */
    keyTilt?: number;
    /** Held by mouse or touchpad: it goes where the pointer goes, with no button down. */
    follow?: boolean;
    /** Where the mouse points while it is kept in the hand: the footprint shows there. */
    preview?: { at: THREE.Vector3; ok: boolean } | null;
  } | null = null;
  private clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);

  /** The 3D object that moves when a vessel is picked up. */
  private liftObject(id: VesselId): THREE.Object3D {
    const b = this.extra(id);
    if (b) return b.object;
    if (id === "beaker") return this.beaker;
    if (id === "flask") return this.rig.flask;
    return this.rack.slots[Number(id.slice(4))];
  }

  /** The inside of a vessel as it is drawn, in its own object's units. */
  private drawnProfile(id: VesselId): Profile {
    const b = this.extra(id);
    if (b) return b.inside;
    if (isTube(id)) return cylinder(INNER_R, 0.015, TUBE_H, INNER_R);
    if (id === "flask") return { r: (y) => flaskR(y) - 0.0004, y0: 0.0012, y1: FLASK_H, mouthR: flaskR(FLASK_H) - 0.0004 };
    return cylinder(BEAKER_R - 0.012, 0.006, BEAKER_H);
  }

  /** The drawn volume (object units³) of a vessel holding `ml`. */
  private drawnVolume(id: VesselId, ml: number): number {
    if (id === "beaker") return (ml / 250) * Math.PI * (BEAKER_R - 0.012) ** 2 * MAX_LIQUID_H;
    return ml * 1e-6; // tubes, the flask and added vessels are built in true metres
  }

  /** The vessel's real inside, in metres, for the pour physics (the drawn beaker is stylised). */
  private realProfile(id: VesselId): Profile {
    if (id === "beaker") return cylinder(0.034, 0, 0.095); // a 250 cm³ low-form beaker
    return this.drawnProfile(id);
  }

  /** Undefined only for an added vessel with no liquid to draw. */
  private liquidMaterial(id: VesselId): THREE.MeshStandardMaterial | undefined {
    const b = this.extra(id);
    if (b) return b.liquid?.material;
    if (id === "beaker") return this.liquid.material;
    if (id === "flask") return this.rig.flaskLiquidMaterial;
    return this.rack.liquidMaterial(Number(id.slice(4)));
  }

  private setHeld(id: VesselId, on: boolean) {
    if (id === "flask") this.rig.held = on;
    if (isTube(id)) this.rack.held = on ? Number(id.slice(4)) : -1;
    const b = this.extra(id);
    if (b) {
      b.held = on;
      this.shapeLiquid(b);
    }
    const m = this.liquidMaterial(id);
    if (m) {
      m.clippingPlanes = on ? [this.clipPlane] : [];
      m.side = on ? THREE.DoubleSide : THREE.FrontSide;
      m.needsUpdate = true;
    }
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
    const b = this.extra(id);
    if (b) return b.object.position.y + levelFor(b.inside, 0, this.vesselVolume(id) * 1e-6) / S;
    if (id === "beaker") return this.beaker.position.y + this.liquid.position.y + (this.vesselVolume("beaker") > 0 ? this.liquid.scale.y : 0);
    if (id === "flask") return this.rig.flaskSurfaceY() / S + this.rigPos.y;
    return this.rackPos.y + this.rack.surfaceY(Number(id.slice(4))) / S;
  }

  /** As a heading: "Conical flask", "Test tube 3". */
  private vesselName(id: VesselId) {
    const name = this.glass.name(id);
    return name[0].toUpperCase() + name.slice(1);
  }

  /**
   * Glassware in the hand: carry it, tip it over another vessel to pour, stand it somewhere, or let
   * go past the bench edge and it falls.
   */
  private grabVessel(id: VesselId): Gesture {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPt = new THREE.Vector3();
    /** Stop pouring, hand over what has already run out, and take the vessel home. */
    const goHome = (d: NonNullable<typeof this.vesselDrag>) => {
      this.hoverFocus = null;
      this.endVesselPour(d);
      d.releasing = 0.0001;
      d.releaseFrom = { pos: d.obj.position.clone(), tilt: d.tilt };
    };
    return {
      owner: "object",
      start: (p) => {
        const obj = this.liftObject(id);
        const why = this.canLiftVessel(id);
        if (why) {
          this.onLiftRefused(why);
          return false;
        }
        this.vesselDrag = {
          id, obj, homePos: obj.position.clone(), moved: true, target: null,
          tilt: 0, lastY: p.y, carry: new THREE.Vector3(), pending: 0, since: 0, rate: 0, pouredInto: new Set(), releasing: 0,
        };
        this.setHeld(id, true);
      },
      drag: (pt) => {
        const d = this.vesselDrag;
        if (!d || d.releasing) return;
        d.preview = null;
        // Where on the bench the pointer is: a heater right under it wins over a vessel's mouth
        // nearby, so the beaker can be stood on a hot plate parked beside the test-tube rack.
        const ground = this.groundPoint(pt, plane, hitPt);
        const overHeater = !d.target && ground ? this.setDownAt(d, ground) : null;
        const heaterUnder = !!overHeater && "place" in overHeater && overHeater.place !== "bench";
        const best = this.mouthUnder(d.target, this.pourTargets(d.id), pt, heaterUnder);
        if (best !== d.target) this.holdOver(d, best);
        else if (best) d.tilt = Math.min(1.75, Math.max(0, d.tilt + (d.lastY - pt.y) * 0.0025)); // slide up to tip further
        d.lastY = pt.y;
        if (!best && ground) this.carryTo(d, ground);
        this.hoverFocus = this.heldFocus(d);
        this.renderer.domElement.style.cursor = "grabbing";
      },
      wheel: (deltaY) => {
        const d = this.vesselDrag;
        if (!d || !d.target || d.releasing) return false;
        d.tilt = Math.min(1.75, Math.max(0, d.tilt - deltaY * 0.0012));
        return true;
      },
      release: () => {
        const d = this.vesselDrag;
        if (!d || d.releasing) return;
        goHome(d);
        const sd = d.setDown;
        if (!d.target && !d.offBench && sd && "place" in sd && (d.id === "beaker" || d.id === "flask") && this.trySetDown(d, sd)) return;
        if (!d.target && d.offBench) {
          // Let go of in mid-air past the bench: it falls.
          d.falling = { vel: new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.4, 0.5), spin: new THREE.Vector3(3 + Math.random() * 3, Math.random() * 2, 2 + Math.random() * 3) };
        }
        d.target = null;
      },
      // The touch or the window was lost, not the learner's grip: it goes back, wherever it was held.
      cancel: () => {
        const d = this.vesselDrag;
        if (!d || d.releasing) return;
        d.pending = 0; // what was about to run over the lip stays in the glass
        goHome(d);
        d.target = null;
      },
    };
  }

  /** Hand over what has already run out, and close the pour. */
  private endVesselPour(d: NonNullable<typeof this.vesselDrag>) {
    this.flushVesselPour(d);
    for (const to of d.pouredInto) this.onVesselPourEnd(d.id, to);
    d.pouredInto.clear();
  }

  /** An empty vessel is being moved, not poured: no pour targets for it. */
  private nothingToPour(id: VesselId): boolean {
    return !(this.vesselVolume(id) > 0.05) && !this.vesselHasSolids(id);
  }

  private pourTargets(id: VesselId): PourTarget[] {
    if (this.nothingToPour(id)) return [];
    return [...this.benchVessels().filter((v) => v !== id && this.canPourInto(v)), "sink", "waste"];
  }

  /**
   * The mouth the pointer is over. Once over one, it stays there while you tip it (sliding up and
   * down is the tipping); move well away sideways to leave.
   */
  private mouthUnder<T extends PourTarget>(over: T | null, candidates: T[], pt: Point, heaterUnder: boolean): T | null {
    let best: T | null = null;
    if (over) {
      // Over a vessel already: sliding up and down tips, so follow whichever mouth is nearest
      // sideways (the tubes in the rack stand close together); move well away to leave.
      let bestDx = 170;
      for (const id of candidates) {
        const at = this.targetScreen(id);
        if (!at || at.y - pt.y > 260 || pt.y - at.y > 60) continue;
        // A little stickiness, and glassware before a drain close by: what goes down one is gone.
        const dx = Math.abs(at.x - pt.x) - (id === over ? 6 : 0) + (isDrain(id) ? 14 : 0);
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
        const dist = Math.hypot(at.x - pt.x, at.y - pt.y);
        if (dist < bestD) {
          bestD = dist;
          best = id;
        }
      }
    }
    return best;
  }

  /** The tilt at which a careful hand holds it over a mouth: just short of pouring. */
  private restTilt(d: NonNullable<typeof this.vesselDrag>): number {
    return d.target ? Math.max(0, onsetTilt(this.realProfile(d.id), this.vesselVolume(d.id) * 1e-6) - 0.07) : 0;
  }

  /** Arriving over a mouth (or leaving one). */
  private holdOver(d: NonNullable<typeof this.vesselDrag>, target: PourTarget | null) {
    d.target = target;
    d.tilt = this.restTilt(d);
    d.levelling = false;
    if (target) {
      d.offBench = false;
      d.setDown = null;
    }
  }

  /** Carry it at pouring height over a point of the bench (bench units). */
  private carryTo(d: NonNullable<typeof this.vesselDrag>, ground: THREE.Vector3) {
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

  private targetName(t: PourTarget): string {
    return t === "sink" ? "Sink" : t === "waste" ? "Chemical waste" : this.vesselName(t);
  }

  private targetObject(t: PourTarget): THREE.Object3D {
    if (!isDrain(t)) return this.vesselObject(t);
    return t === "waste" ? this.wasteCan : this.benches.activeDef.kind === "wall" ? this.sinkBasin : this.sinkAnchor;
  }

  /** The prompt for a vessel in the hand: what letting go (or the next tap) would do. */
  private heldFocus(d: NonNullable<typeof this.vesselDrag>): Focus | null {
    const name = this.vesselName(d.id);
    const run = () => {};
    if (d.target) {
      const verb = isDrain(d.target) ? "Slide up to empty it. Tip right over and solids slide out too." : "Slide up to pour, down to stop.";
      return { id: `pour-${d.target}`, obj: this.targetObject(d.target), key: "Tip", name: this.targetName(d.target), live: isDrain(d.target) ? undefined : `${this.vesselVolume(d.target).toFixed(1)} cm³`, verb: d.follow ? (isDrain(d.target) ? "Hold and slide up, or scroll, to empty it" : "Hold and slide up, or scroll, to pour") : d.kept ? `${verb} Let go to stop` : `${verb.replace(/\.$/, "")}. Let go to set down`, run,
        // The other hand is free for the tap.
        ...(d.target === "sink" && d.kept ? { alt: this.waterTapVerb(this.sinkTap), altKey: "E", run: () => this.turnWaterTap(this.sinkTap) } : {}) };
    }
    if (d.offBench) return { id: `drop-${d.id}`, obj: d.obj, key: "Careful", name, verb: d.kept ? "Past the edge of the bench: it cannot be set down there" : "Past the edge of the bench: let go here and it falls", run };
    const sd = d.setDown;
    if (!sd) return null;
    if ("blocked" in sd) return { id: `noroom-${d.id}`, obj: d.obj, key: "No room", name, verb: d.kept ? heldReason(sd.blocked) : sd.blocked, run };
    return {
      id: `set-${d.id}-${sd.place}`,
      obj: sd.place === "hotplate" ? this.hotplate : sd.place === "tripod" ? this.tripod : sd.place === "bath" ? this.bath : d.obj,
      key: "Set down",
      name: sd.place === "hotplate" ? "Hot plate" : sd.place === "tripod" ? "Tripod and gauze" : sd.place === "bath" ? "Water bath" : d.id === "flask" ? "Under the burette" : "Bench",
      verb: d.follow ? `Click to stand the ${name.toLowerCase()} here` : d.kept ? `Set the ${name.toLowerCase()} down to stand it here` : `Let go to stand the ${name.toLowerCase()} here`,
      run,
    };
  }

  /* ---------- Stage B2: a glass kept in the hand between presses ---------- */

  /** What is in the hand, if it is being kept there. */
  readonly hand = new Hand(() => this.onHandChange());
  /** Main shows or hides the bar for what is held. */
  onHandChange: () => void = () => {};
  /** The learner's setting: a tap picks glassware up, and letting go keeps hold of it. */
  keepHolding = false;
  /** Main says whether nothing else is in the hand (a reagent, a pipette, a cylinder). */
  handsEmpty: () => boolean = () => false;
  /** Main says whether a bottle may go into the hand: a selected reagent is no obstacle to picking up another. */
  canTakeBottle: () => boolean = () => false;
  /** A vessel was picked up by a tap or a key: work in it. */
  onVesselPicked: (id: VesselId) => void = () => {};
  /** A tap or key that cannot be done now, with the reason. */
  onHeldRefused: (why: string) => void = () => {};
  private keyFocus: THREE.Object3D | null = null;
  private touched: { obj: THREE.Object3D; until: number } | null = null;

  /** Is this vessel off its place, in the learner's hand (or on its way back)? */
  inHand(id: VesselId): boolean {
    return this.vesselDrag?.id === id;
  }

  /** The kept vessel, or null. */
  private get kept(): NonNullable<typeof this.vesselDrag> | null {
    return this.hand.thing && this.vesselDrag?.kept ? this.vesselDrag : null;
  }

  /** Lift a vessel and keep it in the hand. */
  pickUpVessel(id: VesselId, follow = false): boolean {
    if (this.hand.thing || this.mode !== "bench" || !this.inScene(id)) return false;
    if (this.vesselDrag || this.kitDrag || this.bottleDrag || this.reagent || this.busy || !shown(this.liftObject(id))) return false;
    const gesture = this.grabVessel(id);
    if (gesture.start!({ y: 0 } as PointerSample) === false) return false;
    const d = this.vesselDrag!;
    d.kept = true;
    d.follow = follow;
    this.scroll.reset();
    // Straight up by a hand's height; out of its clamp or rack, a little towards the learner too.
    const at = this.root.worldToLocal(d.obj.getWorldPosition(new THREE.Vector3()));
    const l = this.local(at);
    if (id !== "beaker") l.z = Math.min(this.benches.activeDef.surface.maxZ - 0.05, l.z + 0.5);
    const p = this.rootOf(l);
    d.carry.set(p.x, at.y + 0.45, p.z);
    this.hoverFocus = this.keyFocus = null;
    this.hand.take({
      name: this.vesselName(id),
      setDown: () => this.setDownKept(d),
      putBack: () => {
        if (this.vesselDrag === d) gesture.cancel!("abort");
      },
      level: () => {
        if (this.vesselDrag !== d || d.releasing) return;
        this.endVesselPour(d);
        d.keyTilt = 0;
        d.levelling = true;
        this.onHandChange(); // it may be empty now
      },
    });
    return true;
  }

  /** Stand the kept vessel where it is being held; the reason if it cannot stand there. */
  private setDownKept(d: NonNullable<typeof this.vesselDrag>): string | null {
    this.endVesselPour(d);
    const sd = d.target ? null : d.setDown;
    if (sd && "blocked" in sd) return heldReason(sd.blocked);
    if (sd && "place" in sd) return this.trySetDown(d, sd) ? null : `The ${this.glass.name(d.id)} cannot go there.`;
    // Over a mouth, or not carried anywhere yet: it goes back to its own place.
    d.releasing = 0.0001;
    d.releaseFrom = { pos: d.obj.position.clone(), tilt: d.tilt };
    d.target = null;
    this.hoverFocus = null;
    return null;
  }

  /** Set it down here, or say why not. */
  setDownHeld() {
    const why = this.hand.setDown();
    if (why) this.onHeldRefused(why);
  }

  /** Turn what is held about its upright axis, to read its label or scale. */
  turnHeld(degrees: number) {
    const d = this.kept;
    if (!d) return;
    d.obj.userData.spin = ((d.obj.userData.spin as number | undefined) ?? 0) + THREE.MathUtils.degToRad(degrees);
  }

  /** The slider: 0 is held just short of pouring, 1 is right over. Finer near the start, where it matters. */
  tiltHeld(fraction: number) {
    const d = this.kept;
    if (!d?.target) return;
    this.hand.beginTilt("slider");
    d.levelling = false;
    const rest = this.restTilt(d);
    d.tilt = Math.max(rest, rest + fraction * fraction * (1.75 - rest));
  }

  levelHeld() {
    this.hand.endTilt("slider");
  }

  /** What the bar shows: the vessel, the mouth it is over, and everywhere it can be taken. */
  heldView(): { name: string; over: string | null; places: { id: string; label: string }[] } | null {
    const d = this.kept;
    if (!d || d.follow) return null; // by mouse it is all done with the hand: no bar
    const places = this.pourTargets(d.id).map((t) => ({ id: t as string, label: `Over the ${this.targetName(t).toLowerCase()}` }));
    if (d.id === "beaker" || d.id === "flask") {
      for (const [place, o, label] of [["hotplate", this.hotplate, "On the hot plate"], ["tripod", this.tripod, "On the tripod"], ["bath", this.bath, "In the water bath"]] as const) {
        if (shown(o) && !(place === "tripod" && d.id === "flask") && !this.vesselStandingOn(o)) places.push({ id: `place:${place}`, label });
      }
    }
    return { name: this.vesselName(d.id), over: d.target ? this.targetName(d.target) : null, places };
  }

  /** The bar's "Move to" list. */
  moveHeldTo(id: string) {
    const d = this.kept;
    if (!d) return;
    if (id.startsWith("place:")) return this.standOn(d, id === "place:hotplate" ? this.hotplate : id === "place:tripod" ? this.tripod : this.bath);
    const t = this.pourTargets(d.id).find((x) => x === id);
    if (t) this.takeOver(d, t);
  }

  private takeOver(d: NonNullable<typeof this.vesselDrag>, t: PourTarget) {
    if (d.target === t) return;
    this.endVesselPour(d);
    this.holdOver(d, t);
    this.bringIntoView(t);
    this.onHandChange();
  }

  /** On a narrow screen the other glass may be off to the side: move the view along to it. */
  private bringIntoView(t: PourTarget) {
    const at = this.targetScreen(t);
    const r = this.renderer.domElement.getBoundingClientRect();
    const room = Math.min(90, r.width * 0.15);
    if (at && at.x > r.left + room && at.x < r.right - room && at.y > r.top + 120 && at.y < r.bottom - 150) return;
    const to = this.root.localToWorld(this.targetMouth(t).pos.clone());
    const by = new THREE.Vector3(to.x - this.controls.target.x, 0, to.z - this.controls.target.z);
    this.startTween(this.camera.position.clone().add(by), this.controls.target.clone().add(by));
  }

  private standOn(d: NonNullable<typeof this.vesselDrag>, heater: THREE.Object3D) {
    this.endVesselPour(d);
    this.holdOver(d, null);
    this.carryTo(d, heater.position.clone().setY(0));
    // On an empty heater, or not at all: never on the bench beside it.
    if (!d.setDown || !("place" in d.setDown) || d.setDown.place === "bench") {
      this.onHeldRefused(`The ${this.glass.name(d.id)} cannot stand there.`);
      this.onHandChange();
      return;
    }
    this.setDownHeld();
    this.onHandChange();
  }

  /** Carry the kept vessel over a point of the bench; past the edge it stays where it is. */
  private carryKept(d: NonNullable<typeof this.vesselDrag>, ground: THREE.Vector3): boolean {
    const was = { carry: d.carry.clone(), setDown: d.setDown };
    this.carryTo(d, ground);
    if (!d.offBench) return true;
    d.offBench = false;
    d.carry.copy(was.carry);
    d.setDown = was.setDown;
    return false;
  }

  /** What a press lands on, for a hand that is already holding something. */
  private heldHit(d: NonNullable<typeof this.vesselDrag>, hit: THREE.Object3D | null, p: Point): { on: TapOn; target?: PourTarget; heater?: THREE.Object3D; ground?: THREE.Vector3 } {
    if (hit) {
      const heater = [this.hotplate, this.tripod, this.bath, this.burner].find((o) => o === hit);
      const t = this.targetOf(hit);
      const vessel = this.vesselStandingOn(hit) ?? (t?.kind === "vessel" ? t.id : null);
      if (vessel === d.id && t?.kind === "vessel") return { on: "self" };
      if (vessel && vessel !== d.id) return { on: "vessel", target: vessel };
      if (hit.userData.info === "waste") return { on: "drain", target: "waste" };
      if (heater) return { on: "heater", heater: heater === this.burner && shown(this.tripod) ? this.tripod : heater };
      return { on: "other" };
    }
    const ground = this.groundPoint(p, new THREE.Plane(), new THREE.Vector3());
    if (ground) {
      const l = this.local(ground);
      if (this.benches.activeDef.exclusions.some((x) => l.x > x.minX && l.x < x.maxX && l.z > x.minZ && l.z < x.maxZ)) return { on: "drain", target: "sink" };
    }
    return { on: "bench", ground: ground ?? undefined };
  }

  /** A tap while something is held (see `heldTap` for the rule). */
  private tapHolding(d: NonNullable<typeof this.vesselDrag>, hit: THREE.Object3D | null, p: Point) {
    const h = this.heldHit(d, hit, p);
    const name = this.glass.name(d.id);
    const { act, why } = heldTap(h.on, { name, empty: this.nothingToPour(d.id) });
    if (act === "refuse") return this.onHeldRefused(why!);
    if (act === "hold-over") {
      if (!this.pourTargets(d.id).includes(h.target!)) return this.onHeldRefused("You cannot pour into that now.");
      return this.takeOver(d, h.target!);
    }
    if (act === "stand-on") return this.standOn(d, h.heater!);
    if (h.on === "bench") {
      if (d.id !== "beaker") {
        // The flask lives in its clamp and a tube in its rack: they do not stand on the bare bench.
        this.onHeldRefused(this.extra(d.id) ? `The ${name} has its own place on the bench, so it went back.` : d.id === "flask" ? "The conical flask stands in its clamp or on a heater, so it went back." : "A test tube stands in its rack, so it went back.");
        this.hand.putBack();
        return;
      }
      if (d.target) {
        this.endVesselPour(d);
        this.holdOver(d, null);
      }
      if (!h.ground || !this.carryKept(d, h.ground)) {
        this.onHandChange();
        return this.onHeldRefused("That is past the edge of the bench. Tap a clear spot on the worktop.");
      }
      this.onHandChange();
    }
    this.setDownHeld();
  }

  /** A press while something is held: it works what is in the hand, or turns the view. Nothing else. */
  private claimHolding(d: NonNullable<typeof this.vesselDrag>, p: PointerSample): Gesture {
    const hit = this.pick(p);
    if (hit?.userData.ppe) return { owner: "camera", tap: () => this.tapTarget(hit, p), start: () => void (this.hoverFocus = null) };
    const h = this.heldHit(d, hit, p);
    // The tap is worked with the other hand: what is held stays as it is.
    // (Held over the sink, it hangs in front of the tap: a tap there is for the tap. Sliding still pours.)
    const water = this.waterTapUnder(p, d.follow || d.target === "sink" ? d.obj : undefined);
    const tap = () => (water ? this.turnWaterTap(water) : this.tapHolding(d, hit, p));
    // On the glass itself (or the mouth it is over): move it or tip it for as long as the press lasts.
    if (!(d.follow && d.target) && h.on !== "self" && !(d.target && h.target === d.target)) return { owner: "camera", tap, start: () => void (this.hoverFocus = null) };
    const inner = this.grabVessel(d.id);
    // The press may land anywhere on the glass. Measure the hand's movement from the mouth it is
    // over, or from the point of the bench below it, so that nothing jumps when the press begins.
    const base = d.target ? this.targetScreen(d.target) : this.rootScreen(new THREE.Vector3(d.carry.x, 0, d.carry.z));
    const by = base ? { x: base.x - p.x, y: base.y + (d.target ? 40 : 0) - p.y } : { x: 0, y: 0 };
    return {
      owner: "object",
      // By mouse, a click over a mouth only stops a pour that was tipped by scrolling.
      tap: water ? tap : d.follow && d.target ? () => this.levelScroll() : h.on === "self" ? tap : undefined,
      start: (at) => {
        d.lastY = at.y + by.y;
        d.levelling = false;
        this.hand.beginTilt("press");
      },
      drag: (at) => {
        const was = d.target;
        const over = { carry: d.carry.clone(), setDown: d.setDown };
        inner.drag!({ ...at, x: at.x + by.x, y: at.y + by.y });
        if (d.offBench) {
          // A glass being kept is never let fall: it stops at the edge.
          d.offBench = false;
          if (over.carry.lengthSq()) d.carry.copy(over.carry);
          d.setDown = over.setDown;
        }
        if (d.target !== was) this.onHandChange();
      },
      wheel: (dy) => this.wheelHolding(dy),
      release: () => {
        this.hoverFocus = d.follow ? this.heldFocus(d) : null;
        this.hand.endTilt("press");
      },
      cancel: () => void this.hand.putBack(),
    };
  }

  /** The mouse is over the lab with something held: say what a click would do, and show where it would stand. */
  private hoverHolding(d: NonNullable<typeof this.vesselDrag>, p: PointerSample) {
    const hit = this.pick(p);
    d.preview = null;
    if (hit?.userData.ppe) {
      this.hoverFocus = this.gearFocus(hit, "Click");
      this.renderer.domElement.style.cursor = "pointer";
      return;
    }
    const h = this.heldHit(d, hit, p);
    const run = () => this.tapHolding(d, hit, p);
    const name = this.vesselName(d.id);
    const say = (obj: THREE.Object3D, title: string, verb: string): Focus => ({ id: `kept-${h.on}-${title}-${verb}`, obj, key: "Click", name: title, verb, run });
    if (h.on === "bench") {
      const sd = d.id === "beaker" && h.ground ? this.setDownAt(d, h.ground) : null;
      const onTop = !!h.ground && (() => {
        const l = this.local(h.ground!);
        const f = this.benches.activeDef.surface;
        return l.x >= f.minX && l.x <= f.maxX && l.z >= f.minZ && l.z <= f.maxZ;
      })();
      if (sd && onTop) d.preview = { at: "place" in sd ? sd.at.clone().setY(0) : h.ground!, ok: "place" in sd };
      this.hoverFocus = sd && onTop ? say(this.spot?.group ?? d.obj, name, "place" in sd ? "Set it down here" : heldReason(sd.blocked)) : null;
    } else if (h.on === "self") this.hoverFocus = say(d.obj, name, d.target ? "Press and slide up to pour" : "Set it down");
    else if (h.target && d.target === h.target) this.hoverFocus = say(this.targetObject(h.target), this.targetName(h.target), "Press and slide up to pour");
    else if (h.target) this.hoverFocus = say(this.targetObject(h.target), this.targetName(h.target), this.nothingToPour(d.id) ? `The ${name.toLowerCase()} is empty` : `Hold the ${name.toLowerCase()} over it`);
    else if (h.heater) this.hoverFocus = say(h.heater, h.heater === this.hotplate ? "Hot plate" : h.heater === this.bath ? "Water bath" : "Tripod and gauze", `Stand the ${name.toLowerCase()} here`);
    else this.hoverFocus = null;
    this.renderer.domElement.style.cursor = this.hoverFocus ? "pointer" : "grab";
  }

  /* ----- by keyboard: the same steps, through the same rules ----- */

  /** Things on this bench that can be used, from left to right on screen. */
  private benchThings(): THREE.Object3D[] {
    const objs: THREE.Object3D[] = [
      this.beaker, this.burner, this.rig.flask, ...this.rack.slots, ...[...this.bodies.values()].map((b) => b.object), this.hotplate, this.bath,
      ...this.toolRest.values(), ...this.stations.values(), ...this.bottles.values(), this.wasteCan, this.waterTaps.hit(this.sinkTap)!,
    ];
    this.rig.group.traverse((o) => void ((o.userData.buretteTap || o.userData.buretteTube) && objs.push(o)));
    const w = this.renderer.domElement.getBoundingClientRect();
    const seen = new Set<string>();
    // Only the parts that can be seen: hidden ones (steam, bubbles) lie far from the glass and would put it off screen.
    const seenBox = (o: THREE.Object3D) => {
      const box = new THREE.Box3();
      o.updateWorldMatrix(true, true);
      o.traverseVisible((m) => {
        const g = (m as THREE.Mesh).isMesh ? (m as THREE.Mesh).geometry : null;
        if (!g) return;
        if (!g.boundingBox) g.computeBoundingBox();
        box.union(g.boundingBox!.clone().applyMatrix4(m.matrixWorld));
      });
      return box;
    };
    const inView = (o: THREE.Object3D) => {
      const at = seenBox(o).getCenter(new THREE.Vector3()).project(this.camera);
      return at.z < 1 && Math.abs(at.x) < 1 && Math.abs(at.y) < 1;
    };
    return objs
      .filter((o) => shown(o) && this.benchFocus(o))
      .map((o) => ({ o, at: seenBox(o).getCenter(new THREE.Vector3()).project(this.camera) }))
      .filter(({ at }) => at.z < 1 && Math.abs(at.x) < 1 && Math.abs(at.y) < 1 && w.width > 0)
      .sort((a, b) => a.at.x - b.at.x)
      .map(({ o }) => o)
      .filter((o) => {
        const id = JSON.stringify(this.targetOf(o));
        return !seen.has(id) && !!seen.add(id);
      })
      // The gear on the wall comes last: one step back from the first thing on the bench.
      .concat(this.gear.hits.filter(inView));
  }

  private stepFocus(by: 1 | -1) {
    const all = this.benchThings();
    if (!all.length) return;
    const i = this.keyFocus ? all.indexOf(this.keyFocus) : -1;
    this.keyFocus = all[i < 0 ? (by > 0 ? 0 : all.length - 1) : (i + by + all.length) % all.length];
    this.hoverFocus = null;
  }

  /** The keys for handling things at the bench. True if the key was used. */
  private handleKey(intent: KeyIntent, fine: boolean): boolean {
    const d = this.kept;
    if (intent === "open") {
      const o = this.reagent?.id ?? ((this.keyFocus ?? this.ix.focus?.obj)?.userData.itemId as string | undefined);
      return o ? (this.toggleCap(o), true) : false;
    }
    if (this.hand.thing && !d) {
      // A reagent in the hand by mouse: Space puts it back, as Esc does; the arrows have nothing to move.
      if (intent === "hold") return this.hand.putBack(), true;
      return ["left", "right", "nearer", "further", "tilt-more", "tilt-less"].includes(intent);
    }
    const dir = { left: [-1, 0], right: [1, 0], nearer: [0, 1], further: [0, -1] }[intent as string];
    if (dir) {
      if (!d) {
        if (dir[0]) this.stepFocus(dir[0] as 1 | -1);
        return !!dir[0];
      }
      if (d.target) {
        // Away from the mouth first, towards the learner, then on from there.
        const l = this.local(this.targetMouth(d.target).pos);
        this.endVesselPour(d);
        this.holdOver(d, null);
        l.z += 0.7;
        this.carryKept(d, this.rootOf(l));
        this.onHandChange();
        return true;
      }
      const step = (fine ? 0.005 : 0.02) / S; // 5 mm or 2 cm
      const l = this.local(d.carry);
      l.x += dir[0] * step;
      l.z += dir[1] * step;
      if (!this.carryKept(d, this.rootOf(l))) this.onHeldRefused("That is the edge of the bench.");
      this.hoverFocus = this.heldFocus(d);
      return true;
    }
    if (intent === "hold") {
      if (d) return this.setDownHeld(), true;
      const f = this.ix.focus;
      if (!f) return false;
      const o = this.keyFocus ?? f.obj;
      const t = this.targetOf(o);
      if (t?.kind === "vessel" && this.handsEmpty()) {
        if (this.pickUpVessel(t.id)) this.onVesselPicked(t.id);
      } else f.run();
      return true;
    }
    if (intent === "tilt-more" || intent === "tilt-less") {
      if (!d?.target) return false;
      d.levelling = false;
      d.keyTilt = intent === "tilt-more" ? 1 : -1;
      this.hand.beginTilt("key");
      return true;
    }
    return false;
  }

  private wheelIdle = 0;
  private scroll = new ScrollTilt();
  /**
   * Scrolling tips what is held over a mouth, and it stays as far over as it was tipped: a touchpad
   * has no button to hold. It comes level when it is scrolled back, clicked or moved away, or when
   * the learner has not touched anything for a few seconds.
   */
  private wheelHolding(deltaY: number): boolean {
    const d = this.kept ?? this.reagent;
    if (!d?.target || (this.gestures.owner && this.gestures.owner !== "object")) return false;
    d.levelling = false;
    this.hand.beginTilt("wheel");
    if ("style" in d && d.style !== "pour") {
      this.squeezeOnce(d);
      return true;
    }
    d.tilt = this.scroll.turn(d.tilt, "style" in d ? this.reagentRest(d) : this.restTilt(d), deltaY);
    this.keepAwake();
    return true;
  }

  private keepAwake() {
    clearTimeout(this.wheelIdle);
    this.wheelIdle = window.setTimeout(() => this.levelScroll(), 3000);
  }

  private levelScroll() {
    clearTimeout(this.wheelIdle);
    this.hand.endTilt("wheel");
  }

  /* ---------- by mouse or touchpad: in the hand means under the pointer ---------- */

  /** The mouth nearest the pointer. It takes a clear move away to leave one, so tipping is steady. */
  private mouthNear<T extends PourTarget>(over: T | null, candidates: T[], p: Point): T | null {
    let best: T | null = null;
    let bestD = 100;
    for (const id of candidates) {
      const at = this.targetScreen(id);
      if (!at) continue;
      const dist = Math.hypot(at.x - p.x, at.y - p.y) - (id === over ? 45 : 0);
      if (dist < bestD) {
        bestD = dist;
        best = id;
      }
    }
    return best;
  }

  /** A glass in the hand goes where the pointer goes. */
  private followPointer(d: NonNullable<typeof this.vesselDrag>, p: PointerSample) {
    const ground = this.groundPoint(p, new THREE.Plane(), new THREE.Vector3());
    const under = !d.target && ground ? this.setDownAt(d, ground) : null;
    const onHeater = !!under && "place" in under && under.place !== "bench";
    const t = onHeater ? null : this.mouthNear(d.target, this.pourTargets(d.id), p);
    if (t !== d.target) {
      this.levelScroll();
      this.scroll.reset();
      this.endVesselPour(d);
      this.holdOver(d, t);
    } else if (this.hand.isTilting) this.keepAwake();
    if (!t && ground) this.carryKept(d, ground);
    const water = this.waterTapUnder(p, d.obj);
    this.hoverFocus = water ? this.waterTapFocus(water) : this.heldFocus(d);
    this.renderer.domElement.style.cursor = "grabbing";
  }

  /** Press on a glass or a bottle and move: it is in the hand from there. Let go over a mouth and it stays in the hand. */
  private grabByHand(hit: THREE.Object3D, t: BenchTarget | null, p: PointerSample): Gesture | null {
    if (p.kind === "touch" || !tapPicksUp({ keepHolding: this.keepHolding, handsEmpty: t?.kind === "item" ? this.canTakeBottle() : this.handsEmpty() })) return null;
    const vessel = this.vesselStandingOn(hit) ?? (t?.kind === "vessel" ? t.id : null);
    if (vessel && shown(this.liftObject(vessel))) {
      let inner: Gesture | null = null;
      return {
        owner: "object",
        start: (at) => {
          if (!this.pickUpVessel(vessel, true)) return false;
          this.onVesselPicked(vessel);
          inner = this.grabVessel(vessel);
          this.vesselDrag!.lastY = at.y;
          this.hand.beginTilt("press");
        },
        drag: (at) => inner!.drag!(at),
        release: (at) => {
          const d = this.kept;
          if (!d) return;
          if (d.offBench) {
            // Really let go of, past the edge of the bench: it falls.
            this.hand.dropped();
            return inner!.release!(at);
          }
          this.hand.endTilt("press");
          if (!d.target) this.tapHolding(d, null, at);
        },
        cancel: () => void this.hand.putBack(),
      };
    }
    if (t?.kind !== "item") return null;
    const id = t.id;
    return {
      owner: "object",
      start: (at) => {
        if (!this.pickUpReagent(id)) return false;
        if (this.reagent) this.reagent.lastY = at.y;
        this.hand.beginTilt("press");
      },
      drag: (at) => (this.reagent ? this.dragReagent(this.reagent, at) : this.toolGesture?.drag?.(at)),
      release: () => {
        this.hand.endTilt("press");
        if (this.reagent ? !this.reagent.target : !this.bottleDrag?.target) this.hand.putBack();
        else if (!this.reagent) this.dropScoop();
      },
      cancel: () => void this.hand.putBack(),
    };
  }

  /* ---------- a reagent bottle in the hand ---------- */

  private reagent: HeldReagent | null = null;
  private toolGesture: Gesture | null = null;
  private drops: { m: THREE.Mesh; v: number; floor: number; land: () => void }[] = [];

  /** Main says whether this reagent may be picked up (it then counts as the one in use), and hears when it is put down. */
  onReagentPicked: (id: string) => boolean = () => false;
  onReagentDown: (id: string) => void = () => {};
  /** Liquid from a bottle reaches a vessel. Returns false if it was stopped (no goggles, a flame, hot glass). */
  onReagentPour: (id: string, into: VesselId, ml: number) => boolean = () => false;
  onReagentPourEnd: () => void = () => {};
  /** A solid held over a vessel is dropped in. */
  onScoopDrop: (id: string, into: VesselId) => boolean = () => false;
  onCap: (id: string, open: boolean) => void = () => {};

  private styleOf(id: string): Dispense {
    const info = this.itemInfo.get(id);
    return info ? dispenseOf(info.kind, recordFor(info)?.container.container_type) : "pour";
  }

  /** The inside of a bottle, from its model: a body, a shoulder and a neck. */
  private bottleInside(g: THREE.Group): { inside: Profile; vol: number } {
    const body = g.getObjectByName("body") as THREE.Mesh | undefined;
    const contents = g.getObjectByName("contents") as THREE.Mesh | undefined;
    const cap = this.capOf(g.userData.itemId);
    const size = (m?: THREE.Mesh) => {
      if (!m?.geometry) return null;
      m.geometry.computeBoundingBox();
      return m.geometry.boundingBox;
    };
    const b = size(body);
    const H = b ? b.max.y : ((g.userData.height as number | undefined) ?? 0.6) / MODEL_SCALE;
    const R = (b ? b.max.x : 0.036) - 0.0015;
    const neck = Math.max(0.006, Math.min(R, ((size(cap)?.max.x ?? 0.016) - 0.0025) * 0.85));
    const shoulder = H * 0.72;
    const inside: Profile = { r: (y) => (y < shoulder ? R : y > H * 0.86 ? neck : R + ((neck - R) * (y - shoulder)) / (H * 0.14)), y0: 0.002, y1: H, mouthR: neck };
    const level = Math.min(size(contents)?.max.y ?? H * 0.65, H * 0.8);
    return { inside, vol: volumeBelow(inside, 0, level) * 1e6 };
  }

  /** Pick a reagent up with the hand: a bottle to pour, squeeze or drip from, or a portion of solid on its tool. */
  pickUpReagent(id: string): boolean {
    const g = this.bottles.get(id);
    if (!g || !shown(g) || this.hand.thing || this.vesselDrag || this.kitDrag || this.bottleDrag || this.reagent || this.busy) return false;
    const style = this.styleOf(id);
    const name = this.itemNames.get(id) ?? id;
    if (style === "scoop" && !this.isOpen(id)) {
      this.onHeldRefused(`Open the jar first: right-click it (or two-finger click, or press O).`);
      return false;
    }
    if (!this.onReagentPicked(id)) return false;
    this.scroll.reset();
    this.hoverFocus = this.keyFocus = null;
    if (style === "scoop") {
      const tool = this.grabBottle(id, g);
      tool.start!({ y: 0 } as PointerSample);
      this.toolGesture = tool;
      const done = () => {
        this.toolGesture = null;
        tool.cancel!("abort");
        this.onReagentDown(id);
      };
      this.hand.take({ name, setDown: () => (done(), null), putBack: done, level: () => {} });
      return true;
    }
    const at = g.position.clone();
    const b: HeldReagent = {
      id, g, style, ...this.bottleInside(g), target: null, tilt: 0, lastY: 0,
      carry: new THREE.Vector3(at.x, at.y + 0.18, Math.max(at.z, -0.35)), pending: 0, since: 0, rate: 0, squeeze: 0, nextDrop: 0, releasing: 0,
    };
    this.reagent = b;
    const home = () => {
      if (this.reagent !== b || b.releasing) return;
      this.endReagentPour(b);
      b.releasing = 0.0001;
      b.from = { pos: b.g.position.clone(), tilt: b.tilt };
      b.target = null;
      this.hoverFocus = null;
      this.onReagentDown(id);
    };
    this.hand.take({
      name,
      setDown: () => (home(), null),
      putBack: () => {
        b.pending = 0; // what had not reached the glass stays in the bottle
        home();
      },
      level: () => {
        if (this.reagent !== b || b.releasing) return;
        this.endReagentPour(b);
        b.levelling = true;
      },
    });
    return true;
  }

  private endReagentPour(b: HeldReagent) {
    this.flushReagent(b);
    b.squeeze = 0;
    b.nextDrop = 0;
    if (b.pouring) this.onReagentPourEnd();
    b.pouring = false;
  }

  private flushReagent(b: HeldReagent) {
    const ml = b.pending;
    b.pending = b.since = 0;
    if (b.target && ml > 0) this.giveReagent(b, b.target, ml);
  }

  private giveReagent(b: HeldReagent, into: VesselId, ml: number) {
    b.pouring = true;
    if (this.onReagentPour(b.id, into, ml)) {
      if (into === "flask") this.rig.swirlFlask();
      return;
    }
    // Stopped: upright at once, and the reason is on screen.
    b.pending = b.squeeze = 0;
    b.levelling = true;
    b.pouring = false;
    this.levelScroll();
  }

  /** The tilt at which a bottle is held over a mouth: just short of pouring, or as far as its nozzle needs. */
  private reagentRest(b: HeldReagent): number {
    if (!b.target) return 0;
    if (b.style === "drop") return 1.95;
    if (b.style === "squeeze") return 0.6;
    return Math.max(0, onsetTilt(b.inside, b.vol * 1e-6) - 0.05);
  }

  private reagentOver(b: HeldReagent, t: VesselId | null) {
    if (t === b.target) return;
    this.levelScroll();
    this.scroll.reset();
    this.endReagentPour(b);
    b.target = t;
    b.levelling = false;
    if (t && b.style === "pour") b.tilt = this.reagentRest(b);
  }

  private reagentTargets(): VesselId[] {
    return this.benchVessels().filter((v) => this.canPourInto(v));
  }

  private followReagent(b: HeldReagent, p: Point) {
    if (b.releasing) return;
    this.reagentOver(b, this.mouthNear(b.target, this.reagentTargets(), p));
    if (b.target && this.hand.isTilting) this.keepAwake();
    if (!b.target) this.carryReagent(b, p);
    this.reagentPrompt(b);
    const water = b.target ? null : this.waterTapUnder(p, b.g);
    if (water) this.hoverFocus = this.waterTapFocus(water);
  }

  /** Pressed and moving: over a mouth, sliding up tips it. */
  private dragReagent(b: HeldReagent, p: Point) {
    if (b.releasing) return;
    const was = b.target;
    this.reagentOver(b, this.mouthUnder(b.target, this.reagentTargets(), p, false));
    if (b.target && b.target === was && b.style === "pour") b.tilt = Math.min(1.75, Math.max(0, b.tilt + (b.lastY - p.y) * 0.0015));
    b.lastY = p.y;
    if (!b.target) this.carryReagent(b, p);
    this.reagentPrompt(b);
  }

  /** Under the pointer, above the bench; in front of the shelf it rises to where the pointer is. */
  private carryReagent(b: HeldReagent, p: Point) {
    this.ray(p);
    const o = this.root.worldToLocal(this.raycaster.ray.origin.clone());
    const e = this.root.worldToLocal(this.raycaster.ray.at(1, new THREE.Vector3()));
    const dir = e.sub(o);
    const lo = this.local(o);
    const l1 = this.local(o.clone().add(dir));
    const dz = l1.z - lo.z;
    const surf = this.benches.activeDef.surface;
    const front = Math.max(surf.minZ, -0.35);
    const toBench = dir.y < -1e-6 ? -o.y / dir.y : Infinity;
    const toShelf = dz < -1e-6 ? (front - lo.z) / dz : Infinity;
    const k = Math.min(toBench, toShelf);
    if (!Number.isFinite(k) || k <= 0) return;
    const at = o.clone().addScaledVector(dir, k);
    const l = this.local(at);
    l.x = Math.min(surf.maxX, Math.max(surf.minX, l.x));
    l.z = Math.min(surf.maxZ, Math.max(front, l.z));
    const r = this.rootOf(l);
    b.carry.set(r.x, Math.min(1.9, Math.max(0.25, at.y)), r.z);
  }

  private reagentPrompt(b: HeldReagent) {
    const name = this.itemNames.get(b.id) ?? b.id;
    const shut = hasCap(b.style) && !this.isOpen(b.id);
    const cap = hasCap(b.style) ? { alt: shut ? "Take the cap off" : "Put the cap on", altKey: "Right-click" } : {};
    const run = () => {};
    this.renderer.domElement.style.cursor = "grabbing";
    if (!b.target) {
      this.hoverFocus = { id: `reagent-${b.id}`, obj: b.g, key: "Click", name, verb: "Put it back. Move over glassware to use it", run, ...cap };
      return;
    }
    const live = `${this.vesselVolume(b.target).toFixed(1)} cm³`;
    this.hoverFocus = shut
      ? { id: `shut-${b.target}`, obj: this.vesselObject(b.target), key: "Closed", name, verb: "Nothing comes out with the cap on", run, ...cap }
      : {
          id: `reagent-${b.target}`,
          obj: this.vesselObject(b.target),
          key: b.style === "drop" ? "Click" : "Hold",
          name: this.vesselName(b.target),
          live,
          verb: b.style === "pour" ? "Slide up to pour, or scroll" : b.style === "drop" ? "One drop. Hold for more" : "Squeeze to run it in",
          run,
          ...cap,
        };
  }

  /** A press while a reagent is in the hand. */
  private claimReagent(p: PointerSample): Gesture {
    const b = this.reagent;
    const hit = this.pick(p);
    const t = hit && this.targetOf(hit);
    if (b?.target) {
      const base = this.targetScreen(b.target);
      const by = base ? { x: base.x - p.x, y: base.y + 40 - p.y } : { x: 0, y: 0 };
      const squeezing = b.style !== "pour";
      const begin = () => {
        b.lastY = p.y + by.y;
        b.levelling = false;
        this.hand.beginTilt("press");
      };
      if (squeezing) {
        // Squeezed from the moment it is pressed, for as long as it is pressed.
        begin();
        this.squeezeOnce(b);
        if (b.style === "squeeze") b.squeeze = Infinity;
        else b.nextDrop = 0.5;
        const end = () => this.hand.endTilt("press");
        return { owner: "object", tap: end, start: () => {}, release: end, cancel: () => void this.hand.putBack() };
      }
      return {
        owner: "object",
        tap: () => {
          if (this.hand.isTilting) this.levelScroll(); // a click stops a pour that was tipped by scrolling
        },
        start: begin,
        drag: (at) => this.dragReagent(b, { x: at.x + by.x, y: at.y + by.y }),
        wheel: (dy) => this.wheelHolding(dy),
        release: () => this.hand.endTilt("press"),
        cancel: () => void this.hand.putBack(),
      };
    }
    if (!b && this.bottleDrag?.target) return { owner: "operate", tap: () => this.dropScoop() };
    const water = this.waterTapUnder(p, b?.g ?? this.bottleDrag?.g);
    if (water) return { owner: "operate", tap: () => this.turnWaterTap(water) };
    // Other equipment that takes a reagent: the burette, the balance, the volumetric flask.
    if (t && t.kind !== "item" && t.kind !== "vessel") {
      const hold = this.canHold(t) ? { begin: () => this.benchHold(t, true), end: () => this.benchHold(t, false) } : undefined;
      if (hold || t.kind === "station" || t.kind === "buretteTube") {
        const shut = !!b && hasCap(b.style) && !this.isOpen(b.id) && t.kind !== "buretteTap";
        return { owner: "operate", hold, tap: () => (shut ? this.onHeldRefused("The cap is on: right-click (or two-finger click, or press O) to take it off.") : void this.benchTap(t)) };
      }
    }
    if (hit?.userData.ppe) return { owner: "operate", tap: () => this.tapTarget(hit, p) };
    const other = t?.kind === "item" && t.id !== b?.id && t.id !== this.bottleDrag?.itemId ? t.id : null;
    return {
      owner: "camera",
      start: () => void (this.hoverFocus = null),
      tap: () => {
        this.hand.setDown();
        if (other) this.nextReagent = other; // straight on to the next bottle, once this one is back
      },
    };
  }

  private nextReagent: string | null = null;
  /** Put this reagent in the hand as soon as the hand is free. */
  takeNext(id: string) {
    this.hand.putBack();
    this.nextReagent = id;
  }

  private dropScoop() {
    const d = this.bottleDrag;
    if (!d?.target) return;
    const { itemId, target } = d;
    // The tool goes on to the drop from where it is: only the hand is empty now.
    this.bottleDrag = null;
    this.hoverFocus = null;
    this.showPourGuide(d.g, null);
    this.toolGesture = null;
    this.hand.dropped();
    if (!this.onScoopDrop(itemId, target)) this.restTool(d.tool!);
  }

  /** One squeeze: a short jet from a wash bottle, or a drop from a dropper. */
  private squeezeOnce(b: HeldReagent) {
    if (!b.target || b.releasing) return;
    if (b.style === "squeeze") return void (b.squeeze = Math.max(b.squeeze, 0.25));
    if (this.drops.length > 3) return;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), new THREE.MeshStandardMaterial({ color: this.itemInfo.get(b.id)?.color ?? "#cfe6f5", roughness: 0.15 }));
    m.position.copy(this.lipOf(b));
    this.root.add(m);
    const into = b.target;
    this.drops.push({ m, v: 0, floor: this.surfaceRootY(into), land: () => {
      this.giveReagent(b, into, 0.05);
      if (this.hand.isTilting || !b.pouring) return;
      b.pouring = false; // the squeeze was over before the drop landed
      this.onReagentPourEnd();
    } });
  }

  private lipOf(b: HeldReagent): THREE.Vector3 {
    const H = (b.g.userData.height as number | undefined) ?? 0.6;
    const R = b.style === "pour" ? b.inside.mouthR * MODEL_SCALE : 0;
    const top = b.style === "pour" ? b.inside.y1 * MODEL_SCALE : H;
    const c = Math.cos(b.tilt);
    const sn = Math.sin(b.tilt);
    return new THREE.Vector3(-R * c - top * sn, -R * sn + top * c, 0).add(b.g.position);
  }

  private stepReagent(dt: number) {
    for (const d of [...this.drops]) {
      d.v += 9 * dt;
      d.m.position.y -= d.v * dt;
      if (d.m.position.y > d.floor) continue;
      this.root.remove(d.m);
      this.drops.splice(this.drops.indexOf(d), 1);
      d.land();
    }
    const b = this.reagent;
    if (!b) {
      if (this.nextReagent && !this.hand.thing && !this.busy) {
        const id = this.nextReagent;
        this.nextReagent = null;
        this.pickUpReagent(id);
      }
      return;
    }
    const g = b.g;
    if (b.releasing) {
      b.releasing += dt / 0.4;
      const x = Math.min(1, b.releasing);
      const e = x * x * (3 - 2 * x);
      const home = this.homes.get(b.id)!;
      g.position.lerpVectors(b.from!.pos, home, e);
      g.rotation.z = b.from!.tilt * (1 - e);
      if (x >= 1) this.reagent = null;
      return;
    }
    const rest = this.reagentRest(b);
    if (!b.target) {
      b.tilt *= Math.max(0, 1 - dt * 10);
      g.position.lerp(b.carry, Math.min(1, dt * 14));
      g.rotation.z = b.tilt;
      b.rate = 0;
      return;
    }
    if (b.levelling || b.style !== "pour") {
      b.tilt += (rest - b.tilt) * Math.min(1, dt * 10);
      if (Math.abs(b.tilt - rest) < 0.004) {
        b.tilt = rest;
        b.levelling = false;
      }
    }
    // Hold it so the lip is just above the middle of the glass's mouth.
    const m = this.targetMouth(b.target);
    g.position.set(0, 0, 0);
    const lip = this.lipOf(b);
    g.position.set(m.pos.x - lip.x, m.top + (isTube(b.target) ? 0.07 : 0.11) - lip.y, m.pos.z);
    g.rotation.z = b.tilt;
    const shut = hasCap(b.style) && !this.isOpen(b.id);
    if (b.style === "drop") {
      if (b.nextDrop > 0 && this.hand.isTilting && (b.nextDrop -= dt) <= 0) {
        this.squeezeOnce(b);
        b.nextDrop = 0.4;
      }
      return;
    }
    if (b.style === "squeeze") {
      b.rate = b.squeeze > 0 ? 4 : 0; // cm³/s from a squeezed wash bottle
      b.squeeze = Math.max(0, b.squeeze - dt);
    } else b.rate = shut || b.levelling ? 0 : weirRateMlS(b.inside, b.tilt, b.vol);
    if (b.rate > 0) {
      b.pending += b.rate * dt;
      b.since += dt;
      if (b.pending >= 0.5 || b.since >= 0.15) this.flushReagent(b);
    }
    if (b.rate > 0.05 && b.target) {
      const from = this.lipOf(b);
      const w = Math.min(2.2, Math.max(0.4, Math.sqrt(b.rate / 5)));
      this.stream.visible = true;
      this.stream.position.copy(from);
      this.stream.scale.set(w, Math.max(0.04, from.y - this.surfaceRootY(b.target)), w);
      this.stream.material.color.set(this.itemInfo.get(b.id)?.color ?? "#cfe6f5");
    }
    this.reagentPrompt(b);
  }

  /* ----- caps ----- */

  /** Caps that are off (or on their way): each lies beside its bottle's place until it is put back. */
  private caps = new Map<string, { cap: THREE.Mesh; model: THREE.Object3D; open: boolean; t: number; from: THREE.Vector3; turn: THREE.Quaternion }>();

  private capOf(id: string): THREE.Mesh | undefined {
    return this.caps.get(id)?.cap ?? (this.bottles.get(id)?.getObjectByName("cap") as THREE.Mesh | undefined);
  }

  /** A bottle with no separate cap (its model has not loaded) counts as open. */
  isOpen(id: string): boolean {
    return this.caps.get(id)?.open ?? !this.capOf(id);
  }

  toggleCap(id: string) {
    if (!hasCap(this.styleOf(id))) {
      this.onHeldRefused(this.styleOf(id) === "drop" ? "This is a dropper bottle: it has no cap to take off. Hold it over the glass and click for a drop." : "This is a wash bottle: hold it over the glass and press to squeeze it.");
      return;
    }
    const cap = this.capOf(id);
    if (!cap) return;
    const open = !this.isOpen(id);
    if (!open && this.reagent?.id === id) this.levelScroll();
    let c = this.caps.get(id);
    if (!c) {
      c = { cap, model: cap.parent!, open, t: 0, from: new THREE.Vector3(), turn: new THREE.Quaternion() };
      this.caps.set(id, c);
      this.root.attach(cap);
    }
    c.open = open;
    c.t = 0;
    c.from.copy(cap.position);
    c.turn.copy(cap.quaternion);
    this.onCap(id, open);
  }

  /** Put every cap back at once (the bench is being tidied, or a bottle is going away). */
  private closeCaps(only?: string) {
    for (const [id, c] of [...this.caps]) if (!only || id === only) this.seatCap(id, c);
  }

  private seatCap(id: string, c: { cap: THREE.Mesh; model: THREE.Object3D }) {
    c.model.add(c.cap);
    c.cap.position.set(0, 0, 0);
    c.cap.quaternion.identity();
    c.cap.scale.setScalar(1);
    this.caps.delete(id);
  }

  private stepCaps(dt: number) {
    for (const [id, c] of [...this.caps]) {
      if (c.t >= 1 && c.open) continue;
      c.t = Math.min(1, c.t + dt / 0.4);
      const e = c.t * c.t * (3 - 2 * c.t);
      const to = new THREE.Vector3();
      const turn = new THREE.Quaternion();
      if (c.open) {
        // Lying beside the bottle's place, on the same surface.
        const home = this.homes.get(id)!;
        c.cap.geometry.computeBoundingBox();
        const box = c.cap.geometry.boundingBox!;
        const r = ((this.bottleInside(this.bottles.get(id)!).inside.r(0.01) + box.max.x) * MODEL_SCALE) + 0.05;
        to.set(home.x + r, home.y - box.min.y * MODEL_SCALE, home.z + 0.08);
      } else {
        this.root.worldToLocal(c.model.getWorldPosition(to));
        c.model.getWorldQuaternion(turn);
      }
      c.cap.position.lerpVectors(c.from, to, e);
      c.cap.position.y += Math.sin(Math.PI * e) * 0.18; // up and over
      c.cap.quaternion.slerpQuaternions(c.turn, turn, e);
      if (c.t >= 1 && !c.open) this.seatCap(id, c);
    }
  }

  /* ----- where it would stand ----- */

  private spot: { group: THREE.Group; ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; mark: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; tick: THREE.Texture; cross: THREE.Texture } | null = null;

  /** A ring where the carried object would stand: blue with a tick, or amber with a cross. */
  private stepFootprint() {
    const d = this.vesselDrag;
    const k = this.kitDrag;
    let at: THREE.Vector3 | null = null;
    let ok = true;
    let r = 0;
    if (k) {
      at = k.obj.position;
      ok = k.ok;
      r = this.footprint(k.kit);
    } else if (d && !d.releasing && !d.target && !d.offBench) {
      r = this.footprint(d.id);
      if (d.preview) ({ at, ok } = d.preview);
      else if (d.setDown && "place" in d.setDown) at = d.setDown.at;
      else if (d.setDown) {
        at = d.carry;
        ok = false;
      }
    }
    if (!at) {
      if (this.spot) this.spot.group.visible = false;
      return;
    }
    const s = (this.spot ??= this.buildSpot());
    s.group.visible = true;
    s.group.position.set(at.x, 0.012, at.z);
    s.ring.scale.setScalar(r);
    s.ring.material.color.set(ok ? "#2f7fe0" : "#e08a00");
    s.mark.position.set(0, 0.004, r + 0.13);
    s.mark.material.map = ok ? s.tick : s.cross;
  }

  private buildSpot() {
    const sign = (text: string, color: string) => {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const g = c.getContext("2d")!;
      g.scale(2, 2);
      g.fillStyle = color;
      g.beginPath();
      g.arc(32, 32, 30, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#fff";
      g.font = "bold 44px system-ui, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, 32, 35);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return tex;
    };
    const tick = sign("✓", "#2f7fe0");
    const cross = sign("✕", "#e08a00");
    const flat = { transparent: true, depthTest: false, depthWrite: false, toneMapped: false } as const;
    const ring = new THREE.Mesh(softRing(0.96, 0.045, 0.09), new THREE.MeshBasicMaterial({ ...flat, vertexColors: true, side: THREE.DoubleSide, forceSinglePass: true }));
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), new THREE.MeshBasicMaterial({ ...flat, map: tick }));
    ring.rotation.x = mark.rotation.x = -Math.PI / 2;
    ring.renderOrder = mark.renderOrder = 9;
    const group = new THREE.Group();
    group.add(ring, mark);
    this.root.add(group);
    return { group, ring, mark, tick, cross };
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
  private kitDrag: { kit: MovableKit; obj: THREE.Object3D; from: THREE.Vector3; moved: boolean; ok: boolean; obstacles: THREE.Box3[] } | null = null;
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
    const skip = new Set<THREE.Object3D>([...ignore, this.activeRing, this.ring, this.stream, this.probes.ph, this.probes.cond, ...(this.spot ? [this.spot.group] : [])]);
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
    for (const box of this.waterTaps.sweeps()) out.push(box.applyMatrix4(inv));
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
  private groundPoint(p: Point, plane: THREE.Plane, hitPt: THREE.Vector3): THREE.Vector3 | null {
    plane.normal.set(0, 1, 0);
    plane.constant = -this.root.localToWorld(new THREE.Vector3(0, 0, 0)).y;
    this.ray(p);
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

  /** Which heater an object belongs to (the tripod goes with the burner). */
  private kitOf(hit: THREE.Object3D): MovableKit | null {
    for (let o: THREE.Object3D | null = hit; o; o = o.parent) {
      if (o === this.hotplate) return "hotplate";
      if (o === this.bath) return "bath";
      if (o === this.burner || o === this.tripod) return "burner";
    }
    return null;
  }

  /** Slide the hot plate, the Bunsen burner (with its tripod) or the water bath along the bench. */
  private grabKit(kit: MovableKit): Gesture {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPt = new THREE.Vector3();
    const slideBack = (d: NonNullable<typeof this.kitDrag>) => {
      this.kitReturn = { obj: d.obj, from: d.obj.position.clone(), to: d.from, t: 0 };
    };
    return {
      owner: "object",
      start: () => {
        const why = this.canMoveKit(kit);
        if (why) {
          this.onKitRefused(why);
          return false;
        }
        const obj = this.kitObject(kit);
        // Caught while still sliding back, or while being tidied: its place is where it was going.
        const tidying = this.tidyTweens.find((t) => t.obj === obj);
        const from = this.kitReturn?.obj === obj ? this.kitReturn.to : (tidying?.to ?? obj.position).clone();
        if (this.kitReturn?.obj === obj) this.kitReturn = null;
        this.tidyTweens = this.tidyTweens.filter((t) => t.obj !== obj);
        this.kitDrag = { kit, obj, from, moved: true, ok: true, obstacles: this.benchObstacles([obj, ...(kit === "burner" ? [this.tripod] : [])]) };
      },
      drag: (pt) => {
        const d = this.kitDrag;
        if (!d) return;
        plane.constant = -this.root.localToWorld(new THREE.Vector3()).y;
        this.ray(pt);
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
        this.renderer.domElement.style.cursor = "grabbing";
      },
      release: () => {
        const d = this.kitDrag;
        this.kitDrag = null;
        this.hoverFocus = null;
        if (!d) return;
        if (!d.ok) return slideBack(d);
        if (kit === "hotplate") this.hotplateHome.copy(d.obj.position);
        this.syncUnits();
        this.onKitMoved(kit, { x: d.obj.position.x, z: d.obj.position.z });
      },
      cancel: () => {
        const d = this.kitDrag;
        this.kitDrag = null;
        this.hoverFocus = null;
        if (d) slideBack(d);
      },
    };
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
      tex.anisotropy = 8;
      return { tex, g: c.getContext("2d")! };
    };
    // Air conditioner: a white casing with a louvre and a small display.
    const ac = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: "#f4f6f7", roughness: 0.45 });
    const body = new THREE.Mesh(block(0.92, 0.27, 0.2, 0, 0, 0, 0.022), white);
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
    const frame = new THREE.Mesh(block(0.66, 0.48, 0.04, 0, 0, 0, 0.012), new THREE.MeshStandardMaterial({ color: "#2f3a43", roughness: 0.5 }));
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
    if (out === STOPPED) {
      // As for a bottle: upright at once, with nothing poured, and the reason is on screen.
      d.pending = d.since = 0;
      d.levelling = true;
      this.levelScroll();
      return;
    }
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
        // It lands upright, whole and with what it holds, where it fell.
        const at = new THREE.Vector3(cur.x, floor, cur.z);
        d.obj.rotation.set(0, 0, 0);
        d.obj.position.copy(d.homePos);
        this.setHeld(d.id, false);
        this.layOnFloor(d.id, at);
        this.setVesselGone(d.id, true);
        this.stream.visible = false;
        const id = d.id;
        this.vesselDrag = null;
        this.onVesselFallen(id);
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
      if (d.keyTilt) d.tilt = Math.min(1.75, Math.max(0, d.tilt + d.keyTilt * 0.5 * dt));
      if (d.levelling) {
        const rest = this.restTilt(d);
        d.tilt += (rest - d.tilt) * Math.min(1, dt * 10);
        if (Math.abs(d.tilt - rest) < 0.004) {
          d.tilt = rest;
          d.levelling = false;
        }
      }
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
    d.rate = d.target && !d.releasing && !d.levelling ? weirRateMlS(this.realProfile(d.id), d.tilt, vol) : 0;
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
      const m = this.liquidMaterial(d.id);
      if (m) this.stream.material.color.copy(m.color);
      else this.stream.material.color.set("#cfe6f5");
    }
  }

  /* ---------- rubber bungs: visible while a vessel is stoppered, and blown out by pressure ---------- */

  private bungs = new Map<VesselId, THREE.Mesh>();
  private flying: { m: THREE.Mesh; vel: THREE.Vector3; spin: THREE.Vector3; t: number; landed: boolean }[] = [];

  /** Radius of a vessel's mouth, in bench (root) units. */
  private mouthR(id: VesselId): number {
    const b = this.extra(id);
    if (b) return b.inside.mouthR / S + 0.006;
    if (isTube(id)) return 0.008 / S + 0.006;
    if (id === "flask") return 0.018 / S;
    return BEAKER_R;
  }

  private makeBung(id: VesselId): THREE.Mesh {
    const r = this.mouthR(id);
    // A tapered rubber bung: wider at the top, so it sits in the neck rather than falling in.
    // A beaker has no neck, so it gets a flat cover instead.
    const flat = id === "beaker" || (!!this.extra(id) && !this.glass.type(id).stopper);
    const geo = flat
      ? new THREE.CylinderGeometry(r * 1.04, r * 1.04, 0.035, 40)
      : new THREE.CylinderGeometry(r * 1.18, r * 0.86, Math.max(0.05, r * 1.15), 24);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: flat ? 0x9aa7b2 : 0xa4472f, roughness: 0.85, transparent: true }));
    m.castShadow = true;
    m.userData.h = (geo.parameters as { height: number }).height;
    this.root.add(m);
    return m;
  }

  /** Show or remove the bung in a vessel's mouth (main keeps this in step with the engine's seal). */
  setStoppered(id: VesselId, on: boolean) {
    if (!this.inScene(id)) return;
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
    if (!this.inScene(id)) return;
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
    if (!this.inScene(into)) return Promise.resolve();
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
    const body = bunsenBody(0.2 * S, 0.57 * S, 0.045 * S);
    body.scale.setScalar(1 / S); // built in metres
    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.15, 0.09, 0), new THREE.Vector3(0.24, 0.088, 0), new THREE.Vector3(0.45, 0.03, -0.1), new THREE.Vector3(0.62, 0.028, -0.32), new THREE.Vector3(0.68, 0.028, -0.47),
    ]);
    const hose = ribbedHose(path, 0.0235, 60, plastic("#a8332a", 0.7), 6);
    // The far end is pushed onto a brass gas connector.
    const end = new THREE.Group();
    end.add(turned([[0.0145, 0], [0.0145, 0.03], [0.019, 0.034], [0.0145, 0.05], [0.0145, 0.062]], BRASS, 12));
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 6), BRASS);
    nut.position.y = 0.045;
    end.add(nut);
    end.position.set(0.677, 0.028, -0.463);
    end.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), path.getTangentAt(1));
    // Roaring blue flame, air hole open.
    this.flame.add(makeFlame("burner", 0.05, 0.26));
    this.burner.add(body, hose, end);
    fuse(this.burner);
    this.flame.position.y = 0.57;
    this.flame.visible = false;
    this.burner.add(this.flame);
    this.burner.position.set(1.2, 0, 0.55);
    this.burner.userData.isBurner = true;
    this.root.add(this.burner);
  }

  /** Fly the camera to a bottle's front label (true when a close-up started). */
  focusLabel(id: string): boolean {
    const g = this.bottles.get(id);
    if (!g || this.busy || this.mode !== "bench") return false;
    this.meniscusFocus = false;
    this.labels.read(this.labelOf(id) ?? null); // on its way while the camera flies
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
    this.labels.read(null);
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
  }

  /** Swap the stand-in for the real bottle model once it has loaded. */
  private loadModel(g: THREE.Group, ghost: THREE.Mesh, url: string): Promise<void> {
    return fetchModel(url).then((text) => loader.parseAsync(text, "")).then(
      (gltf) => {
        const model = gltf.scene;
        model.scale.setScalar(MODEL_SCALE);
        dressBottle(model, g);
        // Lumps of solid lie still in their bottle: one heap to draw, not one lump at a time.
        const lumps: THREE.Object3D[] = [];
        model.traverse((o) => void (/^chip_/.test(o.name) && lumps.push(o)));
        if (lumps.length > 1) {
          const heap = new THREE.Group();
          model.add(heap);
          for (const o of lumps) heap.attach(o);
          fuse(heap);
        }
        model.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(model); // measured before parenting: local height
        g.remove(ghost);
        g.add(model);
        this.wearLabel(g, model);
        g.userData.height = box.max.y;
        if (g.userData.itemId) this.bottleResized(`stock:${g.userData.itemId}`);
      },
      () => {
        // Keep the stand-in if the model cannot be fetched (e.g. opened from a file).
        (ghost.material as THREE.MeshStandardMaterial).opacity = 0.8;
      },
    );
  }

  /** The small label now; the full one when it is read close up (label-images.ts). */
  private wearLabel(g: THREE.Group, model: THREE.Object3D) {
    const texture = this.labelOf(g.userData.itemId);
    const label = model.getObjectByName("label") as THREE.Mesh | undefined;
    if (!texture || !label) return;
    label.geometry.computeBoundingBox();
    const b = label.geometry.boundingBox!;
    // The label's height is its true one, and it is 3.2 times as wide (wrapped round the bottle).
    this.labels.wear(label, texture, (b.max.y - b.min.y) * 3.2 * MODEL_SCALE * S);
  }

  private labelOf(id: string): string | undefined {
    return recordFor(this.itemInfo.get(id))?.label.texture;
  }

  /* ---------- one hand on the lab: what is under the first press owns the whole gesture ---------- */

  /** Every press on the 3D lab (Stage B1): see input/gestures.ts for the rules of ownership. */
  readonly gestures = new GestureController((p) => this.claim(p));

  /** The camera follows the pointer only at the bench, and never while the learner's hand is on something. */
  private freeCamera(allowed = true) {
    this.controls.enabled = allowed && this.mode === "bench" && !this.gestures.handsBusy;
  }

  /**
   * What is under a press, and what it does. The order is the order the hand meets things: broken
   * glass, then a part that is worked where it stands (a tap, a bottle pouring into a held
   * cylinder), then anything that can be picked up. All the rest, and empty space, is the camera's.
   */
  private claim(p: PointerSample): Gesture | null {
    const main = p.button === 0;
    if (this.mode === "walk") return main ? this.lookAround(p) : null;
    if (p.button === 2) {
      // The right button (or a two-finger click) takes a cap off, or puts it back.
      const id = this.reagent?.id ?? (this.pick(p)?.userData.itemId as string | undefined);
      if (id) return { owner: "operate", tap: () => this.toggleCap(id) };
    }
    if (!main) return { owner: "camera" };
    if (this.splintDrag?.done) {
      // Reaching for something else: the used splint goes in the bin now.
      this.splint.visible = false;
      this.splintDrag = null;
    }
    const fallen = this.fallenUnder(p);
    if (fallen) return { owner: "operate", tap: () => this.onFallenTap(fallen) };
    if (this.kept) return this.claimHolding(this.kept, p);
    if (this.hand.thing) return this.claimReagent(p);
    const hit = this.pick(p);
    const drain = this.toolDrain(hit, p);
    if (drain) return { owner: "operate", tap: () => void this.benchTap({ kind: "drain", to: drain }) };
    const spill = hit ? null : this.spillUnder(p);
    if (spill) return { owner: "camera", tap: () => this.onSpillTap(spill) };
    // Turning the view leaves behind whatever the mouse was over, so E does not act on it unseen.
    const start = () => void (this.hoverFocus = null);
    if (!hit) return { owner: "camera", start };
    const tap = () => this.tapTarget(hit, p);
    const t = this.targetOf(hit);
    if (t && this.canHold(t)) {
      return { owner: "operate", tap, hold: this.busy ? undefined : { begin: () => this.benchHold(t, true), end: () => this.benchHold(t, false) } };
    }
    const grab = this.grabByHand(hit, t, p) ?? this.grabUnder(hit, t);
    if (!grab) return { owner: "camera", tap, start };
    // One thing at a time: a pour is playing, or a glass is still on its way back to the bench
    // (which leaves the other hand free for a bottle).
    const occupied = this.busy || (!!this.vesselDrag && t?.kind !== "item");
    return occupied ? { owner: "object", tap, start: () => false } : { ...grab, tap };
  }

  /** How the thing under a press is picked up, or null if it stays where it is. */
  private grabUnder(hit: THREE.Object3D, t: BenchTarget | null): Gesture | null {
    const u = hit.userData;
    const bottle = u.itemId ? this.bottles.get(u.itemId) : undefined;
    if (bottle && shown(bottle)) return this.grabBottle(u.itemId, bottle);
    // A press on a heater with a vessel standing on it picks up the vessel, as a hand would.
    const vessel = this.vesselStandingOn(hit) ?? (t?.kind === "vessel" ? t.id : null);
    if (vessel && shown(this.liftObject(vessel))) return this.grabVessel(vessel);
    const kit = this.kitOf(hit);
    if (kit) return this.grabKit(kit);
    if (u.splints) return this.grabSplint();
    if (u.marker) return this.grabMarker();
    return null;
  }

  /** Walking: a drag turns the head, a tap uses what is in view or walks there. */
  private lookAround(first: PointerSample): Gesture {
    const el = this.renderer.domElement;
    // Desktop: the first click captures the mouse for free look, like a first-person game.
    const capturing = this.finePointer && first.kind === "mouse" && !this.locked;
    if (capturing) void Promise.resolve(el.requestPointerLock?.()).catch(() => {});
    const last = { x: first.x, y: first.y };
    /** With the mouse captured: act on what the reticle is on, or walk towards that spot. */
    const actOnReticle = () => {
      if (capturing) return; // this was the click that captured it
      if (this.ix.focus) return this.ix.focus.run();
      this.centreRay();
      this.walkAct(this.worldHit());
    };
    return {
      owner: "look",
      track: (p) => {
        if (this.locked) return this.walker.look(p.dx, p.dy);
        this.walker.look(p.x - last.x, p.y - last.y);
        last.x = p.x;
        last.y = p.y;
        el.style.cursor = "grabbing";
      },
      tap: (p) => {
        if (this.locked) return actOnReticle();
        this.ray(p);
        this.walkAct(this.worldHit());
      },
      release: () => {
        if (this.locked) actOnReticle();
      },
    };
  }

  /** The mouse is over the lab with nothing in hand: say what it is over. */
  private hover(p: PointerSample) {
    const el = this.renderer.domElement;
    if (this.locked) return this.walker.look(p.dx, p.dy);
    if (this.mode === "walk") {
      el.style.cursor = "crosshair";
      return;
    }
    if (p.dx || p.dy) this.keyFocus = null; // the mouse has taken over from the keys
    if (this.kept && !this.kept.follow && p.kind !== "touch") {
      // Picked up with the keyboard, and now the mouse moves: it is in that hand from here.
      this.kept.follow = true;
      this.kept.preview = null;
      this.onHandChange();
    }
    if (this.kept) return this.kept.follow ? this.followPointer(this.kept, p) : this.hoverHolding(this.kept, p);
    if (this.reagent) return this.followReagent(this.reagent, p);
    if (this.bottleDrag?.tool && this.hand.thing) return this.toolGesture?.drag?.(p);
    const hit = this.pick(p);
    const drain = this.toolDrain(hit, p);
    const spill = hit ? null : this.spillUnder(p);
    this.hoverFocus =
      p.kind !== "mouse" ? null
      : drain ? { id: `empty-${drain}`, obj: drain === "waste" ? this.wasteCan : this.targetObject("sink"), key: "Click", name: this.targetName(drain), verb: "Empty it in here", run: () => void this.benchTap({ kind: "drain", to: drain }) }
      : spill ? { id: spill, obj: this.spills.get(spill)!, key: "Click", name: "Spill", verb: "Wipe it up", run: () => this.onSpillTap(spill) }
      : hit ? this.benchFocus(hit)
      : null;
    el.style.cursor = hit || drain || spill ? "pointer" : "grab";
  }

  private bindInput() {
    const el = this.renderer.domElement;
    listenForGestures(el, this.gestures, {
      cameraMay: (allowed) => this.freeCamera(allowed),
      hover: (p) => this.hover(p),
      leave: () => {
        this.hoverFocus = null;
        if (this.vesselDrag) this.vesselDrag.preview = null;
      },
      lost: () => void this.hand.putBack(),
      wheel: (deltaY) => this.wheelHolding(deltaY),
    });
    document.addEventListener("pointerlockchange", () => {
      this.locked = document.pointerLockElement === el;
      this.host.classList.toggle("looking", this.locked);
      this.onLookLock(this.locked);
    });
    window.addEventListener("keydown", (e) => {
      if (isTyping(e.target) || this.gestures.handsBusy) return;
      const intent = keyIntent(e);
      const at = { mode: this.mode, handsBusy: false, holding: !!this.hand.thing, target: e.target, handled: e.defaultPrevented };
      if (!intent || !benchOwnsKey(intent, at)) return;
      if (!e.ctrlKey && !e.metaKey && this.mode === "bench" && this.handleKey(intent, e.shiftKey)) return e.preventDefault();
      const f = this.ix.focus;
      if (intent === "use" && f) {
        e.preventDefault();
        f.run();
      } else if (intent === "inspect" && f?.inspect) {
        e.preventDefault();
        f.inspect();
      } else if (intent === "stand-up" && this.mode === "bench") {
        e.preventDefault();
        this.setMode("walk");
      }
    });
    window.addEventListener("keyup", (e) => {
      const intent = keyIntent(e);
      if (intent !== "tilt-more" && intent !== "tilt-less") return;
      if (this.kept) this.kept.keyTilt = 0;
      this.hand.endTilt("key");
    });
  }

  /**
   * Drag-to-pour, the way a real bottle is handled: lift it off the bench, carry it over the
   * glass, tip it. The bottle follows the pointer at pouring height, leans towards the vessel
   * it is over, and a dashed line runs from its mouth to the vessel's mouth. A press that does
   * not move is still a tap, so tap-to-pick-up keeps working.
   */
  private grabBottle(id: string, g: THREE.Group): Gesture {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPt = new THREE.Vector3();
    const info = this.itemInfo.get(id);
    // A solid is never tipped from its jar: the spatula or forceps takes a portion and you carry that.
    const tool = info?.kind === "solid" ? toolFor(info) : undefined;
    const letGo = () => {
      const d = this.bottleDrag;
      this.bottleDrag = null;
      this.hoverFocus = null;
      if (d) this.showPourGuide(d.g, null);
      return d;
    };
    const putBack = (d: NonNullable<typeof this.bottleDrag>) => {
      if (d.tool) return this.restTool(d.tool);
      d.g.position.copy(this.homes.get(d.itemId)!);
      d.g.rotation.z = 0;
    };
    return {
      owner: "object",
      start: () => {
        this.bottleDrag = { itemId: id, g: tool ? this.tools[tool] : g, moved: true, target: null, tool };
        if (tool) this.loadTool(tool, info!);
      },
      drag: (p) => {
        const d = this.bottleDrag;
        if (!d) return;
        const home = d.tool ? new THREE.Vector3(0, 0, 0) : this.homes.get(d.itemId)!;
        // Carry the bottle on a level plane at bench height, lifted to pouring height.
        const parent = d.g.parent!;
        const benchWorld = parent.localToWorld(home.clone());
        plane.constant = -benchWorld.y;
        this.ray(p);
        if (!this.raycaster.ray.intersectPlane(plane, hitPt)) return;
        const local = parent.worldToLocal(hitPt.clone());
        d.g.position.set(local.x, home.y + 0.5, local.z);
        // The vessel it pours into is the one whose mouth is nearest the pointer on screen: that is
        // what the eye aims at. (The bench-plane point lies behind a tall vessel's mouth.)
        let best: VesselId | null = null;
        let bestD = 120; // px
        for (const id of this.benchVessels()) {
          if (!this.canPourInto(id)) continue;
          const at = this.vesselScreen(id);
          if (!at) continue;
          const dist = Math.hypot(at.x - p.x, at.y - p.y);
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
        this.renderer.domElement.style.cursor = "grabbing";
      },
      release: () => {
        const d = letGo();
        if (d && (!d.target || !this.onDragPour(d.itemId, d.target))) putBack(d);
      },
      cancel: () => {
        const d = letGo();
        if (d) putBack(d);
      },
    };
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
    const b = this.extra(to);
    const r = b ? Math.min(0.32, b.inside.mouthR / S + 0.06) : to === "beaker" ? 0.32 : isTube(to) ? 0.09 : 0.14;
    ring.scale.setScalar(r / 0.16);
  }

  /** The 3D object for a vessel, for framing it with the focus brackets. */
  private vesselObject(id: VesselId): THREE.Object3D {
    const b = this.extra(id);
    if (b) return b.object;
    if (id === "beaker") return this.beaker;
    if (id === "flask") return this.rig.flask;
    return this.rack.slots[Number(id.slice(4))] ?? this.rack.group;
  }

  /** True while the learner is holding a vessel (picked up, pouring, or being set down). */
  get holdingVessel(): boolean {
    return !!this.vesselDrag?.moved || !!this.bottleDrag?.moved || !!this.reagent || !!this.splintDrag?.moved || !!this.markerDrag?.moved;
  }

  /** True while a bottle is on its way into a vessel (the pour animation is playing). */
  get pouring(): boolean {
    return !!this.anim;
  }

  /** Where a vessel's mouth is on screen, for the readout pinned beside it. */
  vesselScreen(id: VesselId): { x: number; y: number } | null {
    if (!this.inScene(id)) return null;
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
      while (o && !o.userData.waterTap && !o.userData.ppe && !o.userData.stockId && !o.userData.apparatusId && !o.userData.info && !o.userData.analyser && !o.userData.myBench && !o.userData.workstationId && !o.userData.unit && !o.userData.floor && o !== this.root) o = o.parent;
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
    if (o.userData.waterTap) return this.walkToWaterTap(o.userData.waterTap);
    if (o === this.root || o.userData.myBench || o.userData.workstationId) return this.goToWorkstation(this.wsOfHit(o, point));
    if (o.userData.unit) {
      const ws = this.benches.ownerOf(o.userData.unit as string) ?? this.wsOfHit(this.root, point);
      return this.goToWorkstation(ws);
    }
    if (o.userData.ppe) {
      const k = o.userData.ppe as PPEKey;
      if (Math.hypot(STATION_AT.x - this.walker.x, BACK_WALL_FACE - this.walker.z) < REACH) return this.onGear(k);
      this.walker.glideTo(STATION_AT.x, BACK_WALL_FACE + 1.25, 0, () => this.onGear(k));
      return;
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
    if (o.userData.waterTap) return this.walker.room === "lab" ? this.waterTapFocus(o.userData.waterTap, "E") : null; // (not through a wall)
    if (o.userData.ppe) return this.gearFocus(o, "E");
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
    if (u.startsWith("stock:") && !this.modelled.has(u)) {
      // Only a stand-in is shown yet: go by the real container's size, so its place will fit it.
      const size = o.userData.real as NonNullable<ReturnType<typeof recordFor>>["container"]["dimensions_mm"];
      if (size) {
        const diam = Math.max(size.body_diameter, size.cap_diameter ?? 0) / 1000 / S;
        return { diam, h: size.height_with_cap / 1000 / S, hw: diam / 2, hd: diam / 2 };
      }
    }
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
    this.modelled.add(u);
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
    if (np) return this.putOnShelf(u, sh.ws, np.tier, np.x, true);
    // The shelf is full: the reagent tray, rather than standing in its neighbour.
    const at = lay.reagentTray.find((p) => !this.benches.check(sh.ws, p, m.diam / 2, [u]));
    const g = this.bottles.get(u.slice(6));
    if (!at || !g) return;
    this.releaseStockPlace(u);
    const p = this.rootOf(at, 0, sh.ws);
    this.homes.set(u.slice(6), p.clone());
    this.benches.assign(u, sh.ws, at, m.diam / 2);
    this.tween(g, p);
  }

  /** Stock bottles whose own model has arrived (until then a stand-in is shown). */
  private readonly modelled = new Set<string>();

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
    if (!this.reagent) this.closeCaps();
    const def = this.benches.activeDef;
    const name = (id: string) => this.unitName(id);
    const report = (r: Partial<TidyReport>): TidyReport => {
      const out: TidyReport = { ok: false, bench: def.id, message: "", moved: 0, left: [], inUse: [], included: includeInUse, ...r };
      this.onTidy(out);
      return out;
    };
    const lay = storageLayout(def);
    if (!lay) return report({ message: "The wall bench is the shared area and keeps its own layout. Tidy Bench works at the island benches." });
    if (this.anim || this.vesselDrag || this.kitDrag || this.bottleDrag || this.reagent || this.carry || this.tidyTweens.length) return report({ message: "Finish what you are doing first, then tidy the bench." });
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
        [W + t, t, 0, -D / 2, pp],
        [W + t, t, 0, D / 2, teal],
        [t, D, -W / 2, 0, pp],
        [t, D, W / 2, 0, pp],
      ] as const) {
        const b = roundedBox(w, H, d, m, 0.013, 2);
        b.position.set(x, H / 2, z);
        rim.add(b);
      }
      fuse(rim);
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
    const ring = new THREE.Mesh(softRing(0.95, 0.05, 0.1), new THREE.MeshBasicMaterial({ color: "#2a9d8f", vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.renderOrder = -0.5; // on the bench, under all glass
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
    // On an island the cylinders stand on the caddy's stand, not in it.
    const up = ws.kind === "island" && id.startsWith("cyl") ? 0.025 : (TOOL_REST[id]?.pos[1] ?? 0);
    if (p) return this.rootOf(p, up, ws.id);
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
    this.toolTag.position.copy(this.tilePos).add(this.handOff(0.265, 0.0262, 0.2));
    this.toolTag.rotation.set(-Math.PI / 2, 0, ws.yaw);
    this.splintPot.position.copy(this.tilePos).add(this.handOff(0.38, 0.025, 0.09));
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

  /** Which heater the vessel stands on or in, or the bench. */
  placeNow(id: "beaker" | "flask"): Place {
    return this.placeOf[id];
  }
  /** Not on any bench, and not in the hand: put away. */
  stored(u: string): boolean {
    return this.carry?.unit !== u && !this.unitShown(u);
  }
  /** Where the glassware, the heaters and the reagent bottles stand, and putting them back there (undo, or a lab that is carried on). */
  arrangement(): UnitPlace[] {
    return this.unitIds().flatMap((id): UnitPlace[] => {
      const o = this.benches.occupant(id);
      if (!o) return [];
      const sh = this.shelf.get(id);
      return [sh ? { id, ws: sh.ws, x: sh.x, z: o.z, tier: sh.tier } : { id, ws: o.ws, x: o.x, z: o.z }];
    });
  }
  arrange(list: readonly UnitPlace[]) {
    const now = new Map(this.arrangement().map((o) => [o.id, o]));
    for (const o of list) {
      const was = now.get(o.id);
      if (!this.benches.has(o.ws) || !this.unitShown(o.id)) continue;
      if (was && was.ws === o.ws && was.x === o.x && was.z === o.z && was.tier === o.tier) continue; // it has not moved
      if (this.kitReturn && this.unitObjs(o.id).includes(this.kitReturn.obj)) this.kitReturn = null;
      if (o.id.startsWith("stock:")) this.releaseStockPlace(o.id);
      if (o.tier !== undefined) this.putOnShelf(o.id, o.ws, o.tier, o.x, false);
      else {
        this.moveUnitTo(o.id, o.ws, { x: o.x, z: o.z }, true);
        if (o.id.startsWith("stock:")) this.takeTraySlot(o);
      }
    }
    // What stands on a heater goes with it.
    this.setPlace("beaker", this.placeOf.beaker);
    this.setPlace("flask", this.placeOf.flask);
  }
  /** A bottle put back on the wall bench's tray has its slot again. */
  private takeTraySlot(o: UnitPlace) {
    const { kind, layout } = this.benches.get(o.ws);
    if (kind !== "wall") return;
    const slot = layout.tray.findIndex((p) => Math.hypot(p.x - o.x, p.z - o.z) < 0.01);
    if (slot >= 0 && !this.wallTray[slot]) this.wallTray[slot] = o.id.slice(6);
  }
  /** Lay a vessel on the floor where it was left. */
  leaveOnFloor(id: VesselId, at: { ws: string; x: number; z: number }) {
    if (!this.inScene(id)) return;
    const p = this.rootOf({ x: at.x, z: at.z }, 0, this.benches.has(at.ws) ? at.ws : this.benches.active);
    p.y = this.root.worldToLocal(new THREE.Vector3(0, 0, 0)).y + 0.04;
    this.layOnFloor(id, p);
    this.setVesselGone(id, true);
  }
  /** Where a vessel on the floor lies. */
  liesAt(id: VesselId): { ws: string; x: number; z: number } | null {
    const g = this.fallen.get(id);
    if (!g) return null;
    const l = this.local(g.position);
    return { ws: this.benches.active, x: Math.round(l.x * 20) / 20, z: Math.round(l.z * 20) / 20 };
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
    obj.rotation.x = 0;
    // Turned in the hand to read a scale; over a mouth its lip faces the pour again.
    const spin = t > 0 || this.vesselDrag?.target ? 0 : ((obj.userData.spin as number | undefined) ?? 0);
    obj.rotation.y = -this.yawOf(obj.parent) + spin;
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
  private tapTarget(hit: THREE.Object3D, p?: PointerSample) {
    if (hit.userData.ppe) return this.onGear(hit.userData.ppe);
    const t = this.targetOf(hit);
    // Without a pointer it is the keyboard, which moves a glass with the arrows.
    const byMouse = !!p && p.kind !== "touch";
    if (!this.finePointer) this.touched = { obj: hit, until: performance.now() + 2500 };
    if (t?.kind === "waterTap") return this.turnWaterTap(t.id);
    if (t && this.benchTap(t)) return;
    if (t?.kind === "vessel" && tapPicksUp({ keepHolding: this.keepHolding, handsEmpty: this.handsEmpty() })) {
      this.onVesselPicked(t.id);
      this.pickUpVessel(t.id, byMouse);
      return;
    }
    if (t?.kind === "item" && byMouse && tapPicksUp({ keepHolding: this.keepHolding, handsEmpty: this.canTakeBottle() })) return void this.pickUpReagent(t.id);
    if (hit.userData.itemId) this.onPick(hit.userData.itemId);
    else if (hit.userData.buretteTap) this.onBuretteTap();
    else if (hit.userData.buretteTube) this.onBuretteTube();
    else if (hit.userData.isFlask) this.onFlask();
    else if (hit.userData.tube !== undefined) this.onTube(hit.userData.tube);
    else if (hit.userData.isBeaker) this.onBeaker();
    else if (hit.userData.vessel) this.onVessel(hit.userData.vessel);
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
    if (u.vessel) return { kind: "vessel", id: u.vessel };
    if (u.waterTap) return { kind: "waterTap", id: u.waterTap };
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
        this.clearGlass(model);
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

  /** Bench glassware built by apparatus-models gets the same glass as the rest. */
  private clearGlass(model: THREE.Object3D) {
    model.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.isMeshStandardMaterial && m.transparent && m.opacity < 0.4 && !m.map) {
        // (one material shared by every model, so it is changed once)
        m.color.set("#dbe8e6");
        m.opacity = 0.05;
        asGlass(m);
      }
    });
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
          this.clearGlass(model);
          const mat = liquidMaterial("#dff1ff", 0.55);
          const bulb = pane(new THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>(new THREE.BufferGeometry(), mat), model, LIQUID);
          const neck = pane(new THREE.Mesh(liquidGeometry({ r: () => 0.0072, y0: 0, y1: 1, climb: 0.0014, edge: 0.002, seg: 24 }), mat), model, LIQUID);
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
    if (Math.abs(((l.bulb.userData.shown as number) ?? -1) - bh) > 1e-5 && bh > 0) {
      l.bulb.userData.shown = bh;
      l.bulb.geometry.dispose();
      const full = bh >= 0.095;
      l.bulb.geometry = liquidGeometry({ r: volBulbR, y0: 0.002, y1: 0.002 + bh, rows: 16, climb: full ? 0 : 0.0013, edge: 0.0022, open: full });
    }
    const neckMl = volumeMl - bulbFull;
    l.neck.visible = neckMl > 0;
    const nh = Math.max(0.001, (neckMl / 10) * 0.08); // mark is 0.08 m above the bulb top
    l.neck.scale.y = nh;
    l.neck.position.y = 0.097; // from the top of the bulb, so the mark (0.18 m) is met at its volume
    l.neck.scale.y = nh + 0.003;
    for (const m of [l.bulb, l.neck]) {
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.color.set(color);
      mat.opacity = Math.max(0.35, Math.min(0.85, alpha + 0.3));
    }
  }

  /** Is there something in the instrument in the hand, that could be emptied? */
  heldToolFull: () => boolean = () => false;
  private toolDrain(hit: THREE.Object3D | null, p: Point): Drain | null {
    if (!this.heldTool || !this.heldToolFull()) return null;
    if (hit) return hit.userData.info === "waste" ? "waste" : null;
    const ground = this.groundPoint(p, new THREE.Plane(), new THREE.Vector3());
    if (!ground) return null;
    const l = this.local(ground);
    const { exclusions, layout } = this.benches.activeDef;
    // An island's sink is a part of the worktop nothing may stand on; the wall bench's is beside it.
    const inSink = exclusions.length ? exclusions.some((x) => l.x > x.minX && l.x < x.maxX && l.z > x.minZ && l.z < x.maxZ) : Math.abs(l.x - layout.sink.x) < 0.42 && Math.abs(l.z - layout.sink.z) < 0.42;
    return inSink ? "sink" : null;
  }

  /** What is in a pipette or a cylinder, in the hand or standing on the bench; null when it is empty. */
  setToolLiquid(id: string, of: { ml: number; color: string } | null) {
    const g = this.toolRest.get(id);
    if (!g) return;
    const key = of ? `${of.ml.toFixed(2)}|${of.color}` : "";
    if (g.userData.liquid === key) return;
    g.userData.liquid = key;
    const model = g.children[0];
    const body = id.startsWith("pipette") ? model.children[0] : model; // the glass itself, without its rest
    const old = body.getObjectByName("contents") as THREE.Mesh | undefined;
    if (old) {
      old.removeFromParent();
      old.geometry.dispose();
      (old.material as THREE.Material).dispose();
    }
    if (!of) return;
    let shape: Parameters<typeof liquidGeometry>[0];
    if (id.startsWith("pipette")) {
      // Filled to the mark: the stem, the bulb, and the stem above it.
      const half = (y: number) => (y < 0.07 ? 0.0021 : y < 0.12 ? 0.0021 + ((y - 0.07) / 0.05) * 0.0081 : y < 0.2 ? 0.0104 : y < 0.25 ? 0.0104 - ((y - 0.2) / 0.05) * 0.0083 : 0.0021);
      shape = { r: half, y0: 0.002, y1: 0.36, climb: 0.0004, edge: 0.0015 };
    } else {
      const size = Number(id.slice(3));
      const height = (model.userData.height as number) ?? 0.19;
      const r = ({ 10: 0.007, 25: 0.01, 50: 0.012, 100: 0.016 } as Record<number, number>)[size] ?? 0.012;
      shape = { r: () => r * 0.93, y0: 0.013, y1: 0.014 + (height - 0.029) * Math.min(1, of.ml / size), climb: 0.0008, edge: 0.003 };
    }
    const m = pane(new THREE.Mesh(liquidGeometry(shape), liquidMaterial(of.color, 0.55)), body, LIQUID);
    m.name = "contents";
    m.raycast = () => {}; // the tool's own hit box is what is tapped
    body.add(m);
  }

  /** Where a vessel stands, on the bench it is nearest: worktop units, to the centimetre. */
  standsAt(id: VesselId): { ws: string; x: number; z: number } | null {
    const o = id === "volflask" ? this.stations.get("volflask") : this.inScene(id) ? this.liftObject(id) : null;
    if (!o) return null;
    const p = this.root.worldToLocal(o.getWorldPosition(new THREE.Vector3()));
    const ws = this.benches.wsNearRoot(p, 0.6) ?? this.benches.active;
    const l = this.local(p, ws);
    return { ws, x: Math.round(l.x * 20) / 20, z: Math.round(l.z * 20) / 20 };
  }

  /* ---------- spills: a puddle where it fell, until it is wiped up. Its size says only that it is there. ---------- */

  onSpillTap: (id: string) => void = () => {};
  private readonly spills = new Map<string, THREE.Mesh>();
  private static puddle: THREE.BufferGeometry | null = null;

  setSpills(list: { id: string; on: "bench" | "floor"; ws?: string; x?: number; z?: number; color: string }[]) {
    const want = new Set(list.map((s) => s.id));
    for (const [id, m] of this.spills)
      if (!want.has(id)) {
        this.root.remove(m);
        (m.material as THREE.Material).dispose();
        this.spills.delete(id);
      }
    for (const s of list) {
      if (this.spills.has(s.id) || s.x === undefined || s.z === undefined) continue;
      LabScene.puddle ??= new THREE.ShapeGeometry(
        new THREE.Shape(Array.from({ length: 48 }, (_, i) => {
          const a = (i / 48) * Math.PI * 2;
          const r = 0.3 * (1 + 0.1 * Math.sin(3 * a + 1) + 0.06 * Math.sin(5 * a));
          return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r * 0.8);
        })),
      ).rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(LabScene.puddle, new THREE.MeshStandardMaterial({ color: s.color, transparent: true, opacity: 0.72, roughness: 0.08, metalness: 0, depthWrite: false }));
      const ws = s.ws && this.benches.has(s.ws) ? s.ws : this.benches.active;
      const at = s.on === "floor" ? { x: s.x, z: s.z } : this.benches.clampToSurface(ws, { x: s.x - 0.5, z: s.z + 0.3 }, 0.26);
      m.position.copy(this.rootOf(at, 0.012, ws));
      if (s.on === "floor") m.position.y = this.root.worldToLocal(new THREE.Vector3(0, 0, 0)).y + 0.01;
      m.name = s.id;
      this.root.add(m);
      this.spills.set(s.id, m);
    }
  }
  private spillUnder(p: Point): string | null {
    if (!this.spills.size) return null;
    this.ray(p);
    return this.raycaster.intersectObjects([...this.spills.values()], false)[0]?.object.name ?? null;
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

  /** Prompt for a piece of safety gear, or for its empty place while it is worn. */
  private gearFocus(o: THREE.Object3D, key: string): Focus {
    const k = o.userData.ppe as PPEKey;
    return { id: `ppe-${k}`, obj: o, key, name: GEAR_NAME[k], verb: gearVerb(k, this.gear.motion.worn(k)), run: () => this.onGear(k) };
  }

  /** Prompt for something the mouse is over at the bench. */
  private benchFocus(o: THREE.Object3D): Focus | null {
    const u = o.userData;
    if (u.waterTap) return this.waterTapFocus(u.waterTap);
    if (u.ppe) return this.gearFocus(o, "Click");
    const t = this.targetOf(o);
    const d = t && this.describeBench(t);
    if (t?.kind === "item" && d && this.keepHolding && this.finePointer && d.verb === "Pick up" && hasCap(this.styleOf(t.id)))
      return { id: `${JSON.stringify(t)}|${d.verb}`, obj: o, key: "Click", name: d.name, verb: d.verb, alt: this.isOpen(t.id) ? "Put the cap on" : "Open it", altKey: "Right-click", run: () => this.tapTarget(o) };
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
    if (u.vessel) return { id: `vessel-${u.vessel}`, obj: o, key, name: this.vesselName(u.vessel), verb: vesselVerb(u.vessel, this.glass.name(u.vessel)), run: () => this.onVessel(u.vessel) };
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

  /** What the prompt at the bench is about: what is held or pointed at, else what a key or a finger last chose. */
  private benchPrompt(): Focus | null {
    if (this.touched && (performance.now() > this.touched.until || !shown(this.touched.obj))) this.touched = null;
    if (this.keyFocus && !shown(this.keyFocus)) this.keyFocus = null;
    // What a tap on the gear would do changes as it is put on, with the mouse still over it.
    if (this.hoverFocus?.obj.userData.ppe) this.hoverFocus = this.gearFocus(this.hoverFocus.obj, "Click");
    const o = this.kept ? null : this.keyFocus ?? this.touched?.obj ?? null;
    const f = this.hoverFocus ?? (o && this.benchFocus(o));
    if (!f || f.key !== "Click") return f;
    return this.keyFocus && !this.hoverFocus ? { ...f, key: "Space", altKey: f.altKey && "O" } : this.finePointer ? f : { ...f, key: "Tap" };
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
      this.ix.setFocus(this.benchPrompt());
    }
    this.ix.place(this.camera, w, h);
  }

  private glintPts: THREE.Vector3[] = [];
  private updateGlints(f: Focus | null, w: number, h: number) {
    const eye = this.camera.position;
    const cands: { p: THREE.Vector3; d: number }[] = [];
    for (const t of [...this.world.targets, ...this.waterTaps.hits, ...this.gear.hits]) {
      const u = t.userData;
      if (!(u.waterTap || u.ppe || u.stockId || u.apparatusId || u.info || u.analyser) || u.onBench || t === f?.obj || !shown(t)) continue;
      const p = t.getWorldPosition(new THREE.Vector3());
      const d = p.distanceTo(eye);
      if (d < GLINT_RANGE && d > 0.4) cands.push({ p: p.setY(p.y + 0.05), d });
    }
    cands.sort((a, b) => a.d - b.d);
    this.glintPts = cands.map((c) => c.p);
    this.ix.placeGlints(this.glintPts, this.camera, w, h);
  }

  private ray(p: Point) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((p.x - r.left) / r.width) * 2 - 1, -((p.y - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  private pick(p: Point): THREE.Object3D | null {
    this.ray(p);
    // Raycasting does not skip hidden objects, so leave out stockroom bottles that are not on the bench.
    const kit = [this.hotplate, this.tripod, this.bath, this.probes.ph, this.probes.cond].filter((g) => g.visible);
    const tools = [...this.toolRest.values(), ...this.stations.values()].filter((g) => g.visible);
    const extras = [...this.bodies.values()].map((b) => b.object).filter((o) => o.visible);
    const targets = [this.beaker, this.burner, this.rig.group, this.rack.group, ...extras, ...kit, ...tools, ...[...this.bottles.values()].filter((g) => g.visible), ...this.infoObjs, ...this.gear.hits, this.tools.spatula, this.tools.forceps, this.splintPot, this.marker, this.wasteCan, this.aircon, this.weather, this.waterTaps.hit(this.sinkTap)!];
    const hits = this.raycaster.intersectObjects(targets, true);
    // A meter probe stands inside the glass: let a tap on it win over the vessel wall in front.
    for (const h of hits) {
      if (!shown(h.object)) continue;
      for (let o: THREE.Object3D | null = h.object; o; o = o.parent) if (o === this.probes.ph || o === this.probes.cond) return o;
    }
    for (const h of hits) {
      if (!shown(h.object)) continue;
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.waterTap && !o.userData.ppe && !o.userData.itemId && !o.userData.isBeaker && !o.userData.vessel && !o.userData.info && !o.userData.isBurner && !o.userData.isFlask && !o.userData.buretteTap && !o.userData.buretteTube && o.userData.tube === undefined && !o.userData.tool && !o.userData.handTool && !o.userData.station) o = o.parent;
      if (o) return o;
    }
    return null;
  }

  resize() {
    const w = this.host.clientWidth || 640;
    const h = this.host.clientHeight || 420;
    this.stage.size();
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
    if (!this.inScene(into)) {
      onPour(); // nothing to show it going into, but it is still added
      return Promise.resolve();
    }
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
  private chipsLook = -1;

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
            : this.extra(this.pourInto)
              ? this.surfaceRootY(this.pourInto)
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
  /** The drawing resolution now, as a share of the screen's pixels (the debug panel shows it). */
  get renderScale(): number {
    return this.stage.renderScale;
  }

  frame(dt: number, r: Readings, flask?: VesselLook, bur?: { filled: boolean; scale: number; color: string }, tubes?: TubeLook[]) {
    if (flask && bur) this.rig.update(dt, flask, bur);
    if (tubes) this.rack.update(dt, tubes);
    if (!this.anim && this.vesselDrag?.id !== "beaker") this.beaker.position.lerp(this.beakerTarget, Math.min(1, dt * 4));
    this.stepKitReturn(dt);
    this.stepAircon(dt);
    this.waterTaps.update(dt);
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
      // Its soft shadow stays on the shelf, and goes when the bottle is carried off.
      const ground = g.userData.ground as THREE.Object3D;
      const up = g.position.y - this.homes.get(id)!.y;
      ground.visible = Math.abs(up) < 0.2 && Math.abs(g.rotation.z) < 0.05;
      ground.position.y = 0.002 - up;
      if (this.anim?.group === g || (this.bottleDrag?.moved && this.bottleDrag.g === g) || this.reagent?.g === g) continue;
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
    const lifted = this.vesselDrag?.id === "beaker" ? this.beaker.position.y : this.beaker.position.y - this.beakerTarget.y;
    // Its name card lies on the bench: it is not picked up or heated with the beaker.
    this.beakerTag.visible = this.vesselDrag?.id !== "beaker";
    this.beakerTag.position.y = 0.004 - this.beaker.position.y;
    settle(this.beakerMark, lifted, 0.4, r.volumeMl > 0 ? this.liquid.material.color : undefined);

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
    const chipsLook = this.chips.count * 10 + chipScale;
    if (chipsLook !== this.chipsLook) this.chips.instanceMatrix.needsUpdate = true;
    this.chipsLook = chipsLook;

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
    this.bubbles.visible = this.bubbleState.some((b) => b.alive);
    this.bubbles.instanceMatrix.needsUpdate = this.bubbles.visible;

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
    let sinking = this.precip.count !== this.precipShown;
    this.precip.count = this.precipShown;
    for (let i = 0; i < this.precipShown; i++) {
      const p = this.precipState[i];
      if (p.y > p.rest) sinking = true;
      p.y = Math.max(p.rest, p.y - dt * 0.02);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.precip.setMatrixAt(i, this.dummy.matrix);
    }
    if (sinking) this.precip.instanceMatrix.needsUpdate = true;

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
        if (room === "stockroom") this.world.loadStockLabels(this.labels);
        this.onPlace(room, "walk");
      }
    } else {
      this.controls.update();
    }
    this.stepVesselDrag(dt);
    this.stepReagent(dt);
    this.stepCaps(dt);
    this.stepFootprint();
    if (this.hand.thing && !this.vesselDrag?.kept && !this.reagent && !this.bottleDrag) this.hand.dropped();
    this.stepSolids(dt);
    this.stepSplint(dt);
    this.gear.step(dt, this.camera);
    if (this.handKitPending) this.layOutHandKit();
    this.stepTidyTweens(dt);
    if (this.capacityDirty) this.emitCapacity();
    this.updateInteract();
    if (this.mode === "walk") this.stage.lightOver(this.lightAt.set(this.walker.x, 0.6, this.walker.z), 4);
    else this.stage.lightOver(this.root.localToWorld(this.lightAt.set(0, 0.6, 0)), 1.35);
    this.labels.update();
    if (this.waterTaps.flowing(this.camera) && this.world.sight.seen(this.camera).has("lab")) this.stage.trickle();
    this.stage.draw();
  }

  private readonly lightAt = new THREE.Vector3();
}
