// Stage 6: typed events and explainability.
// Unit tests for explain() and EventLog, plus the shared fixture fixtures/scenarios/events.json,
// which is the SAME file run by app/test/events_test.dart: both engines must emit the same
// ordered (type, ruleId) stream and the same plain-English explanation for every event.
//
// Golden values are produced by the TS engine:
//   $env:REGEN_FIXTURE="1"; npx vitest run tests/events.test.ts
// then committed; the Dart run must reproduce them exactly.

import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fixture from "../fixtures/scenarios/events.json";
import itemsJson from "../src/data/items.json";
import reactionsJson from "../src/data/reactions.json";
import { addItem, addVolume, createVessel, fastForward, readings, seal, unseal } from "../src/engine/chemistry";
import { EventLog, explain, type TickEvents } from "../src/engine/events";
import { ruleBasis } from "../src/engine/rules";
import { centrifuge, decant, distil, drainLowerLayer, filter, transfer } from "../src/engine/separation";
import type { EventType, Item, Observation, ReactionData, Vessel } from "../src/engine/types";

const items = itemsJson as unknown as Item[];
const data = reactionsJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;

const ev = (type: EventType, ruleId: string, extra: Partial<Observation> = {}): Observation => ({
  t: 0,
  text: "synthetic event",
  kind: "observation",
  type,
  ruleId,
  ...extra,
});

describe("explain() turns a typed event into plain English", () => {
  it("a reaction names the equation and the enthalpy", () => {
    const why = explain(ev("reaction", "rxn-acid-metal-mg"));
    expect(why).toContain("Mg + 2H");
    expect(why).toContain("releases heat");
  });

  it("an endothermic reaction says it takes heat in", () => {
    const r = data.reactions.find((x) => x.deltaH_kJ > 0);
    expect(r, "a positive-ΔH reaction exists in reactions.json").toBeTruthy();
    expect(explain(ev("reaction", r!.id))).toContain("takes in heat");
  });

  it("a no-reaction cites the general rule's basis, not an experiment", () => {
    const why = explain(ev("no_reaction", "cation-cation"));
    expect(why).toContain("general rule");
    expect(why).toContain(ruleBasis("cation-cation")!);
  });

  it("a prediction cites the rule and refuses to fake a result", () => {
    const why = explain(ev("predicted", "activity-above"));
    expect(why).toContain(ruleBasis("activity-above")!);
    expect(why).toContain("no modelled experiment");
  });

  it("the uncovered fallback explains the model boundary", () => {
    expect(explain(ev("not_simulated", "not-simulated"))).toContain("never invents a result");
  });

  it("settling quotes the solid's time constant from separation.json", () => {
    const why = explain(ev("settling", "law.settling", { params: { species: "Cu(OH)2(s)", tauS: 60 } }));
    expect(why).toContain("Cu(OH)2(s)");
    expect(why).toContain("60 s");
  });

  it("apparatus events quote the limits from instruments.json", () => {
    expect(explain(ev("hot", "apparatus.hot.touch"))).toContain("50 °C");
    expect(explain(ev("splash", "apparatus.pour.splash"))).toContain("25%");
    expect(explain(ev("pressure", "apparatus.pressure"))).toContain("1.5 atm");
    expect(explain(ev("shock", "apparatus.hot.shock"))).toContain("60 °C");
  });

  it("every type explains to a non-empty sentence", () => {
    const types: EventType[] = [
      "added", "poured", "filtered", "decanted", "centrifuged", "separated", "distilled",
      "reaction", "observation", "measured", "no_reaction", "predicted", "not_simulated",
      "unsupported", "indicator", "hazard", "sealed", "pressure", "contamination", "rinse", "disposed",
      "splash", "overflow", "hot", "shock", "settling", "system",
    ];
    for (const type of types) {
      const why = explain(ev(type, type === "reaction" ? "rxn-neutralisation" : "synthetic"));
      expect(why.length, `${type} explains`).toBeGreaterThan(10);
    }
  });

  it("legacy events without a type explain themselves with their own text", () => {
    const legacy: Observation = { t: 0, text: "An old saved note.", kind: "info" };
    expect(explain(legacy)).toBe("An old saved note.");
  });
});

describe("EventLog records the stream tick by tick", () => {
  function reacting() {
    const v = createVessel(250);
    v.volumeMl = 40;
    v.species["Mg(s)"] = 0.004;
    v.species["H+"] = 0.02;
    v.species["Cl-"] = 0.02;
    return v;
  }

  it("captures each tick's new events once and replays them in order", () => {
    const v = reacting();
    const log = new EventLog();
    for (let i = 1; i <= 20; i++) {
      fastForward(v, data, 0.05, (i - 1) * 0.05);
      log.capture(v, i);
    }
    expect(log.count).toBe(v.observations.length);
    expect(log.replay()).toEqual(v.observations);
    expect(log.ticks.length).toBeGreaterThan(0);
    // Tick indices strictly increase and every tick holds at least one event.
    for (let i = 1; i < log.ticks.length; i++) expect(log.ticks[i].tick).toBeGreaterThan(log.ticks[i - 1].tick);
    for (const tick of log.ticks) expect(tick.events.length).toBeGreaterThan(0);
  });

  it("does not record empty ticks", () => {
    const v = createVessel(250);
    const log = new EventLog();
    for (let i = 1; i <= 10; i++) log.capture(v, i);
    expect(log.ticks).toEqual([]);
    expect(log.count).toBe(0);
  });

  it("keeps replay equal to the vessel after an undo rewinds it", () => {
    const v = reacting();
    const log = new EventLog();
    fastForward(v, data, 0.05, 0);
    log.capture(v, 1);
    const saved = v.observations.length;
    expect(saved).toBeGreaterThan(0);

    // Undo: the vessel is replaced by an earlier snapshot with fewer observations.
    v.observations.length = saved - 1;
    log.capture(v, 2);
    expect(log.replay()).toEqual(v.observations);

    // A later event is still appended and visible.
    addVolume(v, item("water"), 5, data, 0.1);
    log.capture(v, 3);
    expect(log.replay()).toEqual(v.observations);
  });

  it("clear() empties the log", () => {
    const v = reacting();
    const log = new EventLog();
    fastForward(v, data, 0.1, 0);
    log.capture(v, 1);
    log.clear();
    expect(log.ticks).toEqual([]);
    expect(log.count).toBe(0);
    expect(log.replay()).toEqual([]);
  });

  it("the exported log is JSON-safe and carries type/ruleId/why for every event", () => {
    const v = reacting();
    fastForward(v, data, 0.5, 0);
    addVolume(v, item("water"), 5, data, 0.5);
    seal(v, 0.5);
    unseal(v, 0.5);
    const log = new EventLog();
    log.capture(v, 1);
    const round = JSON.parse(JSON.stringify(log.ticks)) as TickEvents[];
    const flat = round.flatMap((x) => x.events);
    expect(flat.length).toBe(v.observations.length);
    for (const e of flat) {
      expect(e.type, `${e.text} has a type`).toBeTruthy();
      expect(e.ruleId, `${e.text} has a rule id`).toBeTruthy();
      expect(explain(e)).toBeTruthy();
    }
  });
});

// ---------------------------------------------------------------- shared fixture

interface FixSetup {
  capacityMl?: number;
  volumeMl?: number;
  tempC?: number;
  species?: Record<string, number>;
  indicators?: string[];
  forms?: Record<string, Record<string, number>>;
  sealed?: boolean;
}
interface FixReceiver {
  capacityMl?: number;
  volumeMl?: number;
  tempC?: number;
  species?: Record<string, number>;
}
interface FixAction {
  op: "ticks" | "seal" | "unseal" | "transfer" | "filter" | "decant" | "centrifuge" | "addVolume" | "addItem" | "separate" | "distil";
  n?: number;
  ml?: number;
  rateMlS?: number;
  item?: string;
  volumeMl?: number;
  headC?: number;
}
interface FixEvent {
  type?: string;
  ruleId?: string;
  why: string;
}
interface FixRun {
  id: string;
  description: string;
  setup: FixSetup;
  receiver?: FixReceiver;
  actions: FixAction[];
  expect: { events: FixEvent[] };
}

const runs = (fixture as unknown as { runs: FixRun[] }).runs;

function makeVessel(s: FixSetup): Vessel {
  const v = createVessel(s.capacityMl ?? 250);
  v.volumeMl = s.volumeMl ?? 0;
  v.tempC = s.tempC ?? 25;
  for (const [sp, n] of Object.entries(s.species ?? {})) v.species[sp] = n;
  for (const i of s.indicators ?? []) v.indicatorDrops[i] = 3; // a usual dose
  for (const [sp, by] of Object.entries(s.forms ?? {})) (v.forms ??= {})[sp] = { ...by };
  v.sealed = s.sealed ?? false;
  return v;
}

function run(r: FixRun) {
  const v = makeVessel(r.setup);
  const recv = r.receiver ? makeVessel(r.receiver) : null;
  let t = 0;
  for (const a of r.actions) {
    switch (a.op) {
      case "ticks":
        t = fastForward(v, data, (a.n ?? 0) * 0.05, t);
        break;
      case "seal":
        seal(v, t);
        break;
      case "unseal":
        unseal(v, t);
        break;
      case "transfer":
        transfer(v, recv!, a.ml ?? 0, t, a.rateMlS);
        break;
      case "filter":
        filter(v, recv!, t);
        break;
      case "decant":
        decant(v, recv!, t);
        break;
      case "centrifuge":
        centrifuge(v, t);
        break;
      case "addVolume":
        addVolume(v, item(a.item!), a.volumeMl ?? 0, data, t);
        break;
      case "addItem":
        addItem(v, item(a.item!), data, t);
        break;
      case "separate":
        drainLowerLayer(v, recv!, t);
        break;
      case "distil":
        distil(v, recv!, a.headC ?? 100, t);
        break;
    }
  }
  return { v, recv };
}

/** The ordered stream: the source vessel's events, then the receiver's (each action notes the source first). */
function stream(r: FixRun): FixEvent[] {
  const { v, recv } = run(r);
  const all = [...v.observations, ...(recv?.observations ?? [])];
  return all.map((o) => ({ type: o.type, ruleId: o.ruleId, why: explain(o) }));
}

if (process.env.REGEN_FIXTURE) {
  writeFileSync(
    new URL("../fixtures/scenarios/events.json", import.meta.url),
    `${JSON.stringify({ ...fixture, runs: runs.map((r) => ({ ...r, expect: { ...r.expect, events: stream(r) } })) }, null, 2)}\n`,
  );
}

describe("stage 6 shared fixture: fixtures/scenarios/events.json", () => {
  for (const r of runs) {
    it(`${r.id}: ${r.description}`, () => {
      expect(stream(r)).toEqual(r.expect.events);
      // Every event is typed and carries the rule that produced it.
      for (const e of r.expect.events) {
        expect(e.type, `${r.id} event type`).toBeTruthy();
        expect(e.ruleId, `${r.id} event ruleId`).toBeTruthy();
        expect(e.why.length, `${r.id} event why`).toBeGreaterThan(10);
      }
    });
  }
});

describe("typed stream completeness", () => {
  it("every note from a varied session is typed and explainable", () => {
    const v = createVessel(250);
    v.volumeMl = 40;
    v.species["Cu2+"] = 0.005;
    addItem(v, item("naoh01"), data, 0); // precipitates Cu(OH)2(s)
    fastForward(v, data, 2, 0);
    addItem(v, item("hcl01"), data, 2); // dissolves the precipitate
    fastForward(v, data, 2, 2);
    addItem(v, item("univ"), data, 4); // indicator
    fastForward(v, data, 1, 4);
    addItem(v, item("oxa"), data, 5); // unmodelled
    addVolume(v, item("water"), 20, data, 6);
    const recv = createVessel(250);
    transfer(v, recv, 10, 7, 25);
    filter(recv, createVessel(250), 8);
    const all = [...v.observations, ...recv.observations];
    expect(all.length).toBeGreaterThan(5);
    for (const o of all) {
      expect(o.type, `"${o.text}" has a type`).toBeTruthy();
      expect(o.ruleId, `"${o.text}" has a ruleId`).toBeTruthy();
      expect(explain(o).length).toBeGreaterThan(5);
    }
    // The mixture still reads consistently after all that.
    const r = readings(v, data);
    expect(r.volumeMl).toBeGreaterThan(0);
  });

  it("a seeded random reagent order never raises an untyped note", () => {
    // Deterministic LCG so the test is reproducible without a runtime dependency.
    let seed = 20260612;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    for (let round = 0; round < 6; round++) {
      const v = createVessel(250);
      v.volumeMl = 30;
      for (let k = 0; k < 4; k++) {
        addItem(v, items[Math.floor(rnd() * items.length)], data, k);
        fastForward(v, data, 0.2, k);
      }
      for (const o of v.observations) {
        expect(o.type, `round ${round}: "${o.text}" has a type`).toBeTruthy();
        expect(o.ruleId, `round ${round}: "${o.text}" has a ruleId`).toBeTruthy();
        expect(explain(o)).toBeTruthy();
      }
    }
  });
});
