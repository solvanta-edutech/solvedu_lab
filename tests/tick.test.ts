// Stage 1: time-stepped reactions.
// The engine's fixed tick (0.05 s = 20 ticks per simulated second) is driven by main.ts;
// here it is steppable by hand so every behaviour is deterministic and testable.
// Rules under test: progress advances per tick in moles, never goes negative, stops when the
// limiting reagent is exhausted, and fastForward() is exactly "step() in a loop".

import { describe, expect, it } from "vitest";
import itemsJson from "../src/data/items.json";
import dataJson from "../src/data/reactions.json";
import { addItem, createVessel, fastForward, step } from "../src/engine/chemistry";
import type { Item, ReactionData, Vessel } from "../src/engine/types";

const items = itemsJson as Item[];
const data = dataJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;

/** Serialisable core state, for exact run-to-run comparisons. */
function stateOf(v: Vessel) {
  return JSON.parse(
    JSON.stringify({
      volumeMl: v.volumeMl,
      tempC: v.tempC,
      species: v.species,
      progress: v.progress,
      gasRate: v.gasRate,
      eqPH: v.eqPH ?? null,
    }),
  ) as Record<string, unknown>;
}

describe("stage 1: time-stepped reactions", () => {
  it("an instant reaction completes within its tick and records progress at the limiting extent", () => {
    const v = createVessel();
    v.volumeMl = 100;
    v.species["H+"] = 0.01;
    v.species["OH-"] = 0.004; // limiting reagent
    step(v, data, 0.05, 0.05);
    expect(v.species["OH-"]).toBeCloseTo(0, 12); // exhausted, never negative
    expect(v.species["H+"]).toBeCloseTo(0.006, 12); // excess acid remains
    expect(v.progress["rxn-neutralisation"]).toBeCloseTo(0.004, 12);
    for (const n of Object.values(v.species)) expect(n).toBeGreaterThanOrEqual(0);
    // A second tick changes nothing: the limiting reagent is gone.
    step(v, data, 0.05, 0.1);
    expect(v.progress["rxn-neutralisation"]).toBeCloseTo(0.004, 12);
  });

  it("a surface reaction advances tick by tick and stops at the limiting reagent", () => {
    const v = createVessel();
    v.volumeMl = 100;
    v.species["Mg(s)"] = 0.01; // limiting: 0.01 mol
    v.species["H+"] = 1; // large excess (10 M) so the rate stays ~constant
    let t = 0;
    let prev = 0;
    for (let i = 0; i < 400; i++) {
      t += 0.05;
      step(v, data, 0.05, t);
      const p = v.progress["rxn-acid-metal-mg"] ?? 0;
      expect(p).toBeGreaterThanOrEqual(prev); // monotone
      expect(v.species["Mg(s)"]).toBeGreaterThanOrEqual(-1e-12); // never negative
      expect(v.species["H+"]).toBeGreaterThanOrEqual(-1e-12);
      prev = p;
    }
    // 0.0002 x 10 M x 0.05 s = 1e-4 mol/tick -> Mg (0.01 mol) is used up after ~100 ticks,
    // then progress freezes at exactly the initial amount of the limiting reagent.
    expect(prev).toBeCloseTo(0.01, 6);
    expect(v.species["Mg(s)"]).toBeCloseTo(0, 6);
    // Still frozen after another 300 ticks.
    for (let i = 0; i < 300; i++) {
      t += 0.05;
      step(v, data, 0.05, t);
    }
    expect(v.progress["rxn-acid-metal-mg"]).toBeCloseTo(0.01, 6);
  });

  it("fastForward() is exactly equivalent to stepping tick by tick", () => {
    const build = () => {
      const v = createVessel();
      v.volumeMl = 100;
      v.species["Mg(s)"] = 0.01;
      v.species["H+"] = 0.05;
      return v;
    };
    const a = build();
    const b = build();
    let t = 0;
    for (let i = 0; i < 60; i++) {
      t += 0.05;
      step(a, data, 0.05, t);
    }
    const tB = fastForward(b, data, 3, 0); // 3 s / 0.05 s = 60 ticks
    expect(tB).toBe(t);
    expect(stateOf(b)).toEqual(stateOf(a));
    // Zero seconds advances nothing.
    expect(fastForward(build(), data, 0, 7)).toBe(7);
  });

  it("the same script of actions produces an identical run every time (deterministic)", () => {
    function runScenario() {
      const v = createVessel();
      let t = 0;
      const script: { add?: string; ticks?: number }[] = [
        { add: "hcl" },
        { add: "cuso4" },
        { add: "naoh" },
        { ticks: 40 },
        { add: "mg" },
        { ticks: 120 },
        { add: "phth" },
        { ticks: 20 },
      ];
      for (const s of script) {
        if (s.add) addItem(v, item(s.add), data, t);
        for (let i = 0; i < (s.ticks ?? 0); i++) {
          t += 0.05;
          step(v, data, 0.05, t);
        }
      }
      return { t, state: stateOf(v), notes: v.observations.map((o) => `${o.t}:${o.text}`) };
    }
    const first = runScenario();
    const second = runScenario();
    expect(second).toEqual(first);
    // And a third time, to be sure nothing hides in one comparison.
    expect(runScenario()).toEqual(first);
  });
});
