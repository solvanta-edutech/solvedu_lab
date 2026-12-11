// Stage 2: condition-dependent rates.
//
//   rate = base_rate × concentration × temperature × surface area × stirring
//
// Concentration (aqueous reactant product) and temperature (Arrhenius) were already
// in the engine; this stage adds particle form (powder > granules > ribbon/chips)
// and stirring, both with defaults that keep every existing JSON entry valid:
// no `form` on an item and `stirred: false` change nothing at all.

import { describe, expect, it } from "vitest";
import itemsJson from "../src/data/items.json";
import dataJson from "../src/data/reactions.json";
import { addItem, arrhenius, createVessel, fastForward, formFactor, rateConstant } from "../src/engine/chemistry";
import type { Item, ParticleForm, ReactionData, Vessel } from "../src/engine/types";

const items = itemsJson as Item[];
const data = dataJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;
const reaction = (id: string) => data.reactions.find((r) => r.id === id)!;

const MG = reaction("rxn-acid-metal-mg");

/** Mg + HCl vessel, optionally with the Mg recorded in a particle form. */
function mgVessel(form?: ParticleForm, mgMoles = 0.02): Vessel {
  const v = createVessel();
  v.volumeMl = 100;
  v.species["Mg(s)"] = mgMoles;
  v.species["H+"] = 0.5; // large excess so the Mg limits
  if (form) v.forms = { "Mg(s)": { [form]: mgMoles } };
  return v;
}

const k = (v: Vessel) => rateConstant(v, MG);

describe("stage 2: surface area (particle form)", () => {
  it("orders the forms powder > granules > ribbon = chips, with no form counting as 1", () => {
    expect(k(mgVessel("powder")) / k(mgVessel("ribbon"))).toBe(4);
    expect(k(mgVessel("granules")) / k(mgVessel("ribbon"))).toBe(2);
    expect(k(mgVessel("chips"))).toBe(k(mgVessel("ribbon")));
    // No recorded form (a solid formed in the vessel, e.g. a precipitate) counts as one lump.
    expect(formFactor(mgVessel(), MG)).toBe(1);
    expect(k(mgVessel())).toBe(k(mgVessel("ribbon")));
  });

  it("weights two forms of one solid by their amounts", () => {
    const mixed = mgVessel();
    mixed.forms = { "Mg(s)": { powder: 0.01, ribbon: 0.01 } };
    // (4 × 0.01 + 1 × 0.01) / 0.02 = 2.5
    expect(formFactor(mixed, MG)).toBeCloseTo(2.5, 12);
    const mostlyPowder = mgVessel();
    mostlyPowder.forms = { "Mg(s)": { powder: 0.019, ribbon: 0.001 } };
    expect(formFactor(mostlyPowder, MG)).toBeCloseTo((4 * 0.019 + 0.001) / 0.02, 12);
  });

  it("records the form of a solid reagent when it is added", () => {
    const v = createVessel();
    addItem(v, item("mg"), data, 0);
    addItem(v, item("caco3"), data, 0);
    addItem(v, item("na2co3"), data, 0);
    expect(v.forms).toEqual({
      "Mg(s)": { ribbon: 0.004 },
      "CaCO3(s)": { chips: 0.005 },
      "Na2CO3(s)": { powder: 0.0025 },
    });
    // The same bottle data with a powder form gives four times the surface area.
    const powder = createVessel();
    addItem(powder, { ...item("mg"), form: "powder" }, data, 0);
    expect(formFactor(powder, MG)).toBe(4);
  });

  it("forgets the form once the solid is used up, so a re-add starts fresh", () => {
    const v = mgVessel("powder", 0.001);
    let t = fastForward(v, data, 1, 0); // 4e-4 mol/tick: the Mg is gone in three ticks
    expect(v.species["Mg(s)"]).toBeCloseTo(0, 12);
    expect(v.forms?.["Mg(s)"]).toBeUndefined();
    expect(v.progress["rxn-acid-metal-mg"]).toBeCloseTo(0.001, 12);
    addItem(v, { ...item("mg"), form: "ribbon" }, data, t);
    expect(v.forms?.["Mg(s)"]).toEqual({ ribbon: 0.004 });
  });

  it("a powder reacts faster than the same mass as ribbon, tick by tick", () => {
    const powder = mgVessel("powder");
    const ribbon = mgVessel("ribbon");
    const chips = mgVessel("chips");
    for (const v of [powder, ribbon, chips]) fastForward(v, data, 2.5, 0); // 50 ticks
    const p = (v: Vessel) => v.progress["rxn-acid-metal-mg"] ?? 0;
    expect(p(ribbon)).toBeGreaterThan(0);
    expect(p(powder)).toBeGreaterThan(p(ribbon));
    // ~4× per tick, a little less over 50 ticks because the powder eats more H+.
    expect(p(powder) / p(ribbon)).toBeGreaterThan(3.7);
    expect(p(powder) / p(ribbon)).toBeLessThan(4);
    expect(p(chips)).toBe(p(ribbon)); // same factor, same inputs: bit-identical
    for (const v of [powder, ribbon, chips]) {
      expect(v.species["Mg(s)"]).toBeGreaterThanOrEqual(0);
      expect(v.species["H+"]).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("stage 2: stirring", () => {
  it("doubles the rate while the stirrer runs, and changes nothing when it is off", () => {
    const off = mgVessel("ribbon");
    const on = mgVessel("ribbon");
    on.stirred = true;
    expect(k(on)).toBe(2 * k(off));
    expect(k(mgVessel())).toBe(k(mgVessel())); // default: not stirred
    // Stirring composes with the form factor: powder + stirrer = 8× ribbon at rest.
    const powderStirred = mgVessel("powder");
    powderStirred.stirred = true;
    expect(k(powderStirred) / k(off)).toBe(8);
  });

  it("doubles the progress of a running reaction", () => {
    const off = mgVessel("ribbon");
    const on = mgVessel("ribbon");
    on.stirred = true;
    fastForward(off, data, 2.5, 0);
    fastForward(on, data, 2.5, 0);
    const ratio = (on.progress["rxn-acid-metal-mg"] ?? 0) / (off.progress["rxn-acid-metal-mg"] ?? 0);
    expect(ratio).toBeGreaterThan(1.95);
    expect(ratio).toBeLessThan(2.05);
  });
});

describe("stage 2: temperature (already in the engine, asserted here for the rate law)", () => {
  it("is about 2× per 10 °C near 25 °C for a typical activation energy", () => {
    const up = arrhenius(45, 35);
    expect(up).toBeGreaterThan(1.7); // Ea = 45 kJ/mol: ≈1.8× per 10 °C (the teaching rule
    expect(up).toBeLessThan(2.1); // says "about 2×"; the exact factor depends on Ea)
    expect(arrhenius(45, 25)).toBe(1); // the reference point
    expect(arrhenius(undefined, 65)).toBe(1); // no Ea given: temperature-independent
  });
});
