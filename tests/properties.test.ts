// Stage 1: property tests over every reaction in reactions.json.
//
// 1. Every species a reaction touches has a known composition (formula + charge).
// 2. Stoichiometry conserves atoms and charge — modulo H2O, which the engine deliberately does
//    not track as a species (it is the solvent, the water of crystallisation, the
//    condensation by-product of several entries, and what sodium reacts with).
// 3. Every written equation balances chemically (the prose equation of Brady's test is skipped
//    by id, and only that one).
// 4. Driving any reaction in isolation for 400 ticks: no amount ever goes negative, progress is
//    monotone, and consumption/formation equals progress exactly (the engine's core invariant).
//
// The composition table lives here, in the test: chemistry data stays in JSON, but nothing in
// the engine needs to know formulas. If reactions.json gains a species that is not in this
// table, these tests fail on purpose, so the teacher data edit comes with a composition.

import { describe, expect, it } from "vitest";
import dataJson from "../src/data/reactions.json";
import { createVessel, step } from "../src/engine/chemistry";
import type { ReactionData } from "../src/engine/types";

const data = dataJson as unknown as ReactionData;

/* ----------------------------- composition ----------------------------- */

const ELEMENTS = new Set([
  "H", "C", "N", "O", "S", "P", "K", "Na", "Ca", "Mg", "Fe", "Cu", "Zn",
  "Cl", "I", "Mn", "Al", "Ba", "Ag", "Pb", "Br", "F", "Si", "Cr", "Ni", "Co",
]);

/** Species that are names, not formulas — written out for the teacher's data. */
const OVERRIDE: Record<string, { els: Record<string, number>; charge: number }> = {
  // 2,4-dinitrophenylhydrazine, C6H6N4O4 (Mr 198.14)
  "DNPH(aq)": { els: { C: 6, H: 6, N: 4, O: 4 }, charge: 0 },
  // Acetone 2,4-dinitrophenylhydrazone, C9H10N4O4 (Mr 238.24)
  "DNP-hydrazone(s)": { els: { C: 9, H: 10, N: 4, O: 4 }, charge: 0 },
};

/** Parse a plain formula ("Ca(OH)2", "SO4") — no state, no charge, no hydrate dot. */
function parseFormula(src: string): Record<string, number> | null {
  let i = 0;
  const num = (): number => {
    let n = 0;
    const start = i;
    while (i < src.length && src[i] >= "0" && src[i] <= "9") n = n * 10 + (src.charCodeAt(i++) - 48);
    return i > start ? n : 0;
  };
  const read = (close: string | null): Record<string, number> | null => {
    const out: Record<string, number> = {};
    while (i < src.length && src[i] !== close) {
      const ch = src[i];
      if (ch === "(") {
        i++;
        const inner = read(")");
        if (!inner || src[i] !== ")") return null;
        i++;
        const n = num() || 1;
        for (const [k, v] of Object.entries(inner)) out[k] = (out[k] ?? 0) + v * n;
      } else if (ch >= "A" && ch <= "Z") {
        const start = i++;
        while (i < src.length && src[i] >= "a" && src[i] <= "z") i++;
        const sym = src.slice(start, i);
        if (!ELEMENTS.has(sym)) return null; // "EDTA", "kerosene"… not a formula
        out[sym] = (out[sym] ?? 0) + (num() || 1);
      } else return null;
    }
    return out;
  };
  const out = read(null);
  return out && i === src.length ? out : null;
}

/** Composition of a species key as used in reactions.json ("Cu2+", "H2C2O4·2H2O(s)", …). */
function speciesComposition(species: string): { els: Record<string, number>; charge: number } | null {
  const ov = OVERRIDE[species];
  if (ov) return ov;
  let s = species.replace(/\((s|g|aq|l|conc)\)$/, ""); // physical state
  let charge = 0;
  // Charge: "Cu2+", "MnO4-", "SO4^2-". Digits before a bare sign belong to the charge only when
  // they look like one (1–3: the charges school chemistry uses); otherwise they are formula
  // digits ("MnO4-" is MnO4 with charge −1, not MnO with charge −4). The caret form is explicit.
  const caret = s.match(/^(.*)\^(\d*)([+-])$/);
  if (caret) {
    s = caret[1];
    charge = (caret[2] ? parseInt(caret[2], 10) : 1) * (caret[3] === "-" ? -1 : 1);
  } else if (/[+-]$/.test(s)) {
    const sign = s.endsWith("-") ? -1 : 1;
    const rest = s.slice(0, -1);
    const digits = rest.match(/^(.*?)(\d+)$/);
    const digitCharge = digits ? parseInt(digits[2], 10) : 0;
    if (digitCharge >= 1 && digitCharge <= 3 && digits && parseFormula(digits[1])) {
      s = digits[1];
      charge = digitCharge * sign;
    } else {
      s = rest;
      charge = sign;
    }
  }
  const els: Record<string, number> = {};
  for (const part of s.split("\u00B7")) {
    // hydrates: "H2C2O4·2H2O" = oxalic acid dihydrate
    const mm = part.match(/^(\d*)(.*)$/)!;
    const mult = mm[1] ? parseInt(mm[1], 10) : 1;
    const parsed = parseFormula(mm[2]);
    if (!parsed) return null;
    for (const [k, v] of Object.entries(parsed)) els[k] = (els[k] ?? 0) + v * mult;
  }
  return { els, charge };
}

interface Side {
  els: Record<string, number>;
  charge: number;
}

function zero(): Side {
  return { els: {}, charge: 0 };
}

function addSide(acc: Side, rec: Record<string, number>, sign: number): string | null {
  for (const [s, c] of Object.entries(rec)) {
    const comp = speciesComposition(s);
    if (!comp) return s;
    for (const [e, n] of Object.entries(comp.els)) acc.els[e] = (acc.els[e] ?? 0) + sign * c * n;
    acc.charge += sign * c * comp.charge;
  }
  return null;
}

/** Parse "A + 2B -> C + D" into element/charge sums per side; null if any token is not a formula. */
function parseEquation(eq: string): { lhs: Side; rhs: Side } | null {
  const parts = eq.split("->");
  if (parts.length !== 2) return null;
  const side = (text: string): Side | null => {
    const acc = zero();
    for (const tok of text.trim().split(/\s+\+\s+/)) {
      const mm = tok.match(/^(\d*)(.*)$/)!;
      const comp = speciesComposition(mm[2]);
      if (!comp) return null;
      const coef = mm[1] ? parseInt(mm[1], 10) : 1;
      for (const [e, n] of Object.entries(comp.els)) acc.els[e] = (acc.els[e] ?? 0) + coef * n;
      acc.charge += coef * comp.charge;
    }
    return acc;
  };
  const lhs = side(parts[0]);
  const rhs = side(parts[1]);
  return lhs && rhs ? { lhs, rhs } : null;
}

/** Reactions whose equation text is prose, not a parseable formula string. */
const PROSE_EQUATIONS = new Set(["rxn-brady-carbonyl"]); // "R2C=O + 2,4-DNPH -> …"

/* ------------------------------ tests ---------------------------------- */

const allSpecies = new Set<string>();
for (const r of data.reactions) {
  for (const s of [...Object.keys(r.reactants), ...Object.keys(r.products)]) allSpecies.add(s);
}

describe("property: composition", () => {
  it("every species used by a reaction has a known composition", () => {
    const missing = [...allSpecies].filter((s) => speciesComposition(s) === null);
    expect(missing).toEqual([]);
  });
});

describe("property: stoichiometry", () => {
  it("conserves atoms and charge, modulo the water the engine does not track", () => {
    for (const r of data.reactions) {
      const diff = zero();
      const miss1 = addSide(diff, r.reactants, +1);
      const miss2 = addSide(diff, r.products, -1);
      expect(`${miss1 ?? ""}${miss2 ?? ""}`).toBe(""); // covered by the test above
      // Charge must balance exactly.
      expect(`${r.id}: charge ${diff.charge}`).toBe(`${r.id}: charge 0`);
      // Every element balances exactly except H and O, which may differ only as H2O (k >= 0).
      for (const [e, n] of Object.entries(diff.els)) {
        if (e === "H" || e === "O") continue;
        expect(`${r.id}: ${e} ${n}`).toBe(`${r.id}: ${e} 0`);
      }
      const h = diff.els["H"] ?? 0;
      const o = diff.els["O"] ?? 0;
      // Water is the solvent: a reaction may make it (o > 0) or use it up (o < 0, e.g. sodium and
      // water); either way the untracked difference must be whole H2O units.
      expect(`${r.id}: water H ${h}`).toBe(`${r.id}: water H ${2 * o}`);
    }
  });

  it("every written equation balances chemically", () => {
    for (const r of data.reactions) {
      const parsed = parseEquation(r.equation);
      if (!parsed) {
        // Only the documented prose equations may be unparseable.
        expect(PROSE_EQUATIONS.has(r.id)).toBe(true);
        continue;
      }
      expect(PROSE_EQUATIONS.has(r.id)).toBe(false); // parseable ones are not on the skip list
      const diff = zero();
      for (const [e, n] of Object.entries(parsed.lhs.els)) diff.els[e] = (diff.els[e] ?? 0) + n;
      for (const [e, n] of Object.entries(parsed.rhs.els)) diff.els[e] = (diff.els[e] ?? 0) - n;
      diff.charge = parsed.lhs.charge - parsed.rhs.charge;
      expect(`${r.id}: charge ${diff.charge}`).toBe(`${r.id}: charge 0`);
      // Same rule as the JSON check: everything balances exactly except water, which the
      // engine does not track (e.g. "H2C2O4·2H2O(s) -> H2C2O4(aq)" leaves the2 H2O implicit).
      for (const [e, n] of Object.entries(diff.els)) {
        if (e === "H" || e === "O") continue;
        expect(`${r.id}: ${e} ${n}`).toBe(`${r.id}: ${e} 0`);
      }
      const h = diff.els["H"] ?? 0;
      const o = diff.els["O"] ?? 0;
      expect(`${r.id}: water H ${h}`).toBe(`${r.id}: water H ${2 * o}`);
    }
  });
});

/** Assert |actual − expected| < 1e−9, naming the reaction and species on failure. */
function near(actual: number, expected: number, what: string) {
  if (!(Math.abs(actual - expected) < 1e-9)) throw new Error(`${what}: expected ${expected}, got ${actual}`);
}

describe("property: driving any reaction in isolation", () => {
  const carbonateFamily = new Set(data.carbonate?.species ?? []);

  for (const r of data.reactions) {
    it(`${r.id}: amounts stay non-negative and change exactly with progress`, () => {
      const v = createVessel(250);
      v.volumeMl = 100;
      const initial: Record<string, number> = {};
      for (const [s, c] of Object.entries(r.reactants)) {
        initial[s] = c * 0.05;
        v.species[s] = initial[s];
      }
      const gasSeen: Record<string, number> = {};
      let t = 0;
      let prev = 0;
      for (let i = 0; i < 400; i++) {
        t += 0.05;
        step(v, data, 0.05, t);
        for (const [s, n] of Object.entries(v.species)) {
          expect(`${r.id}: ${s} ${n}`).toBe(`${r.id}: ${s} ${Math.max(n, 0)}`); // never negative
        }
        const p = v.progress[r.id] ?? 0;
        expect(p).toBeGreaterThanOrEqual(prev); // monotone
        prev = p;
        for (const [g, rate] of Object.entries(v.gasRate)) gasSeen[g] = (gasSeen[g] ?? 0) + rate * 0.05;
      }
      const p = v.progress[r.id] ?? 0;
      // Reactants are consumed exactly by the progress made.
      for (const [s, c] of Object.entries(r.reactants)) {
        near(initial[s] - (v.species[s] ?? 0), c * p, `${r.id}: reactant ${s} consumed`);
      }
      // Products appear exactly by the progress made (gases leave the vessel as gasRate).
      for (const [s, c] of Object.entries(r.products)) {
        if (s.endsWith("(g)")) {
          near(gasSeen[s] ?? 0, c * p, `${r.id}: gas ${s} vented`);
        } else if (carbonateFamily.has(s)) {
          // The equilibrium solver redistributes CO3/HCO3/H2CO3; the family total is conserved.
          let sum = 0;
          for (const f of carbonateFamily) sum += v.species[f] ?? 0;
          near(sum, c * p, `${r.id}: carbonate family for ${s}`);
        } else if (s === "H+" || s === "OH-") {
          // The equilibrium solver rewrites free H+/OH- when carbonate is dissolved.
          expect(v.species[s] ?? 0).toBeGreaterThanOrEqual(-1e-12);
        } else {
          near(v.species[s] ?? 0, c * p, `${r.id}: product ${s} made`);
        }
      }
    });
  }
});
