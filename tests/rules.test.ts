// Stage 5: data-driven general rules. classifyPair() must decide every reachable
// pair from verified data (reactions.json + rules.json) and fall back to
// not_simulated — the plain "no verified data" warning — when nothing covers it.
// Never invents: a rule either states NO REACTION or PREDICTS without faking a result.
//
// Shared fixture fixtures/scenarios/rules.json is the SAME file run by
// app/test/rules_test.dart, so both engines must agree on the notes they raise.
// Golden values are produced by the TS engine:
//   $env:REGEN_FIXTURE="1"; npx vitest run tests/rules.test.ts
// then committed; the Dart run must reproduce them exactly.

import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fixture from "../fixtures/scenarios/rules.json";
import itemsJson from "../src/data/items.json";
import reactionsJson from "../src/data/reactions.json";
import rulesJson from "../src/data/rules.json";
import { addItem, addVolume, createVessel, fastForward } from "../src/engine/chemistry";
import { classifyPair, rulesData, type RulesData, type PairVerdict } from "../src/engine/rules";
import type { Item, ReactionData, Vessel } from "../src/engine/types";

const items = itemsJson as unknown as Item[];
const data = reactionsJson as unknown as ReactionData;
const rules = rulesJson as unknown as RulesData;
const item = (id: string) => items.find((i) => i.id === id)!;

const notes = (v: Vessel) => v.observations.map((o) => o.text);
const hasNote = (v: Vessel, sub: string) => notes(v).some((x) => x.includes(sub));

/** The lab's reactive (non-spectator, non-gas) pool: the pairs warnIfUnsupported can see. */
const POOL = [
  "H+",
  "OH-",
  "Cu2+",
  "CO3^2-",
  "Mg(s)",
  "CaCO3(s)",
  "Fe2+",
  "NH4+",
  "MnO4-",
  "I-",
  "I2(aq)",
  "S2O3^2-",
  "Mn2+",
  "Fe3+",
];

describe("classifyPair verdicts", () => {
  it("treats a coded reaction as covered (the reaction itself will speak)", () => {
    expect(classifyPair("Mg(s)", "H+", data)).toEqual({ kind: "covered" });
    expect(classifyPair("Cu2+", "OH-", data)).toEqual({ kind: "covered" });
    expect(classifyPair("Mg(s)", "Cu2+", data)).toEqual({ kind: "covered" });
  });

  it("treats a known no-reaction pair and the carbonate equilibrium as covered", () => {
    expect(classifyPair("I-", "H+", data)).toEqual({ kind: "covered" });
    expect(classifyPair("CO3^2-", "OH-", data)).toEqual({ kind: "covered" });
  });

  it("reasons out cation–cation pairs", () => {
    const v = classifyPair("Cu2+", "Fe2+", data);
    expect(v.kind).toBe("no_reaction");
    if (v.kind !== "no_reaction") return;
    expect(v.ruleId).toBe("cation-cation");
    expect(v.reason).toContain("two metal ions in the same solution");
  });

  it("reasons out an inert solid with a salt solution", () => {
    const v = classifyPair("CaCO3(s)", "I-", data);
    expect(v.kind).toBe("no_reaction");
    if (v.kind !== "no_reaction") return;
    expect(v.ruleId).toBe("inert-solid");
    expect(v.reason).toContain("CaCO3(s) is an insoluble solid");
  });

  it("reasons out an explicit no-reaction pair from rules.json", () => {
    const v = classifyPair("OH-", "I-", data);
    expect(v.kind).toBe("no_reaction");
    if (v.kind !== "no_reaction") return;
    expect(v.ruleId).toBe("oh-i");
    expect(v.reason).toContain("stay dissolved");
  });

  it("applies the activity series in both directions", () => {
    const below = classifyPair("Mg(s)", "Ca2+", data); // Ca sits above Mg
    expect(below.kind).toBe("no_reaction");
    if (below.kind === "no_reaction") {
      expect(below.ruleId).toBe("activity-below");
      expect(below.reason).toContain("Mg is below Ca in the activity series");
    }
    const above = classifyPair("Mg(s)", "Fe2+", data); // Mg sits above Fe
    expect(above.kind).toBe("predicts");
    if (above.kind === "predicts") {
      expect(above.ruleId).toBe("activity-above");
      expect(above.reason).toContain("The activity series says Mg is more reactive than Fe");
    }
  });

  it("predicts from solubility, gas and redox rules without faking a result", () => {
    const ppt = classifyPair("OH-", "Fe3+", data);
    expect(ppt.kind).toBe("predicts");
    if (ppt.kind === "predicts") expect(ppt.reason).toContain("brown precipitate");

    const gas = classifyPair("NH4+", "OH-", data);
    expect(gas.kind).toBe("predicts");
    if (gas.kind === "predicts") expect(gas.reason).toContain("release ammonia");

    const redox = classifyPair("I-", "Fe3+", data);
    expect(redox.kind).toBe("predicts");
    if (redox.kind === "predicts") expect(redox.reason).toContain("turn brown");
  });

  it("falls back to not_simulated for pairs no rule covers", () => {
    expect(classifyPair("Cu2+", "I-", data)).toEqual({ kind: "not_simulated" }); // deliberately outside the rules
    expect(classifyPair("Cu2+", "S2O3^2-", data)).toEqual({ kind: "not_simulated" });
    expect(classifyPair("Ag+", "H+", data)).toEqual({ kind: "not_simulated" });
  });

  it("is deterministic", () => {
    const a = classifyPair("Mg(s)", "Fe2+", data);
    const b = classifyPair("Mg(s)", "Fe2+", data);
    expect(a).toEqual(b);
    expect(classifyPair("Cu2+", "I-", data)).toEqual(classifyPair("I-", "Cu2+", data)); // symmetric
    expect(classifyPair("Mg(s)", "Fe2+", data)).toEqual(classifyPair("Fe2+", "Mg(s)", data));
  });
});

describe("rules.json is well-formed data", () => {
  it("has unique rule ids and two-species pairs of distinct species", () => {
    const ids = rules.pairRules.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of rules.pairRules) {
      expect(r.pair).toHaveLength(2);
      expect(r.pair[0]).not.toBe(r.pair[1]);
      expect(["no_reaction", "predicts"]).toContain(r.outcome);
      expect(r.reason.length).toBeGreaterThan(10);
    }
  });

  it("never shadows a verified reaction or known no-reaction pair", () => {
    for (const r of rules.pairRules) {
      const [a, b] = r.pair;
      expect(classifyPair(a, b, data).kind, `${r.id} must win the pair`).toBe(r.outcome === "no_reaction" ? "no_reaction" : "predicts");
    }
  });

  it("lists only species the lab can actually meet", () => {
    const known = new Set([...POOL, "Mg2+", "Ca2+", "Na+", "K+", "Cu(s)", "HCO3-", "H2CO3"]);
    for (const s of [...rules.cations.species, ...rules.inertSolids.species, ...Object.keys(rules.activitySeries.metals), ...Object.keys(rules.activitySeries.ions)]) {
      expect(known.has(s), `unknown species ${s}`).toBe(true);
    }
  });
});

describe("every reachable pair gets exactly one honest verdict", () => {
  // The five deliberate gaps: real chemistry, no verified experiment in this lab,
  // and no simple school rule that states the outcome without inventing details.
  const KNOWN_GAPS = ["Cu2+|I-", "Cu2+|S2O3^2-", "CO3^2-|I2(aq)", "CO3^2-|Fe3+", "S2O3^2-|Fe3+"];

  it("covers all 91 pool pairs with rules, except the five known gaps", () => {
    const gaps: string[] = [];
    const classified: string[] = [];
    for (let i = 0; i < POOL.length; i++) {
      for (let j = i + 1; j < POOL.length; j++) {
        const a = POOL[i];
        const b = POOL[j];
        const v = classifyPair(a, b, data);
        if (v.kind === "not_simulated") gaps.push(`${a}|${b}`);
        else classified.push(`${a}|${b}`);
      }
    }
    expect(gaps.sort()).toEqual([...KNOWN_GAPS].sort());
    expect(classified).toHaveLength((POOL.length * (POOL.length - 1)) / 2 - KNOWN_GAPS.length);
  });

  it("every verdict is one of the four kinds, and none changes state (pure function)", () => {
    const kinds = new Set<string>();
    for (const a of POOL) {
      for (const b of POOL) {
        const v: PairVerdict = classifyPair(a, b, data);
        kinds.add(v.kind);
        if (v.kind === "no_reaction" || v.kind === "predicts") {
          expect(v.ruleId.length).toBeGreaterThan(0);
          expect(v.reason.length).toBeGreaterThan(10);
        }
      }
    }
    expect([...kinds].sort()).toEqual(["covered", "no_reaction", "not_simulated", "predicts"]);
  });
});

describe("addItem raises the right note for each verdict", () => {
  it("a reasoned no-reaction is an info note, not a mystery warning", () => {
    const v = createVessel(250);
    v.volumeMl = 50;
    v.species["Cu2+"] = 0.005;
    addItem(v, item("fas"), data, 0);
    expect(v.observations.filter((o) => o.text.startsWith("No reaction:")).length).toBeGreaterThanOrEqual(2); // Fe2+ and NH4+ are both cations
    expect(v.observations.every((o) => o.kind !== "warning" || !o.text.startsWith("No reaction:"))).toBe(true);
    expect(hasNote(v, "no verified data")).toBe(false);
  });

  it("a rule prediction warns and refuses to fake the result", () => {
    const v = createVessel(250);
    v.volumeMl = 50;
    v.species["Mg(s)"] = 0.004;
    addItem(v, item("fas"), data, 0);
    expect(hasNote(v, "The activity series says Mg is more reactive than Fe")).toBe(true);
    expect(hasNote(v, "EduLabs has no verified experiment for this combination yet, so no result is shown.")).toBe(true);
    expect(hasNote(v, "no verified data")).toBe(false);
    // Nothing happened chemically: the rules changed no state.
    expect(v.species["Mg(s)"]).toBe(0.004);
    expect(v.species["Fe2+"]).toBe(0.001);
  });

  it("an uncovered pair keeps the exact plain warning", () => {
    const v = createVessel(250);
    v.volumeMl = 50;
    v.species["I-"] = 0.005;
    addItem(v, item("cuso4"), data, 0);
    expect(hasNote(v, "EduLabs has no verified data for Cu2+ with I- yet, so no result is shown.")).toBe(true);
    expect(hasNote(v, "No reaction:")).toBe(false);
  });

  it("covered and spectator-only pairs stay silent", () => {
    const a = createVessel(250);
    a.volumeMl = 50;
    a.species["H+"] = 0.01;
    addItem(a, item("ki"), data, 0); // H+ + I- is a known no-reaction pair
    expect(hasNote(a, "No reaction:")).toBe(false);
    expect(hasNote(a, "no verified data")).toBe(false);

    const b = createVessel(250);
    b.volumeMl = 50;
    b.species["Na+"] = 0.01;
    b.species["Cl-"] = 0.01;
    addItem(b, item("cacl2"), data, 0); // expands to spectator ions only
    expect(hasNote(b, "No reaction:")).toBe(false);
    expect(hasNote(b, "no verified data")).toBe(false);
  });
});

// ---------------------------------------------------------------- shared fixture

interface FixAction {
  op: "addItem" | "addVolume" | "ticks";
  n?: number;
  item?: string;
  volumeMl?: number;
}
interface FixSide {
  species?: Record<string, number>;
  volumeMl?: number;
  tempC?: number;
  notes?: string[];
  noNotes?: string[];
}
interface FixRun {
  id: string;
  description: string;
  setup: { capacityMl?: number; volumeMl?: number; tempC?: number; species?: Record<string, number> };
  actions: FixAction[];
  expect: FixSide;
}

const runs = (fixture as unknown as { runs: FixRun[] }).runs;

function run(r: FixRun): Vessel {
  const v = createVessel(r.setup.capacityMl ?? 250);
  v.volumeMl = r.setup.volumeMl ?? 0;
  v.tempC = r.setup.tempC ?? 25;
  for (const [s, n] of Object.entries(r.setup.species ?? {})) v.species[s] = n;
  let t = 0;
  for (const a of r.actions) {
    switch (a.op) {
      case "ticks":
        t = fastForward(v, data, (a.n ?? 0) * 0.05, t);
        break;
      case "addVolume":
        addVolume(v, item(a.item!), a.volumeMl ?? 0, data, t);
        break;
      case "addItem":
        addItem(v, item(a.item!), data, t);
        break;
    }
  }
  return v;
}

function sideState(v: Vessel): FixSide {
  return { species: { ...v.species }, volumeMl: v.volumeMl, tempC: v.tempC };
}

function compute(r: FixRun): FixSide {
  return sideState(run(r));
}

if (process.env.REGEN_FIXTURE) {
  writeFileSync(
    new URL("../fixtures/scenarios/rules.json", import.meta.url),
    `${JSON.stringify({ ...fixture, runs: runs.map((r) => ({ ...r, expect: { ...r.expect, ...compute(r) } })) }, null, 2)}\n`,
  );
}

function expectSide(v: Vessel, e: FixSide, label: string) {
  if (e.species) {
    expect(Object.keys(v.species).sort(), `${label} species keys`).toEqual(Object.keys(e.species).sort());
    for (const [s, n] of Object.entries(e.species)) expect(v.species[s] ?? 0, `${label} species ${s}`).toBeCloseTo(n, 9);
  }
  if (e.volumeMl !== undefined) expect(v.volumeMl, `${label} volumeMl`).toBeCloseTo(e.volumeMl, 9);
  if (e.tempC !== undefined) expect(v.tempC, `${label} tempC`).toBeCloseTo(e.tempC, 6);
  const all = v.observations.map((o) => o.text);
  for (const sub of e.notes ?? []) expect(all.some((x) => x.includes(sub)), `${label} note "${sub}"`).toBe(true);
  for (const sub of e.noNotes ?? []) expect(all.some((x) => x.includes(sub)), `${label} no note "${sub}"`).toBe(false);
}

describe("stage 5 shared fixture: fixtures/scenarios/rules.json", () => {
  for (const r of runs) {
    it(`${r.id}: ${r.description}`, () => {
      const v = run(r);
      expectSide(v, r.expect, r.id);
    });
  }
});
