import { describe, expect, it } from "vitest";
import itemsJson from "../src/data/items.json";
import dataJson from "../src/data/reactions.json";
import { addVolume, createVessel, pH } from "../src/engine/chemistry";
import type { Item, ReactionData } from "../src/engine/types";
import { AIR_MOLAR_MASS, degassedOnWarming, dissolvedAir, seedDissolvedAir, waterVapourKPa } from "../src/live/air";

const items = itemsJson as Item[];
const data = dataJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;

/** mol in one litre, i.e. mol/L, since dissolvedAir reports moles for the volume given. */
const perLitre = (tempC: number) => dissolvedAir(1000, tempC);

/** Litre of water with that volume on the vessel, so degassing has something to work on. */
function waterVessel(ml: number, tempC = 25) {
  const v = createVessel(Math.max(250, ml * 2));
  addVolume(v, item("water"), ml, data, 0);
  seedDissolvedAir(v, ml, tempC);
  return v;
}

describe("sandbox dissolved air (Henry's law)", () => {
  it("matches the accepted dissolved O2 and N2 of air-saturated water at 25 C", () => {
    const c = perLitre(25);
    // Accepted figures for fresh water in equilibrium with air at ~101 kPa, 25 C:
    // O2 about 2.6e-4 mol/L (8.3 mg/L), N2 about 5.0e-4 mol/L (14 mg/L).
    expect(c["O2(g)"]).toBeGreaterThan(2.6e-4 * 0.9);
    expect(c["O2(g)"]).toBeLessThan(2.6e-4 * 1.1);
    expect(c["N2(g)"]).toBeGreaterThan(5.0e-4 * 0.9);
    expect(c["N2(g)"]).toBeLessThan(5.0e-4 * 1.1);

    // …and the same thing expressed the way a water-quality table does.
    const o2mg = c["O2(g)"] * AIR_MOLAR_MASS["O2(g)"] * 1000;
    const n2mg = c["N2(g)"] * AIR_MOLAR_MASS["N2(g)"] * 1000;
    expect(o2mg).toBeGreaterThan(8.3 * 0.9);
    expect(o2mg).toBeLessThan(8.3 * 1.1);
    expect(n2mg).toBeGreaterThan(14 * 0.9);
    expect(n2mg).toBeLessThan(14 * 1.1);

    // Nitrogen dominates in moles even though it is the less soluble gas: there is far more of
    // it in the air. (Per unit partial pressure, O2 is about twice as soluble.)
    expect(c["N2(g)"]).toBeGreaterThan(c["O2(g)"]);
  });

  it("falls as the water warms, which is why bubbles form inside a heating beaker", () => {
    const temps = [5, 15, 25, 40, 60, 80];
    const o2 = temps.map((t) => perLitre(t)["O2(g)"]);
    const n2 = temps.map((t) => perLitre(t)["N2(g)"]);
    for (let i = 1; i < temps.length; i++) {
      expect(o2[i]).toBeLessThan(o2[i - 1]);
      expect(n2[i]).toBeLessThan(n2[i - 1]);
    }
    // Cold water holds appreciably more: the 5 C / 80 C ratio is a factor of several, not a few %.
    expect(o2[0] / o2[o2.length - 1]).toBeGreaterThan(3);
    // At the boiling point the water vapour has displaced the air completely.
    expect(perLitre(100)["O2(g)"]).toBeCloseTo(0, 9);
    expect(waterVapourKPa(25)).toBeCloseTo(3.17, 2);
  });

  it("scales with volume and is zero for no water", () => {
    const a = dissolvedAir(50, 25);
    const b = dissolvedAir(100, 25);
    expect(b["O2(g)"]).toBeCloseTo(a["O2(g)"] * 2, 12);
    expect(b["N2(g)"]).toBeCloseTo(a["N2(g)"] * 2, 12);
    expect(dissolvedAir(0, 25)["O2(g)"]).toBe(0);
    expect(dissolvedAir(-5, 25)["N2(g)"]).toBe(0);
  });

  it("seeds a real engine Vessel, scales with the volume poured, and leaves pH alone", () => {
    const v = createVessel(250);
    addVolume(v, item("water"), 50, data, 0);
    expect(pH(v)).toBeCloseTo(7, 6);
    expect(v.species["O2(g)"] ?? 0).toBe(0);

    seedDissolvedAir(v, 50);
    const expected = dissolvedAir(50, 25);
    expect(v.species["O2(g)"]).toBeCloseTo(expected["O2(g)"], 12);
    expect(v.species["N2(g)"]).toBeCloseTo(expected["N2(g)"], 12);

    // Dissolved O2 and N2 are neutral: the readout gains two species and the pH does not move.
    expect(pH(v)).toBeCloseTo(7, 6);
    expect(v.unmodelled).toEqual([]);
    expect(v.observations.filter((o) => o.kind === "warning")).toEqual([]);

    // Twice the water, twice the dissolved gas — and a second pour adds to the first.
    const big = createVessel(500);
    addVolume(big, item("water"), 100, data, 0);
    seedDissolvedAir(big, 100);
    expect(big.species["O2(g)"]).toBeCloseTo(v.species["O2(g)"] * 2, 12);

    seedDissolvedAir(v, 50);
    expect(v.species["O2(g)"]).toBeCloseTo(big.species["O2(g)"], 12);
    expect(pH(v)).toBeCloseTo(7, 6);
  });

  it("drives gas off when warmed and nothing when cooled", () => {
    const v = waterVessel(100, 25);
    const out = degassedOnWarming(v, 25, 80);
    expect(out["O2(g)"]).toBeGreaterThan(0);
    expect(out["N2(g)"]).toBeGreaterThan(0);
    // Most of the dissolved air comes out over that range, but never more than is in there.
    expect(out["O2(g)"]).toBeLessThanOrEqual(v.species["O2(g)"]);
    expect(out["O2(g)"]).toBeGreaterThan(v.species["O2(g)"] * 0.5);

    // Cooling: no re-dissolving is modelled, so zero rather than a made-up uptake.
    expect(degassedOnWarming(v, 80, 25)["O2(g)"]).toBe(0);
    expect(degassedOnWarming(v, 80, 25)["N2(g)"]).toBe(0);
    expect(degassedOnWarming(v, 25, 25)["O2(g)"]).toBe(0);

    // An empty vessel, and one that was never seeded, give nothing away.
    expect(degassedOnWarming(createVessel(), 25, 80)["O2(g)"]).toBe(0);
    const unseeded = createVessel(250);
    addVolume(unseeded, item("water"), 100, data, 0);
    expect(degassedOnWarming(unseeded, 25, 80)["N2(g)"]).toBe(0);

    // Warming further always drives off at least as much as warming less.
    const near = degassedOnWarming(v, 25, 40);
    expect(near["O2(g)"]).toBeGreaterThan(0);
    expect(near["O2(g)"]).toBeLessThan(out["O2(g)"]);
  });
});
