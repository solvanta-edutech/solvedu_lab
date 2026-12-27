/**
 * The guided HCl/NaOH titration experiment.
 *
 * This module is deliberately free of DOM and Three.js: it coordinates the existing
 * chemistry engine (Vessel + readings), the existing glassware engine (InstrumentSet)
 * and the learner's procedure.  The UI renders `view()`; the bench calls `tick()` and
 * `runAction()`.  No result is hard-coded: the end point comes from the real pH of the
 * flask, and the concentration comes from the learner's recorded titres.
 *
 * Experiment: determine the concentration of hydrochloric acid by titrating it with
 * standard sodium hydroxide solution (WASSCE Chemistry Practical).
 *   HCl + NaOH -> NaCl + H2O
 *   H+ + OH-  -> H2O
 */

import { indicatorsSeen } from "../engine/indicators";
import type { Item, ReactionData, Vessel } from "../engine/types";
import type { InstrumentSet, TitrationRow } from "../engine/instruments";
import { summariseTitration, titreOf } from "../engine/instruments";
import { readings } from "../engine/chemistry";
import type { PpeState } from "./lab_policy";
import type { LabEvent } from "../engine/recorder";

export type TitrationMode = "guided" | "practice" | "exam";
export type StageId = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I";

export interface StageStep {
  id: string;
  text: string;
}

export interface StageDef {
  id: StageId;
  title: string;
  aim: string;
  steps: StageStep[];
  hint: string;
}

export const TITRATION_STAGES: StageDef[] = [
  {
    id: "A",
    title: "A · Laboratory preparation",
    aim: "Identify the apparatus and chemicals, read the hazards, and put on full PPE before handling anything. The acid is the teacher's bottle, labelled only “HCl (unknown)”.",
    steps: [
      { id: "read", text: "Read the aim, the hazard labels and the procedure." },
      { id: "ppe", text: "Put on safety goggles, a laboratory coat and chemical-resistant gloves." },
      { id: "apparatus", text: "Collect the burette, 25 cm³ pipette with filler, conical flask, white tile and wash bottle." },
    ],
    hint: "PPE is not optional: an acid or alkali on the skin or in the eye is a real injury. The white tile makes the faint pink end point easier to see.",
  },
  {
    id: "B",
    title: "B · Preparing the burette",
    aim: "Inspect, clamp, rinse and fill the burette, then clear the jet of air.",
    steps: [
      { id: "inspect", text: "Inspect the burette for cracks, chips and dirt." },
      { id: "clamp", text: "Clamp the burette vertically to the retort stand." },
      { id: "stopcock", text: "Close the stopcock before filling." },
      { id: "rinse-burette", text: "Rinse the burette with a little sodium hydroxide solution; drain it safely." },
      { id: "fill", text: "Fill the burette with 0.100 mol/dm³ sodium hydroxide." },
      { id: "bubbles", text: "Open the tap briefly to clear air from the jet." },
      { id: "level", text: "Check that the liquid level is within the graduated scale." },
    ],
    hint: "Rinsing removes the water left from washing, so it does not dilute your sodium hydroxide. Air in the jet is delivered before the liquid, so your recorded volume would be too large.",
  },
  {
    id: "C",
    title: "C · Initial burette reading",
    aim: "Read the bottom of the meniscus at eye level and record the initial reading to 0.05 cm³.",
    steps: [{ id: "initial", text: "Read the initial burette reading at eye level and record it." }],
    hint: "Your eye must be level with the meniscus. Looking from above or below gives a parallax error. The scale numbers increase downwards.",
  },
  {
    id: "D",
    title: "D · Pipetting the acid",
    aim: "Use the pipette filler, rinse the pipette with the acid, and deliver exactly 25.00 cm³ into the flask.",
    steps: [
      { id: "filler", text: "Fit the pipette filler. Never pipette by mouth." },
      { id: "rinse-pipette", text: "Rinse the pipette with the hydrochloric acid solution." },
      { id: "pipette", text: "Pipette 25.00 cm³ of the acid into the conical flask." },
    ],
    hint: "A volumetric pipette is designed to hold 25.00 cm³ and let it drain by gravity. Do not blow out the last drop: the pipette is calibrated with that drop left in the jet.",
  },
  {
    id: "E",
    title: "E · Adding the indicator",
    aim: "Add 2–3 drops of phenolphthalein and explain the initial colour.",
    steps: [{ id: "indicator", text: "Add 2–3 drops of phenolphthalein to the acid." }],
    hint: "Phenolphthalein is colourless in acidic solution and pink in alkaline solution. In acid the flask stays colourless.",
  },
  {
    id: "F",
    title: "F · Titration",
    aim: "Add sodium hydroxide, swirl, and stop at the first faint pink that persists for about 30 seconds.",
    steps: [
      { id: "position", text: "Place the conical flask on the white tile under the burette." },
      { id: "titrate", text: "Open the stopcock and add sodium hydroxide, swirling after each addition." },
      { id: "endpoint", text: "Near the end point, add dropwise until a faint pink persists." },
      { id: "final", text: "Record the final burette reading and calculate the titre." },
    ],
    hint: "The colour appears where the drop lands and disappears on swirling before the end point. Near the end point add one drop at a time; a full stream can take you past the end point.",
  },
  {
    id: "G",
    title: "G · Repeat titrations",
    aim: "Do a rough titration, then two accurate titrations, and compare concordant titres.",
    steps: [
      { id: "rough", text: "Do a rough titration to find the approximate end point." },
      { id: "accurate1", text: "Do a first accurate titration." },
      { id: "accurate2", text: "Do a second accurate titration." },
      { id: "concordant", text: "Check that the accurate titres agree within 0.10 cm³." },
    ],
    hint: "The rough titre guides the accurate runs, so you can add quickly at first and dropwise near the end. Concordant titres show that random errors are small; do not force them to be identical.",
  },
  {
    id: "H",
    title: "H · Calculations and results",
    aim: "Average the concordant titres and calculate c(HCl) from c(HCl)V(HCl) = c(NaOH)V(NaOH).",
    steps: [
      { id: "average", text: "Calculate the average concordant titre." },
      { id: "calc", text: "Calculate the concentration of the hydrochloric acid." },
    ],
    hint: "For a 1:1 reaction, moles of HCl = moles of NaOH. Keep volumes in the same units; convert cm³ to dm³ by dividing by 1000 if you use mol/dm³ directly.",
  },
  {
    id: "I",
    title: "I · Practical report",
    aim: "Complete the report: results, calculation, conclusion, precautions and sources of error.",
    steps: [{ id: "report", text: "Generate and check the laboratory report." }],
    hint: "A good conclusion answers the aim and quotes the calculated concentration with units. Precautions are about safety; sources of error are about accuracy.",
  },
];

export interface TitrationIssue {
  code: string;
  text: string;
  marks: number;
}

export interface TitrationStats {
  safetySlips: number;
  misreads: number;
  overflows: number;
  blocked: number;
}

export interface TitrationConfig {
  acid: Item;
  base: Item;
  indicator: Item;
  pipetteIndex: number;
  /** Apparatus ids that must be collected before the practical can start. */
  requiredApparatus: string[];
}

export interface TitrationDeps {
  set: InstrumentSet;
  data: ReactionData;
  vessel: () => Vessel;
  now: () => number;
  ppe: () => PpeState;
  stats: () => TitrationStats;
  hasApparatus: (id: string) => boolean;
  flaskUnderBurette: () => boolean;
  trials: () => { rows: TitrationRow[]; pendingInitial: number | null };
  /** Fill the burette with the base, using the existing InstrumentPanel. */
  fillBurette: () => boolean;
  /** Deliver the pipette's true acid volume into the flask. */
  pipetteAcid: () => boolean;
  /** Add one phenolphthalein drop through the chemistry engine. */
  addIndicatorDrop: () => boolean;
  /** Swirl animation (the rig wobbles). */
  swirl: () => void;
  /** Place the conical flask back on the tile under the burette. */
  placeFlask: () => void;
  /** Advance the simulation by `seconds` (used for the 30 s hold); false when a pour is running. */
  advance: (seconds: number) => boolean;
  openMeasure: () => void;
  openStore: () => void;
  openSafety: () => void;
  resetExperiment: () => void;
  print: (html: string) => void;
  say: (text: string, kind?: "info" | "warning") => void;
  log: (type: LabEvent["type"], detail?: Record<string, unknown>) => void;
}

export interface Deduction {
  code: string;
  text: string;
  marks: number;
}

export interface AssessmentCategory {
  id: string;
  label: string;
  earned: number;
  max: number;
}

export interface Assessment {
  total: number;
  categories: AssessmentCategory[];
  deductions: Deduction[];
  mistakes: string[];
  improvements: string[];
  recommended: string;
}

export interface TitrationAction {
  id: string;
  label: string;
  primary?: boolean;
}

export interface TitrationStepView extends StageStep {
  done: boolean;
  next: boolean;
}

export interface TitrationView {
  mode: TitrationMode;
  stage: StageId;
  stageIndex: number;
  stageCount: number;
  title: string;
  aim: string;
  steps: TitrationStepView[];
  hint: string;
  status: { label: string; value: string }[];
  actions: TitrationAction[];
  calc: {
    checked: boolean;
    message: string;
    expectedAverage: number | null;
    expectedHclM: number | null;
  };
  reportHtml: string;
  assessment: Assessment | null;
  complete: boolean;
}

const freshEndpoint = () => ({
  pinkSince: null as number | null,
  pinkAtMl: null as number | null,
  faint: false,
  deep: false,
  held30: false,
  confirmed: false,
  overshot: false,
});

/** Concentration in mol/dm³ from an item's dispense record. */
function molarity(item: Item, ion: string): number {
  const adds = item.dispense.adds as Record<string, number>;
  const moles = adds[ion] ?? 0;
  return moles / (item.dispense.volumeMl / 1000);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const num = (s: string) => Number.parseFloat(s.replace(",", "."));

export class TitrationExperiment {
  readonly config: TitrationConfig;
  private readonly deps: TitrationDeps;

  mode: TitrationMode = "guided";
  instructionsRead = false;

  burette = { inspected: false, clamped: false, stopcockClosed: false, rinsed: false, filled: false, bubblesCleared: false, levelOk: false };
  pipette = { fillerFitted: false, rinsed: false };
  acidAdded = false;
  acidMl = 0;
  indicatorDrops = 0;
  swirls = 0;
  lastSwirlAt: number | null = null;
  endpointSeen = false;
  /** True once any end point has been observed, even after the table row resets the current trial. */
  private endpointObserved = false;

  /** Air still in the jet, cm³. The first delivery loses this volume from the flask. */
  bubbleRemaining = 0;

  private endpoint = freshEndpoint();
  private trialsSeen = 0;
  private confirmedTrials = 0;
  private endpointUnconfirmedRows = 0;
  private lastVolumeMl = 0;
  private lastAddAt = 0;
  private issues: TitrationIssue[] = [];

  calc = {
    checked: false,
    averageOk: false,
    hclOk: false,
    message: "",
    expectedAverage: null as number | null,
    expectedHclM: null as number | null,
    studentAverage: null as number | null,
    studentHclM: null as number | null,
  };
  report = { done: false, html: "", at: null as number | null };

  constructor(config: TitrationConfig, deps: TitrationDeps) {
    this.config = config;
    this.deps = deps;
    this.trialsSeen = deps.trials().rows.length;
    this.lastVolumeMl = deps.vessel().volumeMl;
  }

  /* ------------------------------------------------------------------ helpers */

  private now() {
    return this.deps.now();
  }

  private ppeFull(): boolean {
    const p = this.deps.ppe();
    return p.goggles && p.coat && p.gloves;
  }

  missingApparatus(): string[] {
    return this.config.requiredApparatus.filter((id) => !this.deps.hasApparatus(id));
  }

  private rows(): TitrationRow[] {
    return this.deps.trials().rows;
  }

  private roughCount(): number {
    return this.rows().filter((r) => r.rough).length;
  }

  private accurateCount(): number {
    return this.rows().filter((r) => !r.rough).length;
  }

  private summary() {
    return summariseTitration(this.rows());
  }

  private dDone(): boolean {
    return this.pipette.fillerFitted && this.pipette.rinsed && this.acidAdded;
  }

  private bDone(): boolean {
    const b = this.burette;
    return b.inspected && b.clamped && b.stopcockClosed && b.rinsed && b.filled && b.bubblesCleared && b.levelOk;
  }

  private cDone(): boolean {
    const t = this.deps.trials();
    return t.pendingInitial !== null || t.rows.length > 0;
  }

  private eDone(): boolean {
    return this.indicatorDrops >= 2;
  }

  private fDone(): boolean {
    return this.rows().length >= 1 && this.endpointObserved;
  }

  private gDone(): boolean {
    const s = this.summary();
    return this.roughCount() >= 1 && this.accurateCount() >= 2 && this.confirmedTrials >= 2 && s.average !== null;
  }

  private hDone(): boolean {
    return this.calc.checked && this.calc.averageOk && this.calc.hclOk;
  }

  stage(): StageId {
    if (!this.instructionsRead || !this.ppeFull() || this.missingApparatus().length) return "A";
    if (!this.bDone()) return "B";
    if (!this.cDone()) return "C";
    if (!this.dDone()) return "D";
    if (!this.eDone()) return "E";
    if (!this.fDone()) return "F";
    if (!this.gDone()) return "G";
    if (!this.hDone()) return "H";
    return "I";
  }

  get complete(): boolean {
    return this.report.done && this.hDone() && this.gDone();
  }

  stageDef(): StageDef {
    return TITRATION_STAGES.find((s) => s.id === this.stage())!;
  }

  /** True when the learner has done the named step (used by the checklist and assessment). */
  stepDone(id: string): boolean {
    const rows = this.rows();
    const s = this.summary();
    switch (id) {
      case "read": return this.instructionsRead;
      case "ppe": return this.ppeFull();
      case "apparatus": return this.missingApparatus().length === 0;
      case "inspect": return this.burette.inspected;
      case "clamp": return this.burette.clamped;
      case "stopcock": return this.burette.stopcockClosed;
      case "rinse-burette": return this.burette.rinsed;
      case "fill": return this.burette.filled;
      case "bubbles": return this.burette.bubblesCleared;
      case "level": return this.burette.levelOk;
      case "initial": return this.cDone();
      case "filler": return this.pipette.fillerFitted;
      case "rinse-pipette": return this.pipette.rinsed;
      case "pipette": return this.acidAdded;
      case "indicator": return this.indicatorDrops >= 2;
      case "position": return this.deps.flaskUnderBurette();
      case "titrate": return rows.length >= 1 || this.acidAdded;
      case "endpoint": return this.endpointObserved;
      case "final": return rows.length >= 1;
      case "rough": return this.roughCount() >= 1;
      case "accurate1": return this.accurateCount() >= 1;
      case "accurate2": return this.accurateCount() >= 2;
      case "concordant": return s.average !== null;
      case "average": return this.calc.checked && this.calc.averageOk;
      case "calc": return this.calc.checked && this.calc.hclOk;
      case "report": return this.report.done;
      default: return false;
    }
  }

  /* ------------------------------------------------------------------ actions */

  setMode(mode: TitrationMode) {
    this.mode = mode;
    this.deps.log("titration-mode", { mode });
  }

  readInstructions() {
    this.instructionsRead = true;
    this.deps.log("titration-read", {});
  }

  inspectBurette() {
    this.burette.inspected = true;
    this.deps.log("titration-inspect", {});
    return "Burette inspected: no cracks or chips, and it is clean.";
  }

  clampBurette() {
    this.burette.clamped = true;
    this.deps.log("titration-clamp", {});
    return "Burette clamped vertically in the retort stand.";
  }

  closeStopcock() {
    this.burette.stopcockClosed = true;
    this.deps.log("titration-stopcock", { closed: true });
    return "Stopcock closed. The burette will not drain while you fill it.";
  }

  rinseBurette() {
    this.burette.rinsed = true;
    this.deps.log("titration-rinse-burette", {});
    return "Burette rinsed with sodium hydroxide solution; the rinsings went to the waste container.";
  }

  clearBubbles() {
    if (!this.burette.filled) return "Fill the burette before clearing the jet.";
    this.burette.bubblesCleared = true;
    this.bubbleRemaining = 0;
    this.deps.log("titration-bubbles", { cleared: true });
    return "Air cleared from the jet. The liquid level is ready for a reading.";
  }

  fillBurette(): string {
    if (!this.burette.inspected) return "Inspect the burette for cracks and dirt first.";
    if (!this.burette.clamped) return "Clamp the burette vertically to the retort stand first.";
    if (!this.burette.stopcockClosed) return "Close the stopcock before filling, or the solution will run straight through.";
    if (!this.burette.rinsed) return "Rinse the burette with a little sodium hydroxide solution first.";
    if (!this.deps.fillBurette()) return "The burette could not be filled. Check that you have collected it and read the Measure message.";
    const b = this.deps.set.burette;
    this.burette.filled = true;
    this.burette.levelOk = b.itemId !== null && b.scale >= 0 && b.scale <= b.spec.capacityCm3 && b.remainingCm3 > 0;
    // A freshly filled burette may hold air in the jet until it is run.
    this.burette.bubblesCleared = false;
    this.bubbleRemaining = 0.3;
    this.deps.log("titration-fill", { item: b.itemId, scale: b.scale, levelOk: this.burette.levelOk });
    return "Burette filled with sodium hydroxide. Now clear the air from the jet, then read the initial level at eye level.";
  }

  fitFiller(): string {
    this.pipette.fillerFitted = true;
    this.deps.log("titration-filler", {});
    return "Pipette filler fitted. Never use your mouth to pipette acid.";
  }

  rinsePipette(): string {
    this.pipette.rinsed = true;
    this.deps.log("titration-rinse-pipette", {});
    return "Pipette rinsed with the acid solution; the rinsings went to waste.";
  }

  pipetteAcid(): string {
    if (!this.pipette.fillerFitted) return "Fit the pipette filler first; never pipette by mouth.";
    if (!this.pipette.rinsed) return "Rinse the pipette with the acid solution first.";
    if (this.acidAdded) return "The 25.00 cm³ acid aliquot is already in the flask.";
    if (!this.deps.hasApparatus("conical")) return "Collect a conical flask from the equipment store first.";
    if (!this.deps.pipetteAcid()) return "The pipette could not deliver. Check that you collected it and that the flask is on the bench.";
    this.acidAdded = true;
    this.acidMl = this.deps.set.pipettes[this.config.pipetteIndex].trueVolumeCm3;
    this.lastVolumeMl = this.deps.vessel().volumeMl;
    this.deps.log("titration-pipette", { item: this.config.acid.id, trueCm3: this.acidMl });
    return "25.00 cm³ of the acid is in the conical flask. Add 2–3 drops of phenolphthalein.";
  }

  addIndicator(): string {
    if (!this.acidAdded) return "Pipette the acid into the flask first.";
    if (this.indicatorDrops >= 3) {
      this.issue("indicator-excess", "More than 3 drops of indicator: extra indicator can shift the observed end point.", 3);
      return "Three drops are enough. Extra indicator can make the end point harder to judge.";
    }
    if (!this.deps.addIndicatorDrop()) return "The indicator could not be added.";
    this.indicatorDrops++;
    this.deps.log("titration-indicator", { drops: this.indicatorDrops });
    return this.indicatorDrops < 2
      ? `Drop ${this.indicatorDrops} added. Add one more drop.`
      : "Phenolphthalein added: the acid solution stays colourless.";
  }

  swirl(): string {
    this.deps.swirl();
    this.swirls++;
    this.lastSwirlAt = this.now();
    this.deps.log("titration-swirl", { swirls: this.swirls });
    return "Flask swirled to mix the solution.";
  }

  /**
   * The part of the practical that follows from what is in the flask and the burette, for undo. Setting-up
   * steps, marks already lost and the calculation are not in it: undoing a pour does not undo those.
   */
  saveState() {
    const { filled, bubblesCleared, levelOk } = this.burette;
    return structuredClone({
      burette: { filled, bubblesCleared, levelOk }, acidAdded: this.acidAdded, acidMl: this.acidMl, indicatorDrops: this.indicatorDrops, lastSwirlAt: this.lastSwirlAt,
      endpointSeen: this.endpointSeen, endpointObserved: this.endpointObserved, bubbleRemaining: this.bubbleRemaining, endpoint: this.endpoint, trialsSeen: this.trialsSeen,
      confirmedTrials: this.confirmedTrials, endpointUnconfirmedRows: this.endpointUnconfirmedRows, lastVolumeMl: this.lastVolumeMl, lastAddAt: this.lastAddAt,
    });
  }
  loadState(s: ReturnType<TitrationExperiment["saveState"]>) {
    const { burette, ...rest } = structuredClone(s);
    Object.assign(this.burette, burette);
    Object.assign(this, rest);
  }

  /** Everything about the practical, setting-up and marks lost included: to carry on after the page has been closed. */
  saveAll(): Record<string, unknown> {
    const { config, deps, ...all } = this as unknown as Record<string, unknown>;
    return structuredClone(all);
  }
  loadAll(s: Record<string, unknown>) {
    for (const [k, v] of Object.entries(structuredClone(s))) if (k in this && k !== "config" && k !== "deps") (this as unknown as Record<string, unknown>)[k] = v;
  }

  /** Called when the conical flask is disposed and replaced between trials. */
  onFlaskReset() {
    this.acidAdded = false;
    this.acidMl = 0;
    this.indicatorDrops = 0;
    this.endpoint = freshEndpoint();
    this.endpointSeen = false;
    this.lastVolumeMl = this.deps.vessel().volumeMl;
    this.lastAddAt = this.now();
    this.lastSwirlAt = null;
    this.deps.log("titration-reset", { scope: "flask" });
  }

  /** Called by the bench whenever the rig automatically swirls after a delivery. */
  noteSwirl() {
    this.swirls++;
    this.lastSwirlAt = this.now();
  }

  /** Air that must be subtracted from the next burette delivery. */
  takeBubble(trueCm3: number): number {
    if (this.deps.set.burette.itemId !== this.config.base.id) return 0;
    if (this.burette.bubblesCleared || this.bubbleRemaining <= 0) return 0;
    const lost = Math.min(this.bubbleRemaining, trueCm3);
    this.bubbleRemaining -= lost;
    if (lost > 0) {
      this.issue(
        "air-bubble",
        "Air was still in the jet: the first delivery displaced air before sodium hydroxide reached the flask, so the recorded volume is too large.",
        3,
      );
      this.deps.log("titration-bubble-loss", { lostCm3: lost });
    }
    return lost;
  }

  /** Stop at the first faint pink that survives 30 s. */
  confirmEndpoint(): { ok: boolean; message: string } {
    if (!this.acidAdded || this.indicatorDrops < 1) return { ok: false, message: "Pipette the acid and add phenolphthalein first." };
    if (this.endpoint.overshot) {
      return { ok: false, message: "Deep pink: you have added sodium hydroxide past the end point. Empty the flask, pipette a fresh 25.00 cm³ aliquot and repeat." };
    }
    if (this.endpoint.pinkSince === null) return { ok: false, message: "No pink yet. Add sodium hydroxide dropwise and swirl." };
    const held = this.now() - this.endpoint.pinkSince;
    if (held < 30) {
      return { ok: false, message: `The pink has persisted for only ${held.toFixed(0)} s. Swirl and wait until it has lasted about 30 s.` };
    }
    if (this.lastSwirlAt === null || this.lastSwirlAt < this.lastAddAt - 0.2) {
      return { ok: false, message: "Swirl the flask after your last addition, then wait for the pink to persist for 30 s." };
    }
    this.endpoint.confirmed = true;
    this.deps.log("titration-endpoint", {
      pH: readings(this.deps.vessel(), this.deps.data).pH,
      heldS: Math.round(held),
      confirmed: true,
    });
    return { ok: true, message: "End point confirmed: a faint pink has persisted for about 30 s. Record the final burette reading." };
  }

  /* ------------------------------------------------------------------ live state */

  /** Called by the bench loop. Detects the end point and new table rows. */
  tick() {
    this.syncTrials();
    const v = this.deps.vessel();
    if (!this.acidAdded || this.indicatorDrops < 1 || v.volumeMl <= 0) return;
    const r = readings(v, this.deps.data);
    const hasIndicator = indicatorsSeen(v).includes(this.config.indicator.indicator ?? "");
    if (!hasIndicator) return;

    // The rig swirls automatically after every burette delivery; count that as the
    // practical's "swirl after each addition".
    if (v.volumeMl > this.lastVolumeMl + 0.01) {
      this.lastAddAt = this.now();
      this.lastSwirlAt = this.now();
    }
    this.lastVolumeMl = v.volumeMl;

    const pink = r.pH >= 8.2;
    const deep = r.pH >= 10.5;
    if (pink && this.endpoint.pinkSince === null) {
      this.endpoint.pinkSince = this.now();
      this.endpoint.pinkAtMl = v.volumeMl;
      this.endpointSeen = true;
      this.endpointObserved = true;
      this.deps.log("titration-first-pink", { pH: r.pH, volumeMl: v.volumeMl });
    }
    if (!pink) {
      this.endpoint.pinkSince = null;
      this.endpoint.pinkAtMl = null;
      this.endpoint.held30 = false;
    }
    this.endpoint.faint = pink && !deep;
    this.endpoint.deep = deep;
    if (pink && this.endpoint.pinkSince !== null && this.now() - this.endpoint.pinkSince >= 30) this.endpoint.held30 = true;

    if (deep && !this.endpoint.overshot) {
      this.endpoint.overshot = true;
      this.issue("overshoot", "The solution is deep pink: the sodium hydroxide is well past the end point. This titre will be high.", 8);
      this.deps.log("titration-overshoot", { pH: r.pH, volumeMl: v.volumeMl });
    } else if (
      pink &&
      this.endpoint.pinkAtMl !== null &&
      v.volumeMl > this.endpoint.pinkAtMl + 0.15 &&
      !this.endpoint.overshot
    ) {
      this.endpoint.overshot = true;
      this.issue("past-endpoint", "You added more sodium hydroxide after the first faint pink: the end point was already reached.", 6);
      this.deps.log("titration-past-endpoint", { pH: r.pH, volumeMl: v.volumeMl });
    }
  }

  private syncTrials() {
    const t = this.deps.trials();
    if (t.rows.length < this.trialsSeen) this.trialsSeen = t.rows.length;
    if (t.rows.length === this.trialsSeen) return;
    const fresh = t.rows.slice(this.trialsSeen);
    for (const row of fresh) {
      const confirmed = this.endpoint.confirmed;
      if (!row.rough) {
        if (confirmed) this.confirmedTrials++;
        else this.endpointUnconfirmedRows++;
      }
      this.deps.log("titration-trial", {
        ...row,
        titre: titreOf(row),
        endpointConfirmed: confirmed,
        overshot: this.endpoint.overshot,
      });
    }
    this.trialsSeen = t.rows.length;
    this.endpoint = freshEndpoint();
    this.endpointSeen = false;
    this.lastSwirlAt = null;
    this.lastAddAt = this.now();
  }

  /** The assessment/feedback message for the learner. */
  checkCalculation(averageText: string, hclText: string): string {
    const s = this.summary();
    const avg = num(averageText);
    const hcl = num(hclText);
    const nominal = this.deps.set.pipettes[this.config.pipetteIndex].spec.capacityCm3;
    const baseM = molarity(this.config.base, "OH-");
    const expected = s.average !== null ? (baseM * s.average) / nominal : null;
    const expectedAcid = molarity(this.config.acid, "H+");

    this.calc.expectedAverage = s.average;
    this.calc.expectedHclM = expected;
    this.calc.studentAverage = Number.isFinite(avg) ? avg : null;
    this.calc.studentHclM = Number.isFinite(hcl) ? hcl : null;
    this.calc.averageOk = s.average !== null && Number.isFinite(avg) && Math.abs(avg - s.average) <= 0.05;
    this.calc.hclOk =
      expected !== null && Number.isFinite(hcl) && Math.abs(hcl - expected) <= Math.max(0.002, expected * 0.02);
    this.calc.checked = true;

    if (this.mode === "exam") {
      this.calc.message = "Calculation recorded. In Examination Mode the correction is released when you finish the practical.";
      this.deps.log("titration-calculation", {
        average: avg,
        hcl,
        expectedAverage: s.average,
        expectedHclM: expected,
        averageOk: this.calc.averageOk,
        hclOk: this.calc.hclOk,
        released: false,
      });
      return this.calc.message;
    }

    if (s.average === null) {
      this.calc.message = "You need at least two concordant accurate titres before you can average them.";
    } else if (!Number.isFinite(avg) || !Number.isFinite(hcl)) {
      this.calc.message = "Enter the average titre and the concentration as numbers.";
    } else if (!this.calc.averageOk) {
      this.calc.message = `The concordant average is ${s.average.toFixed(2)} cm³. Check which titres you averaged (leave out the rough titration).`;
    } else if (!this.calc.hclOk) {
      this.calc.message = `Use c(HCl) = c(NaOH) × V(NaOH) / V(HCl) = 0.100 × ${s.average.toFixed(2)} / 25.00. Keep the answer in mol/dm³.`;
    } else {
      this.calc.message = `Correct: c(HCl) = 0.100 × ${s.average.toFixed(2)} / 25.00 = ${expected!.toFixed(4)} mol/dm³ (teacher's value ${expectedAcid.toFixed(3)} mol/dm³).`;
    }
    this.deps.log("titration-calculation", {
      average: avg,
      hcl,
      expectedAverage: s.average,
      expectedHclM: expected,
      averageOk: this.calc.averageOk,
      hclOk: this.calc.hclOk,
    });
    return this.calc.message;
  }

  private issue(code: string, text: string, marks: number) {
    if (this.issues.some((i) => i.code === code)) return;
    this.issues.push({ code, text, marks });
    this.deps.log("titration-issue", { code, text, marks });
  }

  /* ------------------------------------------------------------------ report & assessment */

  finish(): string {
    if (this.rows().length === 0) return "Record at least one titre before finishing.";
    if (!this.calc.checked) return "Check your average titre and calculated concentration first.";
    this.report.done = true;
    this.report.at = this.now();
    this.report.html = this.buildReport();
    const a = this.assessment();
    this.deps.log("titration-complete", { total: a.total, stage: this.stage() });
    this.deps.say(`Practical complete: ${a.total}/100. Open the Titration card for your report.`);
    return `Report ready. Score: ${a.total}/100. Check the deductions and print your report.`;
  }

  printReport(): string {
    if (!this.report.html) return "Finish the practical to generate the report first.";
    this.deps.print(this.report.html);
    return "Report opened for printing.";
  }

  private buildReport(): string {
    const rows = this.rows();
    const s = this.summary();
    const nominal = this.deps.set.pipettes[this.config.pipetteIndex].spec.capacityCm3;
    const baseM = molarity(this.config.base, "OH-");
    const trueAcid = molarity(this.config.acid, "H+");
    const calcM = s.average !== null ? (baseM * s.average) / nominal : null;
    const observations = this.deps
      .vessel()
      .observations.filter((o) => o.kind === "observation" || o.kind === "test")
      .slice(-8)
      .map((o) => `<li>${esc(o.text)}</li>`)
      .join("");
    const table = rows.length
      ? `<table class="titr"><tr><th></th>${rows.map((r) => `<th>${r.rough ? "Rough" : "Accurate"}</th>`).join("")}</tr>
        <tr><th>Final reading / cm³</th>${rows.map((r) => `<td>${r.final.toFixed(2)}</td>`).join("")}</tr>
        <tr><th>Initial reading / cm³</th>${rows.map((r) => `<td>${r.initial.toFixed(2)}</td>`).join("")}</tr>
        <tr><th>Titre / cm³</th>${rows.map((r) => `<td>${titreOf(r).toFixed(2)}</td>`).join("")}</tr></table>`
      : "<p>No titres recorded.</p>";
    const calcLine = s.average !== null
      ? `Average concordant titre = ${s.average.toFixed(2)} cm³<br>
         c(HCl) = c(NaOH) × V(NaOH) / V(HCl) = ${baseM.toFixed(3)} × ${s.average.toFixed(2)} / ${nominal.toFixed(2)} = <b>${(calcM ?? 0).toFixed(4)} mol/dm³</b>` +
        (this.calc.studentHclM !== null
          ? `<br>Your entered value: <b>${this.calc.studentHclM.toFixed(4)} mol/dm³</b>${this.calc.hclOk ? " (correct)" : " (check this against the calculation above)"}`
          : "")
      : "No concordant titres, so no average could be calculated.";
    const a = this.assessment();
    return `<article class="tit-report">
      <h2>Determination of the concentration of hydrochloric acid using standard sodium hydroxide solution</h2>
      <h3>Aim</h3><p>To determine the concentration of a hydrochloric acid solution by titrating it against a standard 0.100 mol/dm³ sodium hydroxide solution, using phenolphthalein as indicator.</p>
      <h3>Apparatus</h3><p>50.00 cm³ burette, retort stand and clamp, 25.00 cm³ pipette with filler, 250 cm³ conical flask, white tile, wash bottle, funnel, beakers.</p>
      <h3>Chemicals</h3><p>Hydrochloric acid (unknown concentration, teacher's value ${trueAcid.toFixed(3)} mol/dm³), sodium hydroxide 0.100 mol/dm³, phenolphthalein indicator.</p>
      <h3>Procedure</h3><ol>
        <li>Rinse and fill the burette with sodium hydroxide; clear the jet and record the initial reading.</li>
        <li>Rinse the pipette with the acid and pipette 25.00 cm³ into the conical flask.</li>
        <li>Add 2–3 drops of phenolphthalein; the solution is colourless.</li>
        <li>Titrate with sodium hydroxide, swirling, and add dropwise near the end point.</li>
        <li>Stop at the first faint pink that persists for about 30 s; record the final reading.</li>
        <li>Repeat for a rough and two accurate titres.</li>
      </ol>
      <h3>Balanced equation</h3><p>HCl(aq) + NaOH(aq) → NaCl(aq) + H₂O(l)</p>
      <h3>Ionic equation</h3><p>H⁺(aq) + OH⁻(aq) → H₂O(l)</p>
      <h3>Observation</h3><p>The acid–indicator mixture is colourless. At the end point a faint pink colour appears and persists; the colour deepens with excess sodium hydroxide.</p>
      ${observations ? `<ul>${observations}</ul>` : ""}
      <h3>Results</h3>${table}
      <h3>Calculation</h3><p>${calcLine}</p>
      <h3>Conclusion</h3><p>The concentration of the hydrochloric acid is <b>${(calcM ?? 0).toFixed(3)} mol/dm³</b> (teacher's value ${trueAcid.toFixed(3)} mol/dm³). The acid and alkali react in a 1:1 mole ratio.</p>
      <h3>Precautions</h3><ul>
        <li>Wear goggles, a laboratory coat and gloves; rinse spills immediately.</li>
        <li>Rinse the burette and pipette with the solution they will contain.</li>
        <li>Read the bottom of the meniscus at eye level; avoid parallax.</li>
        <li>Clear air from the burette jet before taking the initial reading.</li>
        <li>Add sodium hydroxide dropwise near the end point and swirl after each addition.</li>
        <li>Use a white tile to see the faint pink colour.</li>
      </ul>
      <h3>Sources of error</h3><ul>
        <li>Calibration error in the burette and pipette (Class B glassware).</li>
        <li>Parallax or misreading the meniscus.</li>
        <li>Judging the end point: the first permanent pink may be missed or overshot.</li>
        <li>Air left in the burette jet, or a drop clinging to the flask wall.</li>
        <li>Temperature differences and the indicator's own transition range.</li>
      </ul>
      <h3>Assessment</h3><p><b>${a.total}/100</b></p>
      <ul>${a.categories.map((c) => `<li>${esc(c.label)}: ${c.earned}/${c.max}</li>`).join("")}</ul>
      ${a.deductions.length ? `<p><b>Marks lost</b></p><ul>${a.deductions.map((d) => `<li>${esc(d.text)} (−${d.marks})</li>`).join("")}</ul>` : ""}
    </article>`;
  }

  assessment(): Assessment {
    const stats = this.deps.stats();
    const cats: Record<string, { id: string; label: string; max: number; lost: number }> = {
      safety: { id: "safety", label: "Safety", max: 15, lost: 0 },
      apparatus: { id: "apparatus", label: "Apparatus and preparation", max: 15, lost: 0 },
      measurement: { id: "measurement", label: "Measurement accuracy", max: 15, lost: 0 },
      procedure: { id: "procedure", label: "Experimental procedure", max: 20, lost: 0 },
      endpoint: { id: "endpoint", label: "End point and technique", max: 15, lost: 0 },
      calc: { id: "calc", label: "Calculations", max: 15, lost: 0 },
      conclusion: { id: "conclusion", label: "Observations and conclusion", max: 5, lost: 0 },
    };
    const deductions: Deduction[] = [];
    const add = (key: string, code: string, text: string, marks: number) => {
      const c = cats[key];
      const m = Math.min(marks, c.max - c.lost);
      if (m <= 0) return;
      c.lost += m;
      deductions.push({ code, text, marks: m });
    };

    if (stats.safetySlips > 0) add("safety", "ppe", `${stats.safetySlips} safety slip(s): dangers you were warned about, such as handling chemicals without full PPE.`, Math.min(15, stats.safetySlips * 5));
    for (const id of this.missingApparatus()) add("apparatus", `apparatus-${id}`, `Apparatus not collected: ${id}.`, 2);
    if (!this.burette.inspected) add("apparatus", "inspect", "The burette was not inspected for cracks and dirt.", 2);
    if (!this.burette.clamped) add("apparatus", "clamp", "The burette was not clamped before use.", 2);
    if (!this.burette.stopcockClosed) add("apparatus", "stopcock", "The stopcock was not closed before filling.", 2);
    if (!this.burette.rinsed) add("apparatus", "rinse-burette", "The burette was not rinsed with sodium hydroxide.", 2);
    if (!this.burette.bubblesCleared) add("apparatus", "bubbles", "Air was not cleared from the burette jet.", 3);
    if (!this.pipette.fillerFitted) add("apparatus", "filler", "The pipette filler was not fitted.", 3);
    if (!this.pipette.rinsed) add("apparatus", "rinse-pipette", "The pipette was not rinsed with the acid.", 2);

    if (stats.misreads > 0) add("measurement", "misreads", `${stats.misreads} incorrect burette reading(s).`, Math.min(8, stats.misreads));
    if (stats.overflows > 0) add("measurement", "overflow", `${stats.overflows} overflow(s): the flask was too full for the transfer.`, Math.min(5, stats.overflows * 5));

    if (this.indicatorDrops < 2) add("procedure", "indicator-low", "Fewer than 2 drops of phenolphthalein were added.", 2);
    if (this.indicatorDrops > 3) add("procedure", "indicator-high", "More than 3 drops of phenolphthalein were added.", 3);
    if (this.swirls === 0) add("procedure", "swirl", "The flask was not swirled after the additions.", 3);
    if (this.roughCount() < 1) add("procedure", "rough", "No rough titration was done.", 3);
    if (this.accurateCount() < 2) add("procedure", "accurate", "Fewer than two accurate titrations were done.", 5);
    if (this.summary().average === null && this.accurateCount() >= 2) add("procedure", "concordance", "The accurate titres were not concordant within 0.10 cm³.", 4);

    const overshot = this.issues.some((i) => i.code === "overshoot" || i.code === "past-endpoint");
    if (overshot) add("endpoint", "overshoot", "The end point was overshot (deep pink or extra sodium hydroxide added after the first pink).", 8);
    if (!this.endpointObserved) add("endpoint", "no-endpoint", "No faint pink end point was observed.", 5);
    if (this.endpointUnconfirmedRows > 0) add("endpoint", "endpoint-unconfirmed", "The faint pink was not confirmed for 30 s before recording a final reading.", 4);

    if (!this.calc.checked) add("calc", "calc-missing", "The calculation was not checked.", 15);
    else {
      if (!this.calc.averageOk) add("calc", "average", "The average of the concordant titres is incorrect.", 5);
      if (!this.calc.hclOk) add("calc", "hcl", "The calculated concentration of HCl is incorrect or the units are wrong.", 10);
    }

    if (!this.report.done) add("conclusion", "report", "The practical report was not completed.", 5);

    const categories: AssessmentCategory[] = Object.values(cats).map((c) => ({ id: c.id, label: c.label, earned: c.max - c.lost, max: c.max }));
    const total = categories.reduce((s, c) => s + c.earned, 0);
    const mistakes = deductions.slice(0, 7).map((d) => d.text);
    const improvements: string[] = [];
    if (cats.safety.lost) improvements.push("Put on goggles, coat and gloves before opening any bottle.");
    if (cats.apparatus.lost) improvements.push("Inspect and rinse glassware; close the stopcock and clear the jet before reading.");
    if (cats.measurement.lost) improvements.push("Read the meniscus at eye level and stop before the flask is full.");
    if (cats.procedure.lost) improvements.push("Do a rough titration, then two accurate ones, swirling after each addition.");
    if (cats.endpoint.lost) improvements.push("Add sodium hydroxide dropwise near the end point and confirm the faint pink for 30 s.");
    if (cats.calc.lost) improvements.push("Use c(HCl)V(HCl) = c(NaOH)V(NaOH) and keep the units consistent.");
    if (cats.conclusion.lost) improvements.push("Complete the report with a conclusion, precautions and sources of error.");
    const recommended =
      total < 60
        ? "Repeat the HCl/NaOH titration in Guided Mode, focusing on PPE and the burette reading."
        : total < 80
          ? "Try the titration again in Practice Mode and concentrate on the dropwise end point."
          : "Try a percentage-purity or back-titration practical next.";
    return { total, categories, deductions, mistakes, improvements, recommended };
  }

  /* ------------------------------------------------------------------ view */

  view(): TitrationView {
    const stage = this.stage();
    const def = this.stageDef();
    const done = def.steps.map((s) => ({ ...s, done: this.stepDone(s.id) }));
    const next = done.find((s) => !s.done)?.id ?? null;
    const steps: TitrationStepView[] = done.map((s) => ({ ...s, next: s.id === next }));
    const hint = this.mode === "exam" ? "Examination Mode: hints and corrections are hidden until you finish. Safety warnings are still enforced." : def.hint;
    const status: { label: string; value: string }[] = [
      { label: "PPE", value: this.ppeFull() ? "goggles, coat, gloves" : "incomplete" },
      { label: "Burette", value: this.burette.filled ? (this.burette.bubblesCleared ? "filled, jet clear" : `filled; air in jet (${this.bubbleRemaining.toFixed(2)} cm³)`) : "empty" },
      { label: "Flask", value: this.acidAdded ? `acid ${this.acidMl.toFixed(2)} cm³, indicator ${this.indicatorDrops} drop(s)` : "no acid yet" },
      {
        label: "End point",
        value: this.endpoint.confirmed
          ? "confirmed"
          : this.endpoint.deep
            ? "deep pink — overshot"
            : this.endpoint.faint
              ? `faint pink${
                  this.endpoint.held30
                    ? ", 30 s reached"
                    : this.endpoint.pinkSince !== null
                      ? `, hold ${Math.max(0, Math.ceil(30 - (this.now() - this.endpoint.pinkSince)))} s more`
                      : ", waiting for 30 s"
                }`
              : this.endpointSeen
                ? "pink has faded"
                : "colourless",
      },
      { label: "Titres", value: `${this.rows().length} recorded${this.summary().average !== null ? `, average ${this.summary().average!.toFixed(2)} cm³` : ""}` },
    ];
    return {
      mode: this.mode,
      stage,
      stageIndex: TITRATION_STAGES.findIndex((s) => s.id === stage) + 1,
      stageCount: TITRATION_STAGES.length,
      title: def.title,
      aim: def.aim,
      steps,
      hint,
      status,
      actions: this.actions(),
      calc: {
        checked: this.calc.checked,
        message: this.calc.message,
        expectedAverage: this.calc.expectedAverage,
        expectedHclM: this.calc.expectedHclM,
      },
      reportHtml: this.report.html,
      assessment: this.report.done ? this.assessment() : null,
      complete: this.complete,
    };
  }

  private actions(): TitrationAction[] {
    const out: TitrationAction[] = [];
    const stage = this.stage();
    const missing = this.missingApparatus();
    if (!this.ppeFull()) out.push({ id: "ppe", label: "Put on full PPE (Safety card)", primary: true });
    if (!this.instructionsRead) out.push({ id: "read", label: "I have read the aim and hazards", primary: true });
    if (missing.length) out.push({ id: "collect", label: `Collect missing apparatus (${missing.length})` });
    if (stage === "B") {
      if (!this.burette.inspected) out.push({ id: "inspect", label: "Inspect the burette" });
      if (!this.burette.clamped) out.push({ id: "clamp", label: "Clamp the burette" });
      if (!this.burette.stopcockClosed) out.push({ id: "stopcock", label: "Close the stopcock" });
      if (!this.burette.rinsed) out.push({ id: "rinse-burette", label: "Rinse the burette with NaOH" });
      if (!this.burette.filled) out.push({ id: "fill", label: "Fill the burette", primary: true });
      if (this.burette.filled && !this.burette.bubblesCleared) out.push({ id: "bubbles", label: "Clear air from the jet", primary: true });
    }
    if (stage === "C" || stage === "F" || stage === "G") out.push({ id: "measure", label: "Open the Measure card" });
    const needsAcid = stage === "D" || ((stage === "F" || stage === "G") && !this.acidAdded);
    if (needsAcid) {
      if (!this.pipette.fillerFitted) out.push({ id: "filler", label: "Fit the pipette filler" });
      if (!this.pipette.rinsed) out.push({ id: "rinse-pipette", label: "Rinse the pipette with acid" });
      if (this.pipette.fillerFitted && this.pipette.rinsed && !this.acidAdded) out.push({ id: "pipette", label: "Pipette 25.00 cm³ of acid", primary: true });
    }
    if (this.acidAdded && this.indicatorDrops < 2) out.push({ id: "indicator", label: "Add a phenolphthalein drop", primary: true });
    if (stage === "F" || stage === "G") {
      if (!this.deps.flaskUnderBurette()) out.push({ id: "place", label: "Place the flask under the burette", primary: true });
      out.push({ id: "swirl", label: "Swirl the flask" });
      out.push({ id: "wait", label: "Wait 30 s (fast-forward)" });
      out.push({ id: "confirm", label: "Confirm the 30 s end point", primary: true });
    }
    out.push({ id: "reset", label: "Reset the experiment" });
    return out;
  }

  runAction(id: string): string {
    switch (id) {
      case "ppe": this.deps.openSafety(); return "Safety card opened: put on goggles, a lab coat and chemical-resistant gloves.";
      case "read": this.readInstructions(); return "Aim and hazards read.";
      case "collect": this.deps.openStore(); return "Equipment store opened: collect the missing apparatus.";
      case "inspect": return this.inspectBurette();
      case "clamp": return this.clampBurette();
      case "stopcock": return this.closeStopcock();
      case "rinse-burette": return this.rinseBurette();
      case "fill": { const m = this.fillBurette(); this.deps.say(m, m.startsWith("Burette filled") ? "info" : "warning"); return m; }
      case "bubbles": { const m = this.clearBubbles(); this.deps.say(m); return m; }
      case "measure": this.deps.openMeasure(); return "Measure card opened: record the burette readings there.";
      case "filler": return this.fitFiller();
      case "rinse-pipette": return this.rinsePipette();
      case "pipette": { const m = this.pipetteAcid(); this.deps.say(m, m.startsWith("25.00") ? "info" : "warning"); return m; }
      case "indicator": { const m = this.addIndicator(); this.deps.say(m); return m; }
      case "place": this.deps.placeFlask(); return "Conical flask placed on the white tile under the burette.";
      case "swirl": { const m = this.swirl(); this.deps.say(m); return m; }
      case "wait": {
        const moved = this.deps.advance(30);
        this.tick();
        return moved ? "30 s passed. If the pink is still there, confirm the end point." : "Wait for the current pour or run to finish first; the 30 s clock did not move.";
      }
      case "confirm": { const r = this.confirmEndpoint(); this.deps.say(r.message, r.ok ? "info" : "warning"); return r.message; }
      case "finish": { const m = this.finish(); this.deps.say(m); return m; }
      case "print": { const m = this.printReport(); this.deps.say(m); return m; }
      case "reset": this.deps.resetExperiment(); return "Experiment reset.";
      default: return "Unknown action.";
    }
  }

  reset() {
    this.instructionsRead = false;
    this.burette = { inspected: false, clamped: false, stopcockClosed: false, rinsed: false, filled: false, bubblesCleared: false, levelOk: false };
    this.pipette = { fillerFitted: false, rinsed: false };
    this.acidAdded = false;
    this.acidMl = 0;
    this.indicatorDrops = 0;
    this.swirls = 0;
    this.lastSwirlAt = null;
    this.endpointSeen = false;
    this.endpointObserved = false;
    this.bubbleRemaining = 0;
    this.endpoint = freshEndpoint();
    this.trialsSeen = this.deps.trials().rows.length;
    this.confirmedTrials = 0;
    this.endpointUnconfirmedRows = 0;
    this.lastVolumeMl = this.deps.vessel().volumeMl;
    this.lastAddAt = this.now();
    this.issues = [];
    this.calc = { checked: false, averageOk: false, hclOk: false, message: "", expectedAverage: null, expectedHclM: null, studentAverage: null, studentHclM: null };
    this.report = { done: false, html: "", at: null };
    this.deps.log("titration-reset", {});
  }
}
