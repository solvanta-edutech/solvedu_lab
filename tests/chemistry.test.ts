import { describe, expect, it } from "vitest";
import itemsJson from "../src/data/items.json";
import dataJson from "../src/data/reactions.json";
import { addItem, createVessel, gasTest, pH, readings, step } from "../src/engine/chemistry";
import type { Item, ReactionData } from "../src/engine/types";

const items = itemsJson as Item[];
const data = dataJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;

function run(v: ReturnType<typeof createVessel>, seconds: number, start = 0) {
  let t = start;
  for (let i = 0; i < seconds * 20; i++) {
    t += 0.05;
    step(v, data, 0.05, t);
  }
  return t;
}

describe("chemistry engine", () => {
  it("neutralises equal amounts of HCl and NaOH to pH 7 and warms the mixture", () => {
    const v = createVessel();
    addItem(v, item("hcl"), data, 0);
    addItem(v, item("naoh"), data, 0);
    step(v, data, 0.05, 0.05);
    expect(pH(v)).toBeCloseTo(7, 5);
    // 0.01 mol x 57.1 kJ/mol = 571 J into 20 g of water -> about +6.8 C
    expect(v.tempC).toBeGreaterThan(31);
    expect(v.tempC).toBeLessThan(32.5);
  });

  it("gives acidic pH for HCl alone", () => {
    const v = createVessel();
    addItem(v, item("hcl"), data, 0);
    expect(pH(v)).toBeCloseTo(0, 5); // 1.0 M
  });

  it("dissolves magnesium in acid, makes hydrogen, and passes the splint test", () => {
    const v = createVessel();
    addItem(v, item("hcl"), data, 0);
    addItem(v, item("hcl"), data, 0);
    addItem(v, item("mg"), data, 0);
    const t = run(v, 2);
    expect(readings(v, data).bubbleRate).toBeGreaterThan(0);
    expect(gasTest(v, "splint", t)).toMatch(/squeaky pop/);
    run(v, 60, t);
    expect(v.species["Mg(s)"]).toBeLessThan(0.0005);
    expect(pH(v)).toBeGreaterThan(0);
  });

  it("identifies carbon dioxide from marble chips with limewater", () => {
    const v = createVessel();
    addItem(v, item("hcl"), data, 0);
    addItem(v, item("caco3"), data, 0);
    const t = run(v, 2);
    expect(gasTest(v, "limewater", t)).toMatch(/milky/);
  });

  it("forms a pale blue precipitate with copper(II) sulfate and sodium hydroxide", () => {
    const v = createVessel();
    addItem(v, item("cuso4"), data, 0);
    addItem(v, item("naoh"), data, 0);
    step(v, data, 0.05, 0.05);
    const r = readings(v, data);
    expect(r.solids.precipitate).toBeCloseTo(0.005, 6);
    expect(r.colourLabel).toMatch(/precipitate/);
  });

  it("turns phenolphthalein pink in alkali and colourless in acid", () => {
    const alk = createVessel();
    addItem(alk, item("naoh"), data, 0);
    addItem(alk, item("phth"), data, 0);
    expect(readings(alk, data).colourLabel).toBe("pink");

    const acid = createVessel();
    addItem(acid, item("hcl"), data, 0);
    addItem(acid, item("phth"), data, 0);
    expect(readings(acid, data).colourLabel).toBe("colourless");
  });

  it("refuses to overflow the beaker", () => {
    const v = createVessel(25);
    expect(addItem(v, item("water"), data, 0)).toBe(true);
    expect(addItem(v, item("water"), data, 0)).toBe(false);
    expect(v.volumeMl).toBe(20);
  });

  it("says so when a combination has no verified data", () => {
    const v = createVessel();
    const mystery: Item = {
      id: "x",
      name: "Mystery salt",
      formula: "X",
      label: "X",
      kind: "liquid",
      dispense: { volumeMl: 10, adds: { "Ag+": 0.001 } },
      color: "#ffffff",
    };
    addItem(v, item("hcl"), data, 0);
    addItem(v, mystery, data, 0);
    expect(v.observations.some((o) => o.kind === "warning" && /no verified data/.test(o.text))).toBe(true);
  });
});
