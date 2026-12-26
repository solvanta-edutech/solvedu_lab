// How much water a vessel holds. The engine keeps no species for water: a vessel's volume is water, and what is
// dissolved in it, except for the organic liquids. Every reaction in reactions.json happens in water, so a vessel
// that holds none has nothing for them to happen in.

import sepJson from "../data/separation.json";
import type { Reaction, Vessel } from "./types";

const LIQUIDS = sepJson.liquids as Record<string, { molarMass: number; density: number }>;
const WATER_G_PER_MOL = 18.015;

/**
 * Reagent amounts are recorded to 0.001 mol in a 5 cm³ dose, so to within 0.0001 mol in each cm³. A little of a
 * neat organic liquid's volume is therefore not accounted for by its amount. That is rounding, and not water.
 */
const ROUNDING_MOL_PER_ML = 1e-4;

/** The water in a vessel, cm³. None, if what is left over is no more than the rounding of the organic liquids in it. */
export function freeWaterMl(v: Pick<Vessel, "volumeMl" | "species">): number {
  let organic = 0;
  let doubt = 0;
  for (const s in LIQUIDS) {
    const n = v.species[s];
    if (!(n > 0)) continue;
    const mlPerMol = LIQUIDS[s].molarMass / LIQUIDS[s].density;
    organic += n * mlPerMol;
    doubt += n * mlPerMol * ROUNDING_MOL_PER_ML * mlPerMol;
  }
  const water = v.volumeMl - organic;
  return water > doubt ? water : 0;
}

const needs = new WeakMap<Reaction, number>();
/** Moles of water that a reaction uses, from the left of its equation. The amounts in `reactants` leave water out. */
export function waterUsedBy(r: Reaction): number {
  let n = needs.get(r);
  if (n === undefined) {
    const water = r.equation.split("->")[0].split(" + ").map((x) => /^(\d*)H2O$/.exec(x.trim())).find((m) => m);
    needs.set(r, (n = water ? Number(water[1] || 1) : 0));
  }
  return n;
}

/**
 * How far a reaction can go on the water that is there, mol: none without water, and no further than its water lasts
 * if it uses any. The volume does not fall as water is used, so what this reaction has already used is taken off.
 */
export function extentWaterAllows(v: Vessel, r: Reaction, waterMl: number): number {
  if (!(waterMl > 0)) return 0;
  const each = waterUsedBy(r);
  return each ? Math.max(0, waterMl / WATER_G_PER_MOL / each - (v.progress[r.id] ?? 0)) : Infinity;
}

/** Organic liquids in a vessel, a drop or more of each. */
export function organicsIn(v: Pick<Vessel, "species">): string[] {
  return Object.keys(LIQUIDS).filter((s) => ((v.species[s] ?? 0) * LIQUIDS[s].molarMass) / LIQUIDS[s].density >= 0.05);
}
