/**
 * Stage 2 tests for the guided HCl/NaOH titration model.
 *
 * These tests drive the real chemistry engine and the real glassware engine; the model
 * only supplies the procedure, the end-point rule and the assessment. A fake "bench"
 * delivers the same volumes the UI would, and table rows are recorded exactly as the
 * Measure card records them.
 */
import { describe, expect, it } from "vitest";
import itemsJson from "../src/data/items.json";
import reactionsJson from "../src/data/reactions.json";
import { addItem, addVolume, createVessel, readings, step } from "../src/engine/chemistry";
import { InstrumentSet, summariseTitration, type TitrationRow } from "../src/engine/instruments";
import { TitrationExperiment, type TitrationDeps } from "../src/features/titration";
import type { Item, ReactionData, Vessel } from "../src/engine/types";

const items = itemsJson as unknown as Item[];
const data = reactionsJson as unknown as ReactionData;
const acid = items.find((i) => i.id === "hcl01")!;
const base = items.find((i) => i.id === "naoh01")!;
const indicator = items.find((i) => i.id === "phth")!;

type Ppe = { goggles: boolean; coat: boolean; gloves: boolean };

function bench(seed = 20260501) {
  const set = new InstrumentSet(seed);
  let flask: Vessel = createVessel(250);
  let t = 0;
  let ppe: Ppe = { goggles: false, coat: false, gloves: false };
  let rows: TitrationRow[] = [];
  let pendingInitial: number | null = null;
  let apparatus = new Set<string>();
  let underBurette = true;
  const stats = { safetySlips: 0, misreads: 0, overflows: 0, blocked: 0 };
  const events: string[] = [];

  const model = new TitrationExperiment(
    {
      acid,
      base,
      indicator,
      pipetteIndex: 0,
      requiredApparatus: ["burette", "pipette25", "conical", "tile", "washbottle"],
    },
    {
      set,
      data,
      vessel: () => flask,
      now: () => t,
      ppe: () => ({ ...ppe }),
      stats: () => ({ ...stats }),
      hasApparatus: (id) => apparatus.has(id),
      flaskUnderBurette: () => underBurette,
      trials: () => ({ rows: rows.map((r) => ({ ...r })), pendingInitial }),
      fillBurette: () => {
        set.burette.fill(base.id);
        return true;
      },
      pipetteAcid: () => {
        addVolume(flask, acid, set.pipettes[0].trueVolumeCm3, data, t, { quiet: true });
        return true;
      },
      addIndicatorDrop: () => addItem(flask, indicator, data, t, { quiet: true }),
      swirl: () => {},
      placeFlask: () => {
        underBurette = true;
      },
      advance: (seconds) => {
        t += seconds;
        return true;
      },
      openMeasure: () => {},
      openStore: () => {},
      openSafety: () => {},
      resetExperiment: () => {
        rows = [];
        pendingInitial = null;
      },
      print: () => {},
      say: () => {},
      log: (type) => events.push(type),
    },
  );

  const fullPpe = () => {
    ppe = { goggles: true, coat: true, gloves: true };
  };
  const allApparatus = () => {
    apparatus = new Set(["burette", "pipette25", "conical", "tile", "washbottle"]);
  };
  const newFlask = () => {
    flask = createVessel(250);
  };
  const readInitial = () => {
    set.burette.fill(base.id);
    pendingInitial = set.burette.correctReading();
    return pendingInitial;
  };
  const addBase = (cm3: number) => addVolume(flask, base, cm3, data, t, { quiet: true });
  /** Run the chemistry for a while so H+ + OH- can react and the indicator colour settles. */
  const settle = (seconds = 2) => {
    const steps = Math.round(seconds / 0.1);
    for (let i = 0; i < steps; i++) {
      t += 0.1;
      step(flask, data, 0.1, t);
    }
  };
  /** Add base until the real pH is just inside the phenolphthalein range. */
  const reachPink = () => {
    const equivalence = set.pipettes[0].trueVolumeCm3;
    addBase(equivalence + 0.05);
    settle();
  };
  const recordRow = (rough: boolean, titre: number) => {
    const initial = pendingInitial ?? set.burette.correctReading();
    rows.push({ initial, final: initial + titre, rough });
    pendingInitial = null;
    model.tick();
  };
  /** One complete, correctly confirmed accurate trial on a fresh flask. */
  const accurateTrial = (titre = 25) => {
    model.onFlaskReset();
    newFlask();
    readInitial();
    expect(model.pipetteAcid()).toContain("25.00");
    expect(model.addIndicator()).toContain("Drop 1");
    expect(model.addIndicator()).toContain("Phenolphthalein");
    reachPink();
    model.tick();
    model.swirl();
    expect(model.runAction("wait")).toContain("30 s");
    expect(model.confirmEndpoint().ok).toBe(true);
    recordRow(false, titre);
  };

  return {
    model,
    set,
    stats,
    events: () => events,
    rows: () => rows,
    ppe: () => ppe,
    flask: () => flask,
    fullPpe,
    allApparatus,
    newFlask,
    readInitial,
    addBase,
    settle,
    reachPink,
    recordRow,
    accurateTrial,
    setPpe: (p: Ppe) => {
      ppe = p;
    },
    setApparatus: (ids: string[]) => {
      apparatus = new Set(ids);
    },
  };
}

/** Read the full PPE/apparatus and complete the burette preparation up to the initial reading. */
function prepare(b: ReturnType<typeof bench>) {
  b.fullPpe();
  b.allApparatus();
  b.model.readInstructions();
  expect(b.model.stage()).toBe("B");
  expect(b.model.inspectBurette()).toContain("inspected");
  expect(b.model.clampBurette()).toContain("clamped");
  expect(b.model.closeStopcock()).toContain("closed");
  expect(b.model.rinseBurette()).toContain("rinsed");
  expect(b.model.fillBurette()).toContain("filled");
  expect(b.model.clearBubbles()).toContain("Air cleared");
  b.readInitial();
  expect(b.model.stage()).toBe("D");
}

describe("TitrationExperiment: preparation and PPE", () => {
  it("does not leave stage A until PPE, apparatus and the instructions are done", () => {
    const b = bench();
    expect(b.model.stage()).toBe("A");
    expect(b.model.view().actions.some((a) => a.id === "ppe")).toBe(true);
    b.model.readInstructions();
    expect(b.model.stage()).toBe("A");
    b.fullPpe();
    expect(b.model.stage()).toBe("A");
    b.allApparatus();
    expect(b.model.stage()).toBe("B");
    expect(b.events()).toContain("titration-read");
  });

  it("missing PPE does not stop the work, and is still asked for: the lab warns and counts it", () => {
    const b = bench();
    b.allApparatus();
    b.model.readInstructions();
    expect(b.model.fillBurette()).toContain("Inspect the burette"); // the next real step, and not the gear
    expect(b.model.pipetteAcid()).toContain("pipette filler");
    b.model.fitFiller();
    b.model.rinsePipette();
    expect(b.model.pipetteAcid()).toContain("25.00 cm³ of the acid is in the conical flask");
    expect(b.flask().volumeMl).toBeGreaterThan(24.9);
    expect(b.model.stage()).toBe("A");
    expect(b.model.view().actions.some((a) => a.id === "ppe")).toBe(true);
  });

  it("requires the full burette sequence before the initial reading", () => {
    const b = bench();
    b.fullPpe();
    b.allApparatus();
    b.model.readInstructions();
    expect(b.model.fillBurette()).toContain("Inspect");
    expect(b.model.inspectBurette()).toContain("inspected");
    expect(b.model.fillBurette()).toContain("Clamp");
    expect(b.model.clampBurette()).toContain("clamped");
    expect(b.model.fillBurette()).toContain("stopcock");
    expect(b.model.closeStopcock()).toContain("closed");
    expect(b.model.fillBurette()).toContain("Rinse");
    expect(b.model.rinseBurette()).toContain("rinsed");
    expect(b.model.fillBurette()).toContain("filled");
    expect(b.model.clearBubbles()).toContain("Air cleared");
    expect(b.model.stage()).toBe("C");
  });

  it("subtracts air from the first delivery until the jet is cleared", () => {
    const b = bench();
    prepare(b);
    // prepare() cleared the jet; fill again without clearing to model a fresh fill.
    b.model.fillBurette();
    expect(b.model.takeBubble(1)).toBeCloseTo(0.3, 6);
    expect(b.model.takeBubble(1)).toBe(0);
    expect(b.events()).toContain("titration-bubble-loss");
  });
});

describe("TitrationExperiment: end point and trials", () => {
  it("reaches the real phenolphthalein end point, confirms 30 s, and records a titre", () => {
    const b = bench();
    prepare(b);
    expect(b.model.fitFiller()).toContain("filler");
    expect(b.model.rinsePipette()).toContain("rinsed");
    expect(b.model.pipetteAcid()).toContain("25.00");
    expect(b.model.addIndicator()).toContain("Drop 1");
    expect(b.model.addIndicator()).toContain("Phenolphthalein");
    expect(b.model.stage()).toBe("F");

    b.reachPink();
    b.model.tick();
    expect(readings(b.flask(), data).pH).toBeGreaterThanOrEqual(8.2);
    expect(b.model.endpointSeen).toBe(true);
    const waiting = b.model.view().status.find((s) => s.label === "End point")!.value;
    expect(waiting).toMatch(/hold \d+ s more/);
    expect(b.model.confirmEndpoint().ok).toBe(false); // not 30 s yet
    b.model.swirl();
    b.model.runAction("wait");
    const confirmed = b.model.confirmEndpoint();
    expect(confirmed.ok).toBe(true);
    b.recordRow(true, 25);
    expect(b.model.stage()).toBe("G");
    expect(b.rows()).toHaveLength(1);
    expect(b.rows()[0].rough).toBe(true);
    expect(b.events()).toContain("titration-endpoint");
    expect(b.events()).toContain("titration-trial");
  });

  it("needs two confirmed accurate titres before the calculation stage", () => {
    const b = bench();
    prepare(b);
    b.model.fitFiller();
    b.model.rinsePipette();
    b.model.pipetteAcid();
    b.model.addIndicator();
    b.model.addIndicator();
    b.reachPink();
    b.model.tick();
    b.model.swirl();
    b.model.runAction("wait");
    b.model.confirmEndpoint();
    b.recordRow(true, 25.0);
    expect(b.model.stage()).toBe("G");
    b.accurateTrial(25.0);
    expect(b.model.stage()).toBe("G");
    b.accurateTrial(25.05);
    const summary = summariseTitration(b.rows());
    expect(summary.average).toBe(25.03);
    expect(b.model.stage()).toBe("H");
    expect(b.events()).toContain("titration-trial");
  });

  it("refuses to pipette acid without a filler (never by mouth)", () => {
    const b = bench();
    prepare(b);
    const before = b.flask().volumeMl;
    expect(b.model.pipetteAcid()).toMatch(/filler/i);
    expect(b.flask().volumeMl).toBe(before);
    expect(b.events()).not.toContain("titration-pipette");
  });

  it("refuses to advance on non-concordant accurate titres (repeatability)", () => {
    const b = bench();
    prepare(b);
    b.model.fitFiller();
    b.model.rinsePipette();
    b.model.pipetteAcid();
    b.model.addIndicator();
    b.model.addIndicator();
    b.reachPink();
    b.model.tick();
    b.model.swirl();
    b.model.runAction("wait");
    b.model.confirmEndpoint();
    b.recordRow(true, 25.0);
    b.accurateTrial(25.0);
    expect(b.model.stage()).toBe("G");
    b.accurateTrial(25.3);
    const spread = summariseTitration(b.rows());
    expect(spread.average).toBeNull();
    expect(b.model.stage()).toBe("G");
    b.accurateTrial(25.05);
    const concordant = summariseTitration(b.rows());
    expect(concordant.average).toBe(25.03);
    expect(b.model.stage()).toBe("H");
  });

  it("allows a new aliquot after disposing the flask without losing the table", () => {
    const b = bench();
    prepare(b);
    b.model.fitFiller();
    b.model.rinsePipette();
    b.model.pipetteAcid();
    b.model.addIndicator();
    b.model.addIndicator();
    b.reachPink();
    b.model.tick();
    b.model.swirl();
    b.model.runAction("wait");
    b.model.confirmEndpoint();
    b.recordRow(true, 25.0);
    b.model.onFlaskReset();
    b.newFlask();
    b.readInitial();
    // The next aliquot is prepared in the pipetting/indicator stages...
    expect(b.model.stage()).toBe("D");
    expect(b.model.view().actions.some((a) => a.id === "pipette")).toBe(true);
    expect(b.model.pipetteAcid()).toContain("25.00");
    expect(b.model.addIndicator()).toContain("Drop 1");
    expect(b.model.addIndicator()).toContain("Phenolphthalein");
    // ...then the practical returns to the repeat stage.
    expect(b.model.stage()).toBe("G");
    expect(b.rows()).toHaveLength(1);
  });
});

describe("TitrationExperiment: calculations, assessment and modes", () => {
  function finished(seed = 20260501) {
    const b = bench(seed);
    prepare(b);
    b.model.fitFiller();
    b.model.rinsePipette();
    b.model.pipetteAcid();
    b.model.addIndicator();
    b.model.addIndicator();
    b.reachPink();
    b.model.tick();
    b.model.swirl();
    b.model.runAction("wait");
    b.model.confirmEndpoint();
    b.recordRow(true, 25.0);
    b.accurateTrial(25.0);
    b.accurateTrial(25.0);
    return b;
  }

  it("checks the student's average and c(HCl) against the real data and scores /100", () => {
    const b = finished();
    expect(b.model.stage()).toBe("H");
    const msg = b.model.checkCalculation("25.00", "0.1000");
    expect(msg).toContain("Correct");
    expect(b.model.stage()).toBe("I");
    const done = b.model.finish();
    expect(done).toContain("Report ready");
    expect(b.model.complete).toBe(true);
    const a = b.model.assessment();
    expect(a.total).toBe(100);
    expect(a.deductions).toHaveLength(0);
    expect(a.recommended).toContain("percentage-purity");
    expect(b.model.report.html).toContain("0.1000 mol/dm³");
    expect(b.model.report.html).toContain("25.00 cm³");
    expect(b.events()).toContain("titration-complete");
  });

  it("deducts for an incorrect calculation, not for a different valid acid value", () => {
    const b = finished();
    const msg = b.model.checkCalculation("25.00", "0.2000");
    expect(msg).toContain("c(HCl)");
    expect(b.model.calc.hclOk).toBe(false);
    b.model.finish();
    const a = b.model.assessment();
    expect(a.total).toBeLessThan(100);
    expect(a.deductions.some((d) => d.code === "hcl")).toBe(true);
  });

  it("penalises a deep-pink overshoot but still produces an honest report", () => {
    const b = bench();
    prepare(b);
    b.model.fitFiller();
    b.model.rinsePipette();
    b.model.pipetteAcid();
    b.model.addIndicator();
    b.model.addIndicator();
    const equivalence = b.set.pipettes[0].trueVolumeCm3;
    b.addBase(equivalence + 1.0); // well past the end point
    b.settle();
    b.model.tick();
    expect(readings(b.flask(), data).pH).toBeGreaterThan(10.5);
    expect(b.model.confirmEndpoint().ok).toBe(false);
    expect(b.model.confirmEndpoint().message).toContain("Deep pink");
    b.model.swirl();
    b.model.runAction("wait");
    b.recordRow(true, 26.0);
    b.model.checkCalculation("26.00", "0.1040");
    b.model.finish();
    const a = b.model.assessment();
    expect(a.deductions.some((d) => d.code === "overshoot")).toBe(true);
    expect(a.total).toBeLessThan(100);
    expect(b.model.report.html).toContain("Sources of error");
  });

  it("hides calculation feedback in Examination Mode until the report", () => {
    const b = finished();
    b.model.setMode("exam");
    const msg = b.model.checkCalculation("25.00", "0.1000");
    expect(msg).toContain("Examination Mode");
    expect(msg).not.toContain("Correct:");
    expect(b.model.view().hint).toContain("Examination Mode");
    b.model.finish();
    const v = b.model.view();
    expect(v.mode).toBe("exam");
    expect(v.assessment?.total).toBe(100);
    expect(v.reportHtml).toContain("Assessment");
  });

  it("clears the whole model on reset without touching the bench inventory", () => {
    const b = finished();
    b.model.reset();
    expect(b.model.stage()).toBe("A");
    expect(b.model.instructionsRead).toBe(false);
    expect(b.model.burette.filled).toBe(false);
    expect(b.model.acidAdded).toBe(false);
    expect(b.model.report.done).toBe(false);
    expect(b.model.calc.checked).toBe(false);
    expect(b.model.complete).toBe(false);
    expect(b.set.pipettes).toHaveLength(2);
    expect(b.events()).toContain("titration-reset");
  });
});
