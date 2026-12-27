import { indicatorDisplay, indicatorsSeen } from "./engine/indicators";
import { PROVISIONAL_RESIDUAL } from "./engine/residual";
import "./style.css";
import "./lab-shell.css";
import itemsJson from "./data/items.json";
import instJson from "./data/instruments.json";
import dataJson from "./data/reactions.json";
import type { Outcome } from "./engine/bridge";
import { readings } from "./engine/chemistry";
import { boilingPointC, getRoom, pressureAtAltitude } from "./engine/room";
import { differences, LabSession, replay, TICK_S, type Checkpoint } from "./engine/session";
import { KEPT_DAYS, LabKeeper, NOT_SAVED, somethingDone, tidyName } from "./features/saved-lab";
import { toolPlace, type EquipmentWhere, type Load } from "./materials/bench";
import { judgeDisposal, type DisposalVerdict, type Drain } from "./engine/disposal";
import { WaterAdvice } from "./features/water";
import { EventLog } from "./engine/events";
import { Recorder } from "./engine/recorder";
import type { Item, Observation, ReactionData } from "./engine/types";
import type { VesselId, VesselView } from "./engine/vessels";
import { PRACTICALS, stepContext, type TaskFlags } from "./features/practicals";
import { markTitration } from "./features/marking";
import { Effects } from "./live/effects";
import { labelBlock } from "./live/labels";
import { NO_LABELS, type LabelToggles, type Piece, type PieceDef } from "./live/types";
import { aboutHtml, analyser, ANALYSERS, runRandom } from "./features/analysers";
import { GEAR, gearSaid } from "./scene/gear-motion";
import { Wearing } from "./ui/wearing";
import { GREEN_TIPS, INFO_TEXT, type GreenTally, type PPEKey } from "./features/safety";
import { TitrationExperiment } from "./features/titration";
import { TitrationPanel } from "./ui/titration";
import { assetUrl, isFlammable, portionMassG, recordFor, withInventory } from "./data/inventory";
import { flameWarning, hazardsOf, standingHazards, type Hazard } from "./interaction/hazards";
import { HazardWatch } from "./interaction/hazard-watch";
import { checkTransfer, fitting, type LabFacts, type Refused, type Route, type TransferAttempt } from "./interaction/transfer-rules";
import { InstrumentPanel, type MeasuringState } from "./ui/instruments";
import { instrumentSpecs } from "./engine/instruments";
import { Colorimeter, conductivity, formatStopwatch, meterSpecs, PhMeter, Stopwatch } from "./engine/meters";
import { isTube, LabScene, STOPPED, toolFor, TUBE_IDS, type PourTarget, type CameraPreset, type InfoKey, type MovableKit, type Place } from "./scene/lab";
import { Immersive } from "./ui/immersive";
import { keepHoldingDefault, tapPicksUp } from "./interaction/held";
import { HeldBar } from "./ui/held-bar";
import { benchOwnsKey, keyIntent } from "./input/keys";
import { layers, sepData, type Residue } from "./engine/separation";
import { APPARATUS, APPARATUS_CATEGORIES } from "./scene/world";
import { ROOMS, STOCK_UNITS } from "./scene/layout";
import { Hud } from "./ui/hud";
import { Panel } from "./ui/panel";
import { ContextBar } from "./ui/contextbar";
import { InventoryDrawer } from "./ui/inventory";

const items = withInventory(itemsJson as Item[]);
const data = dataJson as unknown as ReactionData;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Stage B3: every vessel in the lab, and the one way to change what is in one (engine/bridge.ts). */
const DEBUG = new URLSearchParams(location.search);
/** Everything left to chance follows from this one number, which is in the session log. (?debug&seed=N repeats a session.) */
const keeper = new LabKeeper<BenchSaved>(sessionStorage, localStorage, () => Date.now(), () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32);
const resumed = keeper.asked();
const SEED = resumed ? resumed.session.seed : DEBUG.has("debug") && DEBUG.has("seed") ? Number(DEBUG.get("seed")) >>> 0 : (Date.now() >>> 0) % 1_000_000;
/** The clock, the vessels, the one way into the engine, and the journal of what was done. */
const session = new LabSession(data, SEED, resumed?.session);
const { registry, bridge, materials } = session;
/** What is in each vessel now, by id: only to read. Undo and washing put a new object in, so keep a vessel's id, not its object. */
const vessels = registry.contents;
const vesselName = (id: VesselId) => registry.name(id);
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
let activeId: VesselId = "beaker";
/** The working vessel. */
const vessel = (): VesselView => vessels[activeId];
const recorder = new Recorder();
/** Stage 6: one ticked event log per vessel, exported with the session for replay. */
const eventLogs = new Map<VesselId, EventLog>(registry.ids().map((id) => [id, new EventLog()]));
function eventLog(id: VesselId): EventLog {
  let log = eventLogs.get(id);
  if (!log) eventLogs.set(id, (log = new EventLog())); // a vessel added since the lab opened
  return log;
}
let selected: string | null = null;
let t = session.clock.t;
/** Guided HCl/NaOH practical; created once the bench and panels exist. */
let titrationExperiment: TitrationExperiment | null = null;
let titrationPanel: TitrationPanel | null = null;
/** The searchable inventory drawer and the compact selected-object strip. */
let inventory: InventoryDrawer | null = null;
let contextBar: ContextBar | null = null;

/** UI/system notes go through here; chemistry notes are raised by the engine itself. */
const note = (text: string, kind: "info" | "warning" | "test" = "info", ruleId = "action.ui") =>
  bridge.note(activeId, text, kind, { type: "system", ruleId });

/* ---------- PPE, green tally, undo ---------- */
/**
 * How things are set. The session has it (session.controls), so that undo, replay and a lab that is carried on all have
 * the same; these are ways of reading and setting it by name.
 */
const { controls } = session;
const ppe = Object.defineProperties({}, Object.fromEntries((["goggles", "coat", "gloves"] as const).map((k) => [k, {
  enumerable: true, get: () => controls.get(`wearing:${k}`, false), set: (on: boolean) => controls.set(`wearing:${k}`, on),
}]))) as Record<PPEKey, boolean>;
type HotplateLevel = "off" | "low" | "medium" | "high";
const heater = {
  get hotplate() { return controls.get<HotplateLevel>("hotplate", "off"); },
  set hotplate(level) { controls.set("hotplate", level); },
  get bathC() { return controls.get<number>("bath:C", 65); },
  set bathC(c) { controls.set("bath:C", c); },
  get lit() { return controls.get<boolean>("burner:lit", false); },
  set lit(on) { controls.set("burner:lit", on); },
};
let safetySlips = 0;
const green: GreenTally = { liquidMl: 0, portions: 0, drops: 0, wasteMl: 0, wasteSolids: 0 };
/** What the bench holds besides the contents of its vessels (those are the session's, in session.ts). */
interface BenchState {
  measuring: MeasuringState;
  titration: ReturnType<TitrationExperiment["saveState"]> | null;
  volFlask: { mixed: boolean; spoiled: boolean };
}
const benchState = (): BenchState => ({
  measuring: instruments.saveState(),
  titration: titrationExperiment?.saveState() ?? null,
  volFlask: { mixed: volMixed, spoiled: volSpoiled },
});
interface UndoStep extends BenchState {
  id: VesselId;
  about: string;
  green: GreenTally;
  /** Every vessel, and all the material outside them, as they were (session.ts); and the vessels this step is about. */
  point: Checkpoint;
  ids: VesselId[];
  glassC: Map<VesselId, number>;
  /** Which run of a practical the readings belong to. */
  epoch: number;
  /** Set where the step also clears the practical's checklist. */
  task?: { flags: TaskFlags; complete: boolean; startIdx: number };
}
const undoStack: UndoStep[] = [];
/** Goes up when the results table is wiped for a new practical or test: older steps then leave it alone. */
let epoch = 0;

const hasSolids = (v: VesselView) => Object.keys(v.species).some((k) => k.endsWith("(s)") && v.species[k] > 1e-6);

/**
 * Save the bench before a step, so that Undo can bring all of it back: the working vessel and any others the
 * step will change, the volumetric flask, and everything outside the vessels: measuring instruments and what they hold,
 * the weighing boat, filter papers, spills, and the ledger. Everything saved here must be saved again before each
 * step that changes it, or undoing an older step would take a newer change with it.
 * `only`: a step that touches no vessel but these.
 */
function snapshot(also: (VesselId | null | undefined)[] = [], withTask = false, only = false, about = "") {
  whereabouts();
  saveStep(also, withTask, only, about);
}
/** `about`: what the step is, if it is not something done with a chemical. */
function saveStep(also: (VesselId | null | undefined)[], withTask: boolean, only: boolean, about: string) {
  const ids = [...new Set<VesselId | null | undefined>([...(only ? [] : [activeId, "volflask"]), ...also])].filter((id): id is VesselId => !!id);
  undoStack.push({
    id: activeId,
    about,
    green: { ...green },
    point: session.checkpoint(),
    ids,
    glassC: new Map(glassC),
    ...benchState(),
    epoch,
    ...(withTask ? { task: { flags: { ...task.flags }, complete: task.complete, startIdx: task.startIdx } } : {}),
  });
  if (undoStack.length > 60) undoStack.shift();
  renderUndo();
}

/** The step just saved for undo changed nothing: forget it. */
function dropUndo() {
  undoStack.pop();
  renderUndo();
}

/** A change of a heater, or of what stands on it, or of clothing: a step of its own for Undo, if it changed anything. */
function changing<T>(about: string, change: () => T): T {
  const was = JSON.stringify(controls.state());
  snapshot([], false, true, about);
  const r = change();
  if (JSON.stringify(controls.state()) === was) dropUndo();
  return r;
}
/** Where each piece of equipment stands or lies, as last recorded. */
const standing = () => JSON.stringify(materials.placed.filter((id) => id.startsWith("kit:") || fallen.has(id) || materials.where(id)!.at === "floor").map((id) => [id, materials.where(id)]));
/** The scene has just moved something: a step of its own for Undo, which goes back to where it stood before. */
function moved(about: string) {
  const was = standing();
  saveStep([], false, true, about); // before it is recorded where things stand now
  whereabouts();
  if (standing() === was) dropUndo();
}
/** Put the lab to how the session says it is set and set out: after undo, or in a lab that is carried on. */
function showSetting() {
  for (const id of registry.ids("all")) {
    const at = materials.where(id);
    if (at?.at === "floor" && !fallen.has(id)) {
      fallen.add(id);
      scene.leaveOnFloor(id, at);
    } else if (at?.at !== "floor" && fallen.delete(id)) {
      scene.clearFallen(id);
      scene.setVesselGone(id, false);
    }
  }
  for (const id of ["beaker", "flask"] as const) if (scene.placeNow(id) !== placeFor(id)) scene.setPlace(id, placeFor(id));
  scene.arrange(materials.placed.flatMap((id) => {
    const at = id.startsWith("kit:") ? materials.where(id)! : null;
    if (at?.at === "shelf") return [{ id: id.slice(4), ws: at.ws, x: at.x, z: 0, tier: at.tier as 0 | 1 }];
    return at?.at === "bench" ? [{ id: id.slice(4), ws: at.ws, x: at.x, z: at.z }] : [];
  }));
  $<HTMLSelectElement>("hp-level").value = heater.hotplate;
  $<HTMLInputElement>("bath-set").value = String(heater.bathC);
  showBurner();
  applyHeat();
  renderHeating();
  renderPPE();
  whereabouts();
  watchHazards();
}

/** One hold of the burette tap is one step, however many times a second it delivers. */
let tapRun: { saved: boolean; delivered: boolean; spiltMl: number; item?: Item } | null = null;
function buretteCheckpoint() {
  if (tapRun?.saved) return;
  snapshot(["flask"]);
  if (tapRun) tapRun.saved = true;
}
function buretteDiscard() {
  if (tapRun?.delivered) return;
  dropUndo();
  if (tapRun) tapRun.saved = false;
}

/** The operation just tried was refused and changed nothing: no undo step for it, and say why. */
function refused(r: { message: string }) {
  dropUndo();
  note(r.message, "warning");
}

/** Say why nothing went into a vessel, unless the engine's own note about it is already in view. */
function sayNotAdded(id: VesselId, r: Outcome<unknown>) {
  if (!r.ok && !(r.code === "full" && id === activeId)) note(r.message, "warning");
}

function undo() {
  if (scene.busy || !undoStack.length) return;
  // Nothing may go on running into what is being put back.
  closeTap();
  tapRun = null;
  topUp?.stop();
  topUp = null;
  const u = undoStack.pop()!;
  if (u.about && scene.hand.thing) scene.hand.putBack(); // it may be the thing that is to go back
  for (const id of session.rollback(u.point, u.ids)) glassC.set(id, u.glassC.get(id) ?? roomC());
  if (u.id !== activeId) setActive(u.id);
  showSetting();
  Object.assign(green, u.green);
  const readings = u.epoch === epoch;
  instruments.loadState(u.measuring, readings);
  if (readings && u.titration) titrationExperiment?.loadState(u.titration);
  if (readings && u.task) Object.assign(task, u.task);
  volMixed = u.volFlask.mixed;
  volSpoiled = u.volFlask.spoiled;
  // A boat that is empty again is back on the balance, not in the hand.
  if (held?.kind === "boat" && !materials.load("boat")) held = null;
  panel.resetObs();
  note(u.about ? `Undone: ${u.about}. What happened by itself since then stays.` : "Last step undone. Practice mode: mistakes are how you learn.");
  recorder.log(t, "undo", u.about ? { step: u.about } : {});
  renderUndo();
  renderGreen();
  renderBalance();
  renderVolFlask();
  renderTask();
  renderTubes();
  renderHand();
  renderPapers();
  renderSpills();
  titrationPanel?.render();
}

function afterPour(item: Item, ok: boolean) {
  if (!ok) return dropUndo();
  if (item.kind === "solid") green.portions++;
  else if (item.kind === "indicator") green.drops++;
  else green.liquidMl += item.dispense.volumeMl;

  renderPPE();
  renderGreen();
}

function disposeAndReset() {
  const disposedMl = vessel().volumeMl;
  if (disposedMl > 0 || hasSolids(vessel())) {
    snapshot([], true);
    green.wasteMl += disposedMl;
    if (hasSolids(vessel())) green.wasteSolids++;
  }
  const hadContents = disposedMl > 0 || hasSolids(vessel());
  pickUpFallen(activeId);
  bridge.renew(activeId); // a tube stays a tube
  if (activeId === "flask") titrationExperiment?.onFlaskReset();
  if (hadContents)
    note(
      activeId !== "beaker"
        ? `The ${vesselName(activeId)} was emptied into the labelled waste container, rinsed with distilled water and is ready to use again.`
        : "Beaker emptied into the labelled waste container (never down the sink for metal salts). Fresh beaker ready.",
    );
  // The mixture is gone, so chemistry-derived practical flags no longer describe the vessel.
  Object.assign(task, { flags: {}, complete: false, startIdx: recorder.events.length });
  recorder.log(t, "reset", { scope: "vessel", vessel: activeId, disposedMl });
  renderGreen();
  renderTask();
}

/**
 * Reset the whole experiment: fresh vessels, an empty burette, cleared readings and a
 * cleared practical checklist. Stock and collected apparatus are deliberately kept.
 * Liquids are accounted for in the waste tally, so nothing simply disappears.
 */
function resetExperiment() {
  if (scene.busy) {
    hud.flash("Wait for the current action to finish.");
    return;
  }
  closeTap();
  if (cylFill) {
    cylFill.stop();
    cylFill = null;
  }
  if (held) putDown();

  let disposedMl = 0;
  // The measuring glassware is emptied too, the filter papers are thrown away, and spills are wiped up.
  for (const tool of materials.loaded) {
    if (tool === "boat") continue; // a weighed solid stays on the balance, as it always has
    disposedMl += materials.load(tool)!.ml;
    materials.discard(toolPlace(tool), "waste");
  }
  for (const p of [...materials.papers]) materials.discard(p.id, "waste");
  for (const x of [...materials.spills]) materials.wipe(x.id);
  let disposedSolids = 0;
  for (const id of registry.ids()) {
    const v = vessels[id];
    disposedMl += v.volumeMl;
    if (hasSolids(v)) disposedSolids++;
    pickUpFallen(id);
    bridge.renew(id);
    wipeLabel(id);
  }
  disposedMl += set.burette.remainingCm3; // emptied below
  green.wasteMl += disposedMl;
  green.wasteSolids += disposedSolids;
  green.liquidMl = 0;
  green.portions = 0;
  green.drops = 0;

  undoStack.length = 0;
  tapRun = null;
  const inBurette = materials.buretteBefore();
  instruments.resetExperiment();
  materials.buretteEmptied(inBurette);
  titrationExperiment?.reset();
  $<HTMLInputElement>("tit-avg").value = "";
  $<HTMLInputElement>("tit-hcl").value = "";
  $("tit-report").innerHTML = "";
  Object.assign(task, { flags: {}, complete: false, startIdx: recorder.events.length });
  panel.resetObs();
  panel.setVesselName(vesselName(activeId));
  instruments.setTarget(vesselName(activeId));
  scene.setActiveVessel(activeId);
  $("readpop").hidden = true;
  renderUndo();
  renderGreen();
  renderTask();
  renderHeating();
  renderSeparation();
  renderTubes();
  renderPapers();
  renderSpills();
  renderToolContents();
  recorder.log(t, "reset", {
    scope: "experiment",
    keptApparatus: true,
    keptStock: true,
    disposedMl: Math.round(disposedMl * 100) / 100,
    disposedSolids,
  });
  note(
    disposedMl > 0
      ? `Experiment reset: ${disposedMl.toFixed(1)} cm³ of solutions sent to the waste container, fresh vessels and an empty burette. Apparatus and stock are unchanged.`
      : "Experiment reset: fresh vessels and an empty burette. Apparatus and stock are unchanged.",
  );
}

/** Pipettes and cylinders you can pick up at the bench, and their place in the instrument set. */
const TOOL_INDEX: Record<string, number> = { pipette25: 0, pipette20: 1, cyl10: 0, cyl25: 1, cyl50: 2, cyl100: 3 };

/** Switch the working vessel (pours, pipettes, readings and observations follow it). */
/** Is this vessel on your bench? */
/* ---------- glass that breaks ----------
 * Glass follows the temperature of the liquid in it; empty glass on a heat source keeps heating,
 * towards the source's own temperature, far past anything a liquid reaches. A sudden change could
 * crack it, and the learner is warned (interaction/hazards.ts), but it breaks nothing here: no
 * figure for when real glass cracks has been found. Dropped glass lands whole, with a warning, for
 * the same reason.
 * Broken glass stays where it fell until it is swept up. This is bench-level behaviour, outside
 * the shared engine. */
const fallen = new Set<VesselId>();
const glassC = new Map<VesselId, number>();
const dryWarned = new Set<VesselId>();

/** The hottest the glass can get where it stands: the hot plate's surface, or the Bunsen flame under a gauze. */
function sourceMaxC(id: VesselId): number {
  const p = placeFor(id);
  if (p === "hotplate") return ({ off: roomC(), low: 180, medium: 260, high: 350 } as const)[heater.hotplate];
  if (p === "tripod" && heater.lit) return 550;
  return roomC();
}

/* ---------- Stage 7: room conditions ---------- */
/**
 * Where the lab is sets its air pressure (and how warm it is outside); the air conditioner sets
 * the room's temperature. Heights are approximate, rounded to the nearest 10 m.
 */
const LAB_PLACES = [
  { id: "standard", name: "Standard", label: "standard conditions: 25 °C and 101.3 kPa", m: 0, outsideC: 25 },
  { id: "accra", name: "Accra", label: "Accra, about 60 m above sea level", m: 60, outsideC: 31 },
  { id: "kumasi", name: "Kumasi", label: "Kumasi, about 270 m above sea level", m: 270, outsideC: 30 },
  { id: "aburi", name: "Aburi hills", label: "the Aburi hills, about 450 m above sea level", m: 450, outsideC: 27 },
  { id: "nairobi", name: "Nairobi", label: "Nairobi, about 1800 m above sea level", m: 1800, outsideC: 23 },
  { id: "addis", name: "Addis Ababa", label: "Addis Ababa, about 2360 m above sea level", m: 2360, outsideC: 21 },
] as const;
type LabPlaceId = (typeof LAB_PLACES)[number]["id"];
/** Air-conditioner settings, in the order a tap steps through them. */
const AC_STEPS = [null, 26, 22, 18] as const;
const lab = {
  place: "standard" as LabPlaceId,
  acSetC: null as number | null,
};
const labPlace = () => LAB_PLACES.find((p) => p.id === lab.place)!;
function roomC() {
  return getRoom().tempC;
}
/** Where the room's air temperature is heading: the air conditioner's setting, or the outside temperature. */
function roomGoalC() {
  return lab.acSetC ?? labPlace().outsideC;
}
function renderRoom() {
  const r = getRoom();
  scene.setRoomDisplay({ tempC: r.tempC, kPa: r.kPa, boilC: boilingPointC(), acSetC: lab.acSetC, place: labPlace().name });
}
function setLabPlace(id: string, quiet = false) {
  const p = LAB_PLACES.find((q) => q.id === id) ?? LAB_PLACES[0];
  lab.place = p.id;
  if (p.id === "standard") {
    lab.acSetC = null;
    session.setRoom(roomGoalC(), { tempC: 25, kPa: 101.325 });
  } else {
    session.setRoom(roomGoalC(), { kPa: Math.round(pressureAtAltitude(p.m) * 10) / 10 });
  }
  const sel = document.getElementById("set-place") as HTMLSelectElement | null;
  if (sel) sel.value = p.id;
  recorder.log(t, "room", { place: p.id, kPa: getRoom().kPa, tempC: Math.round(roomC() * 10) / 10 });
  renderRoom();
  if (!quiet) {
    const r = getRoom();
    note(
      p.id === "standard"
        ? "Standard conditions: the room is held at 25 °C and 101.3 kPa, so water boils at 100 °C."
        : `Your lab is in ${p.label}. The air pressure is ${r.kPa.toFixed(1)} kPa, so water boils at ${boilingPointC().toFixed(1)} °C. Outside it is about ${p.outsideC} °C: the room drifts towards that unless the air conditioner is on.`,
    );
  }
}
/** Tap the air conditioner: off → 26 → 22 → 18 °C → off. */
function stepAircon() {
  if (lab.place === "standard") {
    note("Standard conditions hold the room at 25 °C. Choose where your lab is in Help and settings to use the air conditioner.", "warning");
    return;
  }
  const i = AC_STEPS.indexOf(lab.acSetC as (typeof AC_STEPS)[number]);
  lab.acSetC = AC_STEPS[(i + 1) % AC_STEPS.length];
  session.setRoom(roomGoalC());
  recorder.log(t, "aircon", { setC: lab.acSetC });
  ui.toast(lab.acSetC === null ? `Air conditioner off: the room warms towards ${labPlace().outsideC} °C outside` : `Air conditioner set to ${lab.acSetC} °C`);
  renderRoom();
}
function roomInfo() {
  const r = getRoom();
  const goal = roomGoalC();
  const trend = Math.abs(goal - r.tempC) < 0.2 ? "steady" : goal > r.tempC ? `warming towards ${goal} °C` : `cooling towards ${goal} °C`;
  note(
    `Room: ${r.tempC.toFixed(1)} °C (${trend}), air pressure ${r.kPa.toFixed(1)} kPa, so water boils at ${boilingPointC().toFixed(1)} °C here. ` +
      "Air pressure falls with height above sea level, and water boils when its vapour pressure reaches the air pressure. Change where your lab is in Help and settings.",
  );
  recorder.log(t, "safety-info", { item: "weather" });
}

function glassTick(id: VesselId, v: VesselView, dt: number) {
  let g = glassC.get(id) ?? roomC();
  if (v.volumeMl > 0.5) {
    g += (v.tempC - g) * (1 - Math.exp(-dt / 2)); // wet glass is at the liquid's temperature
  } else {
    const W = v.heatW ?? 0;
    if (W > 0) g = Math.min(sourceMaxC(id), g + (0.5 * W * dt) / registry.type(id).glassJPerK); // about half the heat goes into the glass
    g += (roomC() - g) * (1 - Math.exp(-dt / 150));
    if (W > 0 && g > 110 && !dryWarned.has(id) && haveVessel(id)) {
      dryWarned.add(id);
      bridge.note(id, `The ${vesselName(id)} is being heated dry: the empty glass is already over 100 °C and climbing. Take it off the heat and let it cool before any liquid goes in: a sudden change could crack it.`, "warning", {
        type: "hot",
        ruleId: "glass.dry-heating",
      });
      ui.toast(`Heating an empty ${vesselName(id)}: the glass is getting very hot.`, "warning");
    }
    if (g < 60) dryWarned.delete(id);
  }
  glassC.set(id, g);
}

/**
 * A vessel was dropped. It lies on the floor with everything it held, until it is picked up. The learner is warned that
 * real glass could break; no chance or height of breaking is made up. An impact model, once there is one, belongs here.
 */
function glassFell(id: VesselId) {
  const ml = Math.round(vessels[id].volumeMl * 10) / 10;
  fallen.add(id);
  moved(`the ${vesselName(id)} dropped`);
  safetySlips++;
  recorder.log(t, "glass-dropped", { vessel: id, volumeMl: ml, broke: false, shows: "not-modelled" });
  note(
    `The ${vesselName(id)} was let go of past the edge of the bench and fell to the floor. Real glass could break there${ml > 0 ? ` and spill the ${ml} cm³ in it` : ""}. EduLabs does not simulate the impact, so it is whole and has lost nothing. Set glassware down on the bench, away from the edge. Tap the "Glass on floor" tag to pick it up.`,
    "warning",
  );
  ui.toast(`The ${vesselName(id)} fell on the floor. Real glass could have broken.`, "warning");
  hud.flash("Glass on the floor");
  applyHeat();
  renderTubes();
  renderPPE();
}

const haveVessel = (id: VesselId) => registry.has(id) && collected.has(registry.type(id).kitId) && !fallen.has(id);

function setActive(id: VesselId) {
  if (!haveVessel(id)) {
    note(`Collect ${id === "flask" ? "a conical flask" : id === "beaker" ? "a 250 cm³ beaker" : isTube(id) ? "the test tubes and rack" : `the ${vesselName(id)}`} from the equipment store first.`, "warning");
    return;
  }
  if (id === activeId) return;
  activeId = id;
  ui.mute();
  scene.setActiveVessel(id);
  panel.setVesselName(vesselName(id));
  instruments.setTarget(vesselName(id));
  panel.resetObs();
  recorder.log(t, "vessel", { id });
  if (id !== "beaker") hud.flash(`Working in the ${vesselName(id)}`);
  renderHeating();
  renderSeparation();
  renderTubes();
}

function renderUndo() {
  $<HTMLButtonElement>("undo").disabled = !undoStack.length;
}

/** The one place where safety gear goes on or comes off, whichever way the learner did it. */
function togglePpe(k: PPEKey) {
  changing(`${k} ${ppe[k] ? "taken off" : "put on"}`, () => (ppe[k] = !ppe[k]));
  recorder.log(t, "ppe", { item: k, on: ppe[k] });
  watchHazards();
  renderPPE();
  if (GEAR.every((g) => ppe[g])) scene.leaveGear(); // dressed: on to the bench
}
/** From the 3D lab or the "Wearing" buttons, where nothing else says in words what happened. */
function tapGear(k: PPEKey) {
  togglePpe(k);
  ui.toast(gearSaid(k, ppe));
  if (k === "goggles" && ppe.goggles) wearing.gogglesOn();
}

function renderPPE() {
  for (const k of GEAR) scene.gear.set(k, ppe[k]);
  wearing.show(ppe);
  document.querySelectorAll<HTMLButtonElement>("#ppe .chip").forEach((b) =>
    b.setAttribute("aria-pressed", String(ppe[b.dataset.ppe as PPEKey])),
  );
  const ready = ppe.goggles && ppe.coat && ppe.gloves;
  $("ppe-status").innerHTML =
    (ready ? '<span class="good">✔ Dressed for the lab.</span>' : '<span class="hazard">Put on your protective equipment: you are warned, and can lose safety marks, for handling chemicals without it.</span>') +
    ` <span class="muted">Safety slips: ${safetySlips}</span>`;
}

/** What the transfer rules and the hazards may look at (interaction/transfer-rules.ts, hazards.ts). */
const labFacts: LabFacts = {
  ppe,
  get burnerLit() {
    return heater.lit;
  },
  get roomC() {
    return roomC();
  },
  vessel: (id) => ({ name: vesselName(id), type: registry.type(id), contents: vessels[id], glassC: glassC.get(id) ?? roomC() }),
};

/** The dangers going on, so that each is said once and counts as one slip, from its start to its end. */
const watch = new HazardWatch();

/** A tilt or an open tap asks many times a second. While it goes on being refused, that is one try, and is said once. */
const STREAMS: ReadonlySet<Route> = new Set(["bottle", "glass", "drain", "burette"]);
let stoppedStream: { key: string; t: number } | null = null;

/**
 * Ask before anything moves. Only what cannot happen is refused, and then the learner is told why. What is dangerous
 * is said, logged and counted, and goes ahead: what comes of it is for the engine to work out. Saying, logging and
 * counting are done here and in `tellHazards`, and nowhere else.
 */
function mayTransfer(a: TransferAttempt): { ok: true } | Refused {
  const v = checkTransfer(a, labFacts);
  if (v.ok) {
    tellHazards(hazardsOf(a, labFacts), a);
    return v;
  }
  if (STREAMS.has(a.route)) {
    const key = [v.rule, a.route, a.item?.id, a.from, a.to].join();
    const again = stoppedStream?.key === key && t - stoppedStream.t < 1;
    stoppedStream = { key, t };
    if (again) return v;
  }
  note(v.message, "warning");
  ui.toast(v.message, "warning");
  recorder.log(t, "warning", { rule: v.rule, route: a.route, item: a.item?.id, from: a.from, into: a.to, accepted: false, reason: v.message });
  return v;
}

/** Say what has just become dangerous, and count what is a slip. `a`: the action it came with, if there was one. */
function tellHazards(found: readonly Hazard[], a?: TransferAttempt) {
  const { say, slips } = watch.see(found, t);
  if (!say.length && !slips.length) return;
  safetySlips += slips.length;
  for (const h of say) {
    note(h.message, "warning", `hazard.${h.kind}`);
    recorder.log(t, "hazard", {
      hazard: h.kind, slip: slips.includes(h), shows: h.shows, basis: h.basis, ...(h.missing ? { missing: h.missing } : {}),
      ...(a ? { route: a.route, item: a.item?.id, from: a.from, into: a.to } : { vessel: h.where }),
    });
    if (h.kind === "ppe") {
      hud.flash("Protective equipment missing");
      scene.gear.motion.hint(h.missing!, 6, true); // show where it hangs, and leave the hands and the view alone
    }
  }
  if (say.length) ui.toast(say[0].message, "warning");
  renderPPE();
}

/** What is being poured now, for as long as it goes on. */
const streaming = (): TransferAttempt | null =>
  reagentPour ? { route: "bottle", item: reagentPour.item, to: reagentPour.into }
  : pourSession ? (pourSession.to === "sink" || pourSession.to === "waste" ? { route: "drain", from: pourSession.from } : { route: "glass", from: pourSession.from, to: pourSession.to })
  : null;

/** Doses that have left the instrument and not landed yet. */
let onTheWay = 0;

/** Twice a second of lab time: what the bench itself makes dangerous, and which dangers have ended. */
const WATCH_TICKS = 10;
function watchHazards() {
  watch.settle(labFacts, t, scene.busy || onTheWay > 0);
  const a = streaming();
  if (a) tellHazards(hazardsOf(a, labFacts), a);
  whereabouts();
  if (heater.lit) tellHazards(standingHazards(registry.ids("all").filter((id) => vessels[id].volumeMl > 0), labFacts));
}

/* ---------- more than fits ---------- */

/** Say that some ran over the brim, and count it. */
function ranOver(into: VesselId, what: string, ml: number) {
  bridge.note(into, `The ${vesselName(into)} is full: ${ml.toFixed(1)} cm³ of ${what} ran over the brim onto the bench.`, "warning", { type: "overflow", ruleId: "law.capacity", params: { lostMl: Math.round(ml * 100) / 100 } });
}
/**
 * Put a measured volume of a reagent in a vessel. What fits goes in, and the rest runs over the brim and is counted:
 * landed and spilt make up the whole. A volume that fits goes in exactly as it always has.
 */
function putIn(into: VesselId, item: Item, ml: number, opts: Parameters<typeof bridge.addMeasured>[3] & { dose?: boolean; sayNothing?: boolean } = {}): { r: Outcome<unknown>; landedMl: number; spiltMl: number } {
  const { dose, sayNothing, ...rest } = opts;
  const fits = fitting(vessels[into], ml);
  const r: Outcome<unknown> = fits === ml && dose ? bridge.add(into, item, rest) : fits > 0 ? bridge.addMeasured(into, item, fits, rest) : { ok: true, value: true, faults: [] };
  if (!r.ok) return { r, landedMl: 0, spiltMl: 0 };
  const spiltMl = ml - fits;
  if (spiltMl > 0) {
    green.wasteMl += spiltMl;
    materials.spill(item, spiltMl, into, rest.from);
    showSpills(into);
    if (!sayNothing) {
      ranOver(into, item.name, spiltMl);
      recorder.log(t, "warning", { item: item.id, into, volumeMl: ml, spiltMl, accepted: true, reason: "overflow", volumeAfter: vessels[into].volumeMl });
    }
  }
  return { r, landedMl: fits, spiltMl };
}

function renderGreen() {
  const parts = [`${green.liquidMl} mL of solution`];
  if (green.portions) parts.push(`${green.portions} solid portion${green.portions > 1 ? "s" : ""}`);
  if (green.drops) parts.push(`${green.drops} indicator dose${green.drops > 1 ? "s" : ""}`);
  $("green").innerHTML = `<div><dt>Chemicals used</dt><dd>${parts.join(", ")}</dd></div><div><dt>Sent to waste</dt><dd>${green.wasteMl.toFixed(1)} mL${
    green.wasteSolids ? ` + ${green.wasteSolids} solid lot${green.wasteSolids > 1 ? "s" : ""}` : ""
  }</dd></div>`;
  const taken = items.map((i) => ({ i, n: materials.taken(i) })).filter((x) => x.n > 1e-6);
  if (taken.length)
    $("green").innerHTML += `<div><dt>Taken from the bottles</dt><dd>${taken.map(({ i, n }) => `${esc(i.name)}: ${i.dispense.volumeMl > 0 ? `${n.toFixed(n < 1 ? 2 : 1)} cm³` : `${(portionMassG(i) === null ? `${n.toFixed(1)} portions` : `${(n * portionMassG(i)!).toPrecision(3)} g`)}`}`).join("; ")}. The bottles here are topped up, so they do not run out.</dd></div>`;
  $("green-tip").textContent = "♻ " + GREEN_TIPS[Math.floor(green.liquidMl / 10 + green.portions) % GREEN_TIPS.length];
}

function showInfo(key: InfoKey) {
  if (key === "aircon") return stepAircon();
  if (key === "weather") return roomInfo();
  note(INFO_TEXT[key]);
  recorder.log(t, "safety-info", { item: key });
  if (key === "notebook") {
    ui.open("notebook");
    const nb = $<HTMLTextAreaElement>("nb");
    nb.scrollIntoView({ behavior: "smooth", block: "center" });
    nb.focus();
  }
}

/* ---------- guided practicals ---------- */
const task: { id: string; startIdx: number; flags: TaskFlags; complete: boolean } = { id: "", startIdx: 0, flags: {}, complete: false };

function chooseTask(id: string) {
  const previous = task.id;
  const changed = previous !== id;
  taskSel.value = id;
  setWorkspace(id);
  Object.assign(task, { id, startIdx: recorder.events.length, flags: {}, complete: false });
  recorder.log(t, "practical", { id });
  if (id) scene.leaveGear();
  if (id && vessel().volumeMl > 0) note("Tip: press “Dispose & new beaker” to start this practical with a clean beaker.");
  if (!id && previous === "tit" && ui.current === "titration") ui.close();
  if (id === "tit") {
    if (changed) {
      epoch++;
      instruments.clearResults();
      titrationExperiment?.reset();
    }
    // The acid is the teacher's unlabelled bottle: do not expose the 0.1 M stock label.
    if (selected === "hcl01") {
      selected = null;
      scene.setSelected(null);
      panel.setSelected(null);
      contextBar?.hide();
    }
    scene.setBottleHidden("hcl01", true);
    scene.setTeacherBottle(true);
    panel.maskTeacherAcid(true);
    ui.open("titration");
  } else if (previous === "tit") {
    scene.setBottleHidden("hcl01", false);
    scene.setTeacherBottle(false);
    panel.maskTeacherAcid(false);
  }
  renderTask();
}

function tickTask() {
  if (!task.id) return;
  const r = readings(vessel(), data);
  const f = task.flags;
  if (r.bubbleRate > 0) f.bubbles = true;
  if (/pink/.test(r.colourLabel)) f.pink = true;
  if (f.pink && indicatorsSeen(vessel()).includes("phenolphthalein") && r.hasLiquid && /^colourless/.test(r.colourLabel)) f.neutral = true;
  if (r.tempC >= 27) f.warm = true;
  if (r.solids.precipitate > 1e-5) f.precip = true;
  if (r.solids.cu > 1e-4) f.copper = true;
  if (indicatorsSeen(vessel()).includes("methyl-orange") && r.hasLiquid && /^(orange|red)/.test(r.colourLabel)) f.moEnd = true;
  if (task.id === "tit" && titrationExperiment) f.titrationComplete = titrationExperiment.complete;
  // Titrations happen in the conical flask, whichever vessel is active.
  const fl = vessels.flask;
  const rf = readings(fl, data);
  const ox = fl.species["H2C2O4(aq)"] ?? 0;
  const mn = fl.species["MnO4-"] ?? 0;
  if (rf.tempC >= 60 && ox > 1e-6) f.hot = true;
  if (f.hot && mn > 5e-8 && ox < 2e-6 && rf.hasLiquid) f.mnEnd = true;
  if (indicatorsSeen(fl).includes("phenolphthalein") && /pink/.test(rf.colourLabel)) f.fPink = true;
  if (f.fPink && indicatorsSeen(fl).includes("phenolphthalein") && rf.hasLiquid && /^colourless/.test(rf.colourLabel)) f.fNeutral = true;
  renderTask();
}

function renderTask() {
  const box = $("task-body");
  const p = PRACTICALS[task.id];
  if (testState.on && p) {
    // Test: no step-by-step hints. Steps are still checked for the procedure mark.
    box.innerHTML = `<p class="aim"><strong>Test:</strong> ${p.aim}</p><p class="small muted">No hints in a test. Record a rough titre and at least two accurate titres, then hand in your average.</p>`;
    return;
  }
  if (!p) {
    box.innerHTML = '<p class="muted">Free practice: mix anything on the shelf. Choose a practical above for step-by-step guidance.</p>';
    return;
  }
  const ctx = stepContext(task.flags, recorder.events, task.startIdx);
  let firstOpen = -1;
  const rows = p.steps
    .map(([label, check], i) => {
      const ok = check(ctx);
      if (!ok && firstOpen < 0) firstOpen = i;
      return `<li class="${ok ? "ok" : firstOpen === i ? "next" : ""}">${ok ? "✔" : i + 1} ${label}</li>`;
    })
    .join("");
  const all = firstOpen < 0;
  if (all && !task.complete) {
    task.complete = true;
    note("Practical complete! " + p.done, "test");
    recorder.log(t, "practical-complete", { id: task.id });
  }
  box.innerHTML = `<p class="aim"><strong>Aim:</strong> ${p.aim}</p><ol class="steps">${rows}</ol>${all ? `<p class="done">✅ ${p.done}</p>` : ""}`;
}

/* ---------- lab notebook ---------- */
const nb = $<HTMLTextAreaElement>("nb");
// The notes are kept with the lab they are about, and so with its learner (features/saved-lab.ts). Before, everyone who used
// this browser had the same page of notes: what is still there is offered, and neither shown nor deleted unasked.
{
  const OLD_NOTES = "edulabs-notebook";
  const box = $("nb-old");
  let old = "";
  try {
    old = localStorage.getItem(OLD_NOTES) ?? "";
  } catch {
    /* storage unavailable */
  }
  box.hidden = !old.trim();
  const done = () => {
    box.hidden = true;
    localStorage.removeItem(OLD_NOTES);
  };
  $("nb-old-show").addEventListener("click", () => {
    nb.value = old + (nb.value ? `\n${nb.value}` : "");
    done();
  });
  $("nb-old-delete").addEventListener("click", done);
}
$("nb-add").addEventListener("click", () => {
  const last = [...vessel().observations].reverse().find((o) => o.kind === "observation" || o.kind === "test");
  if (!last) return;
  nb.value += (nb.value && !nb.value.endsWith("\n") ? "\n" : "") + `[${last.t.toFixed(0)}s] ${last.text}\n`;
});

recorder.extra = () => ({
  notebook: nb.value,
  ppe: { ...ppe },
  safetySlips,
  green: { ...green },
  practical: task.id ? { id: task.id, complete: task.complete } : null,
  /** Stage B5: the whole session, to play back, and where the rest of the bench stands now. */
  session: session.record(),
  bench: benchState(),
});
recorder.tick = () => session.clock.tick;

/** Every action event carries the same lab context, so a teacher can reconstruct a mistake. */
recorder.context = () => ({
  stage: task.id || "free",
  ppe: { ...ppe },
  safetySlips,
  activeVessel: activeId,
  roomC: Math.round(roomC() * 10) / 10,
  roomKPa: getRoom().kPa,
  vesselC: Math.round(vessel().tempC * 10) / 10,
  volumes: Object.fromEntries(
    registry.ids().map((id) => [id, Math.round(vessels[id].volumeMl * 100) / 100]),
  ),
});

/** Stage 6: the ticked chemistry event streams (one per vessel), for replay and review. */
recorder.chemLog = () => Object.fromEntries([...eventLogs].map(([id, log]) => [id, log.ticks]));

/* ---------- core actions ---------- */
/* ---------- stockroom: bottles carried to the bench tray ---------- */
/**
 * Stockroom bottles set out at a bench. Stage 4B: as many as the bench has room for (an island's
 * reagent shelf and tray, by the bottles' real sizes; the wall bench's six tray slots).
 */
const benchStock = new Set<string>();
const onTray = (id: string) => benchStock.has(id);

/** Carry a stockroom bottle to your bench. False (with a message) when the tray is full. */
function takeStock(id: string): boolean {
  if (onTray(id)) return true;
  const item = items.find((i) => i.id === id)!;
  // Stage 4B: is there room at this bench? If not, the bottle stays in the stockroom.
  const room = scene.canSetOut(`stock:${id}`);
  if (!room.ok || !scene.placeStock(id, 0)) {
    const msg = room.message || `No room for the ${item.name} at ${scene.benchName()}. It stays in the stockroom.`;
    note(msg, "warning");
    hud.flash(msg);
    return false;
  }
  benchStock.add(id);
  scene.world.setStockOnShelf(id, false);
  recorder.log(t, "fetch-stock", { item: id, chemId: item.chemId });
  note(`${item.name} carried from the stockroom to ${scene.benchName()}.`);
  renderTray();
  whereabouts();
  inventory?.sync();
  return true;
}

function returnStock(id: string) {
  if (!benchStock.delete(id)) return;
  if (selected === id) {
    selected = null;
    scene.setSelected(null);
    panel.setSelected(null);
    contextBar?.hide();
  }
  scene.placeStock(id, null);
  scene.world.setStockOnShelf(id, true);
  recorder.log(t, "return-stock", { item: id });
  renderTray();
  inventory?.sync();
}

/* ---------- equipment store: apparatus collected to the side bench ---------- */
/** Which bench-scene object an apparatus item is (Stage 4A ownership); others wait on the side bench. */
const APPARATUS_UNIT: Record<string, string> = {
  beaker250: "beaker", burette: "rig", conical: "rig", tile: "rig", hotplate: "hotplate", tripod: "burner", bunsen: "burner",
  waterbath: "bath", testtubes: "rack", balance: "balance", volflask: "volflask",
  pipette25: "pipette25", pipette20: "pipette20", cyl10: "cyl10", cyl25: "cyl25", cyl50: "cyl50", cyl100: "cyl100",
};
const collected = new Set<string>();

function takeApparatus(id: string) {
  const a = APPARATUS.find((x) => x.id === id)!;
  if (collected.has(id)) return;
  // Stage 4B: is there room at this bench? If not, it stays in the equipment store.
  const unit = APPARATUS_UNIT[id];
  if (unit && ["beaker", "rig", "hotplate", "burner", "bath", "rack"].includes(unit)) {
    const room = scene.canSetOut(unit);
    if (!room.ok) {
      note(room.message, "warning");
      hud.flash(room.message);
      return;
    }
  }
  if (!scene.world.setApparatusOnBench(id, true)) {
    hud.flash("The side bench is full. Return something to the equipment store first.");
    return;
  }
  collected.add(id);
  recorder.log(t, "take-apparatus", { item: id });
  note(`${a.name} collected for ${scene.benchName()}.`);
  renderTray();
  whereabouts();
  inventory?.sync();
}

/** A vessel's marker label comes off when it is washed up and put away. */
function wipeLabel(id: VesselId) {
  if (!glassLabels.delete(id)) return;
  scene.setVesselLabel(id, "");
}

function returnApparatus(id: string) {
  if (!collected.has(id)) return;
  const inIt = TOOL_INDEX[id] !== undefined ? materials.load(id) : null;
  if (inIt) {
    // Nothing goes back to the store full, and nothing disappears on the way.
    if (runningIn.has(id)) return;
    materials.discard(toolPlace(id), "waste");
    green.wasteMl += inIt.ml;
    renderGreen();
    note(`The ${holding(inIt)} in the ${toolName(id)} went into the waste container, and the ${id.startsWith("pipette") ? "pipette" : "cylinder"} was rinsed before it went back.`);
  }
  collected.delete(id);
  // A piece on the floor is picked up first: it cannot go back into the store and stay on the floor.
  for (const v of registry.ids()) if (registry.type(v).kitId === id) pickUpFallen(v);
  for (const v of registry.ids()) if (registry.type(v).kitId === id) wipeLabel(v);
  scene.world.setApparatusOnBench(id, false);
  recorder.log(t, "return-apparatus", { item: id });
  renderTray();
  inventory?.sync();
}

/* ---------- heating: where each vessel stands ---------- */
const HEAT = instrumentSpecs.heating;
const placeOf = Object.defineProperties({}, Object.fromEntries((["beaker", "flask"] as const).map((id) => [id, {
  enumerable: true, get: () => controls.get<Place>(`on:${id}`, "bench"), set: (p: Place) => controls.set(`on:${id}`, p),
}]))) as Record<string, Place>;
const placeFor = (id: VesselId): Place => placeOf[id] ?? "bench";
/** The vessel that stands on or in a heater, if there is one. */
const standingOn = (heater: Place) => registry.ids().find((id) => placeFor(id) === heater);
/** The scene moves these two between the bench and the heaters. */
const sceneMoves = (id: VesselId): id is "beaker" | "flask" => id === "beaker" || id === "flask";
const PLACE_NAME: Record<Place, string> = { bench: "on the bench", hotplate: "on the hot plate", tripod: "on the tripod over the Bunsen", bath: "in the water bath" };
const PLACE_KIT: Record<Place, string | null> = { bench: null, hotplate: "hotplate", tripod: "tripod", bath: "waterbath" };

/** Move the working vessel. One vessel at a time on a heater; its type says which heaters it may go on. */
function placeVessel(id: VesselId, place: Place): boolean {
  // The scene can stand only the beaker and the flask on a heater so far.
  if (!registry.type(id).heat.length || !sceneMoves(id)) {
    note(isTube(id) ? "Test tubes stay in the rack here: heat solutions in the beaker or the conical flask." : `The ${vesselName(id)} is not heated here: heat solutions in the beaker or the conical flask.`, "warning");
    return false;
  }
  const kit = PLACE_KIT[place];
  if (kit && !collected.has(kit)) {
    note(`Collect the ${APPARATUS.find((a) => a.id === kit)!.name.toLowerCase()} from the equipment store first.`, "warning");
    return false;
  }
  if (place !== "bench" && !registry.type(id).heat.includes(place)) {
    note(id === "flask" ? "The conical flask stays clamped under the burette: heat it on the hot plate or in the water bath instead." : `The ${vesselName(id)} cannot be heated ${PLACE_NAME[place]}.`, "warning");
    return false;
  }
  // Stage 4A: the vessel and the heater must be on the same bench.
  const apart = sceneMoves(id) ? scene.placeConflict(id, place) : null;
  if (apart) {
    note(apart, "warning");
    return false;
  }
  // Only one vessel fits on a heater or in the bath.
  const other = place === "bench" ? undefined : standingOn(place);
  if (other !== undefined && other !== id) {
    if (sceneMoves(other)) scene.setPlace(other, "bench");
  }
  // One step for Undo, with where the vessel stood on the bench before (the scene has it at its new place already).
  const was = JSON.stringify([controls.state(), standing()]);
  saveStep([], false, true, `the ${vesselName(id)} moved`);
  if (other !== undefined && other !== id) placeOf[other] = "bench";
  placeOf[id] = place;
  if (sceneMoves(id)) scene.setPlace(id, place);
  whereabouts();
  if (JSON.stringify([controls.state(), standing()]) === was) dropUndo();
  recorder.log(t, "place-vessel", { vessel: id, place });
  note(`${cap(vesselName(id))} placed ${PLACE_NAME[place]}.`);
  if (place === "tripod" && !heater.lit) note("Light the Bunsen burner to start heating.");
  if (place === "hotplate" && heater.hotplate === "off") note("Turn the hot plate on (Low, Medium or High).");
  renderHeating();
  return true;
}

/** Each frame: set the heat going into each vessel from where it stands. */
function applyHeat() {
  for (const id of registry.ids()) {
    if (!registry.type(id).heat.length) continue;
    // In the hand it is off the heat, whatever it stood on.
    const p = scene.inHand(id) || fallen.has(id) ? "bench" : placeFor(id);
    bridge.setHeat(id, p, p === "hotplate" ? HEAT.hotplateW[heater.hotplate] : p === "tripod" && heater.lit ? HEAT.bunsenW : 0, p === "bath" ? heater.bathC : null);
  }
}

function renderHeating() {
  $("heat-vessel").textContent = vesselName(activeId);
  document.querySelectorAll<HTMLButtonElement>(".place-row [data-place]").forEach((b) => {
    const p = b.dataset.place as Place;
    const kit = PLACE_KIT[p];
    const { heat } = registry.type(activeId);
    b.setAttribute("aria-pressed", String(heat.length > 0 && placeFor(activeId) === p));
    b.disabled = !heat.length || (!!kit && !collected.has(kit)) || (p !== "bench" && !heat.includes(p));
  });
  const missing = (["hotplate", "tripod", "waterbath"] as const).filter((k) => !collected.has(k));
  $("heat-need").hidden = missing.length === 3 ? false : true;
  $("heat-need-text").textContent = "Collect a hot plate, a tripod and gauze or a water bath from the equipment store to heat.";
  scene.setHeatKit({ hotplate: collected.has("hotplate"), tripod: collected.has("tripod"), bath: collected.has("waterbath") });
  scene.setHotplateLevel({ off: 0, low: 0.35, medium: 0.65, high: 1 }[heater.hotplate]);
  scene.setBathDisplay(heater.bathC);
}

const NEXT_LEVEL = { off: "low", low: "medium", medium: "high", high: "off" } as const;
/** Set the hot plate dial (from the Heating card or by tapping the hot plate). */
function setHotplate(level: HotplateLevel) {
  const sel = $<HTMLSelectElement>("hp-level");
  sel.value = level;
  sel.dispatchEvent(new Event("change"));
  ui.toast(`Hot plate: ${level}`);
}
$<HTMLSelectElement>("hp-level").onchange = (e) => {
  changing("the hot plate's setting", () => (heater.hotplate = (e.target as HTMLSelectElement).value as HotplateLevel));
  recorder.log(t, "hotplate", { level: heater.hotplate });
  renderHeating();
};
$<HTMLInputElement>("bath-set").onchange = (e) => {
  const v = Number((e.target as HTMLInputElement).value);
  changing("the water bath's setting", () => (heater.bathC = Math.max(HEAT.bathMinC, Math.min(HEAT.bathMaxC, Number.isFinite(v) ? v : 65))));
  (e.target as HTMLInputElement).value = String(heater.bathC);
  recorder.log(t, "bath-set", { c: heater.bathC });
  scene.setBathDisplay(heater.bathC);
};
document.querySelectorAll<HTMLButtonElement>(".place-row [data-place]").forEach((b) => (b.onclick = () => placeVessel(activeId, b.dataset.place as Place)));
$("heat-fetch").onclick = () => scene.goTo("store");

/* ---------- meters ---------- */
/** Seeded from the session's instrument seed once the instruments exist (see below). */
let phMeter = new PhMeter(1);
const colorimeter = new Colorimeter();
const stopwatch = new Stopwatch();
const colFilter = $<HTMLSelectElement>("col-filter");
colFilter.innerHTML = meterSpecs.colorimeter.filters.map((f) => `<option value="${f.nm}" ${f.nm === 525 ? "selected" : ""}>${f.name}</option>`).join("");
colFilter.onchange = () => {
  colorimeter.nm = Number(colFilter.value);
  recorder.log(t, "meter", { meter: "colorimeter", filter: colorimeter.nm });
};
$("ph-calibrate").onclick = () => {
  phMeter.calibrate();
  note("pH meter calibrated: electrode rinsed with distilled water, set to 7.00 in the pH 7 buffer, rinsed, then set to 4.00 in the pH 4 buffer. Rinse it again before each reading.");
  recorder.log(t, "meter", { meter: "ph", action: "calibrate" });
  renderMeters();
};
$("col-zero").onclick = () => {
  colorimeter.zeroed = true;
  note("Colorimeter zeroed on a cuvette of distilled water (the blank). Wipe the clear faces of the cuvette before each reading.");
  recorder.log(t, "meter", { meter: "colorimeter", action: "zero" });
  renderMeters();
};
$("sw-start").onclick = () => {
  if (stopwatch.running) stopwatch.stop(t);
  else stopwatch.start(t);
  recorder.log(t, "meter", { meter: "stopwatch", action: stopwatch.running ? "start" : "stop", s: stopwatch.elapsed(t) });
  $("sw-start").textContent = stopwatch.running ? "Stop" : "Start";
};
$("sw-lap").onclick = () => {
  stopwatch.lap(t);
  $("sw-laps").innerHTML = stopwatch.laps.map((l) => `<li>${formatStopwatch(l)}</li>`).join("");
};
$("sw-reset").onclick = () => {
  stopwatch.reset();
  $("sw-start").textContent = "Start";
  $("sw-laps").innerHTML = "";
};
$("meter-fetch").onclick = () => scene.goTo("store");

function renderMeters() {
  const has = (id: string) => collected.has(id);
  $("m-ph").hidden = !has("phmeter");
  $("m-cond").hidden = !has("conductivity");
  $("m-col").hidden = !has("colorimeter");
  $("m-sw").hidden = !has("stopwatch");
  $("meter-need").hidden = ["phmeter", "conductivity", "colorimeter", "stopwatch"].some(has);
  $("ph-cal").textContent = phMeter.calibrated ? "calibrated" : "not calibrated";
  $("ph-cal").classList.toggle("warn", !phMeter.calibrated);
  $("col-zero-badge").textContent = colorimeter.zeroed ? "zeroed" : "not zeroed";
  $("col-zero-badge").classList.toggle("warn", !colorimeter.zeroed);
  scene.setProbes({ ph: has("phmeter"), cond: has("conductivity") });
}

/** Live meter displays (a few times a second). */
function updateMeters(pH: number) {
  if (collected.has("phmeter")) {
    const r = phMeter.read(vessel().volumeMl > 0 ? pH : NaN);
    $("ph-val").textContent = r.value === null ? "---" : r.value.toFixed(2);
  }
  if (collected.has("conductivity")) {
    const c = conductivity(vessel());
    const k = c.uScm;
    $("cond-val").textContent = k === null ? "---" : k >= 2000 ? `${(k / 1000).toPrecision(3)} mS/cm` : `${k.toPrecision(3)} µS/cm`;
    $("cond-note").textContent = c.missing.length
      ? `Not counted (no conductivity data yet): ${c.missing.join(", ")}.`
      : "Ideal (infinite-dilution) values: real concentrated solutions read a little lower.";
  }
  if (collected.has("colorimeter")) {
    const r = colorimeter.read(vessel(), data);
    $("col-val").textContent = r.A === null ? "---" : `A ${r.A.toFixed(3)}   ${r.T!.toFixed(1)} %T`;
    $("col-note").textContent = r.reason ?? "1 cm cuvette of the working vessel's liquid.";
  }
  if (collected.has("stopwatch")) {
    const s = formatStopwatch(stopwatch.elapsed(t));
    $("sw-val").textContent = s;
    hud.setStopwatch(stopwatch.running || stopwatch.elapsed(t) > 0 ? s : null);
  }
}

/* ---------- separation and test tubes ---------- */
let lastResidue: Residue | null = null;
const solidLabel = (s: string) => (data.precipitates ?? []).find((p) => p.species === s)?.label ?? s.replace("(s)", "");

function renderSeparation() {
  const has = (id: string) => collected.has(id);
  $("sep-need").hidden = ["testtubes", "filtration", "centrifuge", "sepfunnel", "distillation"].some(has);
  $("tube-box").hidden = !has("testtubes");
  document.querySelectorAll<HTMLButtonElement>(".sep-actions [data-need]").forEach((b) => (b.disabled = !has(b.dataset.need!)));
  // Receivers: any vessel on the bench except the working one
  const into = $<HTMLSelectElement>("sep-into");
  const keep = into.value;
  const ids = registry.ids().filter((id) => id !== activeId && haveVessel(id));
  into.innerHTML = ids.map((id) => `<option value="${id}">${vesselName(id)}</option>`).join("");
  if (ids.includes(keep as VesselId)) into.value = keep;
  const pick = $<HTMLSelectElement>("tube-pick");
  const keepT = pick.value;
  pick.innerHTML = TUBE_IDS.filter((id) => id !== activeId).map((id) => `<option value="${id}">${vesselName(id)}</option>`).join("");
  if ([...pick.options].some((o) => o.value === keepT)) pick.value = keepT;
  $("sep-seal").textContent = vessel().sealed ? "Remove the stopper" : "Stopper the working vessel";
}

let tubeSig = "";
function renderTubes() {
  if (!collected.has("testtubes")) return;
  const sig = activeId + TUBE_IDS.map((id) => `${vessels[id].volumeMl.toFixed(1)}:${readings(vessels[id], data).liquidColor}`).join("|");
  if (sig === tubeSig) return;
  tubeSig = sig;
  $("tube-row").innerHTML = TUBE_IDS.map((id, k) => {
    const v = vessels[id];
    const r = readings(v, data);
    const h = Math.min(100, (v.volumeMl / sepData.testTubeMl) * 100);
    return `<button class="tube-chip" data-tube="${id}" aria-pressed="${id === activeId}" title="${vesselName(id)}: ${v.volumeMl.toFixed(1)} cm³, ${r.colourLabel}">
      <span class="fill"><i style="height:${h}%;background:${r.liquidColor};opacity:${Math.max(0.45, r.liquidAlpha)}"></i></span>${k + 1}<span>${v.volumeMl.toFixed(1)}</span></button>`;
  }).join("");
  document.querySelectorAll<HTMLButtonElement>("#tube-row [data-tube]").forEach((b) => (b.onclick = () => setActive(b.dataset.tube as VesselId)));
}

/** The filter papers that are still about, and what is on them. They stay until they are thrown away. */
function renderPapers() {
  const box = $("sep-papers");
  box.hidden = !materials.papers.length;
  if (!materials.papers.length && $("sep-residue").textContent) $("sep-residue").textContent = "";
  box.innerHTML = materials.papers
    .map((p, i) => {
      const on = Object.keys(materials.ledger.at(p.id)).filter((s) => s.endsWith("(s)") && materials.ledger.at(p.id)[s] > 1e-9);
      return `<li>${p.where === "funnel" ? "In the funnel" : "Laid aside"}: filter paper ${i + 1}, ${on.length ? `with ${on.map(solidLabel).map(esc).join(", ")}` : "no residue"}, wet with ${materials.volumeOf(p.id).toFixed(1)} cm³. <button data-paper="${p.id}">Throw it away</button></li>`;
    })
    .join("");
  box.querySelectorAll<HTMLButtonElement>("[data-paper]").forEach((b) => {
    b.onclick = () => {
      snapshot([], false, true);
      const ml = materials.volumeOf(b.dataset.paper!);
      materials.discard(b.dataset.paper!, "waste");
      green.wasteMl += ml;
      renderGreen();
      renderPapers();
      recorder.log(t, "dispose", { what: "filter paper", to: "waste", ml: Math.round(ml * 100) / 100, ok: true });
      ui.toast("Filter paper and residue put in the waste container.");
    };
  });
}

const receiver = (): VesselId | null => ($<HTMLSelectElement>("sep-into").value as VesselId) || null;

function sepDone(what: string, into: VesselId | null, detail: Record<string, unknown> = {}) {
  recorder.log(t, "separate", { what, from: activeId, into, ...detail });
  updateLayers();
  renderTubes();
  renderSeparation();
}

$("tube-pour").onclick = () => {
  const to = $<HTMLSelectElement>("tube-pick").value as VesselId;
  const ml = Number($<HTMLInputElement>("tube-ml").value);
  const rate = Number($<HTMLSelectElement>("tube-rate").value); // cm³/s: careful, steady or quick
  if (!haveVessel(activeId) || !(vessel().volumeMl > 0)) return note("The working vessel is empty.", "warning");
  if (!mayTransfer({ route: "panel-pour", from: activeId, to }).ok) return;
  snapshot([to]);
  const r = bridge.pour(activeId, to, ml, rate);
  if (!r.ok && r.code === "engine-error") return refused(r);
  if (!r.ok) dropUndo();
  const moved = r.ok ? r.value.landedMl : 0;
  if (r.ok && r.value.leftMl > moved) showSpills(to);
  note(moved > 0 ? `${moved.toFixed(1)} cm³ poured into ${vesselName(to)}.` : `${vesselName(to)} is full.`, moved > 0 ? "info" : "warning");
  sepDone("pour", to, { ml: moved });
};
$("sep-seal").onclick = () => {
  if (!registry.type(activeId).stopper) return note(`${activeId === "beaker" ? "A beaker" : `The ${vesselName(activeId)}`} is open at the top: it cannot be stoppered — use a conical flask or a test tube.`, "warning");
  if (!vessel().sealed && !(vessel().volumeMl > 0)) return note("There is nothing to keep in: the vessel is empty.", "warning");
  snapshot();
  const r = vessel().sealed ? bridge.unseal(activeId) : bridge.seal(activeId);
  if (!r.ok) return refused(r);
  recorder.log(t, "seal", { sealed: vessel().sealed });
  renderSeparation();
  updateLayers();
  renderTubes();
};
$("sep-filter").onclick = () => {
  const into = receiver();
  if (!into) return note("Collect a second vessel to catch the filtrate.", "warning");
  if (!(vessel().volumeMl > 0)) return note("There is nothing to filter.", "warning");
  if (!mayTransfer({ route: "panel-separate", from: activeId, to: into }).ok) return;
  snapshot([into]);
  const r = bridge.filter(activeId, into);
  if (!r.ok) return refused(r);
  lastResidue = r.value;
  const solids = Object.keys(lastResidue.species).filter((s) => lastResidue!.species[s] > 1e-9);
  $("sep-residue").textContent = solids.length ? `Residue on the filter paper: ${solids.map(solidLabel).join(", ")}. The filtrate is in the ${vesselName(into)}.` : `No residue. The filtrate is in the ${vesselName(into)}.`;
  note(`Filtered through a fluted filter paper in the funnel. Filtrate in the ${vesselName(into)}. The wet paper keeps about ${sepData.filterPaperRetainsMl} cm³.`);
  renderPapers();
  showSpills(into);
  sepDone("filter", into, { residue: solids });
};
$("sep-centrifuge").onclick = () => {
  if (!registry.type(activeId).centrifuge) return note("Centrifuge tubes: work in a test tube, and balance it with a tube of water opposite.", "warning");
  const r = bridge.centrifuge(activeId);
  if (!r.ok) return note(r.message, "warning");
  sepDone("centrifuge", null);
};
$("sep-decant").onclick = () => {
  const into = receiver();
  if (!into) return;
  if (vessel().volumeMl > 0 && !mayTransfer({ route: "panel-separate", from: activeId, to: into }).ok) return;
  snapshot([into]);
  const r = bridge.decant(activeId, into);
  if (!r.ok) refused(r);
  if (r.ok || r.code === "empty") sepDone("decant", into);
};
$("sep-drain").onclick = () => {
  const into = receiver();
  if (!into) return;
  if (vessel().volumeMl > 0 && !mayTransfer({ route: "panel-separate", from: activeId, to: into }).ok) return;
  snapshot([into]);
  const r = bridge.drainLower(activeId, into);
  if (!r.ok && r.code !== "empty") return refused(r);
  if (!r.ok) {
    // No liquid, so no layers: said in the engine's words for a single layer.
    dropUndo();
    bridge.note(activeId, "Only one layer: the liquids mix, so a separating funnel cannot separate them.", "warning", { type: "separated", ruleId: "action.separate", params: { layers: 1 } });
  }
  sepDone("separating-funnel", into, { layer: r.ok ? r.value?.name ?? null : null });
};
$("sep-distil").onclick = () => {
  const into = receiver();
  if (!into) return;
  const head = Number($<HTMLSelectElement>("sep-head").value);
  if (vessel().volumeMl > 0 && !mayTransfer({ route: "panel-separate", from: activeId, to: into }).ok) return;
  snapshot([into]);
  const r = bridge.distil(activeId, into, head);
  if (!r.ok && r.code !== "empty") return refused(r);
  if (!r.ok) {
    // No liquid, so nothing to boil: said in the engine's words.
    dropUndo();
    bridge.note(into, `Nothing distilled below ${head} °C.`, "info", { type: "distilled", ruleId: "action.distill", params: { collectedMl: 0, headC: head } });
  }
  const { collectedMl, fractions } = r.ok ? r.value : { collectedMl: 0, fractions: [] };
  note(fractions.length ? `Distilled up to ${head} °C at the still head: ${collectedMl.toFixed(1)} cm³ collected in the ${vesselName(into)}.` : `Nothing boils below ${head} °C here.`);
  sepDone("distil", into, { head, fractions });
};
$("sep-fetch").onclick = () => scene.goTo("store");

/** Layers the separating funnel would show for the working vessel. */
function updateLayers() {
  if (!collected.has("sepfunnel") || !(vessel().volumeMl > 0)) {
    $("sep-layers").textContent = "";
    return;
  }
  const ls = layers(vessel());
  $("sep-layers").textContent =
    ls.length > 1
      ? `In the separating funnel: ${ls.map((l, i) => `${i === 0 ? "lower" : "upper"} ${l.name} ${l.volumeMl.toFixed(1)} cm³ (${l.density.toFixed(2)} g/cm³)`).join("; ")}.`
      : "In the separating funnel: one layer only (the liquids mix).";
}

/** Does the learner have this instrument at the bench? */
function hasInstrument(kind: "burette" | "pipette" | "cylinder" | "thermometer" | "balance", size?: number) {
  return APPARATUS.some((a) => collected.has(a.id) && a.instrument === kind && (size === undefined || a.size === undefined || a.size === size || a.id === `pipette${size}`));
}

function renderTray() {
  const bottles = benchStock.size;
  hud.setTray(`Out of the stores: ${bottles} stockroom bottle${bottles === 1 ? "" : "s"} · ${collected.size} apparatus`);
  scene.setRig({ beaker: collected.has("beaker250"), burette: collected.has("burette"), flask: collected.has("conical"), tile: collected.has("tile") });
  // If the working vessel is not on the bench, switch to one that is.
  scene.setTubes(collected.has("testtubes"));
  scene.setHandTools(Object.keys(TOOL_INDEX).filter((id) => collected.has(id)));
  if (held && held.kind !== "boat" && !collected.has(held.tool)) putDown();
  scene.setStations((["balance", "volflask"] as const).filter((id) => collected.has(id)));
  renderBalance();
  renderVolFlask();
  if (!haveVessel(activeId)) {
    const other = [...registry.ids().filter((id) => !isTube(id)), "tube0"].find((id) => id !== activeId && haveVessel(id));
    if (other) setActive(other);
  }
  scene.setActiveVessel(activeId);
  instruments.setAvailable({
    burette: hasInstrument("burette"),
    flask: collected.has("conical"),
    pipettes: [25, 20].filter((n) => collected.has(`pipette${n}`)),
    cylinders: [10, 25, 50, 100].filter((n) => collected.has(`cyl${n}`)),
  });
  panel.markOnBench([...benchStock]);
  renderHeating();
  renderMeters();
  renderSeparation();
  renderTubes();
  inventory?.sync();
}

/** The last thing used was a mouse or touchpad (not a finger, and not the keyboard). */
let mouseLast = false;
window.addEventListener("pointerdown", (e) => (mouseLast = e.pointerType !== "touch"), { capture: true });
window.addEventListener("keydown", () => (mouseLast = false), { capture: true });
const mouseHands = () => mouseLast && scene.keepHolding;

/** Chosen from a list: by mouse it goes straight into the hand, otherwise it is selected as always. */
function choose(id: string) {
  if (!mouseHands() || scene.mode === "walk") return select(id);
  const item = itemOf(id);
  if (item?.shelf === "stock" && !takeStock(id)) return;
  scene.takeNext(id);
}

const select = (id: string) => {
  if (scene.busy) return;
  if (task.id === "tit" && id === "hcl01") {
    note(
      "The acid for this practical is the teacher's unlabelled bottle. Use the Pipette acid action in the Titration card; the 0.1 M bottle is not the unknown.",
      "warning",
    );
    ui.open("titration");
    return;
  }
  // Tapping the selected reagent again keeps it selected, so repeat pours are one tap on "Add".
  if (selected === id) {
    showSelectedContext();
    return;
  }
  const item = items.find((i) => i.id === id);
  // Choosing a stockroom bottle from the list fetches it to the bench tray first.
  if (item?.shelf === "stock" && !takeStock(id)) return;
  selected = id;
  scene.setSelected(selected);
  panel.setSelected(selected);
  recorder.log(t, "select", { item: selected });
  showSelectedContext();
  inventory?.sync();
  if (scene.labelFocused) scene.unfocusLabel();
  if (heater.lit && isFlammable(item)) note(flameWarning(item!), "warning");
};

function showBurner() {
  const on = heater.lit;
  scene.setBurner(on);
  const b = $<HTMLButtonElement>("burner");
  b.setAttribute("aria-pressed", String(on));
  b.textContent = on ? "🔥 Bunsen burner: lit" : "🔥 Bunsen burner: off";
}
function setBurner(on: boolean) {
  changing(`the Bunsen burner ${on ? "lit" : "turned off"}`, () => (heater.lit = on));
  showBurner();
  recorder.log(t, "burner", { on });
  watchHazards();
  const item = items.find((i) => i.id === selected);
  if (on) {
    note(
      isFlammable(item)
        ? `Burner lit while ${item!.name} is out. ${flameWarning(item!)}`
        : "Bunsen burner lit: blue roaring flame. Keep flammable bottles (flame pictogram) away while it burns.",
      isFlammable(item) ? "warning" : "info",
    );
  } else {
    note("Bunsen burner turned off at the gas tap.");
  }
}

const add = async () => {
  if (!selected || scene.busy) return;
  const item = items.find((i) => i.id === selected)!;
  if (!haveVessel(activeId)) {
    const msg = "Your bench has no beaker or flask yet. Collect a 250 cm³ beaker from the equipment store.";
    note(msg, "warning");
    hud.flash(msg);
    return;
  }
  if (!mayTransfer({ route: "dose", item, to: activeId, doseMl: item.dispense.volumeMl }).ok) return;
  const into = activeId;
  const volumeBefore = vessel().volumeMl;
  panel.setBusy(true);
  snapshot();
  await scene.pour(item, () => {
    const mass = hasInstrument("balance") ? portionMassG(item) : null;
    // Distilled water into an emptied, unrinsed vessel is a rinse: say so rather than warn.
    const v = vessels[into];
    const rinse = item.id === "water" && onlyFilm(v);
    const { r, landedMl, spiltMl } = putIn(into, item, item.dispense.volumeMl, { ...(mass !== null ? { shown: `${set.balance.reading(mass)!.toFixed(2)} g on the balance` } : {}), rinse, dose: true });
    const ok = r.ok;
    sayNotAdded(into, r);
    recorder.log(t, ok ? "pour" : "warning", {
      item: item.id,
      volumeMl: spiltMl > 0 ? landedMl : item.dispense.volumeMl,
      ...(spiltMl > 0 ? { spiltMl } : {}),
      ...(item.kind === "solid" ? { tool: toolFor(item) } : {}),
      accepted: ok && (landedMl > 0 || !(spiltMl > 0)),
      volumeBefore,
      volumeAfter: vessels[into].volumeMl,
    });
    afterPour(spiltMl > 0 ? { ...item, dispense: { ...item.dispense, volumeMl: landedMl } } : item, ok);
  }, into);
  panel.setBusy(false);
};

/** Keep the compact selected-object strip in step with the bench. */
function showSelectedContext() {
  if (!contextBar) return;
  if (mouseHands()) return contextBar.hide(); // by mouse the bottle itself is used: no buttons
  const item = items.find((i) => i.id === selected);
  if (!item) {
    contextBar.hide();
    return;
  }
  const rec = recordFor(item);
  const signal = rec?.label.signal_word;
  const hazard = signal && signal !== "None" ? ` · ${signal}` : "";
  const stock = item.shelf === "stock";
  const actions = [
    { label: "Add", primary: true, title: "Pour this reagent into the working vessel", run: () => void add() },
    { label: "Inspect", title: "Open the safety sheet and detailed actions", run: () => ui.open("reagent") },
    { label: "Focus", title: "Move the camera to this bottle", run: () => scene.focusSelected() },
    { label: "⟲", title: "Turn the bottle left to read its label", run: () => scene.rotateSelected(-25) },
    { label: "⟳", title: "Turn the bottle right to read its label", run: () => scene.rotateSelected(25) },
  ];
  if (stock && onTray(item.id)) {
    actions.push({
      label: "Return",
      title: "Put this bottle back in the stockroom",
      run: () => {
        returnStock(item.id);
        contextBar?.hide();
      },
    });
  }
  contextBar.show({
    name: item.name,
    meta: `${item.formula} · ${item.kind}${hazard}${stock ? " · stockroom" : ""}`,
    swatch: item.color,
    actions,
  });
}

/* ---------- measuring instruments ---------- */
/** Deliver a measured volume (pipette, cylinder or burette) into the right vessel. */
function deliverMeasured(item: Item, trueCm3: number, how: "pipette" | "cylinder" | "burette", shown?: string, tool = ""): boolean {
  const may = (to: VesselId) => mayTransfer({ route: how === "burette" ? "burette" : "tool", item, to, doseMl: trueCm3 }).ok;
  if (how === "burette") {
    if (!scene.flaskUnderBurette) {
      note("The flask is not under the burette. Put it back on the bench or the hot plate under the burette first.", "warning");
      return false;
    }
    // The burette always delivers into the conical flask clamped under it.
    if (activeId !== "flask") setActive("flask");
    // Asked *before* the animation. If it cannot go in, the caller (the panel) puts the liquid back: a refused
    // transfer must conserve volume.
    if (!may("flask")) return false;
    const volumeBefore = vessels.flask.volumeMl;
    // Air in the jet is delivered before the liquid: subtract it from the volume that
    // actually reaches the flask, so the recorded titre (scale) is realistically high.
    const airCm3 = task.id === "tit" ? titrationExperiment?.takeBubble(trueCm3) ?? 0 : 0;
    const chemicalCm3 = Math.max(0, trueCm3 - airCm3);
    const target = vessels.flask;
    const flight = materials.buretteRan(chemicalCm3, airCm3);
    const falling = trueCm3 < 0.2; // a drop, which lands later
    const run = falling ? null : tapRun;
    const land = (): boolean => {
      if (falling) onTheWay--;
      // Undone or washed while the drop fell: it lands in nothing, and must not appear in the clean flask.
      // All air: the level in the burette falls, and nothing reaches the flask.
      const lands = vessels.flask === target && chemicalCm3 > 0;
      // A held tap runs over for as long as it is open: that is said and logged once, when it closes.
      const { r, landedMl, spiltMl } = lands ? putIn("flask", item, chemicalCm3, { quiet: true, sayNothing: !!run, from: flight ?? undefined }) : { r: { ok: true }, landedMl: chemicalCm3, spiltMl: 0 };
      const ok = r.ok;
      if (!lands && flight) materials.loseFlight(flight); // washed away; or undone, and then there is nothing left to lose
      if (ok) {
        if (run && spiltMl > 0) {
          if (!run.spiltMl) ui.toast("The conical flask is full: the solution is running over the brim. Close the tap.", "warning");
          run.spiltMl += spiltMl;
        }
        green.liquidMl += landedMl;
        recorder.log(t, "transfer", {
          item: item.id,
          how,
          volumeMl: trueCm3,
          deliveredMl: chemicalCm3,
          airCm3,
          ...(spiltMl > 0 ? { spiltMl } : {}),
          volumeBefore,
          volumeAfter: vessels.flask.volumeMl,
          accepted: true,
        });
      } else {
        if (falling) set.burette.refund(trueCm3); // the panel, which puts a refused run back, is long gone
        if (flight) materials.buretteBack(flight, airCm3);
        note("The conical flask refused the liquid. The burette volume was put back; nothing was lost.", "warning");
        recorder.log(t, "warning", {
          item: item.id,
          how,
          volumeMl: trueCm3,
          accepted: false,
          reason: "delivery-refused",
          volumeBefore,
          volumeAfter: vessels.flask.volumeMl,
        });
      }
      return ok;
    };
    if (falling) {
      onTheWay++;
      scene.buretteDrop(item.color, land);
      if (task.id === "tit") titrationExperiment?.noteSwirl();
      return true;
    }
    scene.buretteRun(item.color, trueCm3 / set.burette.spec.flowCm3PerS);
    if (task.id === "tit") titrationExperiment?.noteSwirl();
    const landed = land();
    if (tapRun && landed) Object.assign(tapRun, { delivered: true, item });
    return landed;
  }
  if (!haveVessel(activeId)) {
    note("Collect a beaker or conical flask from the equipment store to measure into.", "warning");
    return false;
  }
  if (!may(activeId)) return false;
  snapshot();
  if (tool && !materials.load(tool)) materials.fill(tool, item, { ml: trueCm3, recorded: shown ?? "" }); // by the panel: filled and run in at once
  const flight = tool ? materials.launch(tool) : materials.send(item, trueCm3);
  renderToolContents();
  const into = activeId;
  const target = vessels[into];
  const volumeBefore = vessel().volumeMl;
  onTheWay++;
  void scene.deliverWith(how, into, item.color).then(() => {
    onTheWay--;
    if (vessels[into] !== target) {
      // Undone while it ran in: it is back where it was. Washed: the liquid is gone with what was there.
      materials.loseFlight(flight);
      recorder.log(t, "transfer", { item: item.id, how, volumeMl: trueCm3, volumeBefore, volumeAfter: volumeBefore + trueCm3, accepted: true });
      return;
    }
    const { r, landedMl, spiltMl } = putIn(into, item, trueCm3, { shown, from: flight });
    const ok = r.ok;
    if (!ok) tool ? materials.turnBack(flight, tool) : materials.loseFlight(flight);
    sayNotAdded(into, r);
    recorder.log(t, ok ? "transfer" : "warning", {
      item: item.id,
      how,
      volumeMl: trueCm3,
      volumeBefore,
      volumeAfter: vessels[into].volumeMl,
      ...(spiltMl > 0 ? { spiltMl } : {}),
      accepted: ok,
      ...(ok ? {} : { reason: "delivery-refused" }),
    });
    if (into === activeId || !ok) afterPour({ ...item, dispense: { ...item.dispense, volumeMl: landedMl } }, ok);
  });
  return true;
  }

const instruments = new InstrumentPanel(items, {
  selectedItem: () => items.find((i) => i.id === selected),
  deliver: (item, trueCm3, how, shown, tool) => deliverMeasured(item, trueCm3, how, shown, tool),
  toolHolds: (tool) => (materials.load(tool) ? `The ${toolName(tool)} still holds ${holding(materials.load(tool)!)}. Run it in or empty it first.` : null),
  buretteBefore: () => materials.buretteBefore(),
  buretteFilled: (before, item) => materials.buretteFilled(before, item),
  say: (text) => ui.toast(text),
  log: (type, detail) => recorder.log(t, type, detail),
  note,
  fetch: () => scene.goTo("store"),
  guard: (item, action) => {
    const may = mayTransfer(action === "fill" ? { route: "fill-burette", item } : action === "pipette" || action === "cylinder" ? { route: "tool", item, to: activeId } : { route: "burette", item, to: "flask" });
    return may.ok ? null : may.message;
  },
  checkpoint: buretteCheckpoint,
  discard: buretteDiscard,
  wasted: (item, cm3) => {
    green.wasteMl += cm3;
    renderGreen();
    note(`${cm3.toFixed(1)} cm³ of ${item?.name ?? "solution"} left in the burette was run to waste, and the burette was rinsed with the new solution.`);
  },
  eyeLevel: () => scene.atEyeLevel,
}, session.instruments);
const set = instruments.set;
phMeter = new PhMeter(set.seed);
recorder.log(0, "instruments", { seed: set.seed });


const panel = new Panel(items, {
  select,
  add,
  test: (kind) => {
    const r = bridge.gasTest(activeId, kind);
    if (!r.ok) return note(r.message, "warning");
    recorder.log(t, "test", { test: kind, result: r.value });
  },
  reset: disposeAndReset,
  readLabel: () => {
    if (scene.labelFocused) {
      scene.unfocusLabel();
      panel.setLabelFocus(false);
    } else if (selected && scene.focusLabel(selected)) {
      panel.setLabelFocus(true);
      recorder.log(t, "read-label", { item: selected });
    }
  },
  exportLog: async () => {
    // Downloads are blocked in some embedded viewers, so also copy the log to the clipboard.
    const json = JSON.stringify(recorder.toJSON(), null, 2);
    try {
      recorder.download(`edulabs-session-${Date.now()}.json`);
    } catch {
      /* ignore */
    }
    try {
      await navigator.clipboard.writeText(json);
      note(`Session log (${recorder.events.length} events) downloaded and copied to the clipboard.`);
    } catch {
      note(`Session log has ${recorder.events.length} events. If no file downloaded, run the app locally to export it.`);
    }
  },
});

/* ---------- full-screen bench: floating cards instead of a side panel ---------- */
const ui = new Immersive();
/** Called by the mobile app's back button: close what is open, or walk back to the bench; false = at the bench with nothing open. */
(window as unknown as { __eduBack: () => boolean }).__eduBack = () => {
  if (ui.back()) return true;
  if (scene.mode === "walk") {
    scene.goTo("bench");
    return true;
  }
  return false;
};
const scene = new LabScene(
  $("stage"),
  items,
  // Picking a bottle on the bench just takes it in hand (the bar at the top shows it). The
  // reagent's sheet opens only when asked for, with Inspect, so the lab stays full screen.
  (id) => select(id),
  add,
  showInfo,
  () => setBurner(!heater.lit),
  registry,
);
scene.onTool = (tool) => ui.toggle(tool);
scene.onGear = tapGear;
const wearing = new Wearing($("stage"), tapGear);
scene.gear.motion.hint(GEAR, 10, false); // as the lab opens: here is where to start

/* ---------- first-person interaction: E takes or puts back, F inspects ---------- */
scene.describeWorld = (kind, id) => {
  if (kind === "stock") {
    const item = items.find((i) => i.id === id);
    return { name: item?.name ?? id, verb: onTray(id) ? "Put back on the shelf" : "Take to my bench" };
  }
  const a = APPARATUS.find((x) => x.id === id);
  return { name: a?.name ?? id, verb: collected.has(id) ? "Return to the store" : "Collect for my bench" };
};
scene.onWorldTake = (kind, id) => {
  ui.mute(); // the pick-up notification says it; no second toast
  if (kind === "stock") {
    const name = items.find((i) => i.id === id)?.name ?? id;
    if (onTray(id)) {
      returnStock(id);
      scene.ix.notify(`${name} put back`, "↩");
    } else if (takeStock(id)) scene.ix.notify(`${name} → your bench tray`);
  } else {
    const name = APPARATUS.find((x) => x.id === id)?.name ?? id;
    if (collected.has(id)) {
      returnApparatus(id);
      scene.ix.notify(`${name} returned`, "↩");
    } else {
      takeApparatus(id);
      if (collected.has(id)) scene.ix.notify(`${name} → your side bench`);
    }
  }
  hud.hideCard();
};
scene.onLookLock = () => ui.refreshHints();

/* ---------- live bench: drag-to-pour, readouts beside each vessel, dissolved air, effects ----------
 * The interaction the learner asked for, done in the 3D lab itself: carry a bottle over a vessel and
 * let go to pour; each vessel can show what is in it right now (every species in mol, ions with
 * their concentration, pH, the balanced equation), as a real lab simulator does; water carries
 * dissolved air; a stopper that blows out does so with a flash and a puff.
 */
scene.canPourInto = (id) => haveVessel(id);
scene.onDragPour = (itemId, into) => {
  if (scene.busy) return false;
  select(itemId);
  if (selected !== itemId) return false; // select() refused or redirected (e.g. the practical's own bottle)
  if (activeId !== into) setActive(into);
  if (activeId !== into) return false;
  void add();
  return scene.pouring; // add() starts the pour at once, or refused with a message
};

/* Picking up a beaker, the flask or a test tube and pouring it into another vessel by hand. The
 * scene works out how fast it pours from the tilt (src/live/tilt.ts) and hands the liquid over in
 * small amounts; the engine's own transfer rules apply to each (splashing, overflow, hot glass,
 * unrinsed traces). One held pour is one action: one undo step, one log entry, and each kind of
 * note said once, with its total. */
const HOT_TOUCH_C = (instJson as unknown as { apparatus: { hot: { touchC: number } } }).apparatus.hot.touchC;
const POUR_NOTES = new Set(["poured", "splash", "overflow", "hot", "shock"]);
let pourSession: { from: VesselId; to: PourTarget; fromStart: number; toStart: number; total: number; peak: number; verdict?: DisposalVerdict; solids?: boolean } | null = null;

/** Keep one note of each pour kind made in the session, with its running totals. */
function collapsePourNotes(made: Observation[]): Observation[] {
  const first = new Map<string, Observation>();
  const kept: Observation[] = [];
  for (const o of made) {
    const kind = o.type ?? "";
    if (!POUR_NOTES.has(kind)) {
      kept.push(o);
      continue;
    }
    const f = first.get(kind);
    if (!f) {
      first.set(kind, o);
      kept.push(o);
      continue;
    }
    const key = kind === "poured" ? "volumeMl" : kind === "splash" || kind === "overflow" ? "lostMl" : null;
    if (key && f.params && o.params) {
      const sum = Math.round((Number(f.params[key]) + Number(o.params[key])) * 100) / 100;
      f.params[key] = sum;
      f.text = f.text.replace(/[\d.]+ cm³/, `${sum.toFixed(1)} cm³`);
    }
  }
  return kept;
}

function endPourSession() {
  const p = pourSession;
  pourSession = null;
  if (!p || !(p.total > 0 || p.solids)) return;
  const ml = Math.round(p.total * 100) / 100;
  if (p.to === "sink" || p.to === "waste") {
    recorder.log(t, "dispose", { vessel: p.from, to: p.to, ml, solids: !!p.solids, ok: p.verdict!.ok, reasons: p.verdict!.reasons.join(",") });
    if (p.to === "waste") {
      green.wasteMl += p.total;
      if (p.solids) green.wasteSolids++;
      renderGreen();
    }
    if (!p.verdict!.ok) safetySlips++;
    // Advice only: the verdict above is the same with the water on or off.
    if (p.to === "sink" && p.verdict!.ok) ui.toast(water.emptied(scene.sinkTap));
    // Emptied after a rinse: what is left on the walls is a negligible film, so the glass counts as clean.
    bridge.forgetFilm(p.from, p.to as Drain);
  } else recorder.log(t, "separate", { what: "pour", from: p.from, into: p.to, ml, peakMlS: Math.round(p.peak * 10) / 10, by: "hand" });
  updateLayers();
  renderTubes();
  renderSeparation();
}

scene.vesselVolume = (id) => (haveVessel(id) ? vessels[id].volumeMl : 0);
scene.canLiftVessel = (id) => {
  if (!haveVessel(id)) return "Collect it from the store first.";
  const v = vessels[id];
  if (v.sealed) return `The ${vesselName(id)} is stoppered: take the stopper out before you pour.`;
  if (v.tempC >= HOT_TOUCH_C) return `The ${vesselName(id)} is at ${v.tempC.toFixed(0)} °C: too hot to hold in your hand. Let it cool first.`;
  const glass = glassC.get(id) ?? roomC();
  if (glass >= HOT_TOUCH_C) return `The ${vesselName(id)} glass is at ${glass.toFixed(0)} °C: too hot to hold in your hand. Let it cool first.`;
  // An empty beaker or flask can still be carried to a new place; an empty test tube stays in the rack.
  if (!(v.volumeMl > 0.05) && !hasSolids(v) && isTube(id)) return `The ${vesselName(id)} is empty: nothing to pour.`;
  return null;
};
scene.onLiftRefused = (msg) => note(msg, "warning");
/* Stage B2: a glass kept in the hand between presses. The scene decides what may be done with it;
 * here is only the bar that shows it, and what else has to wait or put it down first. */
scene.handsEmpty = () => !selected && !held && !topUp;
scene.canTakeBottle = () => !held && !topUp;
scene.onVesselPicked = (id) => setActive(id);
scene.onHeldRefused = (why) => ui.toast(why, "warning");
const heldBar = new HeldBar($("stage"), {
  setDown: () => scene.setDownHeld(),
  putBack: () => void scene.hand.putBack(),
  turn: (deg) => scene.turnHeld(deg),
  moveTo: (id) => scene.moveHeldTo(id),
  tilt: (f) => scene.tiltHeld(f),
  level: () => scene.levelHeld(),
});
scene.onHandChange = () => {
  heldBar.show(scene.heldView());
  // By mouse nothing is pressed on screen: the prompt beside the glass says what the hand can do.
  document.body.classList.toggle("in-hand", !!scene.hand.thing);
};
/* A reagent in the hand by mouse or touchpad. While it is held it is the selected reagent, so the
 * burette, the balance and the volumetric flask take it as they always have. */
scene.onReagentPicked = (id) => {
  select(id);
  return selected === id;
};
scene.onReagentDown = (id) => {
  if (selected !== id) return;
  putDown();
  contextBar?.hide();
};
scene.onCap = (id, open) => {
  recorder.log(t, open ? "open-bottle" : "close-bottle", { item: id });
};
scene.onScoopDrop = (id, into) => {
  if (scene.busy) return false;
  if (activeId !== into) setActive(into);
  if (selected !== id || activeId !== into) return false;
  void add().then(() => scene.onReagentDown(id));
  if (scene.pouring) return true;
  scene.onReagentDown(id); // refused, with a message
  return false;
};
/** Emptied and not rinsed: there is nothing in it but the film on the glass. */
function onlyFilm(v: VesselView): boolean {
  return !(v.volumeMl > 0) && Object.keys(v.unrinsed ?? {}).length > 0 && !Object.values(v.species).some((n) => n > 1e-9);
}

/* One tilt of a bottle is one action, however long it lasts: one undo step, one line in the log and
 * one note with the total. The liquid itself arrives a little at a time, through the engine. */
let reagentPour: { item: Item; into: VesselId; ml: number; spilt: number; before: number; start: number; rinse: boolean; refused?: string } | null = null;
scene.onReagentPour = (id, into, ml) => {
  const item = itemOf(id)!;
  let p = reagentPour;
  if (!p) {
    if (activeId !== into) setActive(into);
    if (activeId !== into) return false;
    if (!mayTransfer({ route: "bottle", item, to: into }).ok) return false;
    snapshot();
    const rinse = id === "water" && onlyFilm(vessel());
    p = reagentPour = { item, into, ml: 0, spilt: 0, before: vessel().volumeMl, start: vessel().observations.length, rinse };
  }
  const v = vessels[into];
  // What fits goes in; the rest runs over the brim. Both are counted.
  const fits = fitting(v, ml);
  if (fits > 0) {
    const r = bridge.addMeasured(into, item, fits, p.ml > 0 ? { quiet: true } : { rinse: p.rinse });
    if (r.ok) p.ml += fits;
    else if (r.code !== "full") p.refused = r.message;
  }
  p.spilt += ml - fits;
  if (ml > fits) {
    materials.spill(item, ml - fits, into);
    showSpills(into);
  }
  // The same remark is made once in a pour, not every few drops.
  const said = new Set<string>();
  bridge.tidyNotes(into, p.start, (made) => made.filter((o) => {
    const key = `${o.type}|${o.ruleId}|${o.type === "added" || o.type === "indicator" ? o.ruleId : o.text}`;
    return !said.has(key) && !!said.add(key);
  }));
  renderTubes();
  return true;
};
scene.onReagentPourEnd = () => {
  const p = reagentPour;
  reagentPour = null;
  if (!p) return;
  const ml = Math.round(p.ml * 100) / 100;
  const drops = p.item.kind === "indicator";
  bridge.tidyNotes(p.into, p.start, (made) => {
    const first = made.find((o) => o.ruleId === "action.add" || o.ruleId === "action.indicator");
    if (first) {
      const n = Math.max(1, Math.round(p.ml / 0.05));
      first.text = drops ? `${p.item.name} added (${n} drop${n > 1 ? "s" : ""}).` : `${p.item.name} poured in (${p.ml.toFixed(1)} cm³).`;
      if (first.params) first.params.volumeMl = ml;
    }
    return made;
  });
  if (p.refused && !(p.ml > 0)) note(p.refused, "warning");
  if (p.spilt > 0.05) {
    ranOver(p.into, p.item.name, p.spilt);
    green.wasteMl += p.spilt;
  }
  recorder.log(t, "pour", { item: p.item.id, volumeMl: ml, ...(p.spilt > 0.05 ? { spiltMl: Math.round(p.spilt * 100) / 100 } : {}), accepted: ml > 0, by: "hand", volumeBefore: p.before, volumeAfter: vessels[p.into].volumeMl });
  afterPour({ ...p.item, dispense: { ...p.item.dispense, volumeMl: Math.round(p.ml * 10) / 10 } }, p.ml > 0 || p.spilt > 0);
};
/* The lab's other controls (adding, heating, undoing, collecting…) act on glassware standing in its
 * place, so whatever is in the hand goes back before one of them works. Opening a card, reading,
 * writing and changing the view leave it in the hand. */
const NEEDS_FREE_HANDS = "#contextbar button, #inventory [data-inv-act], #hud-card button, #hud-tidy, #lb-openlab, #lb-walk, #guide select, #guide .primary, #panel [data-card] button, #panel [data-card] input, #panel [data-card] select";
const LEAVES_HANDS_ALONE = '[data-card="help"], [data-card="notebook"], [data-card="observations"], [data-card="green"]';
for (const type of ["click", "change"] as const) {
  window.addEventListener(type, (e) => {
    const el = e.target as HTMLElement | null;
    if (scene.hand.thing && el?.closest?.(NEEDS_FREE_HANDS) && !el.closest(LEAVES_HANDS_ALONE)) scene.hand.putBack();
  }, { capture: true });
}
/* Where everything stands is recorded before a hand is laid on it, so that Undo knows where it was. */
for (const type of ["pointerdown", "keydown"] as const) window.addEventListener(type, () => scene.busy || whereabouts(), { capture: true });
/* Stage 7: carry a vessel to a new place; slide the heaters along the bench. */
scene.onVesselSetDown = (id, place) => placeVessel(id, place);
scene.vesselHasSolids = (id) => hasSolids(vessels[id]);
scene.canMoveKit = (kit: MovableKit) => {
  if (kit === "hotplate") {
    const on = standingOn("hotplate");
    if (on) return `Lift the ${vesselName(on)} off the hot plate before you move it.`;
    if (heater.hotplate !== "off") return "Switch the hot plate off and let it cool before you move it: the plate stays hot for a while.";
  }
  if (kit === "burner") {
    if (heater.lit) return "Turn the Bunsen burner off before you move it. Never carry a lit burner.";
    const on = standingOn("tripod");
    if (on) return `Lift the ${vesselName(on)} off the tripod before you move the burner.`;
  }
  if (kit === "bath") {
    const inBath = standingOn("bath");
    if (inBath) return `Take the ${vesselName(inBath)} out of the water bath before you move it.`;
  }
  return null;
};
scene.onKitMoved = (kit, at) => {
  moved(`the ${kit === "hotplate" ? "hot plate" : kit === "burner" ? "Bunsen burner" : "water bath"} moved`);
  recorder.log(t, "move-apparatus", { kit, x: Math.round(at.x * 100) / 100, z: Math.round(at.z * 100) / 100 });
  ui.toast(`${kit === "hotplate" ? "Hot plate" : kit === "burner" ? "Bunsen burner" : "Water bath"} moved`);
};
scene.onKitRefused = (msg) => note(msg, "warning");
/* Stage 4A: workstations. The learner chooses where to work; equipment stays where it is put. */
/* Stage 4B: what is in use (so Tidy Bench leaves it alone), Tidy Bench and the bench's room. */
scene.unitInUse = (u) => {
  const holds = (id: VesselId) => haveVessel(id) && (vessels[id].volumeMl > 0.05 || hasSolids(vessels[id]));
  const hot = (id: VesselId) => haveVessel(id) && (vessels[id].tempC >= HOT_TOUCH_C || (glassC.get(id) ?? roomC()) >= HOT_TOUCH_C);
  switch (u) {
    case "beaker":
      if (placeOf.beaker !== "bench") return { reason: `It stands ${PLACE_NAME[placeOf.beaker]}`, locked: true };
      if (hot("beaker")) return { reason: "It is hot", locked: true };
      return holds("beaker") ? { reason: "It holds chemicals", locked: false } : null;
    case "rig":
      if (placeOf.flask !== "bench") return { reason: `The conical flask stands ${PLACE_NAME[placeOf.flask]}`, locked: true };
      if (hot("flask")) return { reason: "The conical flask is hot", locked: true };
      return holds("flask") || (set.burette.itemId !== null && set.burette.remainingCm3 > 0) ? { reason: "The titration set-up holds solution", locked: false } : null;
    case "rack":
      return TUBE_IDS.some((t) => holds(t)) ? { reason: "Test tubes hold chemicals", locked: false } : null;
    case "hotplate":
      if (standingOn("hotplate")) return { reason: "A vessel stands on it", locked: true };
      return heater.hotplate !== "off" ? { reason: "It is switched on", locked: true } : null;
    case "burner": {
      if (heater.lit) return { reason: "It is lit", locked: true };
      const on = standingOn("tripod");
      return on ? { reason: `The ${vesselName(on)} stands on the tripod`, locked: true } : null;
    }
    case "bath":
      return standingOn("bath") ? { reason: "A vessel stands in it", locked: true } : null;
    default:
      return u.startsWith("stock:") && selected === u.slice(6) ? { reason: "It is the reagent you are using", locked: false } : null;
  }
};
scene.onTidy = (r) => {
  if (r.ok && r.moved) moved("the bench tidied");
  recorder.log(t, "tidy", { bench: r.bench, moved: r.moved, left: r.left.map((x) => x.id), inUse: r.inUse.map((x) => x.id), confirmed: r.included });
  note(r.message, r.ok ? "info" : "warning");
  ui.toast(r.message, r.ok ? "info" : "warning");
  const soft = r.inUse.filter((x) => !x.locked);
  const fixed = r.inUse.filter((x) => x.locked);
  if (r.ok && !r.included && soft.length) {
    const li = (x: { name: string; reason: string }) => `<li><b>${esc(x.name)}</b>: ${esc(x.reason.toLowerCase())}</li>`;
    hud.showCard(
      "Tidy the things in use too?",
      `<p>These were left where they are because they are in use:</p><ul>${soft.map(li).join("")}</ul>` +
        `<p class="small">Tidying them moves each one whole to its storage place. Nothing in them is changed.</p>` +
        (fixed.length ? `<p class="small">These will not be moved while they are in use: ${fixed.map((x) => `${esc(x.name)} (${esc(x.reason.toLowerCase())})`).join(", ")}.</p>` : ""),
      [
        { label: "Tidy them too", primary: true, run: () => (hud.hideCard(), scene.tidy(true)) },
        { label: "Leave them", run: () => hud.hideCard() },
      ],
    );
  }
};
scene.onCapacity = (ws, c) => {
  if (!c) return hud.setCapacity("", false, false);
  const full = c.shelfRoom === 0 && c.trayRoom === 0;
  const text = `Shelf: room for ${c.shelfRoom}${c.worktopRoom ? "" : " · storage full"}${c.experimentClear ? "" : " · work area crowded"}`;
  hud.setCapacity(text, full || !c.worktopRoom, true);
  void ws;
};
scene.onUnitMoved = (unit, name, from, to) => {
  moved(`${name} moved`);
  recorder.log(t, "move-apparatus", { unit, from, to });
  ui.toast(`${name} set down on ${scene.benchName(to)}`);
};
$<HTMLSelectElement>("set-place").onchange = (e) => setLabPlace((e.target as HTMLSelectElement).value);
/** Begin (or continue) the held pour from one vessel to a target; a drain is judged once, as it starts. */
function pourSessionFor(from: VesselId, to: PourTarget) {
  if (pourSession && pourSession.from === from && pourSession.to === to) return pourSession;
  endPourSession();
  const drain = to === "sink" || to === "waste";
  snapshot(drain ? [from] : [from, to]);
  pourSession = { from, to, fromStart: vessels[from].observations.length, toStart: drain ? 0 : vessels[to].observations.length, total: 0, peak: 0 };
  if (drain) {
    const verdict = judgeDisposal(vessels[from], to as Drain);
    pourSession.verdict = verdict;
    bridge.note(from, verdict.text, verdict.ok ? "info" : "warning", { type: "disposed", ruleId: `disposal.${verdict.reasons[0]}` });
    ui.toast(verdict.text, verdict.ok ? "info" : "warning");
    pourSession.fromStart = vessels[from].observations.length;
  }
  return pourSession;
}

scene.onVesselPour = (from, to, ml, rate) => {
  const drain = to === "sink" || to === "waste";
  const attempt: TransferAttempt = drain ? { route: "drain", from } : { route: "glass", from, to };
  if (!(pourSession?.from === from && pourSession.to === to) && !mayTransfer(attempt).ok) return STOPPED;
  const p = pourSessionFor(from, to);
  const r = drain ? bridge.pourAway(from, ml, rate, to as Drain) : bridge.pour(from, to, ml, rate);
  if (!r.ok) {
    if (!(p.total > 0 || p.solids)) {
      pourSession = null; // nothing has been poured, so there is nothing to undo
      dropUndo();
    }
    if (r.code === "engine-error") hud.flash(r.message);
    return 0;
  }
  const out = r.value.leftMl;
  if (out > r.value.landedMl) showSpills(drain ? from : (to as VesselId));
  p.total += out;
  p.peak = Math.max(p.peak, rate);
  bridge.tidyNotes(from, p.fromStart, collapsePourNotes);
  if (!drain) bridge.tidyNotes(to, p.toStart, collapsePourNotes);
  renderTubes();
  return out;
};
scene.onTipOut = (from, to) => {
  if (!(pourSession?.from === from && pourSession.to === to) && !mayTransfer({ route: "drain", from }).ok) return;
  const p = pourSessionFor(from, to);
  const r = bridge.tipOutSolids(from, to as Drain);
  if (r.ok && r.value) {
    p.solids = true;
    bridge.note(from, `The solids slid out ${to === "sink" ? "into the sink" : "into the waste container"}.`, "info", { type: "disposed", ruleId: "disposal.tip-out" });
    renderTubes();
  }
};
scene.onVesselPourEnd = () => endPourSession();

/* The water taps. The water itself is only drawn: it fills and rinses nothing. */
const water = new WaterAdvice();
scene.onWaterTap = (id, open) => {
  recorder.log(t, open ? "tap-open" : "tap-close", { what: "water tap", at: id });
  const say = water.turned(id, open, t);
  if (say) ui.toast(say);
  hud.flash(open ? "Tap on: the water is running" : "Tap off");
};
function remindOfTaps() {
  const left = water.forgotten(t);
  if (left.length) ui.toast(`The tap ${left.map((id) => scene.waterTapPlace(id)).join(" and the tap ")} is still running. When you have finished with it, turn it off to save water.`);
}

/* Marker-pen labels on glassware: written on the glass in the scene, shown in the readout. The
 * label belongs to the glass, so emptying and rinsing a vessel keep it; returning it to the store wipes it. */
const glassLabels = new Map<VesselId, string>();
let labelBox: HTMLFormElement | null = null;

function closeLabelBox() {
  labelBox?.remove();
  labelBox = null;
}

scene.onLabelRequest = (id, at) => {
  closeLabelBox();
  const r = $("stage").getBoundingClientRect();
  const f = document.createElement("form");
  f.className = "label-box";
  f.innerHTML = `<label>Label for the ${esc(vesselName(id))}<input maxlength="16" autocomplete="off" spellcheck="false" placeholder="e.g. A, 0.1 M HCl"></label><small>Enter to write · Esc to cancel · empty to wipe</small>`;
  f.style.left = `${Math.min(Math.max(8, at.x - r.left - 90), r.width - 230)}px`;
  f.style.top = `${Math.min(Math.max(64, at.y - r.top - 80), r.height - 120)}px`;
  $("stage").appendChild(f);
  labelBox = f;
  const input = f.querySelector("input")!;
  input.value = glassLabels.get(id) ?? "";
  input.focus();
  input.select();
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim().slice(0, 16);
    if (text) glassLabels.set(id, text);
    else glassLabels.delete(id);
    scene.setVesselLabel(id, text);
    recorder.log(t, "label", { vessel: id, text });
    ui.toast(text ? `${vesselName(id)} labelled “${text}”.` : `Label wiped off the ${vesselName(id)}.`);
    closeLabelBox();
    liveSig.delete(id);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeLabelBox();
    e.stopPropagation(); // typing a label must not drive the lab's keyboard shortcuts
  });
  input.addEventListener("blur", () => setTimeout(() => labelBox === f && f.requestSubmit(), 0));
};

const liveVessels = () => registry.ids().filter(haveVessel).map((id): [VesselId, VesselView] => [id, vessels[id]]);

/* Readouts pinned beside the vessels, with the reference product's toggles. */
const LIVE_TOGGLES: { key: keyof LabelToggles; name: string }[] = [
  { key: "temperature", name: "Temperature" },
  { key: "volume", name: "Volume" },
  { key: "amount", name: "Amount of substance" },
  { key: "concentration", name: "Concentration" },
  { key: "weight", name: "Weight" },
  { key: "pH", name: "pH" },
  { key: "equation", name: "Chemical equation" },
];
const liveToggles = new Map<VesselId, LabelToggles>();
const togglesOf = (id: VesselId) => {
  let tg = liveToggles.get(id);
  if (!tg) liveToggles.set(id, (tg = { ...NO_LABELS, temperature: true, volume: true, pH: true, equation: true }));
  return tg;
};
const livePinned = new Set<VesselId>();
const liveOpen = new Set<VesselId>(); // vessels whose toggle row is expanded
const liveLayer = document.createElement("div");
liveLayer.className = "live-layer";
$("stage").appendChild(liveLayer);
const liveSig = new Map<VesselId, string>();

function liveHtml(id: VesselId, v: VesselView): string {
  const tg = togglesOf(id);
  const piece = { uid: id, defId: id, pos: { x: 0, y: 0 }, rotation: 0, z: 0, vessel: v, stoppered: v.sealed, labels: tg } as Piece;
  const def = { id, name: vesselName(id), kind: "vessel", category: "vessel", w: 0, h: 0, capacityMl: v.capacityMl } as PieceDef;
  const block = labelBlock(piece, def, data);
  const g = glassC.get(id) ?? roomC();
  const dry = v.volumeMl <= 0.5 && g > 50 ? [`<span class="warn">Dry glass ${g.toFixed(0)} °C: let it cool before adding liquid</span>`] : [];
  const lines = [...dry, ...block.lines.map((l) => `<span>${esc(l)}</span>`), ...block.equations.map((e) => `<span class="eq">${esc(e)}</span>`)].join("");
  const chips = liveOpen.has(id)
    ? `<div class="live-chips">${LIVE_TOGGLES.map((x) => `<button data-live="${id}" data-tg="${x.key}" aria-pressed="${tg[x.key]}">${x.name}</button>`).join("")}</div>`
    : "";
  const tag = glassLabels.get(id);
  return `<div class="live-head"><b>${esc(vesselName(id))}</b>${tag ? `<i class="live-tag">${esc(tag)}</i>` : ""}
      <button data-live="${id}" data-act="chips" title="Choose what to show" aria-pressed="${liveOpen.has(id)}">⋯</button>
      <button data-live="${id}" data-act="pin" title="${livePinned.has(id) ? "Stop showing when not working here" : "Keep showing this readout"}" aria-pressed="${livePinned.has(id)}">📌</button></div>
    ${chips}<div class="live-lines">${lines || '<span class="dim">Nothing chosen to show.</span>'}</div>`;
}

/** Content: rebuilt a few times a second, and only when it actually changed (so clicks are never lost). */
function liveUpdate() {
  // A titration in Examination Mode hides hints, and a live pH would hand over the end point.
  const exam = task.id === "tit" && titrationExperiment?.mode === "exam" && !titrationExperiment.complete;
  liveLayer.hidden = exam;
  if (exam) return;
  const shown = new Set<VesselId>();
  for (const [id, v] of liveVessels()) {
    if (id !== activeId && !livePinned.has(id)) continue;
    if (!(v.volumeMl > 0) && id !== activeId) continue;
    shown.add(id);
    let el = liveLayer.querySelector<HTMLElement>(`[data-vessel="${id}"]`);
    if (!el) {
      el = document.createElement("div");
      el.className = "live-readout";
      el.dataset.vessel = id;
      liveLayer.appendChild(el);
    }
    const g = glassC.get(id) ?? roomC();
    const html =
      v.volumeMl > 0 || Object.keys(v.species).length
        ? liveHtml(id, v)
        : `<div class="live-head"><b>${esc(vesselName(id))}</b></div><div class="live-lines">${g > 50 ? `<span class="warn">Dry glass ${g.toFixed(0)} °C: let it cool before adding liquid</span>` : '<span class="dim">Empty.</span>'}</div>`;
    if (liveSig.get(id) !== html) {
      liveSig.set(id, html);
      el.innerHTML = html;
    }
  }
  for (const el of [...liveLayer.querySelectorAll<HTMLElement>("[data-vessel]")]) {
    if (!shown.has(el.dataset.vessel as VesselId)) {
      liveSig.delete(el.dataset.vessel as VesselId);
      el.remove();
    }
  }
}

/** Position: every frame, so the readout stays beside its vessel while the camera moves. */
function livePlace() {
  const r = $("stage").getBoundingClientRect();
  for (const el of liveLayer.querySelectorAll<HTMLElement>("[data-vessel]")) {
    const at = scene.vesselScreen(el.dataset.vessel as VesselId);
    if (!at) {
      el.style.visibility = "hidden";
      continue;
    }
    el.style.visibility = "visible";
    // Beside the vessel's mouth, but kept on screen: clear of the top bar and the hint strip at the bottom.
    const w = el.offsetWidth, h = el.offsetHeight;
    let x = at.x - r.left + 26, y = at.y - r.top - 18;
    if (x + w > r.width - 8) x = at.x - r.left - 26 - w; // no room on the right: sit to the left instead
    x = Math.max(8, Math.min(x, r.width - w - 8));
    y = Math.max(64, Math.min(y, r.height - h - 84));
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
}

liveLayer.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-live]");
  if (!b) return;
  const id = b.dataset.live as VesselId;
  if (b.dataset.act === "pin") {
    if (livePinned.has(id)) livePinned.delete(id);
    else livePinned.add(id);
  } else if (b.dataset.act === "chips") {
    if (liveOpen.has(id)) liveOpen.delete(id);
    else liveOpen.add(id);
  } else if (b.dataset.tg) {
    const tg = togglesOf(id);
    const k = b.dataset.tg as keyof LabelToggles;
    tg[k] = !tg[k];
    recorder.log(t, "readout", { vessel: id, show: k, on: tg[k] });
  }
  liveUpdate();
  livePlace();
});

/* Effects drawn over the 3D view: a stopper blowing out is a moment worth seeing. */
const liveFx = new Effects($("stage"));
const fxSeen = new WeakMap<VesselView, number>();
/** Vessels whose stopper has just blown out, puffing gas from the mouth for a moment. */
const puffs = new Map<VesselId, number>();
/** Wisps of smoke from a splint that was blown out or went out (screen points). */
const splintPuffs: { x: number; y: number; left: number }[] = [];

function fxTick(dt: number) {
  const r = $("stage").getBoundingClientRect();
  for (const [id, v] of liveVessels()) {
    const from = fxSeen.get(v) ?? v.observations.length;
    fxSeen.set(v, v.observations.length);
    for (const o of v.observations.slice(from)) {
      if (o.type !== "pressure") continue;
      scene.popStopper(id);
      liveFx.flash(110);
      puffs.set(id, 0.7);
    }
    // The bung sits in the mouth exactly while the engine says the vessel is sealed.
    scene.setStoppered(id, v.sealed);
  }
  for (const [id, left] of puffs) {
    const at = scene.vesselScreen(id);
    if (at) liveFx.smoke({ x: at.x - r.left, y: at.y - r.top - 6 }, { rate: 26 });
    if (left - dt <= 0) puffs.delete(id);
    else puffs.set(id, left - dt);
  }
  for (const p of splintPuffs) {
    liveFx.smoke({ x: p.x - r.left, y: p.y - r.top }, { rate: 18, color: "#c9cfd4" });
    p.left -= dt;
  }
  for (let i = splintPuffs.length - 1; i >= 0; i--) if (splintPuffs[i].left <= 0) splintPuffs.splice(i, 1);
  liveFx.tick(dt);
}

/* Wooden splints: the scene carries the splint (lit in the Bunsen flame, shaken out to a glowing
 * tip); the test itself is the engine's, from what is actually above the liquid. */
scene.onSplintTest = (id, splint, depth) => {
  if (!haveVessel(id)) return null;
  const v = vessels[id];
  if (v.sealed) {
    note(`The ${vesselName(id)} is stoppered: take the stopper out, then hold the splint at the mouth straight away.`, "warning");
    return null;
  }
  // The result goes in that vessel's notes and on screen; the working vessel (and the camera) stay put.
  const done = bridge.splint(id, splint, depth);
  if (!done.ok) {
    note(done.message, "warning");
    return null;
  }
  const r = done.value;
  recorder.log(t, "test", { test: `splint-${splint}`, vessel: id, depth: Math.round(depth * 100) / 100, outcome: r.outcome, result: r.text });
  ui.toast(r.text);
  return r;
};
scene.onVesselFallen = glassFell;
/** Take a vessel up off the floor, to where it stood, with what is in it. */
function pickUpFallen(id: VesselId) {
  if (!fallen.delete(id)) return;
  scene.clearFallen(id);
  scene.setVesselGone(id, false);
  applyHeat();
  recorder.log(t, "glass-picked-up", { vessel: id, volumeMl: Math.round(vessels[id].volumeMl * 10) / 10 });
}
scene.onFallenTap = (id) => {
  pickUpFallen(id);
  moved(`the ${vesselName(id)} picked up off the floor`);
  note(`The ${vesselName(id)} is back where it stood, with what was in it. In a real lab, check it for cracks before you use it again.`);
  renderTubes();
};

scene.onSplintFx = (kind, x, y) => {
  const r = $("stage").getBoundingClientRect();
  const at = { x: x - r.left, y: y - r.top };
  if (kind === "pop") {
    liveFx.flash(90);
    liveFx.glow(at, "#ffd27a", 450);
  } else if (kind === "lit") liveFx.glow(at, "#ffb02e", 400);
  else splintPuffs.push({ x, y, left: kind === "blown" ? 0.5 : 0.8 }); // a wisp of smoke
};

/* ---------- compact workspace controls: selected-object strip and inventory drawer ---------- */
contextBar = new ContextBar(() => {
  selected = null;
  scene.setSelected(null);
  panel.setSelected(null);
  inventory?.sync();
});

function openEquipmentCard(id: string) {
  const a = APPARATUS.find((x) => x.id === id);
  if (!a) return;
  if (a.category === "heating") ui.open("heating");
  else if (a.category === "instruments") ui.open("meters");
  else if (a.category === "separation") ui.open("separation");
  else ui.open("instruments");
}

inventory = new InventoryDrawer(items, APPARATUS, APPARATUS_CATEGORIES, {
  chemicalState: (id) => {
    const item = items.find((i) => i.id === id);
    return {
      stock: item?.shelf === "stock",
      onTray: onTray(id),
      selected: selected === id,
      place: onTray(id) ? scene.whereIs(`stock:${id}`) ?? undefined : undefined,
    };
  },
  selectChemical: (id, openCard) => {
    choose(id);
    // Choosing a reagent takes you back to the bench with it in hand; no side sheet pops up.
    if (openCard || window.matchMedia("(max-width: 760px)").matches) inventory?.close();
  },
  returnChemical: (id) => returnStock(id),
  equipmentState: (id) => ({
    collected: collected.has(id),
    status: APPARATUS.find((x) => x.id === id)?.status ?? "works",
    place: collected.has(id) ? scene.whereIs(APPARATUS_UNIT[id] ?? id) ?? undefined : undefined,
  }),
  collectEquipment: (id) => {
    takeApparatus(id);
    inventory?.sync();
  },
  returnEquipment: (id) => {
    returnApparatus(id);
    inventory?.sync();
  },
  useEquipment: (id) => {
    if (!collected.has(id)) takeApparatus(id);
    if (collected.has(id)) openEquipmentCard(id);
    inventory?.sync();
  },
  notify: (text) => ui.toast(text),
});

/** Show which workspace is active in the app bar and keep the two navigation buttons distinct. */
function setWorkspace(id: string) {
  const practical = !!id && !!PRACTICALS[id];
  $("lb-workspace-text").textContent = practical ? "WAEC practical" : "Open Lab";
  $("lb-openlab").classList.toggle("on", !practical);
  $("lb-practicals").classList.toggle("on", practical);
  document.body.classList.toggle("waec-workspace", practical);
}

/** The camera preset row, created once the scene exists. */
function wireCameraPresets() {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-cam]")];
  for (const b of buttons) {
    b.addEventListener("click", () => {
      const preset = b.dataset.cam as CameraPreset;
      if (preset === "selected" && !selected) {
        ui.toast("Select a bottle first, then use Focus.", "warning");
        return;
      }
      scene.setCameraPreset(preset);
      for (const x of buttons) x.classList.toggle("on", x === b);
      if (preset === "selected") $("lb-workspace").classList.remove("focus-flash");
    });
  }
}
wireCameraPresets();

/* ---------- guided HCl/NaOH titration (real flask + real burette readings) ---------- */
/** Fast-forward the simulation for the 30 s end-point hold. Chemistry is still stepped. */
/** One tick of the simulation, lived through or skipped. */
function simulateTick() {
  applyHeat();
  session.tick();
  t = session.clock.t;
  if (session.clock.tick % WATCH_TICKS === 0) watchHazards();
  for (const id of registry.ids()) eventLog(id).capture(vessels[id], session.clock.tick);
}

function advanceSimulation(seconds: number): boolean {
  if (scene.busy) {
    ui.toast("Wait for the current pour or run to finish before fast-forwarding.", "warning");
    return false;
  }
  const steps = Math.max(1, Math.round(seconds / TICK_S));
  for (let i = 0; i < steps; i++) simulateTick();
  ui.toast(`Waited ${seconds} s. The solution was left to stand.`);
  return true;
}

/** Open a printable copy of the practical report (pop-up blockers are reported, not hidden). */
function printLabReport(html: string) {
  const w = window.open("", "_blank");
  if (!w) {
    note("Allow pop-ups for this page to print the report.", "warning");
    return;
  }
  w.document.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>EduLabs titration report</title>` +
      `<style>body{font-family:system-ui,sans-serif;max-width:820px;margin:24px auto;line-height:1.45;color:#17212b}` +
      `h2{font-size:1.25rem}h3{margin-top:1.2rem;border-bottom:1px solid #ccd;padding-bottom:2px}` +
      `table{border-collapse:collapse;width:100%;margin:8px 0}th,td{border:1px solid #99a;padding:4px 6px;text-align:center}` +
      `th{background:#eef3f7}li{margin:3px 0}.muted{color:#667}</style></head><body>${html}` +
      `<p class="muted">EduLabs Chemistry Bench — simulation for school practice; teacher's value is the reference.</p></body></html>`,
  );
  w.document.close();
  w.focus();
  window.setTimeout(() => w.print(), 250);
}

const acidItem = items.find((i) => i.id === "hcl01")!;
const baseItem = items.find((i) => i.id === "naoh01")!;
const indicatorItem = items.find((i) => i.id === "phth")!;
/**
 * The teacher's bottle is deliberately presented without a concentration. It uses the same
 * real HCl chemistry as hcl01 (same chemId, same dispense), so the titration is not faked.
 */
const unknownAcid: Item = {
  ...acidItem,
  id: "hcl01-unknown",
  name: "Hydrochloric acid, unknown concentration (teacher's bottle)",
  label: "HCl (unknown)",
};

titrationExperiment = new TitrationExperiment(
  {
    acid: unknownAcid,
    base: baseItem,
    indicator: indicatorItem,
    pipetteIndex: 0,
    requiredApparatus: ["burette", "pipette25", "conical", "tile", "washbottle"],
  },
  {
    set,
    data,
    vessel: () => vessels.flask,
    now: () => t,
    ppe: () => ({ ...ppe }),
    stats: () => ({
      safetySlips,
      misreads: recorder.events.filter((e) => e.type === "burette-misread" || e.type === "burette-parallax").length,
      overflows: recorder.events.filter((e) => e.type === "warning" && e.detail.reason === "overflow").length,
      blocked: recorder.events.filter((e) => e.type === "hazard" && e.detail.hazard === "ppe").length,
    }),
    hasApparatus: (id) => collected.has(id),
    flaskUnderBurette: () => scene.flaskUnderBurette,
    trials: () => ({ rows: instruments.trialRows, pendingInitial: instruments.pendingInitialReading }),
    fillBurette: () => instruments.fillWith(baseItem),
    pipetteAcid: () => {
      if (!haveVessel("flask")) {
        note("Collect a conical flask from the equipment store before pipetting the acid.", "warning");
        return false;
      }
      if (activeId !== "flask") setActive("flask");
      const p = set.pipettes[0];
      if (!mayTransfer({ route: "guided-acid", item: unknownAcid, to: "flask", doseMl: p.trueVolumeCm3 }).ok) return false;
      const before = vessels.flask.volumeMl;
      snapshot();
      // Commit the real pipette volume now; the 3D draining animation is cosmetic, so the
      // guided checklist and the flask can never disagree about what is in the flask.
      const { r, landedMl, spiltMl } = putIn("flask", unknownAcid, p.trueVolumeCm3, { shown: `${p.spec.recordAs} cm³ by pipette` });
      if (!r.ok) {
        dropUndo();
        sayNotAdded("flask", r);
        recorder.log(t, "warning", { item: unknownAcid.id, how: "pipette", volumeMl: p.trueVolumeCm3, accepted: false, reason: "delivery-refused" });
        return false;
      }
      green.liquidMl += landedMl;
      renderGreen();
      recorder.log(t, "transfer", {
        item: unknownAcid.id,
        how: "pipette",
        volumeMl: p.trueVolumeCm3,
        ...(spiltMl > 0 ? { spiltMl } : {}),
        volumeBefore: before,
        volumeAfter: vessels.flask.volumeMl,
        accepted: true,
      });
      recorder.log(t, "pipette", { item: unknownAcid.id, nominal: p.spec.capacityCm3, how: "guided" });
      void scene.deliverWith("pipette", "flask", unknownAcid.color);
      return true;
    },
    addIndicatorDrop: () => {
      if (!haveVessel("flask")) return false;
      if (!mayTransfer({ route: "guided-indicator", item: indicatorItem, to: "flask", doseMl: indicatorItem.dispense.volumeMl }).ok) return false;
      const { r } = putIn("flask", indicatorItem, indicatorItem.dispense.volumeMl, { dose: true });
      sayNotAdded("flask", r);
      if (r.ok) {
        green.drops++;
        renderGreen();
        recorder.log(t, "indicator", { item: indicatorItem.id, drops: 1 });
      }
      return r.ok;
    },
    swirl: () => scene.swirl(),
    placeFlask: () => placeVessel("flask", "bench"),
    advance: (seconds) => advanceSimulation(seconds),
    openMeasure: () => ui.open("instruments"),
    openStore: () => scene.goTo("store"),
    openSafety: () => ui.open("safety"),
    resetExperiment: () => resetExperiment(),
    print: (html) => printLabReport(html),
    say: (text, kind) => ui.toast(text, kind),
    log: (type, detail) => recorder.log(t, type, detail),
  },
);
titrationPanel = new TitrationPanel(titrationExperiment, {
  say: (text, kind) => ui.toast(text, kind),
  openMeasure: () => ui.open("instruments"),
});
titrationPanel.render();
// Opening the Titration card from the dock is an explicit start of the guided practical.
ui.onOpen = (key) => {
  if (key === "titration" && task.id !== "tit") chooseTask("tit");
};

/* ---------- Phase 3: instrument room (teaching simulations) ---------- */
scene.analyserName = (id) => analyser(id)?.name ?? id;
let analyserRuns = 0;
let analyserTimer = 0;
scene.onAnalyser = (id) => {
  const a = analyser(id);
  if (!a) return;
  if (document.pointerLockElement) document.exitPointerLock();
  clearInterval(analyserTimer);
  const runIt = () => {
    const sample = ($<HTMLSelectElement>("an-sample")?.value ?? a.samples[0].id) as string;
    const out = $("an-out");
    const t0 = performance.now();
    clearInterval(analyserTimer);
    recorder.log(t, "analyser-run", { id, sample });
    analyserTimer = window.setInterval(() => {
      const pct = Math.min(100, Math.round(((performance.now() - t0) / (a.animS * 1000)) * 100));
      scene.world.setInstrumentScreen(id, pct < 100 ? `RUN ${pct}%` : "DONE");
      if (pct < 100) {
        out.innerHTML = `<div class="an-progress"><i style="width:${pct}%"></i></div><p class="small muted">Running: ${esc(a.samples.find((x) => x.id === sample)?.label ?? sample)}…</p>`;
        return;
      }
      clearInterval(analyserTimer);
      out.innerHTML = `<h4 class="an-h">Result <span class="an-tag">teaching simulation</span></h4>${a.run(sample, runRandom(set.seed + ++analyserRuns * 7919))}`;
      scene.ix.notify(`${a.plate}: run complete`, "✓");
    }, 120);
  };
  hud.showCard(esc(a.name), aboutHtml(a), [
    { label: "▶ Run simulation", primary: true, run: runIt },
    { label: "Close", run: () => hud.hideCard() },
  ]);
  recorder.log(t, "analyser-open", { id });
};
void ANALYSERS;

/* ---------- hands-on bench: titrate by handling the equipment, not buttons ----------
 * Tap a bottle to pick it up, then tap glassware to pour, or the burette to fill it.
 * Tap a pipette to pick it up, tap a bottle to fill it to the line, tap the flask to run it in.
 * Pick up a measuring cylinder, press and hold a bottle to pour in, let go at the volume.
 * Tap the burette tap for one drop; press and hold it to let it run.
 * Tap the burette tube to read it at eye level and record the reading there.
 */
/** Which piece is in the hand. What is in it is not kept here: it stays in the piece, in the hand or out of it (materials.load). */
type Held = { kind: "pipette"; tool: string; idx: number } | { kind: "boat"; tool: "boat" } | { kind: "cylinder"; tool: string; idx: number };
let held: Held | null = null;
/** Being run into a vessel at this moment: neither filled nor emptied again until it has. */
const runningIn = new Set<string>();
/** What a piece holds, as it is said: "25.0 cm³ of dilute hydrochloric acid". */
const holding = (l: Load) => (l.species ? `${l.recorded} of ${l.item!.name}` : `${l.recorded} cm³ of ${l.item ? l.item.name : "your standard solution"}`);
const toolName = (id: string) => (id.startsWith("pipette") ? `${id.slice(7)} cm³ pipette` : `${id.slice(3)} cm³ measuring cylinder`);
const itemOf = (id: string | null) => (id ? items.find((i) => i.id === id) : undefined);
let cylFill: { item: Item; ml: number; stop: () => void } | null = null;
/** Closes the burette tap if it is held open. */
let closeTap: () => void = () => {};

function putDown() {
  if (held) {
    const load = held.kind !== "boat" ? materials.load(held.tool) : null;
    if (load) ui.toast(`${toolName(held.tool)} put down. It still holds ${holding(load)}.`);
    materials.put(held.tool, toolStands());
    held = null;
    scene.setHeldTool(null);
  } else if (selected) {
    selected = null;
    scene.setSelected(null);
    panel.setSelected(null);
  }
  renderHand();
}

function holdTool(id: string) {
  if (selected) {
    selected = null;
    scene.setSelected(null);
    panel.setSelected(null);
  }
  if (held && held.tool !== id) putDown();
  held = { kind: id.startsWith("pipette") ? "pipette" : "cylinder", tool: id, idx: TOOL_INDEX[id] };
  materials.put(id, { at: "hand" });
  scene.setHeldTool(id);
  recorder.log(t, "pick-up-tool", { tool: id });
  renderHand();
}

/** The "in your hand" strip at the bottom of the screen. */
function renderHand() {
  const el = $("hand");
  const item = itemOf(selected);
  let html = "";
  const load = held ? materials.load(held.tool) : null;
  if (held?.kind === "pipette") {
    html = load
      ? `🧪 <b>${toolName(held.tool)}</b>: ${esc(holding(load))}. <span>Tap the flask or beaker to run it in, or the sink or waste to empty it.</span>`
      : `🧪 <b>${toolName(held.tool)}</b> (empty). <span>Tap a bottle of solution to fill it to the line.</span>`;
  } else if (held?.kind === "boat") {
    html = `⚖️ <b>Weighing boat</b>: ${load ? esc(`${load.item!.name}, ${load.recorded}`) : "empty"}. <span>Tap a beaker, flask or the volumetric flask to tip it in.</span>`;
  } else if (topUp) {
    html = `💧 <b>Topping up the volumetric flask</b>: ${volMarkText()} <span>Let go when the bottom of the meniscus sits on the mark.</span>`;
  } else if (held?.kind === "cylinder") {
    html = cylFill
      ? `📏 <b>${toolName(held.tool)}</b>: <b class="big">${cylFill.ml.toFixed(1)} cm³</b> <span>Let go at the volume you need.</span>`
      : load
        ? `📏 <b>${toolName(held.tool)}</b>: ${esc(holding(load))}. <span>Tap a beaker or flask to pour it in, or the sink or waste to empty it.</span>`
        : `📏 <b>${toolName(held.tool)}</b> (empty). <span>Press and hold a bottle to pour into it.</span>`;
  } else if (item) {
    html = `🧴 <b>${esc(item.name)}</b> in your hand. <span>Tap glassware to pour${item.kind === "liquid" ? ", or the burette to fill it" : ""}.</span>`;
  }
  el.hidden = !html;
  if (html) $("hand-text").innerHTML = html;
  renderToolContents();
}
$("hand-x").onclick = () => putDown();

/** What stands on the bench shows what is in it. */
function renderToolContents() {
  for (const id of Object.keys(TOOL_INDEX)) {
    const l = materials.load(id);
    scene.setToolLiquid(id, l && l.ml > 0 ? { ml: l.ml, color: l.item?.color ?? readings(l.portion!, data).liquidColor } : null);
  }
}
/** Where a measuring instrument is when it is not in the hand. */
const toolStands = (): EquipmentWhere => ({ at: "bench", ws: scene.benches.kitLaidOutAt, x: 0, z: 0 });
/** Tell the ledger where each vessel is, so that a spill lies where it fell. Moving one moves nothing that is in it. */
function whereabouts() {
  for (const id of registry.ids("all")) {
    const at = scene.standsAt(id);
    if (fallen.has(id)) materials.put(id, { at: "floor", ...(scene.liesAt(id) ?? { ws: scene.benches.active, x: 0, z: 0 }) });
    else if (scene.inHand(id)) materials.put(id, { at: "hand" });
    else if (!haveVessel(id) && id !== "volflask") materials.put(id, { at: "store" });
    else if (at) materials.put(id, { at: "bench", ...at });
  }
  // The equipment itself, exactly where the bench's own record has it.
  const shown = new Set<string>();
  for (const { id, ws, x, z, tier } of scene.arrangement()) {
    shown.add(`kit:${id}`);
    materials.put(`kit:${id}`, tier !== undefined ? { at: "shelf", ws, tier, x } : { at: "bench", ws, x, z });
  }
  for (const id of materials.placed) if (id.startsWith("kit:") && !shown.has(id) && materials.where(id)!.at !== "store" && scene.stored(id.slice(4))) materials.put(id, { at: "store" });
}

/** Empty a measuring instrument into the sink or the waste container. */
function emptyTool(to: Drain): boolean {
  if (!held || held.kind === "boat") return false;
  const { tool } = held;
  const load = materials.load(tool);
  if (!load || runningIn.has(tool)) return !!load;
  const verdict = judgeDisposal(materials.asVessel(tool), to);
  if (!mayTransfer({ route: "tool-drain", item: load.item ?? undefined }).ok) return true;
  snapshot([], false, true);
  const { ml } = load;
  materials.discard(toolPlace(tool), to);
  if (to === "waste") {
    green.wasteMl += ml;
    renderGreen();
  }
  if (!verdict.ok) safetySlips++;
  recorder.log(t, "dispose", { tool, to, ml: Math.round(ml * 100) / 100, solids: false, ok: verdict.ok, reasons: verdict.reasons.join(",") });
  note(verdict.text, verdict.ok ? "info" : "warning");
  ui.toast(verdict.text, verdict.ok ? "info" : "warning");
  renderPPE();
  renderHand();
  return true;
}

/* ---------- spills: they stay where they fell until they are wiped up ---------- */
/** The colour each was when it was spilt: only for the picture. */
const spillColor = new Map<string, string>();
function showSpills(beside: VesselId) {
  for (const x of materials.spills) if (x.beside === beside && !spillColor.has(x.id)) spillColor.set(x.id, readings(vessels[beside], data).liquidColor);
  renderSpills();
}
function renderSpills() {
  scene.setSpills(materials.spills.filter((x) => materials.volumeOf(x.id) > 0.05).map((x) => ({ id: x.id, on: x.on, ws: x.ws, x: x.x, z: x.z, color: spillColor.get(x.id) ?? "#dff1ff" })));
}
scene.heldToolFull = () => !!held && held.kind !== "boat" && !!materials.load(held.tool) && !runningIn.has(held.tool);
scene.onSpillTap = (id) => {
  if (!materials.spills.some((x) => x.id === id)) return;
  snapshot([], false, true);
  const ml = materials.volumeOf(id);
  const { beside } = materials.spills.find((x) => x.id === id)!;
  materials.wipe(id);
  recorder.log(t, "cleanup", { what: "spill", beside, ml: Math.round(ml * 100) / 100 });
  note(`${ml.toFixed(1)} cm³ wiped up with a damp cloth, which goes into the waste container.`);
  renderSpills();
};

/* ---------- balance (tare, weigh by spatula) and volumetric flask (make up to the mark) ---------- */
const BOAT_G = 1.85; // mass of the empty weighing boat
/** The weighing boat, to read: what is in it is kept with the rest of the material. */
const boat = {
  get item(): Item | null {
    return materials.load("boat")?.item ?? null;
  },
  get massG(): number {
    return materials.load("boat")?.g ?? 0;
  },
};
let volMixed = false;
let volSpoiled = false;
let topUp: { stop: () => void; water: Item; spiltMl: number } | null = null;
const molarMass = (item: Item) => recordFor(item)?.molecular_weight ?? 0;
const balanceText = () => {
  const r = set.balance.reading(BOAT_G + boat.massG);
  return r === null ? "OVER" : `${r.toFixed(2)} g`;
};
function renderBalance() {
  scene.setBalance(balanceText(), boat.item ? { color: boat.item.color, massG: boat.massG } : null);
}
function renderVolFlask() {
  const r = readings(vessels.volflask, data);
  scene.setVolFlask(vessels.volflask.volumeMl, set.flaskTrueCm3, r.liquidColor, r.liquidAlpha);
}
/** Where the meniscus is, as a learner would judge it by eye (to about 0.05 cm³ near the mark). */
function volMarkText(): string {
  const d = vessels.volflask.volumeMl - set.flaskTrueCm3;
  if (volSpoiled || d > 0.05) return "<b>past the mark</b> – this solution is spoiled.";
  if (d >= -0.05) return "<b>on the mark ✓</b>";
  if (d > -2) return `just below the mark (about ${(-d).toFixed(1)} cm³ to go): add drop by drop.`;
  if (d > -12) return "in the neck, below the mark.";
  return `${vessels.volflask.volumeMl.toFixed(0)} cm³ in the flask: keep filling.`;
}
/** Tip a weighed solid into a vessel (all of it: the boat is rinsed in with distilled water). */
function tipSolid(into: VesselId): boolean {
  const load = held?.kind === "boat" ? materials.load("boat") : null;
  if (!load?.item) return false;
  const { item, recorded, g = 0 } = load;
  if (!mayTransfer({ route: "boat", item, to: into }).ok) return false;
  const r = bridge.add(into, { ...item, dispense: { volumeMl: 0, adds: { [load.species!]: load.mol! } } }, { shown: `${recorded} weighed on the balance`, from: toolPlace("boat") });
  sayNotAdded(into, r);
  if (r.ok) {
    recorder.log(t, "transfer-solid", { item: item.id, massG: +g.toFixed(4), recorded, into: vesselName(into) });
    ui.toast(`${item.name} tipped into the ${vesselName(into)}; boat rinsed in with distilled water.`);
    held = null;
    renderBalance();
    renderHand();
  }
  return r.ok;
}

scene.describeBench = (bt) => {
  const item = itemOf(selected);
  switch (bt.kind) {
    case "handTool": {
      const l = materials.load(bt.id);
      return { name: l ? `${toolName(bt.id)} (${l.recorded} cm³ in it)` : toolName(bt.id), verb: held?.tool === bt.id ? "Put it down" : "Pick up" };
    }
    case "item": {
      const it = itemOf(bt.id);
      const name = it?.name ?? bt.id;
      if (held?.kind === "pipette") return { name, verb: materials.load(held.tool) ? "Empty the pipette first" : it?.kind === "liquid" ? "Fill the pipette to the line" : "Not a solution" };
      if (held?.kind === "cylinder") return { name, verb: materials.load(held.tool) ? "Empty the cylinder first" : "Hold to pour into the cylinder" };
      return { name, verb: selected === bt.id && !mouseHands() ? "Put it down" : "Pick up" };
    }
    case "vessel": {
      const name = vesselName(bt.id);
      if (held?.kind === "pipette" && materials.load(held.tool)) return { name, verb: "Run the pipette in" };
      if (held?.kind === "cylinder" && materials.load(held.tool)) return { name, verb: `Pour in the ${materials.load(held.tool)!.recorded} cm³` };
      if (item) return { name, verb: `Pour ${item.name} in` };
      if (tapPicksUp({ keepHolding: scene.keepHolding, handsEmpty: scene.handsEmpty() })) return { name, verb: "Pick up" };
      return { name, verb: activeId === bt.id ? "Working here" : "Work in this" };
    }
    case "buretteTube":
      return { name: "Burette", verb: item?.kind === "liquid" && !held ? `Fill it with ${item.name}` : "Read it at eye level" };
    case "buretteTap":
      return { name: "Burette tap", verb: instruments.buretteFilled ? "Tap: one drop · hold: let it run" : "Fill the burette first" };
    case "kit":
      if (bt.name === "Hot plate" && !held && !item) {
        const on = placeFor(activeId) === "hotplate";
        return { name: `Hot plate (${heater.hotplate})`, verb: !registry.type(activeId).heat.includes("hotplate") ? "Use" : on ? `Turn it ${NEXT_LEVEL[heater.hotplate]}` : `Stand the ${vesselName(activeId)} on it and heat` };
      }
      return { name: bt.name, verb: "Use" };
    case "burner":
      return { name: "Bunsen burner", verb: heater.lit ? "Turn off" : "Light" };
    case "station":
      if (bt.id === "balance") {
        if (item?.kind === "solid" && !held) return { name: "Top-pan balance", verb: `Add a spatula of ${item.name}` };
        if (!held && !item) return { name: `Top-pan balance (${balanceText()})`, verb: boat.massG > 0 ? "Pick up the weighing boat" : "Tare (zero) it" };
        return { name: "Top-pan balance", verb: "Put down what you hold first" };
      } else {
        const name = `Volumetric flask, 250 cm³${vessels.volflask.volumeMl > 0 ? ` (${volMixed ? "mixed" : "not mixed"})` : ""}`;
        if (held?.kind === "boat") return { name, verb: "Tip the solid in" };
        if (held?.kind === "pipette") return { name, verb: materials.load(held.tool) ? (!materials.load(held.tool)!.item ? "Not back in here" : "Run the pipette in") : volMixed ? "Fill the pipette from it" : "Mix it before pipetting" };
        if (held?.kind === "cylinder") return { name, verb: materials.load(held.tool) ? `Pour in the ${materials.load(held.tool)!.recorded} cm³` : "–" };
        if (item && /water/.test(item.id)) return { name, verb: "Hold: top up with water to the mark" };
        if (item?.kind === "liquid") return { name, verb: `Pour ${item.name} in` };
        if (volSpoiled) return { name, verb: "Wash it out and start again" };
        return { name, verb: vessels.volflask.volumeMl > 0 && !volMixed ? "Stopper and invert to mix" : "Volumetric flask" };
      }
    case "waterTap":
    case "drain":
    case "info":
      return null;
  }
};

scene.benchTap = (bt) => {
  switch (bt.kind) {
    case "handTool":
      if (held?.tool === bt.id) putDown();
      else holdTool(bt.id);
      return true;
    case "item": {
      const it = itemOf(bt.id);
      if (!it) return false;
      if (held?.kind === "pipette") {
        if (materials.load(held.tool) || runningIn.has(held.tool)) ui.toast("Run the pipette into a flask, or empty it, before filling it again.", "warning");
        else if (it.kind !== "liquid") ui.toast(`${it.name} is not a solution: it cannot be pipetted.`, "warning");
        else if (it.shelf === "stock" && !onTray(it.id)) ui.toast("Carry this bottle to your bench tray first.", "warning");
        else if (mayTransfer({ route: "fill-tool", item: it }).ok) {
          const p = set.pipettes[held.idx];
          snapshot([], false, true);
          materials.fill(held.tool, it, { ml: p.trueVolumeCm3, recorded: p.spec.recordAs });
          recorder.log(t, "pipette-fill", { item: it.id, tool: held.tool });
          ui.toast(`Pipette filled with ${it.name} using the filler; bottom of the meniscus on the line.`);
          renderHand();
        }
        return true;
      }
      if (held?.kind === "cylinder") {
        ui.toast(materials.load(held.tool) ? "Pour the cylinder into a beaker or flask, or empty it, first." : "Press and hold on the bottle to pour into the cylinder; let go at the volume you need.");
        return true;
      }
      if (selected === bt.id) {
        putDown();
        return true;
      }
      return false; // default: pick the bottle up (select)
    }
    case "station":
      return stationTap(bt.id);
    case "kit": {
      if (bt.name !== "Hot plate" || held || selected || !registry.type(activeId).heat.includes("hotplate")) return false;
      if (placeFor(activeId) !== "hotplate") {
        placeVessel(activeId, "hotplate");
        if (heater.hotplate === "off") setHotplate("medium");
      } else setHotplate(NEXT_LEVEL[heater.hotplate]);
      return true;
    }
    case "vessel": {
      if (held && !haveVessel(bt.id)) return false;
      if (held?.kind === "boat") {
        if (activeId !== bt.id) setActive(bt.id);
        snapshot();
        if (!tipSolid(bt.id)) dropUndo();
        return true;
      }
      if (held?.kind === "pipette" || held?.kind === "cylinder") {
        const { tool, kind, idx } = held;
        const load = materials.load(tool);
        if (runningIn.has(tool)) return true;
        if (!load) return ui.toast(kind === "pipette" ? "The pipette is empty: tap a bottle of solution to fill it." : "The cylinder is empty: press and hold a bottle to pour into it.", "warning"), true;
        if (activeId !== bt.id) setActive(bt.id);
        const into = bt.id;
        if (load.portion) {
          // Drawn from the volumetric flask.
          if (!mayTransfer({ route: "tool", from: "volflask", to: into }).ok) return true; // still in the pipette
          snapshot();
          const target = vessels[into];
          const { portion } = load;
          onTheWay++;
          runningIn.add(tool);
          void scene.deliverWith("pipette", into, readings(portion, data).liquidColor).then(() => {
            onTheWay--;
            runningIn.delete(tool);
            if (materials.load(tool)?.portion !== portion) return; // undone while it ran in: it is back where it was
            if (vessels[into] !== target) return materials.discard(toolPlace(tool), "waste"), renderHand(); // washed away with what was there
            const r = materials.runIn(tool, into);
            if (!r.ok) return refused(r);
            const over = r.value.leftMl - r.value.landedMl;
            if (over > 1e-9) {
              green.wasteMl += over;
              ranOver(into, "your standard solution", over);
              showSpills(into);
              renderGreen();
            }
            note(`${load.recorded} cm³ of your standard solution added by pipette.`);
            renderHand();
          });
          recorder.log(t, "pipette", { item: "volflask", nominal: set.pipettes[idx].spec.capacityCm3, how: "hands" });
          return true;
        }
        const item = load.item!;
        const { ml, recorded } = load;
        const size = kind === "pipette" ? set.pipettes[idx].spec.capacityCm3 : set.cylinders[idx].spec.capacityCm3;
        if (deliverMeasured(item, ml, kind, kind === "pipette" ? `${recorded} cm³ by pipette` : `${recorded} cm³ by ${size} cm³ measuring cylinder`, tool)) {
          recorder.log(t, kind, kind === "pipette" ? { item: item.id, nominal: size, how: "hands" } : { item: item.id, recorded: Number(recorded), size, how: "hands" });
          renderHand();
        }
        return true;
      }
      if (selected) {
        if (activeId !== bt.id) setActive(bt.id);
        void add();
        return true;
      }
      return false;
    }
    case "buretteTube": {
      const it = itemOf(selected);
      if (held) return ui.toast("Put down what you are holding first (tap it, or ✕ in the hand strip).", "warning"), true;
      if (it && it.kind === "liquid") {
        if (instruments.fillWith(it)) putDown();
        return true;
      }
      return false; // default: eye-level reading
    }
    case "drain":
      return emptyTool(bt.to);
    default:
      return false;
  }
};

/** Add to the volumetric flask as one undoable step. What does not fit runs over. */
function addToVolFlask(item: Item, ml: number, opts: Parameters<typeof putIn>[3] = {}): boolean {
  snapshot();
  const { r } = putIn("volflask", item, ml, opts);
  if (r.ok) return renderGreen(), true;
  dropUndo();
  sayNotAdded("volflask", r);
  return false;
}

function stationTap(id: "balance" | "volflask"): boolean {
  const item = itemOf(selected);
  if (id === "balance") {
    if (item && !held) {
      if (item.kind !== "solid") return ui.toast("Weigh solids on the balance; measure solutions by volume.", "warning"), true;
      if (boat.item && boat.item.id !== item.id) return ui.toast("The boat already holds a different solid: tip it out first.", "warning"), true;
      if (!mayTransfer({ route: "weigh", item }).ok) return true;
      snapshot();
      const portion = portionMassG(item) ?? 0.3;
      const m = portion * (0.75 + 0.5 * session.chance.next()); // one spatula is never exactly the same
      const species = Object.keys(item.dispense.adds)[0];
      const M = molarMass(item);
      materials.fill("boat", item, { ml: 0, recorded: "", g: m, species, mol: M > 0 ? m / M : 0 });
      recorder.log(t, "weigh", { item: item.id, addedG: +m.toFixed(4), reading: balanceText() });
      renderBalance();
      ui.toast(`Spatula of ${item.name} added. Balance: ${balanceText()}`);
      return true;
    }
    if (held) return ui.toast("Put down what you are holding first.", "warning"), true;
    if (boat.massG > 0 && boat.item) {
      held = { kind: "boat", tool: "boat" };
      materials.read("boat", balanceText());
      recorder.log(t, "pick-up-tool", { tool: "boat", reading: balanceText() });
      renderHand();
      return true;
    }
    set.balance.tare(BOAT_G);
    recorder.log(t, "tare", {});
    renderBalance();
    ui.toast("Balance tared with the empty boat on the pan: it reads 0.00 g.");
    return true;
  }
  // volumetric flask
  if (held?.kind === "boat") {
    snapshot();
    if (!tipSolid("volflask")) return dropUndo(), false;
    volMixed = false;
    renderVolFlask();
    return true;
  }
  if (held?.kind === "pipette") {
    const p = set.pipettes[held.idx];
    const load = materials.load(held.tool);
    if (runningIn.has(held.tool)) return true;
    if (!load) {
      if (!volMixed || volSpoiled) return ui.toast(volSpoiled ? "This solution went past the mark: make it again." : "Stopper the flask and invert it to mix before you pipette from it.", "warning"), true;
      if (vessels.volflask.volumeMl < p.trueVolumeCm3) return ui.toast("Not enough solution left in the flask.", "warning"), true;
      if (!mayTransfer({ route: "fill-tool", from: "volflask" }).ok) return true;
      snapshot(["volflask"], false, true);
      const drawn = materials.draw(held.tool, "volflask", p.trueVolumeCm3, p.spec.recordAs);
      if (!drawn.ok) return refused(drawn), true;
      renderVolFlask();
      recorder.log(t, "pipette-fill", { item: "volflask", tool: held.tool });
      ui.toast("Pipette rinsed with the solution, then filled to the line from the volumetric flask.");
      renderHand();
      return true;
    }
    if (!load.item) return ui.toast("Run the pipette into a conical flask, not back into the volumetric flask.", "warning"), true;
    if (!mayTransfer({ route: "tool", item: load.item, to: "volflask", doseMl: load.ml }).ok) return true; // still in the pipette
    if (!addToVolFlask(load.item, load.ml, { shown: `${load.recorded} cm³ by pipette`, from: toolPlace(held.tool) })) return true; // still in the pipette
    recorder.log(t, "volflask-add", { item: load.item.id, how: "pipette" });
    volMixed = false;
    renderVolFlask();
    renderHand();
    return true;
  }
  if (held?.kind === "cylinder") {
    const load = materials.load(held.tool);
    if (!load?.item || runningIn.has(held.tool)) return true;
    if (!mayTransfer({ route: "tool", item: load.item, to: "volflask", doseMl: load.ml }).ok) return true; // still in the cylinder
    if (!addToVolFlask(load.item, load.ml, { shown: `${load.recorded} cm³ by cylinder`, from: toolPlace(held.tool) })) return true; // still in the cylinder
    recorder.log(t, "volflask-add", { item: load.item.id, how: "cylinder" });
    volMixed = false;
    renderVolFlask();
    renderHand();
    return true;
  }
  if (item?.kind === "liquid") {
    if (/water/.test(item.id)) return ui.toast("Press and hold to top up with water; let go at the mark."), true;
    if (!mayTransfer({ route: "volflask", item, to: "volflask" }).ok) return true;
    if (!addToVolFlask(item, item.dispense.volumeMl, { dose: true })) return true;
    recorder.log(t, "volflask-add", { item: item.id, how: "pour" });
    volMixed = false;
    renderVolFlask();
    return true;
  }
  if (volSpoiled || (vessels.volflask.volumeMl > 0 && !volMixed && vessels.volflask.volumeMl - set.flaskTrueCm3 > 0.05)) {
    snapshot();
    green.wasteMl += vessels.volflask.volumeMl;
    renderGreen();
    bridge.renew("volflask");
    volSpoiled = false;
    volMixed = false;
    recorder.log(t, "volflask-reset", {});
    ui.toast("Volumetric flask emptied, washed and rinsed with distilled water.");
    renderVolFlask();
    return true;
  }
  if (vessels.volflask.volumeMl > 0 && !volMixed) {
    snapshot();
    volMixed = true;
    const d = vessels.volflask.volumeMl - set.flaskTrueCm3;
    recorder.log(t, "volflask-mix", { atMark: Math.abs(d) <= 0.05, offsetCm3: +d.toFixed(3) });
    ui.toast(Math.abs(d) <= 0.05 ? "Stoppered and inverted 10 times: the solution is uniform and ready to use." : "Mixed, but the volume is not at the mark, so its concentration will be off.");
    return true;
  }
  return false;
}

scene.canHold = (bt) =>
  (bt.kind === "station" && bt.id === "volflask" && !held && /water/.test(selected ?? "") && !volSpoiled) ||
  (bt.kind === "buretteTap" && instruments.buretteFilled) || (bt.kind === "item" && held?.kind === "cylinder" && !materials.load(held.tool) && !runningIn.has(held.tool) && itemOf(bt.id)?.kind === "liquid");

scene.benchHold = (bt, down) => {
  if (bt.kind === "station" && bt.id === "volflask") {
    if (down) {
      const water = itemOf(selected)!;
      if (!mayTransfer({ route: "volflask", item: water, to: "volflask" }).ok) return;
      snapshot(); // one hold is one step
      const TICKS = 2;
      topUp = { water, spiltMl: 0, stop: session.clock.every(TICKS, () => {
        if (!topUp) return;
        const gap = set.flaskTrueCm3 - vessels.volflask.volumeMl;
        // Pour quickly into the bulb, slower up the neck, then drops from the wash bottle near the mark.
        const rate = gap > 12 ? 20 : gap > 2 ? 2 : 0.15; // cm³ per second
        const { spiltMl } = putIn("volflask", topUp.water, rate * TICKS * TICK_S, { quiet: true, sayNothing: true });
        topUp.spiltMl += spiltMl;
        if (vessels.volflask.volumeMl - set.flaskTrueCm3 > 0.05) volSpoiled = true;
        renderVolFlask();
        renderHand();
      }) };
    } else if (topUp) {
      topUp.stop();
      if (topUp.spiltMl > 0) {
        ranOver("volflask", topUp.water.name, topUp.spiltMl);
        recorder.log(t, "warning", { item: topUp.water.id, into: "volflask", spiltMl: topUp.spiltMl, accepted: true, reason: "overflow" });
      }
      topUp = null;
      const d = vessels.volflask.volumeMl - set.flaskTrueCm3;
      recorder.log(t, "volflask-topup", { offsetCm3: +d.toFixed(3), spoiled: volSpoiled });
      volMixed = false;
      ui.toast(volSpoiled ? "Past the mark: the concentration is now wrong. Tap the flask to wash it out and start again." : Math.abs(d) <= 0.05 ? "Bottom of the meniscus on the mark. Now stopper and invert to mix (tap the flask)." : "Below the mark: hold again to add a few more drops.", volSpoiled ? "warning" : "info");
    }
    renderHand();
    return;
  }
  if (bt.kind === "buretteTap") {
    closeTap();
    if (tapRun?.spiltMl) {
      ranOver("flask", tapRun.item?.name ?? "solution", tapRun.spiltMl);
      recorder.log(t, "warning", { item: tapRun.item?.id, into: "flask", spiltMl: tapRun.spiltMl, accepted: true, reason: "overflow" });
      renderGreen();
    }
    tapRun = down ? { saved: false, delivered: false, spiltMl: 0 } : null;
    if (down) {
      // The longer you hold, the wider the tap opens: a slow run at first, a full stream after about 2 s.
      const TICKS = 4;
      const run = (seconds: number) => {
        if (instruments.runFor(TICKS * TICK_S * Math.min(3, 1 + seconds)) <= 0) closeTap();
      };
      closeTap = session.clock.every(TICKS, run);
      run(0);
      hud.flash("Tap open: the burette is running");
    } else hud.flash("Tap closed");
    return;
  }
  if (bt.kind === "item" && held?.kind === "cylinder") {
    const c = set.cylinders[held.idx];
    if (down) {
      const it = itemOf(bt.id)!;
      if (!mayTransfer({ route: "fill-tool", item: it }).ok) return;
      const fillTime = 4; // seconds to fill the cylinder to its top mark
      cylFill = { item: it, ml: 0, stop: session.clock.every(2, (seconds) => {
        if (!cylFill) return;
        const raw = (seconds / fillTime) * c.spec.capacityCm3;
        cylFill.ml = Math.min(c.spec.capacityCm3, Math.round(raw / c.spec.divisionCm3) * c.spec.divisionCm3);
        renderHand();
      }) };
      renderHand();
    } else if (cylFill) {
      cylFill.stop();
      const { item: it, ml } = cylFill;
      cylFill = null;
      const err = c.validTarget(ml);
      if (err) {
        ui.toast(ml <= 0 ? "Hold a little longer to pour some in." : err, "warning");
      } else {
        snapshot([], false, true);
        const m = c.measure(ml);
        materials.fill(held.tool, it, { ml: m.trueCm3, recorded: String(m.recorded) });
        recorder.log(t, "cylinder-fill", { item: it.id, recorded: m.recorded, size: c.spec.capacityCm3 });
        ui.toast(`${m.recorded} cm³ of ${it.name} in the cylinder (read at the bottom of the meniscus).`);
      }
      renderHand();
    }
  }
};

/* Eye-level burette reading: the reading box appears beside the scale, nowhere else. */
function updateReadPop() {
  const on = scene.atEyeLevel && instruments.buretteFilled;
  const pop = $("readpop");
  if (pop.hidden === !on) return;
  pop.hidden = !on;
  if (on) {
    $("readpop-what").textContent = instruments.awaitingFinal ? "Final reading" : "Initial reading";
    $("readpop-hint").textContent = set.burette.readsTop() ? "Dark solution: read the TOP of the meniscus." : "Read the bottom of the meniscus.";
    const inp = $<HTMLInputElement>("readpop-in");
    inp.value = "";
    if (matchMedia("(pointer: fine)").matches) inp.focus();
  }
}
$("readpop").addEventListener("submit", (e) => {
  e.preventDefault();
  const before = [instruments.awaitingFinal, instruments.rowsCount].join();
  const msg = instruments.recordReading($<HTMLInputElement>("readpop-in").value.trim());
  if ([instruments.awaitingFinal, instruments.rowsCount].join() !== before) {
    scene.unfocusLabel();
    $("readpop").hidden = true;
    ui.toast(msg);
  }
});
$("readpop-x").onclick = () => scene.unfocusLabel();


scene.onBeaker = () => (activeId === "beaker" ? void add() : setActive("beaker"));
scene.onFlask = () => (activeId === "flask" ? void add() : setActive("flask"));
scene.onTube = (k) => {
  const id = TUBE_IDS[k];
  if (activeId === id) void add();
  else setActive(id);
};
scene.onVessel = (id) => {
  if (activeId === id) void add();
  else setActive(id);
};
scene.onBuretteTap = () => instruments.tapDrop();
scene.onBuretteTube = () => {
  ui.open("instruments");
  if (scene.focusMeniscus(set.burette.scale)) {
    note(set.burette.readsTop() ? "Eye level with the meniscus. Dark solution: read the TOP of the meniscus." : "Eye level with the meniscus. Read the bottom of the meniscus.");
    recorder.log(t, "read-burette-eye-level", {});
  }
};

/* ---------- walking the building ---------- */
const hud = new Hud($("stage"), scene.walker, {
  goTo: (spot) => {
    recorder.log(t, "walk-to", { spot });
    scene.goTo(spot);
  },
  setMode: (mode) => (mode === "bench" ? scene.goTo("bench") : scene.setMode("walk")),
});
scene.onWorkstation = (ws, why) => {
  hud.setWorkstation(ws.name, ws.detail);
  if (!document.body.classList.contains("walking")) hud.setPlace(ws.name, false);
  if (why === "start") return;
  recorder.log(t, "workstation", { id: ws.id, why });
  if (why === "approach") scene.ix.notify(`Active workstation: ${ws.name}`);
};
hud.setWorkstation(scene.benches.activeDef.name, scene.benches.activeDef.detail);
hud.onTidy = () => scene.tidy(false);
scene.onPlace = (room, mode) => {
  document.body.classList.toggle("walking", mode === "walk");
  if (mode === "walk") {
    ui.close();
    pourButton(document.activeElement)?.blur(); // or the next Enter or Space would press it from across the room
  }
  const name = ROOMS.find((r) => r.id === room)?.name ?? "Corridor";
  hud.setPlace(mode === "bench" ? scene.benches.activeDef.name : name, mode === "walk");
  const walk = $("lb-walk");
  walk.textContent = mode === "walk" ? "Bench" : "Walk";
  walk.classList.toggle("on", mode === "walk");
  if (mode === "walk") recorder.log(t, "enter-room", { room: room ?? "none" });
};

renderTray();
// Test hook (headless checks only): ?debug exposes the scene.
if (DEBUG.has("debug"))
  Object.assign(window as object, { __lab: scene, __edu: { takeApparatus, takeStock, setActive, vessels, select, instruments, titration: titrationExperiment, task, get volVessel() { return vessels.volflask; }, set, recorder, green, glassC, fallen, materials, audit: () => materials.ledger.audit(), setLabPlace, stepAircon, lab, getRoom, placeOf, registry, bridge, session,
    /** Save the session as JSON, play it back, and say what is different from the lab as it stands. */
    replayDifferences: () => {
      const saved = JSON.parse(JSON.stringify(session.record())) as ReturnType<typeof session.record>;
      return differences(replay(saved, data).snapshot(), saved.end);
    },
  } });

const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

scene.onWorldPick = (kind, id) => {
  if (kind === "stock") {
    const item = items.find((i) => i.id === id)!;
    const rec = recordFor(item);
    const unit = STOCK_UNITS.find((u) => rec && u.categories.includes(rec.category));
    const pics = (rec?.label.ghs_pictograms ?? []).map((p) => `<img class="ghs" src="${assetUrl(`pictograms/${p}.png`)}" alt="${p}">`).join("");
    const signal = rec?.label.signal_word && rec.label.signal_word !== "None" ? `<span class="signal ${rec.label.signal_word.toLowerCase()}">${rec.label.signal_word}</span>` : "";
    const hz = (rec?.label.hazard_statements ?? []).map((h) => `<li><b>${h.code}</b> ${esc(h.text)}</li>`).join("");
    const body = `<p class="muted small">${esc(item.chemId ?? "")} · ${esc(unit?.name ?? "")}</p>
      <div class="ghs-row">${pics}${signal}</div>${hz ? `<ul class="hlist">${hz}</ul>` : ""}
      <p class="small">${esc(rec?.label.storage_information ?? "")}</p>`;
    const there = onTray(id);
    hud.showCard(esc(item.name), body, [
      there
        ? { label: "↩ Put back on the shelf", run: () => (returnStock(id), hud.hideCard()) }
        : { label: "Carry to my bench", primary: true, run: () => takeStock(id) && hud.hideCard() },
      ...(there ? [{ label: "Use it at my bench", primary: true, run: () => (hud.hideCard(), scene.goTo("bench"), choose(id)) }] : []),
    ]);
    recorder.log(t, "inspect-stock", { item: id });
  } else {
    const a = APPARATUS.find((x) => x.id === id)!;
    const status =
      a.status === "works"
        ? '<p class="good small">✔ Works at your bench now (Measuring instruments panel).</p>'
        : '<p class="muted small">You can collect it now; using it at the bench comes in Phase 2.</p>';
    const there = collected.has(id);
    hud.showCard(esc(a.name), `<p>${esc(a.use)}</p><p class="small"><b>Safety:</b> ${esc(a.safety)}</p>${status}`, [
      there
        ? { label: "↩ Return to the store", run: () => (returnApparatus(id), hud.hideCard()) }
        : { label: "Collect for my bench", primary: true, run: () => (takeApparatus(id), hud.hideCard()) },
    ]);
    recorder.log(t, "inspect-apparatus", { item: id });
  }
};
$<HTMLButtonElement>("burner").addEventListener("click", () => setBurner(!heater.lit));
panel.setSelected(null);

/* ---------- wire new controls ---------- */
document.querySelectorAll<HTMLButtonElement>("#ppe .chip").forEach((b) =>
  b.addEventListener("click", () => {
    togglePpe(b.dataset.ppe as PPEKey);
  }),
);
const taskSel = $<HTMLSelectElement>("task");
for (const [id, p] of Object.entries(PRACTICALS)) {
  const o = document.createElement("option");
  o.value = id;
  o.textContent = p.name;
  taskSel.appendChild(o);
}
taskSel.addEventListener("change", () => chooseTask(taskSel.value));
setWorkspace(task.id);

/* ---------- app bar, camera presets, inventory and settings ---------- */
$("lb-openlab").addEventListener("click", () => {
  if (task.id) chooseTask("");
  ui.setGuide(false);
  ui.close();
  ui.toast("Open Lab: the whole shelf and equipment store are available.");
});
$("lb-practicals").addEventListener("click", () => {
  ui.setGuide(true);
  const guide = document.getElementById("guide");
  guide?.scrollIntoView({ block: "start", behavior: "smooth" });
  taskSel.focus({ preventScroll: true });
  ui.toast("Choose a WAEC practical. Open Lab stays available from the app bar.");
});
$("lb-inventory").addEventListener("click", () => inventory?.toggle());
$("lb-walk").addEventListener("click", () => {
  if (scene.mode === "walk") scene.goTo("bench");
  else scene.setMode("walk");
});
$("lb-help").addEventListener("click", () => ui.open("help"));
$("lb-full").addEventListener("click", () => $("fs-btn").click());
const fsButton = $("fs-btn");
$("lb-full").hidden = fsButton.hidden;

const setHints = $<HTMLInputElement>("set-hints");
const setMotion = $<HTMLInputElement>("set-motion");
const setKeep = $<HTMLInputElement>("set-keep");
let savedKeep: string | null = null;
try {
  if (localStorage.getItem("edulabs-hints") === "off") setHints.checked = false;
  if (localStorage.getItem("edulabs-motion") === "off") setMotion.checked = false;
  savedKeep = localStorage.getItem("edulabs-keep");
} catch {
  /* storage unavailable */
}
setKeep.checked = scene.keepHolding = keepHoldingDefault(savedKeep);
setKeep.addEventListener("change", () => {
  scene.keepHolding = setKeep.checked;
  if (!setKeep.checked) scene.hand.putBack();
  try {
    localStorage.setItem("edulabs-keep", setKeep.checked ? "on" : "off");
  } catch {
    /* storage unavailable */
  }
});
function applySettings() {
  document.body.classList.toggle("no-hints", !setHints.checked);
  document.body.classList.toggle("reduced-motion", !setMotion.checked);
  try {
    localStorage.setItem("edulabs-hints", setHints.checked ? "on" : "off");
    localStorage.setItem("edulabs-motion", setMotion.checked ? "on" : "off");
  } catch {
    /* storage unavailable */
  }
  ui.refreshHints();
}
setHints.addEventListener("change", applySettings);
setMotion.addEventListener("change", applySettings);
applySettings();

/* What the keys do at the bench. While the learner's hand is on something (a held glass, an open tap)
 * the keys wait: a second input must not add, undo or turn anything under it. The scene handles the
 * keys that act on what is in view (E, F and Q). */
const pourButton = (el: EventTarget | null) => (el as HTMLElement | null)?.closest?.<HTMLElement>("#add, #ctx-actions .primary") ?? null;
window.addEventListener("keydown", (e) => {
  const intent = keyIntent(e);
  // A pour button still in focus would answer Enter by itself, wherever the learner is.
  if (intent === "add" && scene.mode === "walk" && pourButton(e.target)) e.preventDefault();
  if (!intent || !benchOwnsKey(intent, { mode: scene.mode, handsBusy: scene.gestures.handsBusy, holding: !!scene.hand.thing, target: e.target, handled: e.defaultPrevented })) return;
  switch (intent) {
    case "inventory":
      e.preventDefault();
      inventory?.toggle();
      break;
    case "inspect":
      if (selected && scene.mode === "bench") scene.focusSelected();
      break;
    case "turn-left":
      if (scene.hand.thing) scene.turnHeld(-15);
      else if (selected) scene.rotateSelected(-15);
      break;
    case "turn-right":
      if (scene.hand.thing) scene.turnHeld(15);
      else if (selected) scene.rotateSelected(15);
      break;
    case "add":
      if (selected) void add();
      break;
    case "undo":
      e.preventDefault();
      undo();
      break;
    case "dismiss":
      if (hud.closeCard() || ui.current || inventory?.isOpen) break;
      if (scene.hand.putBack() || !selected) break;
      selected = null;
      scene.setSelected(null);
      panel.setSelected(null);
      contextBar?.hide();
  }
});

/* ---------- test mode: a practical without hints, timed and marked ---------- */
const testState = { mode: "practise" as "practise" | "test", on: false, id: "", startWall: 0, limitMin: 0, timer: 0, slips0: 0 };
const testable = () => Object.entries(PRACTICALS).filter(([, p]) => p.test);

function setLabMode(mode: "practise" | "test") {
  if (testState.on) return ui.toast("Hand in your test first.", "warning");
  testState.mode = mode;
  $("mode-practise").setAttribute("aria-pressed", String(mode === "practise"));
  $("mode-test").setAttribute("aria-pressed", String(mode === "test"));
  const sel = $<HTMLSelectElement>("task");
  sel.innerHTML = mode === "test" ? '<option value="">Choose a test…</option>' : '<option value="">Free practice</option>';
  for (const [id, p] of mode === "test" ? testable() : Object.entries(PRACTICALS)) {
    const o = document.createElement("option");
    o.value = id;
    o.textContent = p.name;
    sel.appendChild(o);
  }
  chooseTask("");
  renderTestBox();
}

function renderTestBox() {
  const box = $("test-box");
  const p = PRACTICALS[$<HTMLSelectElement>("task").value];
  if (testState.mode !== "test" || !p?.test) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  if (!testState.on) {
    box.innerHTML = `<p><b>${esc(p.name)}</b></p><p class="small">${esc(p.aim)}</p>
      <ul class="small"><li>Time: ${p.test.minutes} minutes</li><li>No step-by-step hints</li><li>Marked out of 30: results table, concordance, accuracy, your average, procedure and safety</li></ul>
      <button id="test-start" class="primary">Start the test</button>`;
    $("test-start").onclick = () => startTest(Object.keys(PRACTICALS).find((k) => PRACTICALS[k] === p)!);
  } else {
    box.innerHTML = `<form id="handin" class="handin"><label class="small">Your average titre <input id="handin-avg" inputmode="decimal" placeholder="e.g. 25.05" /> cm³</label>
      <button class="primary" type="submit">Hand in</button></form>`;
    $("handin").addEventListener("submit", (e) => {
      e.preventDefault();
      finishTest(false);
    });
  }
}

function startTest(id: string) {
  const p = PRACTICALS[id];
  Object.assign(testState, { on: true, id, startWall: Date.now(), limitMin: p.test!.minutes, slips0: safetySlips });
  document.body.classList.add("testing");
  epoch++;
  instruments.clearTable();
  chooseTask(id);
  recorder.log(t, "test-start", { id, minutes: p.test!.minutes });
  renderTestBox();
  ui.toast(`Test started: ${p.test!.minutes} minutes. Good luck!`);
  clearInterval(testState.timer);
  const tick = () => {
    const left = testState.limitMin * 60 - (Date.now() - testState.startWall) / 1000;
    if (left <= 0) return finishTest(true);
    const m = Math.floor(left / 60);
    const sec = Math.floor(left % 60);
    $("guide-step").textContent = `⏱ ${m}:${String(sec).padStart(2, "0")} · Test: ${p.name}`;
  };
  tick();
  testState.timer = window.setInterval(tick, 1000);
}

function finishTest(timeUp: boolean) {
  if (!testState.on) return;
  clearInterval(testState.timer);
  const p = PRACTICALS[testState.id];
  const ctx = stepContext(task.flags, recorder.events, task.startIdx);
  const stepsDone = p.steps.filter(([, check]) => check(ctx)).length;
  const raw = ($<HTMLInputElement>("handin-avg")?.value ?? "").trim();
  const stated = raw && Number.isFinite(Number(raw)) ? Number(raw) : null;
  const result = markTitration({
    rows: instruments.rowsData,
    expected: p.test!.expectedTitre,
    stated,
    ppe: { ...ppe },
    safetySlips: safetySlips - testState.slips0,
    stepsDone,
    stepsTotal: p.steps.length,
    minutesUsed: (Date.now() - testState.startWall) / 60000,
    limitMin: testState.limitMin,
  });
  recorder.log(t, "test-result", { id: testState.id, total: result.total, max: result.max, grade: result.grade, lines: result.lines.map((l) => [l.label, l.got, l.max]) });
  testState.on = false;
  document.body.classList.remove("testing");
  const rows = result.lines.map((l) => `<tr><th>${esc(l.label)}</th><td class="m">${l.got}/${l.max}</td><td class="small">${esc(l.note)}</td></tr>`).join("");
  hud.showCard(
    `${timeUp ? "Time up! " : ""}Test result: ${result.total}/${result.max} (${result.percent}%) · ${result.grade}`,
    `<p class="small muted">${esc(p.name)}</p><table class="marks">${rows}</table>
     <p class="small muted">Grade letters follow WASSCE (A1–F9) as a guide. Marked by EduLabs against the supervisor's titre of ${p.test!.expectedTitre.toFixed(2)} cm³.</p>`,
    [{ label: "Done", primary: true, run: () => hud.hideCard() }],
  );
  nb.value += `${nb.value && !nb.value.endsWith("\n") ? "\n" : ""}[Test] ${p.name}: ${result.total}/${result.max} (${result.grade})\n`;
  renderTestBox();
  renderTask();
  ui.refreshHints();
}

$("mode-practise").onclick = () => setLabMode("practise");
$("mode-test").onclick = () => setLabMode("test");
$<HTMLSelectElement>("task").addEventListener("change", () => renderTestBox());

$("undo").addEventListener("click", undo);
$("reset-experiment").addEventListener("click", resetExperiment);
renderPPE();
renderGreen();
renderTask();
renderUndo();

/* ---------- the lab as it was left: kept in this browser, and carried on from if the learner wants ---------- */
/** How the bench stands: everything the session itself does not hold. */
interface BenchSaved {
  collected: string[];
  stock: string[];
  activeId: VesselId;
  lab: { place: string; acSetC: number | null };
  safetySlips: number;
  green: GreenTally;
  task: { id: string; flags: TaskFlags; complete: boolean; startIdx: number };
  measuring: MeasuringState;
  titration: Record<string, unknown> | null;
  volFlask: { mixed: boolean; spoiled: boolean };
  glassC: [VesselId, number][];
  labels: [VesselId, string][];
  spillColor: [string, string][];
  notes: string;
  events: typeof recorder.events;
}
const benchSaved = (): BenchSaved => ({
  collected: [...collected], stock: [...benchStock], activeId,
  lab: { ...lab }, safetySlips, green: { ...green }, task: { id: task.id, flags: { ...task.flags }, complete: task.complete, startIdx: task.startIdx },
  measuring: instruments.saveState(), titration: titrationExperiment?.saveAll() ?? null, volFlask: { mixed: volMixed, spoiled: volSpoiled },
  glassC: [...glassC], labels: [...glassLabels], spillColor: [...spillColor], notes: nb.value, events: recorder.events,
});
let savedTick = -1;
let sayUnsaved = true;
let sayTabOnly = true;
/** The page is about to go, to another lab or another learner: nothing more is saved from it. */
let leaving = false;
/** A lab was found in this tab, and nobody has said yet whether it is theirs: it is not written over until then. */
let askWhose: (() => void) | null = null;
const worthKeeping = (now = session.snapshot()) => somethingDone(now) || !!nb.value.trim();
/** Save now, if anything has been done. A test is not kept: it is timed, and is not to be taken up again. */
function saveLab() {
  if (leaving || testState.on || session.clock.tick === savedTick || scene.busy) return;
  whereabouts();
  const now = session.snapshot();
  if (!keeper.learner && !worthKeeping(now)) return;
  if (askWhose) return askWhose();
  savedTick = session.clock.tick;
  const r = keeper.save(now, benchSaved());
  if (r === "kept") {
    if (!keeper.learner && sayTabOnly) ui.toast("Your lab is kept in this tab only, and goes when you close it. To keep it on this computer: ? (Help and settings), Keep my lab.");
    sayTabOnly = false;
  } else if (sayUnsaved) {
    sayUnsaved = false;
    ui.toast(r === "no-room" ? "This browser has no room to keep your lab: it will not be here after you close the page." : "Your lab is open in another tab too, and has been changed there. This one is not being kept.", "warning");
  }
}
const SAVE_EVERY_S = 10;
window.setInterval(saveLab, SAVE_EVERY_S * 1000);
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && saveLab());
window.addEventListener("pagehide", saveLab);

/** Put the bench back round a session that has been carried on. The vessels and all the material are in it already. */
function carryOn(b: BenchSaved) {
  recorder.events.length = 0;
  for (const id of b.collected) takeApparatus(id);
  for (const id of b.stock) takeStock(id);
  lab.acSetC = b.lab.acSetC;
  lab.place = b.lab.place as LabPlaceId;
  $<HTMLSelectElement>("set-place").value = b.lab.place;
  renderRoom();
  Object.assign(green, b.green);
  if (b.task.id) {
    if (!PRACTICALS[b.task.id]) b.task.id = "";
    else chooseTask(b.task.id);
  }
  setActive(b.activeId);
  instruments.loadState(b.measuring, true);
  if (b.titration) titrationExperiment?.loadAll(b.titration);
  volMixed = b.volFlask.mixed;
  volSpoiled = b.volFlask.spoiled;
  for (const [id, c] of b.glassC) glassC.set(id, c);
  for (const [id, text] of b.labels) {
    glassLabels.set(id, text);
    scene.setVesselLabel(id, text);
  }
  for (const [id, c] of b.spillColor) spillColor.set(id, c);
  showSetting();
  safetySlips = b.safetySlips;
  nb.value = b.notes;
  // What was just done to set the bench out again is not something the learner did.
  recorder.events.length = 0;
  recorder.events.push(...b.events);
  Object.assign(task, { flags: b.task.flags, complete: b.task.complete, startIdx: b.task.startIdx });
  undoStack.length = 0;
  for (const draw of [renderPPE, renderGreen, renderTask, renderUndo, renderHeating, renderBalance, renderVolFlask, renderTubes, renderSeparation, renderPapers, renderSpills, renderHand]) draw();
  titrationPanel?.render();
  note(`You are carrying on from where you left the lab. Not brought back: ${NOT_SAVED.join("; ")}.`);
}

/* ---------- whose lab it is: computers are shared, so nobody carries on another learner's lab by accident ---------- */
const whenLeft = (ms: number) => new Date(ms).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
function loadAgain() {
  leaving = true;
  location.reload();
}
/** Give this tab to somebody else. A lab with a name stays on the computer, under that name and code. */
function nextLearner() {
  if (keeper.learner) saveLab();
  keeper.leave();
  loadAgain();
}
function renderWhose() {
  const who = keeper.learner;
  $("whose-lab").innerHTML = who
    ? `This is <b>${esc(who.name)}</b>'s lab. Lab code: <b class="lab-code">${esc(who.code)}</b>. It is kept on this computer until nobody has opened it for ${KEPT_DAYS} days.`
    : "This lab has no name on it. It is kept in this tab only, and goes when the tab is closed.";
  $("lab-keep").hidden = !!who;
  $("lab-next").textContent = who ? `I am not ${who.name}` : "Next learner";
}
const typed = (id: string) => $<HTMLInputElement>(id).value;
const labSaid = (text: string) => void ($("lab-said").textContent = text);
function askName() {
  hud.showCard(
    "Keep my lab on this computer",
    `<p>Others use this computer too. To open your lab again you need your name and a lab code, which you get now.</p>
     <p><label>Your name <input id="lab-name" maxlength="40" autocomplete="off" /></label></p><p id="lab-said" class="hazard" role="alert"></p>`,
    [{ label: "Keep it", primary: true, run: () => {
      const who = keeper.keepFor(typed("lab-name"));
      if (!who) return labSaid(tidyName(typed("lab-name")) ? "This browser cannot keep anything on this computer." : "Write your name first.");
      savedTick = -1;
      saveLab();
      renderWhose();
      hud.showCard("Write this down", `<p>Name: <b>${esc(who.name)}</b><br />Lab code: <b class="lab-code">${esc(who.code)}</b></p><p>You need both to open this lab again. The code stops others opening it by mistake. It is not a password, so keep nothing private here.</p>`, [{ label: "I have written it down", primary: true, run: () => hud.hideCard() }]);
    } }],
  );
  $("lab-name").focus();
}
function askCode() {
  hud.showCard(
    "Open my lab",
    `<p>Write the name and the lab code you were given on this computer.</p>
     <p><label>Your name <input id="lab-name" maxlength="40" autocomplete="off" /></label></p><p><label>Lab code <input id="lab-code" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" /></label></p>
     ${!keeper.learner && worthKeeping() ? "<p>What is on the bench now has no name on it, and will be cleared.</p>" : ""}<p id="lab-said" class="hazard" role="alert"></p>`,
    [{ label: "Open it", primary: true, run: () => {
      const lab = tidyName(typed("lab-name")) && typed("lab-code").trim() ? keeper.find({ name: typed("lab-name"), code: typed("lab-code") }) : null;
      if (!lab) return labSaid("No lab is kept here under that name and code together, or it was made by an older version of EduLabs.");
      if (keeper.learner) saveLab();
      keeper.leave();
      keeper.askToCarryOn(lab.owner);
      loadAgain();
    } }],
  );
  $("lab-name").focus();
}
/** The figures that are choices and not measurements, said where a learner can see them. Read from the data, so that they cannot differ from it. */
$("assumed").innerHTML = [
  `<b>Liquid left on emptied glass (provisional):</b> ${[...new Map(registry.ids("bench").map((id) => [registry.type(id).id, registry.type(id)])).values()]
    .map((d) => (d.residual && d.residual.basis !== "assumption" ? `${esc(d.name)} ${d.residual.cm3} cm³, ${d.residual.basis}: ${esc(d.residual.source)}` : `${esc(d.name)} ${(d.residual ?? PROVISIONAL_RESIDUAL).cm3} cm³, assumed`))
    .join("; ")}. Real glass keeps different amounts, by its shape, the liquid and how long it drains.`,
  `<b>How strong an indicator looks:</b> the full colour from ${indicatorDisplay.fullDropsPerDm3} drops in 1 dm³, and fainter below that. This is a choice for the screen. It has not been checked against real liquids.`,
  "<b>The reactions</b> are waiting for a chemistry teacher's review.",
].map((x) => `<li>${x}</li>`).join("");
$("lab-keep").addEventListener("click", askName);
$("lab-open").addEventListener("click", () => (testState.on ? ui.toast("Hand in your test first.", "warning") : askCode()));
$("lab-next").addEventListener("click", () => {
  if (testState.on) return ui.toast("Hand in your test first.", "warning");
  if (keeper.learner || !worthKeeping()) return nextLearner();
  hud.showCard("Clear this lab for the next learner?", "<p>It has no name on it, so it cannot be opened again.</p>", [
    { label: "Keep it for me first", primary: true, run: askName },
    { label: "Clear it", run: nextLearner },
  ]);
});

keeper.clearOld();
if (resumed) carryOn(resumed.bench);
else {
  const before = keeper.inTab();
  if (before) {
    // The same tab, loaded again. It may be another learner who did that.
    const who = before.owner;
    askWhose = () =>
      hud.showCard(
        who ? `Are you ${esc(who.name)}?` : "Is this your lab?",
        `<p>${who ? `${esc(who.name)}'s lab` : "A lab"} was left in this tab on ${esc(whenLeft(before.savedAt))}. Time in it stopped then.</p>${who ? "" : "<p>If you start your own, that one is cleared. It has no name on it, so it cannot be opened again.</p>"}`,
        [
          { label: who ? `I am ${who.name}: carry on` : "It is mine: carry on", primary: true, run: () => (keeper.askToCarryOn(who), loadAgain()) },
          { label: who ? `I am not ${who.name}` : "It is not mine: start my own", run: () => {
            askWhose = null;
            keeper.leave();
            hud.hideCard();
            renderWhose();
          } },
        ],
      );
    askWhose();
  } else {
    keeper.leave();
    if (keeper.any)
      hud.showCard("Is your lab kept here?", "<p>If you kept a lab on this computer, you can open it with your name and lab code.</p>", [
        { label: "Start a new lab", primary: true, run: () => hud.hideCard() },
        { label: "Open my lab", run: askCode },
      ]);
  }
}
renderWhose();

/** Nobody has touched the lab for this long: the next hand may be another learner's. The figure is a choice, not a measurement. */
const AWAY_MS = 10 * 60_000;
let lastTouch = Date.now();
for (const type of ["pointerdown", "keydown", "wheel"] as const) {
  window.addEventListener(type, () => {
    const away = Date.now() - lastTouch;
    lastTouch = Date.now();
    if (away < AWAY_MS || testState.on || leaving || askWhose || !worthKeeping()) return;
    const who = keeper.learner;
    hud.showCard(who ? `Still ${esc(who.name)}?` : "Is this still you?", "<p>Nobody has touched this lab for a while.</p>", [
      { label: "Yes, carry on", primary: true, run: () => hud.hideCard() },
      { label: "No, I am someone else", run: () => $("lab-next").click() },
    ]);
  }, { capture: true, passive: true });
}

/* ---------- main loop: fixed-step simulation, decoupled from frame rate ---------- */
let acc = 0;
let uiAcc = 1;
let taskAcc = 0;
let last = performance.now();

let frameCount = 0;
function loop(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt;
  while (acc >= TICK_S) {
    simulateTick();
    for (const id of registry.ids()) glassTick(id, vessels[id], TICK_S);
    session.clock.runJobs(); // an open tap, a wash bottle being squeezed
    acc -= TICK_S;
  }
  const r = readings(vessel(), data);
  const rb = activeId === "beaker" ? r : readings(vessels.beaker, data);
  const rf = activeId === "flask" ? r : readings(vessels.flask, data);
  document.body.classList.toggle("holding", scene.holdingVessel);
  // Sodium's trails take the colour the beaker's indicator turns in alkali (pink, violet…).
  const ind = indicatorsSeen(vessels.beaker)[0];
  const ranges = ind ? (data.indicators as Record<string, { color: string }[]>)[ind] : undefined;
  scene.naTrailColor = ranges?.length ? ranges[ranges.length - 1].color : null;
  livePlace();
  fxTick(dt);
  if (frameCount % 6 === 0) {
    liveUpdate();
    updateReadPop();
    ui.setReadout(
      `<span class="sw" style="background:${r.hasLiquid ? r.liquidColor : "transparent"}"></span>` +
        `<span class="ro-name"><b>${vesselName(activeId)}</b><small>working vessel</small></span>` +
        `<span class="ro-stat"><small>Volume</small><b>${vessel().volumeMl.toFixed(1)}</b> cm&sup3;</span>` +
        `<span class="ro-stat"><small>Temp</small><b>${r.tempC.toFixed(1)}</b> &deg;C</span>` +
        `<span class="ro-note">${r.hasLiquid ? r.colourLabel : "empty"}${r.bubbleRate > 0 ? " - bubbling" : ""}${r.boiling ? " - boiling" : ""}</span>`,
    );
    updateMeters(r.pH);
    updateLayers();
  }
  if (frameCount % 30 === 0) renderTubes();
  if (frameCount % 20 === 0) renderRoom();
  if (frameCount++ % 15 === 0) {
    if (isTube(activeId)) $("heat-status").textContent = `${vesselName(activeId)} in the rack`;
    else {
      const p = placeFor(activeId);
      const heat = vessel().heatW ? ` · heating (${p === "hotplate" ? `hot plate ${heater.hotplate}` : "Bunsen"})` : vessel().bathC != null ? ` · bath set to ${heater.bathC} °C` : "";
      $("heat-status").textContent = `${vesselName(activeId)} ${PLACE_NAME[p]}${heat}${r.boiling ? ` · boiling at ${boilingPointC().toFixed(1)} °C` : ""}`;
    }
  }
  const pptColour = (v: VesselView) => {
    const p = (data.precipitates ?? []).find((q) => (v.species[q.species] ?? 0) > 1e-9);
    return v.centrifuged && p ? p.color : null;
  };
  const tubeLooks = TUBE_IDS.map((id) => {
    const v = vessels[id];
    const rr = id === activeId ? r : readings(v, data);
    return { volumeMl: rr.volumeMl, color: rr.liquidColor, alpha: rr.liquidAlpha, pellet: pptColour(v) };
  });
  for (const id of registry.ids()) {
    if (sceneMoves(id) || isTube(id)) continue; // scene.frame draws those
    const rr = id === activeId ? r : readings(vessels[id], data);
    scene.showVessel(id, haveVessel(id) && { volumeMl: rr.volumeMl, color: rr.liquidColor, alpha: rr.liquidAlpha });
  }
  const bItem = items.find((i) => i.id === set.burette.itemId);
  scene.frame(dt, rb.boiling ? { ...rb, bubbleRate: Math.max(rb.bubbleRate, 0.004) } : rb, { volumeMl: rf.volumeMl, color: rf.liquidColor, alpha: rf.liquidAlpha }, {
    filled: !!bItem,
    scale: set.burette.scale,
    color: bItem?.color ?? "#dff1ff",
  }, tubeLooks);
  uiAcc += dt;
  taskAcc += dt;
  if (uiAcc > 0.2) {
    uiAcc = 0;
    panel.update(r, vessel().observations);
    titrationExperiment?.tick();
    titrationPanel?.render();
    const th = set.thermometer.reading(r.tempC);
    $("r-temp").textContent = !hasInstrument("thermometer")
      ? "no thermometer (equipment store)"
      : th === null
        ? "off the scale"
        : `${th.toFixed(1)} °C`;
    $("r-press").textContent = r.pressureAtm !== undefined ? `${r.pressureAtm.toFixed(2)} atm (stoppered)` : "open to the air";
  }
  if (taskAcc > 0.3) {
    taskAcc = 0;
    tickTask();
    remindOfTaps();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
