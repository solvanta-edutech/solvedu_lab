// Stage B4: liquid and substance are accounted for. These call the engine itself, not the bridge, so that a
// fault cannot hide behind the bridge's checks.
//
// Two different things are conserved. Volume: what left one vessel landed in the other, or is noted as lost.
// Substance: the same, in moles. (Mixing changes neither here; boiling takes volume, and with it any organic liquid.)

import { describe, expect, it } from "vitest";
import itemsJson from "../src/data/items.json";
import reactionsJson from "../src/data/reactions.json";
import { addVolume, createVessel, filmMl, step } from "../src/engine/chemistry";
import { Burette, instrumentSpecs, InstrumentSet } from "../src/engine/instruments";
import { decant, distil, drainLowerLayer, filter, organicVolume, sepData, transfer } from "../src/engine/separation";
import type { Item, ReactionData, Vessel } from "../src/engine/types";

const data = reactionsJson as unknown as ReactionData;
const item = (id: string) => (itemsJson as Item[]).find((i) => i.id === id)!;
function holding(capacityMl: number, ...contents: [string, number][]): Vessel {
  const v = createVessel(capacityMl);
  for (const [id, ml] of contents) expect(addVolume(v, item(id), ml, data, 0, { quiet: true })).toBe(true);
  return v;
}
const lost = (v: Vessel, from = 0) => v.observations.slice(from).reduce((n, o) => n + Number(o.params?.lostMl ?? 0), 0);
const mol = (v: Vessel, s: string) => v.species[s] ?? 0;
const smallest = (v: Vessel) => Math.min(v.volumeMl, ...Object.values(v.species), ...Object.values(v.indicatorDrops));

function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("B4 pouring", () => {
  // [in the source, asked for, room in the tube, rate, landed, splashed, ran over]. A source that ends empty keeps
  // its film, 0.05 cm³, out of what would have left it last (docs/FILM_CORRECTION.md).
  it.each([
    [20, 20, 2, 25, 2, 0, 17.95], // all of it was asked for: what does not fit runs over, and none is left to splash
    [20, 20, 16, 25, 16, 0, 3.95],
    [24, 20, 16, 25, 16, 3.95, 4], // exactly enough for both, but for the film
    [22, 20, 16, 25, 16, 1.95, 4], // a part of the splash
    [100, 20, 5, 25, 5, 1.25, 15],
    [20, 20, 20, 25, 19.95, 0, 0],
    [20, 10, 20, 25, 10, 2.5, 0], // as before B4
  ])("%d cm³, pour %d into %d cm³ of room at %d cm³/s", (src, ask, room, rate, landed, splash, over) => {
    const a = holding(250, ["naoh", src]);
    const b = room < 20 ? holding(20, ["water", 20 - room]) : createVessel(20);
    expect(transfer(a, b, ask, 0, rate)).toBeCloseTo(landed, 9);
    const said = (type: string) => Number(a.observations.find((o) => o.type === type)?.params?.lostMl ?? 0);
    expect([said("splash"), said("overflow")]).toEqual([splash, over]);
    const film = filmMl(a);
    expect(film).toBe(a.volumeMl > 0 ? 0 : 0.05);
    expect(a.volumeMl + film).toBeCloseTo(src - landed - splash - over, 9);
    expect(a.unrinsed["Na+"] ?? 0).toBeCloseTo(film / 1000, 12);
    // The solution keeps its strength on both sides: 1 mol/dm³.
    expect(mol(a, "Na+")).toBeCloseTo(a.volumeMl / 1000, 12);
    expect(mol(b, "Na+")).toBeCloseTo(landed / 1000, 12);
    expect(Math.min(smallest(a), smallest(b))).toBeGreaterThanOrEqual(0);
  });

  it("1,000 random transfers conserve every substance, with nothing negative", () => {
    const rnd = seeded(4);
    const vessels = [250, 250, 20, 20, 20].map((c) => createVessel(c));
    const added: Record<string, number> = {};
    let ml = 0;
    let gone = 0;
    const goneMol: Record<string, number> = {};
    for (let i = 0; i < 1000; i++) {
      const a = vessels[Math.floor(rnd() * 5)];
      let b = vessels[Math.floor(rnd() * 5)];
      if (a === b) b = vessels[(vessels.indexOf(a) + 1) % 5];
      if (rnd() < 0.4 || !(a.volumeMl > 0)) {
        const it = item(rnd() < 0.5 ? "naoh" : "naoh01");
        const v = Math.min(a.capacityMl - a.volumeMl - filmMl(a), 1 + rnd() * 30);
        if (v > 0.01 && addVolume(a, it, v, data, i, { quiet: true })) {
          ml += v;
          for (const [s, n] of Object.entries(it.dispense.adds)) added[s] = (added[s] ?? 0) + (n * v) / it.dispense.volumeMl;
        }
      }
      const was = structuredClone(a);
      const landed = transfer(a, b, rnd() * 40, i, rnd() < 0.3 ? undefined : rnd() * 30);
      const left = was.volumeMl + filmMl(was) - a.volumeMl - filmMl(a);
      gone += left - landed;
      for (const [s, n] of Object.entries(was.species)) if (was.volumeMl > 0) goneMol[s] = (goneMol[s] ?? 0) + (n * (left - landed)) / was.volumeMl;
      expect(Math.min(...vessels.map(smallest)), `transfer ${i}`).toBeGreaterThanOrEqual(0);
      expect(b.volumeMl).toBeLessThanOrEqual(b.capacityMl + 1e-9);
      expect(lost(a, was.observations.length)).toBeCloseTo(left - landed, 1); // every loss is in the notes
      expect(vessels.reduce((n, v) => n + v.volumeMl + filmMl(v), 0) + gone).toBeCloseTo(ml, 6);
      for (const s of Object.keys(added)) expect(vessels.reduce((n, v) => n + mol(v, s) + (v.unrinsed[s] ?? 0), 0) + (goneMol[s] ?? 0), `${s} after transfer ${i}`).toBeCloseTo(added[s], 9);
    }
    expect(gone).toBeGreaterThan(100); // it did spill
  });
});

describe("B4 filtering", () => {
  it("what the receiver cannot hold runs over, and is noted", () => {
    const a = holding(250, ["naoh", 100]);
    const b = createVessel(20);
    filter(a, b, 0);
    expect([a.volumeMl, b.volumeMl, lost(a)]).toEqual([0, 20, 78.95]);
    expect(b.volumeMl + sepData.filterPaperRetainsMl + lost(a) + filmMl(a)).toBeCloseTo(100, 9);
    expect(mol(b, "Na+")).toBeCloseTo(0.02, 12); // not concentrated by the loss
  });
  it("nothing runs over when it fits, and into a full vessel all of it does", () => {
    const a = holding(250, ["naoh", 15]);
    filter(a, createVessel(20), 0);
    expect(lost(a)).toBe(0);
    const c = holding(250, ["naoh", 15]);
    const full = holding(20, ["water", 20]);
    filter(c, full, 0);
    expect([full.volumeMl, lost(c), mol(full, "Na+")]).toEqual([20, 13.95, 0]); // 15 = 13.95 + 1 in the paper + 0.05 on the glass
  });
  it("a drop that the paper soaks up is not a spill", () => {
    const a = holding(250, ["naoh", 0.5]);
    filter(a, createVessel(20), 0);
    expect(lost(a)).toBe(0);
  });
  it("decanting into a full vessel takes nothing out", () => {
    const a = holding(250, ["naoh", 30]);
    expect(decant(a, holding(20, ["water", 20]), 0)).toBe(0);
    expect(a.volumeMl).toBe(30);
  });
  it("the funnel's tap stays closed if the lower layer will not fit", () => {
    const a = holding(250, ["water", 60], ["hexane", 20]);
    const b = createVessel(20);
    const was = structuredClone(a);
    expect(drainLowerLayer(a, b, 0)).toBeNull();
    expect([a.volumeMl, b.volumeMl]).toEqual([80, 0]);
    expect(a.species).toEqual(was.species);
    expect(a.observations.slice(-1)[0]).toMatchObject({ type: "overflow", kind: "warning" });
    expect(drainLowerLayer(a, createVessel(250), 0)!.aqueous).toBe(true);
  });
});

describe("B4 boiling and distilling", () => {
  const boil = (v: Vessel, until: number) => {
    v.heatW = 200;
    for (let t = 0; v.volumeMl > until && t < 6000; t += 0.05) step(v, data, 0.05, t);
    v.heatW = 0;
  };
  it.each(["hexane", "acetone", "etac"])("boiled %s has as much left as its volume says, and distils without going negative", (id) => {
    const a = holding(250, [id, 20]);
    const s = Object.keys(a.species).find((x) => x in sepData.liquids)!;
    boil(a, 10);
    expect(organicVolume(a, s)).toBeLessThanOrEqual(a.volumeMl + 1e-9);
    expect(organicVolume(a, s)).toBeGreaterThan(9);
    const ml = a.volumeMl;
    const b = createVessel(250);
    const r = distil(a, b, 100, 0);
    expect(a.volumeMl).toBeGreaterThanOrEqual(0);
    expect(a.volumeMl + b.volumeMl).toBeCloseTo(ml, 9);
    expect(r.collectedMl).toBeCloseTo(b.volumeMl, 9);
  });
  it("while there is water, boiling takes water and leaves everything else, as before B4", () => {
    const a = holding(250, ["water", 50], ["acetone", 20], ["naoh", 10]);
    const { "CH3COCH3(l)": acetone, "Na+": na } = a.species;
    boil(a, 40);
    expect(a.species["CH3COCH3(l)"]).toBe(acetone);
    expect(a.species["Na+"]).toBe(na);
  });
  it("distilling a mixture conserves volume and substance", () => {
    const a = holding(250, ["water", 40], ["acetone", 20], ["hexane", 10]);
    const b = createVessel(50);
    const total = (s: string) => mol(a, s) + mol(b, s);
    const was = ["CH3COCH3(l)", "C6H14(l)"].map(total);
    distil(a, b, 100, 0);
    expect(a.volumeMl + b.volumeMl).toBeCloseTo(70, 9);
    expect(b.volumeMl).toBeLessThanOrEqual(50 + 1e-9);
    ["CH3COCH3(l)", "C6H14(l)"].forEach((s, i) => expect(total(s)).toBeCloseTo(was[i], 12));
  });
});

describe("B4 the burette", () => {
  const burette = () => new Burette(instrumentSpecs.burette, seeded(9));
  it("tops up the same solution, and returns what is left of another one as waste", () => {
    const b = burette();
    expect(b.fill("naoh01")).toBe(0);
    b.run(5);
    expect(b.fill("naoh01")).toBe(0);
    expect(b.scale).toBeLessThanOrEqual(b.spec.fillStartMaxCm3);
    b.run(4);
    const left = b.remainingCm3;
    expect(left).toBeGreaterThan(5);
    expect(b.fill("kmno4")).toBe(left);
    expect(b.itemId).toBe("kmno4");
  });
  it("one refund puts back exactly what was taken", () => {
    const b = burette();
    b.fill("naoh01");
    b.run(3);
    const at = b.scale;
    b.refund(b.run(2));
    expect(b.scale).toBeCloseTo(at, 9);
  });
  it("runs dry without going past the last mark", () => {
    const b = burette();
    b.fill("naoh01");
    const all = b.remainingCm3;
    let out = 0;
    for (let i = 0; i < 200; i++) out += b.run(1);
    expect(out).toBeCloseTo(all, 9);
    expect(b.remainingCm3).toBeCloseTo(0, 9);
    expect(b.scale).toBeCloseTo(b.spec.capacityCm3, 9);
  });
  it("filling draws the same random numbers as before, so seeded sessions still match", () => {
    const set = new InstrumentSet(123);
    const other = new InstrumentSet(123);
    set.burette.fill("naoh01");
    set.burette.fill("kmno4");
    other.burette.fill("naoh01");
    other.burette.fill("naoh01");
    expect(set.burette.scale).toBe(other.burette.scale);
  });
});
