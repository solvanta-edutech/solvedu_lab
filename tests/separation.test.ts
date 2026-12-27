import { describe, expect, it } from "vitest";
import { addVolume, addItem, createVessel, readings, step } from "../src/engine/chemistry";
import { conductivity } from "../src/engine/meters";
import { centrifuge, decant, distil, drainLowerLayer, filter, layers, sepData, transfer, waterVolume } from "../src/engine/separation";
import itemsJson from "../src/data/items.json";
import reactionsJson from "../src/data/reactions.json";
import type { Item, ReactionData, Vessel } from "../src/engine/types";

const items = itemsJson as unknown as Item[];
const data = reactionsJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;
const settle = (v: Vessel) => {
  for (let i = 0; i < 20; i++) step(v, data, 0.1, i * 0.1);
};

/** Copper(II) sulphate + sodium hydroxide: blue Cu(OH)2 precipitate in a beaker. */
function blueMixture() {
  const v = createVessel(250);
  addVolume(v, item("cuso4"), 20, data, 0);
  addVolume(v, item("naoh"), 20, data, 0);
  settle(v);
  return v;
}

describe("sourced separation data", () => {
  it("has supplier densities and boiling points", () => {
    expect(sepData.liquids["C6H14(l)"]).toMatchObject({ density: 0.659, bp: 69 });
    expect(sepData.liquids["CH3COOC2H5(l)"]).toMatchObject({ density: 0.902, bp: 77, waterSolubility_g_per_100g: 8.7 });
    expect(sepData.liquids["CH3COCH3(l)"]).toMatchObject({ density: 0.791, bp: 56, miscible: true });
  });
});

describe("pouring into a test tube", () => {
  it("takes a share of everything in solution and leaves solid pieces behind", () => {
    const v = createVessel(250);
    addVolume(v, item("hcl"), 50, data, 0);
    addItem(v, item("mg"), data, 0);
    const tube = createVessel(sepData.testTubeMl);
    const moved = transfer(v, tube, 5, 0);
    expect(moved).toBe(5);
    expect(tube.species["H+"]! / v.species["H+"]!).toBeCloseTo(5 / 45, 2);
    expect(tube.species["Mg(s)"] ?? 0).toBe(0);
    expect(v.volumeMl).toBeCloseTo(45, 6);
  });

  it("cannot overfill a 20 cm³ tube", () => {
    const v = createVessel(250);
    addVolume(v, item("water"), 100, data, 0);
    const tube = createVessel(sepData.testTubeMl);
    expect(transfer(v, tube, 50, 0)).toBe(20);
  });
});

describe("filtration", () => {
  it("keeps the blue precipitate on the paper; the filtrate is clear", () => {
    const v = blueMixture();
    expect(readings(v, data).solids.precipitate).toBeGreaterThan(0);
    const flask = createVessel(250);
    const res = filter(v, flask, 0);
    expect(res.species["Cu(OH)2(s)"]).toBeGreaterThan(0);
    expect(flask.species["Cu(OH)2(s)"] ?? 0).toBe(0);
    expect(readings(flask, data).solids.precipitate).toBe(0);
    expect(flask.volumeMl).toBeCloseTo(40 - sepData.filterPaperRetainsMl - 0.05, 6); // and a film stays on the glass
    expect(v.volumeMl).toBe(0);
  });
});

describe("centrifuge and decant", () => {
  it("decanting after centrifuging leaves the pellet behind", () => {
    const v = blueMixture();
    centrifuge(v, 0);
    const out = createVessel(250);
    decant(v, out, 0);
    expect(out.species["Cu(OH)2(s)"] ?? 0).toBe(0);
    expect(v.species["Cu(OH)2(s)"]).toBeGreaterThan(0);
    expect(v.volumeMl).toBeCloseTo(sepData.decantLeavesMl, 6);
  });

  it("without centrifuging the suspended precipitate pours over too", () => {
    const v = blueMixture();
    const out = createVessel(250);
    decant(v, out, 0);
    expect(out.species["Cu(OH)2(s)"]).toBeGreaterThan(0);
  });

  it("adding more liquid stirs the pellet up again", () => {
    const v = blueMixture();
    centrifuge(v, 0);
    addVolume(v, item("water"), 10, data, 0);
    expect(v.centrifuged).toBe(false);
  });
});

describe("separating funnel", () => {
  it("hexane floats on water: the aqueous layer runs off first", () => {
    const v = createVessel(250);
    addVolume(v, item("cuso4"), 30, data, 0); // blue aqueous layer
    addVolume(v, item("hexane"), 20, data, 0);
    const ls = layers(v);
    expect(ls).toHaveLength(2);
    expect(ls[0].aqueous).toBe(true);
    expect(ls[1].density).toBeCloseTo(0.659, 3);
    expect(ls[1].volumeMl).toBeCloseTo(20, 0);
    const out = createVessel(250);
    drainLowerLayer(v, out, 0);
    expect(out.species["Cu2+"]).toBeGreaterThan(0);
    expect(out.species["C6H14(l)"] ?? 0).toBeLessThan(1e-5); // only the trace that dissolves (0.0014 g/100 g)
    expect(v.volumeMl).toBeCloseTo(20, 0); // hexane left in the funnel
    expect(v.species["Cu2+"] ?? 0).toBe(0);
  });

  it("ethyl ethanoate partly dissolves (8.7 g per 100 g water) before a layer forms", () => {
    const v = createVessel(250);
    addVolume(v, item("water"), 100, data, 0);
    addVolume(v, item("etac"), 5, data, 0); // ≈4.5 g: all dissolves in 100 g water
    expect(layers(v)).toHaveLength(1);
    addVolume(v, item("etac"), 15, data, 0); // ≈18 g in total: about 8.7 g dissolves, the rest is a layer
    const ls = layers(v);
    expect(ls).toHaveLength(2);
    expect(ls[1].aqueous).toBe(false);
    expect(ls[1].species["CH3COOC2H5(l)"]! * 88.11).toBeGreaterThan(8);
  });

  it("propanone mixes with water, so the funnel cannot separate them", () => {
    const v = createVessel(250);
    addVolume(v, item("water"), 40, data, 0);
    addVolume(v, item("acetone"), 10, data, 0);
    expect(layers(v)).toHaveLength(1);
    expect(drainLowerLayer(v, createVessel(250), 0)).toBeNull();
  });
});

describe("distillation", () => {
  it("salty water gives pure water; the salt stays in the flask", () => {
    const v = createVessel(250);
    addVolume(v, item("hcl"), 25, data, 0);
    addVolume(v, item("naoh"), 25, data, 0); // NaCl(aq)
    settle(v);
    const out = createVessel(250);
    const r = distil(v, out, 100, 0);
    expect(r.fractions).toEqual(["water (bp 100 °C)"]);
    expect(out.volumeMl).toBeCloseTo(50 - sepData.distilLeavesMl, 6);
    expect(Object.values(out.species).every((n) => n === 0)).toBe(true);
    expect(conductivity(out).uScm!).toBeLessThan(0.1);
    expect(v.species["Na+"]).toBeGreaterThan(0);
  });

  it("propanone distils off first, leaving the water", () => {
    const v = createVessel(250);
    addVolume(v, item("water"), 40, data, 0);
    addVolume(v, item("acetone"), 10, data, 0);
    const out = createVessel(250);
    distil(v, out, 60, 0);
    expect(out.volumeMl).toBeCloseTo(10, 0);
    expect(waterVolume(v)).toBeCloseTo(40, 0);
    expect(out.species["CH3COCH3(l)"]).toBeGreaterThan(0);
  });
});
