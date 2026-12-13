// Guided practicals: each step is checked against the event log and live readings,
// so the same mechanism can later mark teacher-set tests.

import type { LabEvent } from "../engine/recorder";

export interface TaskFlags {
  bubbles?: boolean;
  pink?: boolean;
  neutral?: boolean;
  warm?: boolean;
  precip?: boolean;
  copper?: boolean;
  moEnd?: boolean;
  /** Set by the guided HCl/NaOH titration when its report is complete. */
  titrationComplete?: boolean;
}

export interface StepCtx {
  flags: TaskFlags;
  poured: (itemId: string) => boolean;
  tested: (kind: "splint" | "limewater", word: string) => boolean;
  /** Apparatus collected from the equipment store (at any time, not returned). */
  has: (apparatusId: string) => boolean;
}

export interface Practical {
  name: string;
  aim: string;
  steps: [string, (c: StepCtx) => boolean][];
  done: string;
}

/** Every practical starts by fetching a beaker: the bench starts empty, as in a real lab. */
const FETCH_BEAKER: [string, (c: StepCtx) => boolean] = ["Collect a 250 cm³ beaker from the equipment store", (c) => c.has("beaker250")];

export const PRACTICALS: Record<string, Practical> = {
  tit: {
    name: "WASSCE: find the concentration of hydrochloric acid by titration with NaOH",
    aim: "Determine the concentration of a hydrochloric acid solution using standard 0.100 mol/dm³ sodium hydroxide and phenolphthalein.",
    steps: [
      FETCH_BEAKER,
      ["Complete the guided HCl/NaOH titration in the Titration card", (c) => !!c.flags.titrationComplete],
    ],
    done:
      "Conclusion: at the end point the faint pink phenolphthalein colour persists for about 30 s. The concordant titres give c(HCl) = c(NaOH) × V(NaOH) / V(HCl); the acid and alkali react in a 1:1 mole ratio (HCl + NaOH → NaCl + H₂O).",
  },
  carb: {
    name: "WASSCE: titrate sodium carbonate with 0.1 M HCl (two indicators)",
    aim: "Find both end points when sodium carbonate is neutralised by hydrochloric acid, and compare the acid needed.",
    steps: [
      FETCH_BEAKER,
      ["Add one portion of anhydrous sodium carbonate", (c) => c.poured("na2co3")],
      ["Add distilled water to dissolve it", (c) => c.poured("water")],
      ["Add phenolphthalein (2–3 drops)", (c) => c.poured("phth")],
      ["See the solution turn pink", (c) => !!c.flags.pink],
      ["Add 0.1 M HCl, 10 mL at a time, until the pink disappears (first end point). Count the pours.", (c) => !!c.flags.neutral],
      ["Add methyl orange (2–3 drops): the solution turns yellow", (c) => c.poured("mo")],
      ["Keep adding 0.1 M HCl until it turns orange (second end point)", (c) => !!c.flags.moEnd],
    ],
    done:
      "Conclusion: the pink fades after about 25 mL (CO₃²⁻ + H⁺ → HCO₃⁻); methyl orange turns orange after about 50 mL in total (Na₂CO₃ + 2HCl → 2NaCl + H₂O + CO₂). Methyl orange gives the full titre, which is why it is the indicator for carbonate titrations.",
  },
  h2: {
    name: "Which gas does magnesium give with acid?",
    aim: "Identify the gas made when magnesium reacts with dilute hydrochloric acid.",
    steps: [
      FETCH_BEAKER,
      ["Pour hydrochloric acid into the beaker", (c) => c.poured("hcl")],
      ["Add magnesium ribbon", (c) => c.poured("mg")],
      ["Observe effervescence (bubbles)", (c) => !!c.flags.bubbles],
      ["Test the gas with a burning splint", (c) => c.tested("splint", "squeaky pop")],
    ],
    done: "Conclusion: a squeaky pop shows the gas is hydrogen. Mg + 2HCl → MgCl₂ + H₂",
  },
  co2: {
    name: "Test for carbon dioxide",
    aim: "Show that marble chips (calcium carbonate) give carbon dioxide with acid.",
    steps: [
      FETCH_BEAKER,
      ["Pour hydrochloric acid into the beaker", (c) => c.poured("hcl")],
      ["Add marble chips", (c) => c.poured("caco3")],
      ["Observe effervescence", (c) => !!c.flags.bubbles],
      ["Test the gas with limewater", (c) => c.tested("limewater", "milky")],
    ],
    done: "Conclusion: limewater turns milky, so the gas is carbon dioxide. CaCO₃ + 2HCl → CaCl₂ + H₂O + CO₂",
  },
  neut: {
    name: "Neutralise an alkali",
    aim: "Use an indicator to see when an acid exactly neutralises an alkali, and notice the temperature.",
    steps: [
      FETCH_BEAKER,
      ["Pour sodium hydroxide into the beaker", (c) => c.poured("naoh")],
      ["Add phenolphthalein indicator", (c) => c.poured("phth")],
      ["See the solution turn pink (alkaline)", (c) => !!c.flags.pink],
      ["Add hydrochloric acid until the pink disappears", (c) => !!c.flags.neutral],
      ["Notice the temperature rise (exothermic)", (c) => !!c.flags.warm],
    ],
    done: "Conclusion: acid + alkali → salt + water. The pink colour disappears at neutral, and heat is given out.",
  },
  ppt: {
    name: "Make a precipitate",
    aim: "Mix two solutions to form an insoluble solid.",
    steps: [
      FETCH_BEAKER,
      ["Pour copper(II) sulfate into the beaker", (c) => c.poured("cuso4")],
      ["Add sodium hydroxide", (c) => c.poured("naoh")],
      ["Observe the pale blue precipitate", (c) => !!c.flags.precip],
    ],
    done: "Conclusion: Cu²⁺ + 2OH⁻ → Cu(OH)₂, a pale blue precipitate (a test for copper(II) ions).",
  },
  disp: {
    name: "Displacement reaction",
    aim: "Show that magnesium is more reactive than copper.",
    steps: [
      FETCH_BEAKER,
      ["Pour copper(II) sulfate into the beaker", (c) => c.poured("cuso4")],
      ["Add magnesium ribbon", (c) => c.poured("mg")],
      ["Observe a reddish-brown copper coating", (c) => !!c.flags.copper],
    ],
    done: "Conclusion: magnesium displaces copper. Mg + CuSO₄ → MgSO₄ + Cu, so Mg is more reactive.",
  },
};

export function stepContext(flags: TaskFlags, events: LabEvent[], startIdx: number): StepCtx {
  const since = events.slice(startIdx);
  return {
    flags,
    poured: (id) => since.some((e) => e.type === "pour" && e.detail.item === id && e.detail.accepted),
    tested: (kind, word) => since.some((e) => e.type === "test" && e.detail.test === kind && String(e.detail.result).includes(word)),
    has: (id) => {
      let held = false;
      for (const e of events) {
        if (e.type === "take-apparatus" && e.detail.item === id) held = true;
        if (e.type === "return-apparatus" && e.detail.item === id) held = false;
      }
      return held;
    },
  };
}
