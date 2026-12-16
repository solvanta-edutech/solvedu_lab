import { describe, expect, it } from "vitest";
import dataJson from "../src/data/reactions.json";
import itemsJson from "../src/data/items.json";
import { addItem, addVolume, createVessel, pH, splintTest, step } from "../src/engine/chemistry";
import { headspaceMix } from "../src/engine/headspace";
import type { Item, ReactionData, Vessel } from "../src/engine/types";

const data = dataJson as unknown as ReactionData;
const items = itemsJson as unknown as Item[];
const item = (id: string) => items.find((i) => i.id === id)!;

function run(v: Vessel, seconds: number, t0 = 0) {
  let t = t0;
  for (let i = 0; i < seconds * 10; i++) {
    t += 0.1;
    step(v, data, 0.1, t);
  }
  return t;
}

describe("sodium and water", () => {
  it("a small piece reacts away in seconds, leaving sodium hydroxide solution", () => {
    const v = createVessel(250);
    addVolume(v, item("water"), 50, data, 0);
    addItem(v, item("na"), data, 0);
    run(v, 8);
    expect(v.species["Na(s)"] ?? 0).toBeGreaterThan(0); // still going after 8 s
    run(v, 12, 8);
    expect(v.species["Na(s)"] ?? 0).toBeLessThan(1e-9); // gone within ~20 s
    // 0.0022 mol NaOH in 50 cm³ = 0.044 M: pH about 12.6
    expect(v.species["OH-"]).toBeCloseTo(0.0022, 6);
    expect(pH(v)).toBeGreaterThan(12.4);
    expect(pH(v)).toBeLessThan(12.8);
    // 0.0011 mol × 368.6 kJ into 50 g of water: about +1.9 °C (less some loss to the room)
    expect(v.tempC).toBeGreaterThan(26);
    expect(v.tempC).toBeLessThan(27.5);
  });

  it("gives off hydrogen", () => {
    const v = createVessel(250);
    addVolume(v, item("water"), 50, data, 0);
    addItem(v, item("na"), data, 0);
    let sawH2 = false;
    for (let i = 0; i < 50; i++) {
      step(v, data, 0.1, i * 0.1);
      if ((v.gasRate["H2(g)"] ?? 0) > 0) sawH2 = true;
    }
    expect(sawH2).toBe(true);
  });
});

describe("hydrogen peroxide and manganese(IV) oxide", () => {
  function tube(): Vessel {
    const v = createVessel(20);
    v.neck = "narrow";
    return v;
  }

  it("6 % peroxide on its own keeps: hardly any decomposes in a minute", () => {
    const v = tube();
    addItem(v, item("h2o2"), data, 0);
    run(v, 60);
    expect(v.species["H2O2(aq)"]).toBeGreaterThan(0.0176 * 0.999);
  });

  it("with MnO2 it decomposes in about a minute, gets hot, and the catalyst is still there", () => {
    const v = tube();
    addItem(v, item("h2o2"), data, 0);
    addItem(v, item("mno2"), data, 0);
    run(v, 20);
    const left20 = v.species["H2O2(aq)"] ?? 0;
    expect(left20).toBeLessThan(0.0176 * 0.8); // well under way
    run(v, 60, 20);
    expect(v.species["H2O2(aq)"] ?? 0).toBeLessThan(0.0176 * 0.05);
    expect(v.species["MnO2(s)"]).toBeCloseTo(0.0023, 9); // a catalyst: not used up
    expect(v.tempC).toBeGreaterThan(45); // 1.76 M × 94.6 kJ: tens of degrees, less loss to the room
  });

  it("fills the tube with oxygen that relights a glowing splint", () => {
    const v = tube();
    addItem(v, item("h2o2"), data, 0);
    addItem(v, item("mno2"), data, 0);
    const t = run(v, 15);
    expect(headspaceMix(v).o2).toBeGreaterThan(0.5);
    const r = splintTest(v, "glowing", t);
    expect(r.outcome).toBe("relight");
  });
});
