/**
 * Balanced equations for the sandbox readout, built from the reaction data itself.
 *
 * The reference product prints one equation under the species list, as "2Na+2H₂O=2NaOH+H₂↑".
 * Ours is derived from `reactants` and `products` in reactions.json, so an equation can never
 * drift away from the arithmetic the engine actually runs, and `balanceCheck` lets the tests
 * audit that data by element and by charge.
 *
 * One convention has to be honoured: the engine does not track the solvent. Water is never a
 * species in a vessel — "H+ + OH-" simply has no products — so an equation drawn from the data
 * is short of exactly the water the solvent supplies or takes away. The helpers below work out
 * that water from the element balance and put it back, rather than keeping a written-out table
 * of equations that nobody would ever check against the numbers.
 */
import type { Reaction, ReactionData, Species, Vessel } from "../engine/types";
import { parseSpecies, prettySpecies } from "./labels";

interface Tally {
  elements: Record<string, number>;
  charge: number;
  /** Species whose formula could not be read, so nothing about them can be checked. */
  unreadable: Species[];
}

function tally(side: Record<Species, number>): Tally {
  const elements: Record<string, number> = {};
  let charge = 0;
  const unreadable: Species[] = [];
  for (const [species, coeff] of Object.entries(side)) {
    const parsed = parseSpecies(species);
    if (!parsed) {
      unreadable.push(species);
      continue;
    }
    for (const [el, n] of Object.entries(parsed.elements)) elements[el] = (elements[el] ?? 0) + n * coeff;
    charge += parsed.charge * coeff;
  }
  return { elements, charge, unreadable };
}

interface Residual {
  /** Element counts: reactants minus products. */
  diff: Record<string, number>;
  /** Charge: reactants minus products. */
  charge: number;
  unreadable: Species[];
  left: Tally;
  right: Tally;
}

function residual(r: Reaction): Residual {
  const left = tally(r.reactants);
  const right = tally(r.products);
  const diff: Record<string, number> = {};
  for (const el of new Set([...Object.keys(left.elements), ...Object.keys(right.elements)])) {
    const d = (left.elements[el] ?? 0) - (right.elements[el] ?? 0);
    if (d !== 0) diff[el] = d;
  }
  return { diff, charge: left.charge - right.charge, unreadable: [...left.unreadable, ...right.unreadable], left, right };
}

/**
 * Water the solvent has to supply or carry off, in moles of reaction: positive means that many
 * H₂O belong on the product side, negative on the reactant side. Undefined when the leftover is
 * not water at all — that is a real fault in the data, not a bookkeeping convention.
 */
function solventWater(res: Residual): number | undefined {
  const keys = Object.keys(res.diff);
  if (keys.length === 0) return 0;
  if (keys.some((el) => el !== "H" && el !== "O")) return undefined;
  const o = res.diff.O ?? 0;
  const h = res.diff.H ?? 0;
  return h === 2 * o && o !== 0 ? o : undefined;
}

/** "2Na", "H₂O", "H₂↑": coefficient, formula, and the arrow a gas or a precipitate earns. */
function term(species: Species, coeff: number, product: boolean): string {
  const head = coeff === 1 ? "" : String(coeff);
  const mark = product ? (species.endsWith("(g)") ? "↑" : species.endsWith("(s)") ? "↓" : "") : "";
  // States are dropped from the equation itself: the ↑ and ↓ already say what leaves the
  // solution, and the species list above the equation carries the full formula with its state.
  return `${head}${prettySpecies(species, false)}${mark}`;
}

/** The balanced equation for a reaction, as display text: "2Na + 2H₂O → 2NaOH + H₂↑". */
export function equationText(r: Reaction): string {
  const res = residual(r);
  const water = res.unreadable.length ? undefined : solventWater(res);
  // An abbreviation such as "DNPH(aq)" cannot be laid out element by element, and neither can
  // a reaction whose leftover is not water; in both cases the data's own written equation is
  // the only honest thing to show, with its arrow tidied up.
  if (water === undefined) return r.equation.replace(/->|=>/g, "→").replace(/\s*→\s*/g, " → ");

  const left = Object.entries(r.reactants).map(([s, c]) => term(s, c, false));
  const right = Object.entries(r.products).map(([s, c]) => term(s, c, true));
  if (water > 0) right.push(term("H2O", water, true));
  if (water < 0) left.push(term("H2O", -water, false));
  return `${left.join(" + ")} → ${right.join(" + ")}`;
}

/**
 * Equations for whatever is actually reacting in this vessel now, most advanced first.
 *
 * "Reacting" is read off the engine: `progress` is the cumulative extent of each reaction in
 * this vessel, so anything above zero has run here. A reaction that has finished stays on the
 * list — it is what made the contents, and dropping it would leave the learner with a beaker of
 * products and no equation — but the order is by extent, so the busiest reaction is on top and
 * the most recently active wins a tie.
 */
export function activeEquations(v: Vessel, data: ReactionData): string[] {
  return data.reactions
    .filter((r) => (v.progress[r.id] ?? 0) > 0)
    .sort((a, b) => (v.progress[b.id] ?? 0) - (v.progress[a.id] ?? 0) || (v.activeSince[b.id] ?? 0) - (v.activeSince[a.id] ?? 0))
    .map(equationText);
}

function charge(n: number): string {
  return n === 0 ? "0" : n > 0 ? `+${n}` : String(n);
}

/**
 * Check a reaction's stoichiometry balances by element and by charge; used by the tests to
 * audit our data. The solvent water the engine leaves untracked is allowed for (see
 * `solventWater`); anything else left over, and any formula that cannot be read, is a problem.
 */
export function balanceCheck(r: Reaction): { balanced: boolean; problems: string[] } {
  const res = residual(r);
  const problems: string[] = [];
  for (const s of res.unreadable) problems.push(`${s}: the formula cannot be read, so this equation cannot be audited`);
  const water = res.unreadable.length ? undefined : solventWater(res);
  if (water === undefined && !res.unreadable.length) {
    for (const el of Object.keys(res.diff)) {
      problems.push(`${el}: ${res.left.elements[el] ?? 0} on the left, ${res.right.elements[el] ?? 0} on the right`);
    }
  }
  if (res.charge !== 0) problems.push(`charge: ${charge(res.left.charge)} on the left, ${charge(res.right.charge)} on the right`);
  return { balanced: problems.length === 0, problems };
}
