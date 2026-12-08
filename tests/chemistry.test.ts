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

describe("Batch 1 titration set", () => {
  const run = (v: ReturnType<typeof createVessel>, seconds: number, t0 = 0) => {
    let t = t0;
    for (let i = 0; i < seconds * 20; i++) {
      t += 0.05;
      step(v, data, 0.05, t);
    }
    return t;
  };
  const carbonateFlask = () => {
    const v = createVessel(250);
    addItem(v, item("na2co3"), data, 0); // 0.0025 mol
    addItem(v, item("water"), data, 0);
    run(v, 0.5);
    return v;
  };

  it("sodium carbonate dissolves to an alkaline solution (pH about 11.7)", () => {
    const v = carbonateFlask();
    expect(v.species["Na2CO3(s)"] ?? 0).toBeLessThan(1e-9);
    expect(pH(v)).toBeGreaterThan(11.3);
    expect(pH(v)).toBeLessThan(12.1);
  });

  it("phenolphthalein end point comes at half the acid (CO3^2- -> HCO3-)", () => {
    const v = carbonateFlask();
    addItem(v, item("phth"), data, 1);
    addItem(v, item("hcl01"), data, 1);
    addItem(v, item("hcl01"), data, 1); // 0.002 mol H+ < 0.0025 mol CO3^2-
    run(v, 0.5, 1);
    expect(readings(v, data).colourLabel).toBe("pink");
    addItem(v, item("hcl01"), data, 2); // 0.003 mol: past the first end point
    run(v, 0.5, 2);
    expect(pH(v)).toBeGreaterThan(6.5);
    expect(pH(v)).toBeLessThan(8.2);
    expect(readings(v, data).colourLabel).toBe("colourless");
  });

  it("methyl orange end point needs twice the acid (full neutralisation)", () => {
    const v = carbonateFlask();
    addItem(v, item("mo"), data, 1);
    for (let i = 0; i < 4; i++) addItem(v, item("hcl01"), data, 1); // 0.004 mol < 0.005 needed
    run(v, 0.5, 1);
    expect(readings(v, data).colourLabel).toBe("yellow");
    addItem(v, item("hcl01"), data, 2);
    addItem(v, item("hcl01"), data, 2); // 0.006 mol: excess acid
    run(v, 1, 2);
    expect(["orange", "red"]).toContain(readings(v, data).colourLabel);
  });

  it("concentrated acid on sodium carbonate fizzes and the gas turns limewater milky", () => {
    const v = carbonateFlask();
    addItem(v, item("hcl"), data, 1); // 1.0 M bench acid, 0.01 mol H+
    const t = run(v, 1, 1);
    expect(readings(v, data).bubbleRate).toBeGreaterThan(0);
    expect(gasTest(v, "limewater", t)).toMatch(/milky/);
  });

  it("sulphuric acid needs twice the moles of sodium hydroxide (1:2 ratio)", () => {
    const v = createVessel(250);
    addItem(v, item("h2so4"), data, 0); // 0.0005 mol H2SO4
    addItem(v, item("naoh01"), data, 0); // 0.001 mol NaOH
    run(v, 0.5);
    expect(pH(v)).toBeCloseTo(7, 6);
  });

  it("counts indicator drops and warns past ten", () => {
    const v = createVessel(250);
    addItem(v, item("water"), data, 0);
    for (let i = 0; i < 4; i++) addItem(v, item("mo"), data, 0);
    expect(v.indicatorDrops["methyl-orange"]).toBe(12);
    expect(v.observations.some((o) => /drops of indicator/.test(o.text))).toBe(true);
  });

  it("every Batch 1 bottle links to an inventory record", async () => {
    const inv = (await import("../src/data/chemicals_inventory.json")).default as { chemicals: { chemical_id: string }[] };
    const ids = new Set(inv.chemicals.map((c) => c.chemical_id));
    const linked = items.filter((i) => i.chemId);
    expect(linked.length).toBe(13);
    expect(linked.length).toBe(items.length); // every bench bottle is now an inventory record
    for (const i of linked) expect(ids.has(i.chemId!)).toBe(true);
  });
});
