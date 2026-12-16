/**
 * Where a vessel's contents may go when you empty it: down the sink, or into the labelled
 * chemical-waste container. These are the rules a school laboratory works to:
 *
 *  - Compounds of heavy or toxic metals (copper, silver, lead, barium, manganese, chromium,
 *    nickel, cobalt, zinc, mercury) and strong oxidisers such as permanganate never go down the
 *    sink. They poison the water supply and the drains' bacteria. They go in the waste container.
 *  - Solids never go down the sink: they settle in the trap and block it. Scrape or filter
 *    them out into the waste.
 *  - Dilute acids and alkalis may go down the sink, with plenty of running water after them.
 *    Concentrated ones (1 M and over here) are neutralised, or well diluted, first.
 *  - Anything the bench does not model is treated as unknown, and unknowns go in the waste.
 *
 * The waste container takes anything, but it fills up and its collection costs money, so a
 * harmless solution poured into it gets a gentle note rather than praise.
 */
import { pH } from "./chemistry";
import type { Vessel } from "./types";

export type Drain = "sink" | "waste";

export interface DisposalVerdict {
  /** True if that was a correct place for these contents. */
  ok: boolean;
  /** One line for the learner. */
  text: string;
  /** Why (machine-readable, for the log and marking). */
  reasons: string[];
}

/** Species of metals and oxidisers that must not go down a drain (matched on the formula's start). */
const NOT_FOR_DRAINS: { match: RegExp; name: string }[] = [
  { match: /^Cu/, name: "copper" },
  { match: /^Ag/, name: "silver" },
  { match: /^Pb/, name: "lead" },
  { match: /^Ba/, name: "barium" },
  { match: /^Mn|MnO4/, name: "manganese (permanganate)" },
  { match: /^Cr|Cr2O7|CrO4/, name: "chromium" },
  { match: /^Ni/, name: "nickel" },
  { match: /^Co(?![23])/, name: "cobalt" }, // Co2+, not CO2 / CO3
  { match: /^Zn/, name: "zinc" },
  { match: /^Hg/, name: "mercury" },
];

/** Below this many moles a species is only a trace and doesn't decide where the contents go. */
const TRACE_MOL = 1e-6;

const isSolid = (s: string) => s.endsWith("(s)");

export function judgeDisposal(v: Vessel, to: Drain): DisposalVerdict {
  const present = Object.entries(v.species).filter(([, n]) => n > TRACE_MOL);
  const metals = new Set<string>();
  for (const [s] of present) for (const m of NOT_FOR_DRAINS) if (m.match.test(s)) metals.add(m.name);
  const solids = present.some(([s]) => isSolid(s));
  const unknown = (v.unmodelled?.length ?? 0) > 0;
  const litres = v.volumeMl / 1000;
  const p = v.volumeMl > 0 ? pH(v) : 7;
  const hPlus = (v.species["H+"] ?? 0) / Math.max(litres, 1e-9);
  const ohMinus = (v.species["OH-"] ?? 0) / Math.max(litres, 1e-9);
  const strong = hPlus >= 0.9 || ohMinus >= 0.9; // 1 M bench acid or alkali, near enough

  if (to === "waste") {
    if (metals.size || solids || unknown || strong) {
      return { ok: true, text: "Into the chemical-waste container: right for these contents.", reasons: ["waste-correct"] };
    }
    return {
      ok: true,
      text: "That was safe for the sink with plenty of water. The waste container is for metal salts, oxidisers, solids and unknowns; it fills up, and its collection costs money.",
      reasons: ["waste-unneeded"],
    };
  }

  const reasons: string[] = [];
  const why: string[] = [];
  if (metals.size) {
    reasons.push("sink-metal");
    why.push(`it contains ${[...metals].join(", ")} compounds, which poison the water supply`);
  }
  if (solids) {
    reasons.push("sink-solid");
    why.push("there are solids in it, which settle in the trap and block the drain");
  }
  if (unknown) {
    reasons.push("sink-unknown");
    why.push("it holds substances whose hazards aren't known here");
  }
  if (reasons.length) {
    // Rinse water from a vessel that held such a compound still carries it: the first rinse goes to waste too.
    const metalMol = present.filter(([s]) => NOT_FOR_DRAINS.some((m) => m.match.test(s))).reduce((a, [, n]) => a + n, 0);
    const rinse = metals.size && !solids && metalMol < 1e-4 ? " Even a rinse: the first rinsing of a vessel that held it goes in the waste too; later rinses can go down the sink." : "";
    return { ok: false, text: `That should not go down the sink: ${why.join("; ")}. It belongs in the chemical-waste container.${rinse}`, reasons };
  }
  if (strong) {
    return {
      ok: false,
      text: `Too concentrated for the sink (pH ${p.toFixed(1)}): neutralise it, or dilute it well, first. Then it can go down with plenty of water.`,
      reasons: ["sink-concentrated"],
    };
  }
  if (p < 5 || p > 9) {
    return { ok: true, text: `Dilute ${p < 7 ? "acid" : "alkali"} down the sink: fine, with plenty of running water after it.`, reasons: ["sink-dilute"] };
  }
  return { ok: true, text: "Down the sink with water: fine for these contents.", reasons: ["sink-ok"] };
}

/** Take a vessel's solids out (tipped out into a drain). Returns true if there were any. */
export function tipOutSolids(v: Vessel): boolean {
  let any = false;
  for (const s of Object.keys(v.species)) {
    if (isSolid(s) && v.species[s] > 0) {
      delete v.species[s];
      if (v.forms) delete v.forms[s];
      any = true;
    }
  }
  return any;
}
