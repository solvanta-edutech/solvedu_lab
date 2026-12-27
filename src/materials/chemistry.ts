// Stage 2: chemistry, as the material ledger sees it: what each substance is made of. It works no chemistry out. What
// reacts, how far and how fast is the engine's; this only lets the ledger check that nothing was lost on the way.

import sepJson from "../data/separation.json";
import type { Item } from "../engine/types";
import { itself, type Amounts, type Domain, type Material } from "./ledger";

const LIQUIDS = sepJson.liquids as Record<string, { molarMass: number; density: number }>;

/**
 * The engine has no species for water: a vessel's volume is water, apart from its organic liquids, at 1 g for each cm³
 * (water.ts). The ledger names it, so that hydrogen and oxygen can be followed too.
 */
export const WATER = "H2O(l)";
export const STEAM = "H2O(g)";
export const WATER_G_PER_MOL = 18.015;
/** Amounts of an indicator are counted in drops, as the engine counts them. What a drop is made of is not recorded. */
export const indicator = (id: string) => `indicator:${id}`;

/** Named rather than written as a formula. */
const NAMED: Record<string, Record<string, number>> = {
  "DNPH": { C: 6, H: 6, N: 4, O: 4 }, // 2,4-dinitrophenylhydrazine
  "DNP-hydrazone": { C: 9, H: 10, N: 4, O: 4 }, // propanone 2,4-dinitrophenylhydrazone
  // These two are as recorded, with their sources, in data/chemicals_inventory.json.
  "EBT": { C: 20, H: 12, N: 3, Na: 1, O: 7, S: 1 }, // CHEM-0033, eriochrome black T
  "H2EDTA^2-": { C: 10, H: 14, N: 2, O: 8, charge: -2 }, // CHEM-0034: the disodium salt, C10H14N2Na2O8, less its two Na+
};
const ELEMENTS = new Set("H C N O S P K Na Ca Mg Fe Cu Zn Cl I Mn Al Ba Ag Pb Br F Si Cr Ni Co Hg Li Sr".split(" "));
/** These can never have one: a petroleum fraction, and a polymer. */
const MIXTURES = new Set(["kerosene", "starch"]);
const STATES: Record<string, string> = { s: "solid", l: "liquid", g: "gas", aq: "dissolved", conc: "dissolved" };

/** Atoms in a formula without its state, charge or water of crystallisation: "Ca(OH)2". Null if it is not a formula. */
function atoms(formula: string): Record<string, number> | null {
  const stack: Record<string, number>[] = [{}];
  const token = /([A-Z][a-z]?)(\d*)|(\()|\)(\d*)/y;
  let at = 0;
  while (at < formula.length) {
    token.lastIndex = at;
    const m = token.exec(formula);
    if (!m) return null;
    at = token.lastIndex;
    if (m[3]) stack.push({});
    else if (m[1]) {
      if (!ELEMENTS.has(m[1])) return null;
      const top = stack[stack.length - 1];
      top[m[1]] = (top[m[1]] ?? 0) + Number(m[2] || 1);
    } else {
      if (stack.length < 2) return null;
      const inner = stack.pop()!;
      const top = stack[stack.length - 1];
      for (const e in inner) top[e] = (top[e] ?? 0) + inner[e] * Number(m[4] || 1);
    }
  }
  return stack.length === 1 && at > 0 ? stack[0] : null;
}

/** What one mole of a species is made of: its atoms, and "charge". Null if its name is not a formula. */
export function composition(species: string): Record<string, number> | null {
  const bare = species.replace(/\((s|g|aq|l|conc)\)$/, "");
  if (NAMED[bare]) return { ...NAMED[bare] };
  let formula = bare;
  let charge = 0;
  // "SO4^2-" says its charge outright. In "Cu2+" the digit is charge, since one atom comes before it; in "HCO3-" it is atoms.
  const m = /^(.*)\^(\d*)([+-])$/.exec(bare) ?? /^([A-Z][a-z]?)(\d*)([+-])$/.exec(bare) ?? /^(.*?)()([+-])$/.exec(bare);
  if (m) {
    formula = m[1];
    charge = Number(m[2] || 1) * (m[3] === "-" ? -1 : 1);
  }
  const out: Record<string, number> = {};
  for (const part of formula.split("·")) {
    const [, times, rest] = /^(\d*)(.*)$/.exec(part)!;
    const a = atoms(rest);
    if (!a) return null;
    for (const e in a) out[e] = (out[e] ?? 0) + a[e] * Number(times || 1);
  }
  if (charge) out.charge = charge;
  return out;
}

const stateOf = (id: string) => STATES[/\((s|g|aq|l|conc)\)$/.exec(id)?.[1] ?? "aq"];

/** Every species that the engine can hold, given the data it is run with. Anything else is not chemistry's. */
export function chemistryDomain(): Domain {
  return {
    id: "chemistry",
    material(id): Material | null {
      if (id.startsWith("indicator:")) return { id, unit: "drop", state: "dissolved", parts: null, byName: "It is counted in drops. How much dye a drop has is not recorded." };
      const parts = composition(id);
      if (parts) return { id, unit: "mol", state: stateOf(id), parts, ...(id === WATER ? { inferred: "It is the volume that is not organic liquid, and the recorded amounts of those are rounded." } : {}) };
      // A name such as "kerosene(l)": what it is made of is not recorded, so it is followed as itself, in any state.
      const name = /^([A-Za-z][\w,' -]*)\((s|g|aq|l)\)$/.exec(id)?.[1];
      if (!name) return null;
      return { id, unit: "mol", state: stateOf(id), parts: { [itself(name)]: 1 }, byName: MIXTURES.has(name) ? "It is a mixture, or a polymer of no one size, so it has no one formula." : "Its formula is not recorded in the lab's data." };
    },
  };
}

/** The water in a volume of liquid that has these species in it, mol. Volumes are the engine's; a neat liquid's recorded amount is rounded, so it can come out a little off nothing. */
export function waterIn(volumeMl: number, species: Readonly<Record<string, number>>): number {
  let organic = 0;
  for (const s in LIQUIDS) if (species[s]) organic += (species[s] * LIQUIDS[s].molarMass) / LIQUIDS[s].density;
  return (volumeMl - organic) / WATER_G_PER_MOL;
}
export const isOrganicLiquid = (s: string) => s in LIQUIDS;
export const mlOfLiquid = (s: string, mol: number) => (mol * LIQUIDS[s].molarMass) / LIQUIDS[s].density;
/** The same substance as a vapour. */
export const vapourOf = (s: string) => (s === WATER ? STEAM : s.replace(/\(l\)$/, "(g)"));

/** What a measured volume of a bottled reagent holds; or, for a solid, one portion of it. */
export function contentsOf(item: Pick<Item, "dispense">, ml?: number): Amounts {
  const { volumeMl, adds } = item.dispense;
  const f = ml === undefined || !(volumeMl > 0) ? 1 : ml / volumeMl;
  const out: Amounts = {};
  for (const s in adds) out[s] = adds[s] * f;
  const water = waterIn(volumeMl * f, out);
  if (volumeMl > 0 && water) out[WATER] = water;
  return out;
}
