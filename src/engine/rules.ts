// EduLabs Level-1 chemistry engine — Stage 5: general rules.
// When two substances meet, classifyPair() decides what the lab may say:
//   covered      — an explicit experiment (reactions.json) or a known no-reaction pair: silent,
//                  the reaction itself will speak (or not) on the next tick.
//   no_reaction   — a verified general rule says nothing happens: a result in itself, stated
//                  with its reason ("No reaction: …").
//   predicts      — a verified general rule says the substances WOULD react, but this bench has
//                  no coded experiment for it: name the rule, then refuse to fake the result.
//   not_simulated — nothing covers the pair: the plain "no verified data" warning.
// Rules never invent quantities, colours or rates — only what rules.json states.
// Pure module: it classifies pairs; chemistry.ts decides how to note the verdict.

import type { ReactionData, Species } from "./types";
import rulesJson from "../data/rules.json";

export interface PairRule {
  id: string;
  pair: [Species, Species];
  outcome: "no_reaction" | "predicts";
  reason: string;
  _basis?: string;
}

export interface RulesData {
  activitySeries: {
    order: string[]; // most to least reactive; "(H)" marks the hydrogen slot
    metals: Record<Species, string>; // lab species that are elemental metals -> symbol
    ions: Record<Species, string>; // lab ions -> element symbol
    _basis?: string;
  };
  cations: { species: Species[]; reason: string; _basis?: string };
  inertSolids: { species: Species[]; reason: string; _basis?: string };
  pairRules: PairRule[];
  _about?: string;
}

export const rulesData = rulesJson as unknown as RulesData;

/** What the lab may say about the pair (a, b). Deterministic and side-effect free. */
export type PairVerdict =
  | { kind: "covered" }
  | { kind: "no_reaction"; ruleId: string; reason: string }
  | { kind: "predicts"; ruleId: string; reason: string }
  | { kind: "not_simulated" };

/** Check whether an equilibrium pair (carbonate system with acid/alkali) is already covered. */
function equilibriumPair(a: Species, b: Species, data: ReactionData): boolean {
  const carb = data.carbonate?.species ?? [];
  return (
    (carb.includes(a) && (carb.includes(b) || b === "H+" || b === "OH-")) ||
    (carb.includes(b) && (a === "H+" || a === "OH-"))
  );
}

/**
 * Classify the pair (a, b) against the verified experiments first, then the general rules
 * in rules.json, and fall back to `not_simulated` when nothing covers it. Never invents.
 */
export function classifyPair(a: Species, b: Species, data: ReactionData, rules: RulesData = rulesData): PairVerdict {
  // 1. Verified experiments and known no-reaction pairs win over any general rule.
  if (equilibriumPair(a, b, data)) return { kind: "covered" };
  if (data.reactions.some((r) => a in r.reactants && b in r.reactants)) return { kind: "covered" };
  if (data.noReaction.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) return { kind: "covered" };

  // 2. Explicit pair rules (anion/anion, solid/ion, redox, solubility, gas …).
  const explicit = rules.pairRules.find(
    (r) => (r.pair[0] === a && r.pair[1] === b) || (r.pair[0] === b && r.pair[1] === a),
  );
  if (explicit) {
    return explicit.outcome === "no_reaction"
      ? { kind: "no_reaction", ruleId: explicit.id, reason: explicit.reason }
      : { kind: "predicts", ruleId: explicit.id, reason: explicit.reason };
  }

  // 3. General rule: two cations in the same solution have no driving force.
  if (rules.cations.species.includes(a) && rules.cations.species.includes(b)) {
    return { kind: "no_reaction", ruleId: "cation-cation", reason: rules.cations.reason };
  }

  // 4. General rule: an inert (insoluble, unreactive) solid just sits there without acid.
  const inert = rules.inertSolids.species.includes(a) ? a : rules.inertSolids.species.includes(b) ? b : null;
  if (inert) {
    return { kind: "no_reaction", ruleId: "inert-solid", reason: `${inert} ${rules.inertSolids.reason}` };
  }

  // 5. General rule: activity series (elemental metal meets one of its ions' solutions).
  const series = rules.activitySeries;
  const metalSpec = series.metals[a] ? a : series.metals[b] ? b : null;
  if (metalSpec) {
    const other = metalSpec === a ? b : a;
    const ionEl = series.ions[other];
    if (ionEl) {
      const metalEl = series.metals[metalSpec];
      const mi = series.order.indexOf(metalEl);
      const oi = series.order.indexOf(ionEl);
      if (metalEl === ionEl) {
        return {
          kind: "no_reaction",
          ruleId: "activity-same",
          reason: `${metalSpec} and ${other} are the same element: nothing can be displaced.`,
        };
      }
      if (mi >= 0 && oi >= 0 && mi > oi) {
        return {
          kind: "no_reaction",
          ruleId: "activity-below",
          reason: `${metalEl} is below ${ionEl} in the activity series, so it cannot displace it from solution.`,
        };
      }
      if (mi >= 0 && oi >= 0 && mi < oi) {
        return {
          kind: "predicts",
          ruleId: "activity-above",
          reason: `The activity series says ${metalEl} is more reactive than ${ionEl}, so it would reduce ${ionEl} ions from solution.`,
        };
      }
    }
  }

  // 6. Nothing covers this pair: do not invent a result.
  return { kind: "not_simulated" };
}

/**
 * The plain-English basis behind a rule verdict, for explain(). `ruleId` is what
 * classifyPair() put on the event: an explicit pair rule id, "cation-cation",
 * "inert-solid", one of the "activity-*" rules, or "not-simulated".
 */
export function ruleBasis(ruleId: string, rules: RulesData = rulesData): string | undefined {
  const explicit = rules.pairRules.find((r) => r.id === ruleId);
  if (explicit) return explicit._basis;
  if (ruleId === "cation-cation") return rules.cations._basis;
  if (ruleId === "inert-solid") return rules.inertSolids._basis;
  if (ruleId.startsWith("activity-")) return rules.activitySeries._basis;
  if (ruleId === "not-simulated") return rules._about;
  return undefined;
}
