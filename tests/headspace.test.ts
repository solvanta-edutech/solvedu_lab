import { describe, expect, it } from "vitest";
import dataJson from "../src/data/reactions.json";
import itemsJson from "../src/data/items.json";
import { addItem, createVessel, seal, splintTest, step, unseal } from "../src/engine/chemistry";
import { fullMol, headspaceMix, openGasStep } from "../src/engine/headspace";
import type { Item, ReactionData, Vessel } from "../src/engine/types";

const data = dataJson as unknown as ReactionData;
const items = ((itemsJson as unknown as { items?: Item[] }).items ?? (itemsJson as unknown as Item[])) as Item[];
const item = (id: string) => items.find((i) => i.id === id)!;

function run(v: Vessel, seconds: number, t0 = 0) {
  let t = t0;
  for (let i = 0; i < seconds * 10; i++) {
    t += 0.1;
    step(v, data, 0.1, t);
  }
  return t;
}

function tube(): Vessel {
  const v = createVessel(20);
  v.neck = "narrow";
  return v;
}

describe("gas above the liquid of an open vessel", () => {
  it("magnesium and acid fill a test tube with enough hydrogen to pop", () => {
    const v = tube();
    addItem(v, item("hcl01"), data, 0);
    addItem(v, item("mg"), data, 0);
    const t = run(v, 5);
    const mix = headspaceMix(v);
    expect(mix.gases["H2(g)"]).toBeGreaterThan(0.04);
    const r = splintTest(v, "lit", t);
    expect(r.outcome).toBe("pop");
    expect(headspaceMix(v).gases["H2(g)"] ?? 0).toBe(0); // the pop used it up
  });

  it("never holds more gas than fills the space at room pressure", () => {
    const v = tube();
    v.volumeMl = 10;
    v.gasRate = { "CO2(g)": 1 }; // far more than fits
    openGasStep(v, 1);
    expect(Object.values(v.openGas)[0]).toBeLessThanOrEqual(fullMol(v) * 1.0000001);
    expect(headspaceMix(v).o2).toBeCloseTo(0, 5);
  });

  it("mixes away: fast from a beaker, slowly from a tube, and CO2 lingers longer than H2", () => {
    const keep = (neck: "narrow" | "wide", cap: number, gas: string) => {
      const v = createVessel(cap);
      v.neck = neck;
      v.openGas = { [gas]: 1e-5 };
      v.gasRate = {};
      for (let i = 0; i < 50; i++) openGasStep(v, 0.1);
      return (v.openGas[gas] ?? 0) / 1e-5;
    };
    expect(keep("narrow", 20, "H2(g)")).toBeGreaterThan(keep("wide", 250, "H2(g)"));
    expect(keep("wide", 250, "CO2(g)")).toBeGreaterThan(keep("wide", 250, "H2(g)"));
  });

  it("a lighted splint in carbon dioxide goes out; in air nothing happens", () => {
    const v = createVessel(250);
    v.volumeMl = 50;
    v.openGas = { "CO2(g)": fullMol(v) * 0.9 };
    expect(splintTest(v, "lit", 0).outcome).toBe("out");
    const air = createVessel(250);
    expect(splintTest(air, "lit", 0).outcome).toBe("none");
    expect(splintTest(air, "glowing", 0).outcome).toBe("none");
  });

  it("a glowing splint relights in oxygen", () => {
    const v = tube();
    v.volumeMl = 5;
    v.openGas = { "O2(g)": fullMol(v) * 0.8 };
    const r = splintTest(v, "glowing", 0);
    expect(r.outcome).toBe("relight");
    expect(r.splint).toBe("lit");
  });

  it("taking out a stopper lets the excess gas out but keeps the vessel full of it", () => {
    const v = tube();
    addItem(v, item("hcl01"), data, 0);
    seal(v, 0);
    addItem(v, item("mg"), data, 0);
    const t = run(v, 4);
    expect(v.sealed).toBe(true); // still under the stopper's limit
    unseal(v, t);
    expect(v.headGas).toEqual({});
    expect(headspaceMix(v).gases["H2(g)"]).toBeGreaterThan(0.04);
  });
});
