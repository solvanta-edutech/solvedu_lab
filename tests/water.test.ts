import { describe, expect, it } from "vitest";
import dataJson from "../src/data/reactions.json";
import itemsJson from "../src/data/items.json";
import { addItem, addVolume, createVessel, fastForward, gasTest, readings, splintTest } from "../src/engine/chemistry";
import { headspaceMix } from "../src/engine/headspace";
import { waterVolume } from "../src/engine/separation";
import { replay, LabSession } from "../src/engine/session";
import type { Item, ReactionData, Vessel } from "../src/engine/types";
import { extentWaterAllows, freeWaterMl, organicsIn, waterUsedBy } from "../src/engine/water";

/* Stage 1: a reaction uses only what is there. The engine keeps no species for water, so water has a check of its own. */

const items = itemsJson as unknown as Item[];
const data = dataJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;
const SOLVENTS = ["acetone", "hexane", "etac", "kerosene"];
function holding(...what: [string, number?][]): Vessel {
  const v = createVessel(250);
  for (const [id, ml] of what) expect(ml === undefined ? addItem(v, item(id), data, 0) : addVolume(v, item(id), ml, data, 0)).toBe(true);
  return v;
}
const wait = (v: Vessel, s: number) => fastForward(v, data, s, 0);

describe("water in a vessel", () => {
  it("a neat solvent holds none, however much there is: what is left over is rounding", () => {
    for (const s of SOLVENTS) for (const ml of [1, 5, 60, 240]) expect(freeWaterMl(holding([s, ml])), `${ml} cm³ ${s}`).toBe(0);
    expect(waterVolume(holding(["hexane", 240]))).toBeGreaterThan(1); // the other measure cannot tell
  });
  it("is the whole volume where there is no solvent, and the rest of it where there is", () => {
    for (const it of items) {
      if (it.kind === "solid" || SOLVENTS.includes(it.id)) continue;
      const v = holding([it.id]);
      expect(freeWaterMl(v), it.id).toBe(v.volumeMl);
    }
    expect(freeWaterMl(holding(["water", 50], ["acetone", 50]))).toBeCloseTo(50, 0);
    expect(freeWaterMl(createVessel(250))).toBe(0);
  });
  it("what a reaction uses is read from its equation: only sodium uses water, two for two", () => {
    expect(Object.fromEntries(data.reactions.filter((r) => waterUsedBy(r)).map((r) => [r.id, waterUsedBy(r)]))).toEqual({ "rxn-na-water": 2 });
  });
});

describe("no reaction uses what is not there", () => {
  it("every reaction, with everything it needs but the water, does nothing", () => {
    for (const r of data.reactions) for (const s of SOLVENTS) {
      const v = holding([s, 50]);
      for (const [x, n] of Object.entries(r.reactants)) v.species[x] = (v.species[x] ?? 0) + n * 1e-3;
      const before = structuredClone(v.species);
      wait(v, 30);
      expect(v.species, `${r.id} in ${s}`).toEqual(before);
      expect(v.tempC).toBeCloseTo(25, 9);
      expect(v.progress).toEqual({});
      expect(headspaceMix(v).gases).toEqual({});
    }
  });
  it("and with the water, each of them goes", () => {
    for (const r of data.reactions) {
      const v = holding(["water", 50]);
      for (const [x, n] of Object.entries(r.reactants)) v.species[x] = n * 1e-3;
      if (r.autocat?.species.endsWith("(s)")) v.species[r.autocat.species] = 1e-3;
      wait(v, 30);
      expect(v.progress[r.id] ?? 0, r.id).toBeGreaterThan(0);
    }
  });
  it("sodium in propanone stays sodium: no hydrogen, no sodium hydroxide, no heat", () => {
    for (const s of SOLVENTS) for (const ml of [5, 50, 150]) {
      const v = holding([s, ml], ["na"]);
      wait(v, 300);
      expect(v.species["Na(s)"], `${ml} cm³ ${s}`).toBe(0.0022);
      expect([v.species["Na+"], v.species["OH-"], v.lastGasAt["H2(g)"]]).toEqual([undefined, undefined, undefined]);
      expect(v.tempC).toBeCloseTo(25, 9);
      expect(v.observations.some((o) => /no modelled data for Na/.test(o.text)), "it says that no result is shown").toBe(true);
      expect(v.observations.some((o) => /hydrogen|Fizzing|floats/.test(o.text))).toBe(false);
    }
  });
  it("sodium in water is what it was, to the last bit", () => {
    const v = holding(["water", 100], ["na"]);
    wait(v, 60);
    expect({ t: v.tempC, na: v.species["Na+"], oh: v.species["OH-"], ml: v.volumeMl }).toMatchInlineSnapshot(`
      {
        "ml": 100,
        "na": 0.0022,
        "oh": 0.0022,
        "t": 25.719075751182817,
      }
    `);
  });
  it("it reacts with the water there is, and stops when that is used up", () => {
    const v = holding(["na"], ["water", 0.02]);
    wait(v, 600);
    const used = 0.0022 - v.species["Na(s)"];
    expect(used).toBeGreaterThan(0);
    expect(used * 18.015).toBeLessThanOrEqual(0.02 + 1e-9); // one water for each sodium
    expect(v.species["Na+"]).toBeCloseTo(used, 12);
  });
  it("propanone poured in first, then water: the sodium starts when the water comes", () => {
    const v = holding(["acetone", 50], ["na"]);
    wait(v, 60);
    addVolume(v, item("water"), 50, data, 60);
    wait(v, 60);
    expect(v.species["Na(s)"] ?? 0).toBeLessThan(1e-6);
    expect(v.species["OH-"]).toBeCloseTo(0.0022, 9);
  });
  it("the check itself changes nothing", () => {
    const v = holding(["hexane", 20], ["water", 20], ["na"]);
    const before = JSON.stringify(v);
    for (const r of data.reactions) extentWaterAllows(v, r, freeWaterMl(v));
    organicsIn(v);
    expect(JSON.stringify(v)).toBe(before);
  });
});

describe("what the lab says where it cannot tell", () => {
  it("a lit splint over a solvent gets no reassuring answer, and hydrogen still pops", () => {
    for (const s of SOLVENTS) {
      const v = holding([s, 30]);
      expect(splintTest(v, "lit", 0)).toMatchObject({ outcome: "unknown", splint: "lit" });
      expect(gasTest(v, "splint", 0)).toMatch(/cannot say.*not simulated/);
      expect(v.observations.map((o) => o.text).join()).not.toMatch(/no change/);
    }
    expect(splintTest(holding(["water", 30]), "lit", 0).outcome).toBe("none");
    const h2 = holding(["hcl", 40], ["mg"]);
    h2.neck = "narrow";
    wait(h2, 30);
    expect(splintTest(h2, "lit", 30).outcome).toBe("pop");
  });
  it("no pH is shown for sodium in a solvent", () => {
    const v = holding(["acetone", 50], ["na"]);
    wait(v, 5);
    expect(Number.isFinite(readings(v, data).pH)).toBe(false);
  });
});

it("sodium in propanone, a dose that ran over and an undo all play back the same", () => {
  const s = new LabSession(data, 7);
  const b = s.bridge;
  b.addMeasured("beaker", item("acetone"), 60);
  b.add("beaker", item("na"));
  const copy = b.copy("tube0");
  b.addMeasured("tube0", item("hcl"), 19.999999); // what fits of 25 cm³
  for (let i = 0; i < 400; i++) s.tick();
  b.restore("tube0", copy);
  b.addMeasured("beaker", item("water"), 40);
  for (let i = 0; i < 400; i++) s.tick();
  const again = replay(JSON.parse(JSON.stringify(s.record())), data);
  expect(JSON.parse(JSON.stringify(again.snapshot().contents))).toEqual(JSON.parse(JSON.stringify(s.snapshot().contents, (k, v) => v)));
});
