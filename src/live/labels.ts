/**
 * The live readouts pinned beside a piece on the sandbox canvas.
 *
 * The reference product (NOBOOK) pins a list of every species in the selected vessel, with
 * its amount in moles, a concentration for the ions, a pH under H⁺ and the balanced equation
 * underneath. We show the same facts from our own engine — `readings()` for temperature,
 * volume and pH, `v.species` for moles, `pressureAtm()` for a stoppered vessel — and two
 * things the reference leaves out: pH is withheld (with the reason) when the vessel holds a
 * substance the engine does not model, and species the engine only carries along are marked
 * as such. A readout nobody can check is worth less than a readout that says what it knows.
 *
 * Plain strings and plain objects only: no DOM, so this is all testable in Node.
 */
import { pH, pressureAtm, readings } from "../engine/chemistry";
import { headspaceMix } from "../engine/headspace";
import type { ReactionData, Species, Vessel } from "../engine/types";
import { activeEquations } from "./equation";
import { pretty, sci, type LabelToggles, type Piece, type PieceDef, type SpeciesLine } from "./types";

/** Everything a pinned readout needs: the lines above, the equations below. */
export interface LabelBlock {
  lines: string[];
  equations: string[];
}

/** Below this, an amount is a rounding artefact of the solver, not a substance in the beaker. */
const TRACE_MOL = 1e-12;

/** The engine treats the liquid as water (1 mL = 1 g) for heat; the weight readout agrees with it. */
const WATER_G_PER_ML = 1;

/**
 * Standard atomic weights (IUPAC), for the elements a school bench actually meets. Anything
 * outside this table makes `molarMass` return undefined: a wrong mass is worse than none,
 * and the readout says plainly when it has had to leave a substance out.
 */
const ATOMIC_WEIGHT: Record<string, number> = {
  H: 1.008, He: 4.0026, Li: 6.94, Be: 9.0122, B: 10.81, C: 12.011, N: 14.007, O: 15.999,
  F: 18.998, Ne: 20.18, Na: 22.99, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974, S: 32.06,
  Cl: 35.45, Ar: 39.95, K: 39.098, Ca: 40.078, Sc: 44.956, Ti: 47.867, V: 50.942, Cr: 51.996,
  Mn: 54.938, Fe: 55.845, Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38, Ga: 69.723,
  Ge: 72.63, As: 74.922, Se: 78.971, Br: 79.904, Kr: 83.798, Rb: 85.468, Sr: 87.62,
  Y: 88.906, Zr: 91.224, Nb: 92.906, Mo: 95.95, Ag: 107.868, Cd: 112.414, In: 114.818,
  Sn: 118.71, Sb: 121.76, Te: 127.6, I: 126.904, Xe: 131.293, Cs: 132.905, Ba: 137.327,
  W: 183.84, Pt: 195.084, Au: 196.967, Hg: 200.592, Tl: 204.38, Pb: 207.2, Bi: 208.98,
  U: 238.029,
};

/** State tags the engine hangs on a formula; they say where the substance is, not what it is. */
const STATE_TAGS = ["(s)", "(l)", "(g)", "(aq)", "(conc)"];

/** A formula broken into its elements and its charge. */
export interface ParsedSpecies {
  elements: Record<string, number>;
  /** Net charge in units of e: +2 for Mg2+, −2 for SO4^2-. */
  charge: number;
}

function stripState(species: string): string {
  for (const tag of STATE_TAGS) if (species.endsWith(tag)) return species.slice(0, -tag.length);
  return species;
}

/**
 * Split the charge off a formula. The data writes it two ways: a caret for polyatomic ions
 * ("SO4^2-", "CO3^2-") and a bare digit for monatomic cations ("Mg2+", "Fe3+"). Without the
 * caret the digit is ambiguous — in "NH4+" it is a subscript, in "Mg2+" it is the charge — so
 * a bare digit counts as the charge only when what comes before it is a single element symbol.
 */
function splitCharge(body: string): { formula: string; charge: number } | undefined {
  const caret = /\^(\d*)([+-])$/.exec(body);
  if (caret) {
    const n = caret[1] ? Number(caret[1]) : 1;
    return { formula: body.slice(0, caret.index), charge: caret[2] === "+" ? n : -n };
  }
  const bare = /([+-])$/.exec(body);
  if (!bare) return { formula: body, charge: 0 };
  const head = body.slice(0, bare.index);
  const sign = bare[1] === "+" ? 1 : -1;
  const monatomic = /^([A-Z][a-z]?)(\d+)$/.exec(head);
  if (monatomic) return { formula: monatomic[1], charge: sign * Number(monatomic[2]) };
  return { formula: head, charge: sign };
}

/** Count the elements in a bracketed formula such as "(NH4)2Fe(SO4)2". */
function countElements(formula: string): Record<string, number> | undefined {
  if (!formula) return undefined;
  const stack: Record<string, number>[] = [{}];
  let i = 0;
  while (i < formula.length) {
    const c = formula[i];
    if (c === "(" || c === "[") {
      stack.push({});
      i += 1;
      continue;
    }
    if (c === ")" || c === "]") {
      const group = stack.pop();
      if (!group || stack.length === 0) return undefined; // unbalanced brackets
      i += 1;
      const mult = /^\d+/.exec(formula.slice(i));
      const n = mult ? Number(mult[0]) : 1;
      if (mult) i += mult[0].length;
      const into = stack[stack.length - 1];
      for (const [el, k] of Object.entries(group)) into[el] = (into[el] ?? 0) + k * n;
      continue;
    }
    const sym = /^[A-Z][a-z]?/.exec(formula.slice(i));
    if (!sym || !(sym[0] in ATOMIC_WEIGHT)) return undefined; // a word, an abbreviation, or a typo
    i += sym[0].length;
    const digits = /^\d+/.exec(formula.slice(i));
    const n = digits ? Number(digits[0]) : 1;
    if (digits) i += digits[0].length;
    const top = stack[stack.length - 1];
    top[sym[0]] = (top[sym[0]] ?? 0) + n;
    continue;
  }
  if (stack.length !== 1) return undefined;
  return stack[0];
}

/**
 * Read a species name — state tag, charge, hydrate dot and brackets — into elements and charge.
 * Returns undefined for anything it cannot read (an abbreviation such as "DNPH(aq)", a word
 * such as "starch(aq)", a typo), so callers can say so instead of inventing a number.
 */
export function parseSpecies(species: Species): ParsedSpecies | undefined {
  const trimmed = species.trim();
  if (!trimmed) return undefined;
  const split = splitCharge(stripState(trimmed));
  if (!split) return undefined;
  const elements: Record<string, number> = {};
  // "H2C2O4·2H2O" — a hydrate is written as parts joined by a middot, each with its own multiplier.
  for (const raw of split.formula.split(/[·*]/)) {
    const lead = /^\d+/.exec(raw);
    const mult = lead ? Number(lead[0]) : 1;
    const counts = countElements(lead ? raw.slice(lead[0].length) : raw);
    if (!counts) return undefined;
    for (const [el, n] of Object.entries(counts)) elements[el] = (elements[el] ?? 0) + n * mult;
  }
  if (Object.keys(elements).length === 0) return undefined;
  return { elements, charge: split.charge };
}

/**
 * Formula mass in g/mol, parsed from the formula itself, or undefined when the formula cannot
 * be read. The mass of the electrons an ion has gained or lost is ignored (about 0.0005 g/mol).
 */
export function molarMass(species: Species): number | undefined {
  const parsed = parseSpecies(species);
  if (!parsed) return undefined;
  let m = 0;
  for (const [el, n] of Object.entries(parsed.elements)) m += ATOMIC_WEIGHT[el] * n;
  return m;
}

/**
 * A species as the readout shows it: "SO4^2-" → SO₄²⁻, "Mg2+" → Mg²⁺, "Mg(s)" → Mg(s).
 * The bare charge digit of a monatomic cation is rewritten in caret form first, or `pretty`
 * would print Mg₂⁺ — a subscript two — for what the data means as a charge of 2+.
 */
export function prettySpecies(species: Species, keepState = true): string {
  const body = keepState ? species : stripState(species);
  const monatomic = /^([A-Z][a-z]?)(\d+)([+-])((?:\([a-z]+\))?)$/.exec(body);
  const canonical = monatomic ? `${monatomic[1]}^${monatomic[2]}${monatomic[3]}${monatomic[4]}` : body;
  return pretty(canonical);
}

/** Amounts and concentrations: scientific notation outside 0.01 … 1000, plain decimals inside it. */
/** Gases that are in any open water simply because air is: not reagents, never "unmodelled". */
const AIR_GASES = ["O2(g)", "N2(g)"];

/** Moles of water in the vessel's liquid, taking its whole volume at 1.00 g/cm³ (the solutes' own share is small on a school bench). */
function waterMoles(v: Vessel): number {
  return (v.volumeMl * 1.0) / 18.015;
}

function num(x: number): string {
  if (!Number.isFinite(x)) return "—";
  if (x === 0) return "0";
  const a = Math.abs(x);
  if (a < 0.01 || a > 1000) return sci(x);
  return String(Number(x.toPrecision(4)));
}

/** A gas or a pure liquid phase has no concentration in the solution; everything else does. */
function isDissolved(species: Species, data: ReactionData): boolean {
  if (species.endsWith("(s)") || species.endsWith("(g)")) return false;
  // Belt and braces: a precipitate never gets a concentration even if its formula lost its (s).
  return !(data.precipitates ?? []).some((p) => p.species === species);
}

/**
 * Everything in the vessel, biggest amount first, with trace amounts dropped. Gas trapped by a
 * stopper is in the vessel too, so it is listed with the rest; gas from an open vessel has gone
 * into the room and is not. Concentration is only given to what is dissolved in the liquid.
 */
export function speciesLines(v: Vessel, data: ReactionData): SpeciesLine[] {
  const litres = v.volumeMl / 1000;
  const totals = new Map<Species, number>();
  for (const [s, n] of Object.entries(v.species)) if (n > TRACE_MOL) totals.set(s, n);
  for (const [s, n] of Object.entries(v.headGas)) if (n > TRACE_MOL) totals.set(s, (totals.get(s) ?? 0) + n);

  const lines: SpeciesLine[] = [];
  for (const [species, moles] of totals) {
    const line: SpeciesLine = { species, label: prettySpecies(species), moles };
    if (litres > 0 && isDissolved(species, data)) line.concMolL = moles / litres;
    lines.push(line);
  }
  // Biggest first, as the reference does; equal amounts fall back to the formula so the
  // order never flickers between two redraws of the same vessel.
  lines.sort((a, b) => b.moles - a.moles || a.species.localeCompare(b.species));
  return lines;
}

/**
 * Mass of the contents in grams. The liquid is weighed as water at 1 g/cm³ — the engine's own
 * approximation — and the dissolved solutes and solids are added on top, which is right to
 * about a percent at school dilutions. A species written as a pure liquid phase ("(l)") is
 * already part of that volume, so weighing its moles as well would count it twice.
 */
export function contentsMassG(v: Vessel): number {
  let grams = v.volumeMl * WATER_G_PER_ML;
  for (const [s, n] of Object.entries(v.species)) {
    if (!(n > TRACE_MOL) || s.endsWith("(l)")) continue;
    const m = molarMass(s);
    if (m !== undefined) grams += n * m;
  }
  for (const [s, n] of Object.entries(v.headGas)) {
    if (!(n > TRACE_MOL)) continue;
    const m = molarMass(s);
    if (m !== undefined) grams += n * m;
  }
  return grams;
}

/** Species the weight leaves out, because their formula cannot be read. */
function unweighable(v: Vessel): Species[] {
  const out: Species[] = [];
  for (const [s, n] of Object.entries(v.species)) {
    if (n > TRACE_MOL && !s.endsWith("(l)") && molarMass(s) === undefined) out.push(s);
  }
  return out;
}

/** Fraction of a solid that has sunk to the bottom (the engine tracks it in `settled`). */
function settledNote(v: Vessel, species: Species, moles: number): string {
  const sunk = Math.min(v.settled[species] ?? 0, moles);
  if (!(sunk > TRACE_MOL)) return "";
  return sunk >= moles * 0.99 ? " · settled" : " · settling";
}

/** One species, as one line: formula, then whichever of amount and concentration is switched on. */
function speciesText(v: Vessel, line: SpeciesLine, toggles: LabelToggles): string {
  const parts: string[] = [line.label];
  if (toggles.amount) parts.push(`amount: ${num(line.moles)} mol`);
  if (toggles.concentration && line.concMolL !== undefined) parts.push(`conc: ${num(line.concMolL)} mol/L`);
  let text = parts.join(" · ");
  if (line.species.endsWith("(s)")) text += settledNote(v, line.species, line.moles);
  if ((v.headGas[line.species] ?? 0) > TRACE_MOL) text += " · in the headspace";
  return text;
}

/**
 * Species the engine is only carrying: a spectator takes no part in any of these reactions,
 * and a species that appears in no reaction at all has no chemistry behind it yet. Saying so
 * is the honest version of the reference's bare list — the numbers are real, the chemistry
 * attached to them may be nothing.
 */
function carriedNotes(lines: SpeciesLine[], data: ReactionData): string[] {
  const spectators: string[] = [];
  const unmodelled: string[] = [];
  for (const line of lines) {
    // Dissolved air is there because the water was open to the room, not because it was added.
    if (AIR_GASES.includes(line.species)) continue;
    if (data.spectators.includes(line.species)) {
      spectators.push(line.label);
      continue;
    }
    const inAnyReaction = data.reactions.some((r) => line.species in r.reactants || line.species in r.products);
    if (!inAnyReaction) unmodelled.push(line.label);
  }
  const notes: string[] = [];
  if (spectators.length) notes.push(`Spectators, taking no part here: ${spectators.join(", ")}.`);
  if (unmodelled.length) notes.push(`No reactions modelled for ${unmodelled.join(", ")}: shown as added.`);
  return notes;
}

/**
 * The whole readout for one piece. Only vessels have anything to show; a bottle, a tool or a
 * burner gets an empty block, so the canvas can ask for every piece without checking first.
 */
export function labelBlock(piece: Piece, def: PieceDef, data: ReactionData): LabelBlock {
  const v = piece.vessel;
  const lines: string[] = [];
  if (!v || def.kind !== "vessel") return { lines, equations: [] };
  if (piece.broken) return { lines: ["Broken: it holds nothing."], equations: [] };

  const t = piece.labels;
  const r = readings(v, data);
  if (t.volume) lines.push(`${r.volumeMl.toFixed(1)} cm³`);
  if (t.temperature) lines.push(`${r.tempC.toFixed(1)} °C${r.boiling ? " (boiling)" : ""}`);
  // Weight reads like a balance: a tenth of a gram, until the contents are too light for that.
  if (t.weight) {
    const g = contentsMassG(v);
    lines.push(`${g >= 0.1 ? g.toFixed(1) : num(g)} g`);
  }

  // Our engine models the pressure in a stoppered vessel and the reference does not, so the
  // line is always shown while the stopper is in: it is the reason the stopper pops.
  const atm = pressureAtm(v);
  if (atm !== undefined) lines.push(`${atm.toFixed(2)} atm (stoppered)`);

  // What fills the space above the liquid: the gas a reaction gave off, as a share of that space
  // (the rest is room air). This is what a splint or limewater test actually meets.
  const mix = headspaceMix(v);
  const above = Object.entries(mix.gases).filter(([, f]) => f >= 0.01).sort((a, b) => b[1] - a[1]);
  if (above.length) lines.push(`Above the liquid: ${above.map(([g, f]) => `${prettySpecies(g)} ${Math.round(f * 100)} %`).join(", ")}${mix.air > 0.01 ? `, air ${Math.round(mix.air * 100)} %` : ""}`);

  if (t.pH) {
    const p = pH(v);
    if (Number.isFinite(p)) lines.push(`pH ${p.toFixed(2)}`);
    else if (v.unmodelled.length) lines.push(`pH withheld: ${v.unmodelled.join(", ")} not modelled yet.`);
    else lines.push("pH withheld: no liquid to measure.");
  }

  const notes: string[] = [];
  if (t.amount || t.concentration) {
    const species = speciesLines(v, data);
    // The solvent itself, as a real simulator lists it. The engine does not track water as a
    // species, so this is the water in the solution, taken as the volume at 1.00 g/cm³; for the
    // dilute solutions on a school bench that is good to about 1 %.
    const waterMol = r.hasLiquid ? waterMoles(v) : 0;
    if (t.amount && waterMol > 0) lines.push(`H₂O(l) · amount: ${num(waterMol)} mol · the solvent`);
    for (const line of species) lines.push(speciesText(v, line, t));
    if (!species.length && !(waterMol > 0)) lines.push("Empty.");
    notes.push(...carriedNotes(species, data));
    if (species.some((l) => AIR_GASES.includes(l.species))) notes.push("O₂ and N₂ are air dissolved in the water (Henry's law).");
  }
  if (t.weight) {
    const left = unweighable(v);
    if (left.length) notes.push(`Weight leaves out ${left.map((s) => prettySpecies(s)).join(", ")}: no formula mass.`);
  }
  lines.push(...notes);

  return { lines, equations: t.equation ? activeEquations(v, data) : [] };
}

/** The collapsed one-liner for the inspector: "48.0 cm³ · 25.0 °C · pH 12.83". */
export function summaryLine(v: Vessel, data: ReactionData): string {
  const r = readings(v, data);
  const species = speciesLines(v, data);
  if (!r.hasLiquid && !species.length) return "empty";
  const parts = [`${r.volumeMl.toFixed(1)} cm³`, `${r.tempC.toFixed(1)} °C${r.boiling ? " (boiling)" : ""}`];
  if (Number.isFinite(r.pH)) parts.push(`pH ${r.pH.toFixed(2)}`);
  else if (v.unmodelled.length) parts.push("pH withheld");
  const atm = pressureAtm(v);
  if (atm !== undefined) parts.push(`${atm.toFixed(2)} atm`);
  return parts.join(" · ");
}
