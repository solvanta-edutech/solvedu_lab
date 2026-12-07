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
}

export interface StepCtx {
  flags: TaskFlags;
  poured: (itemId: string) => boolean;
  tested: (kind: "splint" | "limewater", word: string) => boolean;
}

export interface Practical {
  name: string;
  aim: string;
  steps: [string, (c: StepCtx) => boolean][];
  done: string;
}

export const PRACTICALS: Record<string, Practical> = {
  h2: {
    name: "Which gas does magnesium give with acid?",
    aim: "Identify the gas made when magnesium reacts with dilute hydrochloric acid.",
    steps: [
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
  };
}
