// Safety: PPE state and what each piece of safety equipment is for.

import type { InfoKey } from "../scene/world";

export const INFO_TEXT: Record<InfoKey, string> = {
  shower: "Safety shower: for large chemical spills on the body or burning clothing. Pull the handle, stand under it for at least 15 minutes and remove contaminated clothing. Call for help.",
  eyewash: "Eyewash station: if a chemical splashes in your eyes, rinse with running water for at least 15 minutes and tell your teacher at once.",
  extinguisher: "Fire extinguisher: for small fires only. Raise the alarm first, and only use it if you have been trained.",
  blanket: "Fire blanket: pull the tapes down and cover the flames to smother them. Used for burning clothing or a small fire.",
  firstaid: "First aid kit: report every injury, however small, to your teacher.",
  exit: "Fire exit: keep this route clear. Know your way out before you start any practical.",
  fume: "Fume cupboard: for reactions that give off toxic or irritating gases. Keep the sash low while working. Today's Level 1 reactions are safe on the open bench.",
  notebook: "Write-up zone: record what you actually see, not what you expect. Your notes are in the Lab notebook panel.",
};

export type PPEKey = "goggles" | "coat" | "gloves";

export interface GreenTally {
  liquidMl: number;
  portions: number;
  drops: number;
  wasteMl: number;
  wasteSolids: number;
}

export const GREEN_TIPS = [
  "Use the smallest amount that shows the result.",
  "Plan before you pour: fewer repeats means less waste.",
  "Metal salts like copper sulfate go in the waste container, never the sink.",
  "Water is cheap but not free: don't over-dilute.",
];
