// Safety policy for handling chemicals at the bench.
//
// The engine's Item.hazard comes from the chemical inventory label (withInventory),
// so this module works for every reagent, not just the ones that happen to carry a
// hand-written hazard string.

import type { Item } from "../engine/types";

export type PpeKey = "goggles" | "coat" | "gloves";
export type PpeState = Record<PpeKey, boolean>;

export const PPE_ORDER: PpeKey[] = ["goggles", "coat", "gloves"];

export const PPE_LABELS: Record<PpeKey, string> = {
  goggles: "safety goggles",
  coat: "laboratory coat",
  gloves: "chemical-resistant gloves",
};

/** A reagent is hazardous when its GHS label (or a teacher caution) says so. */
export function isHazardous(item: Item | undefined): boolean {
  return !!item && !!(item.hazard || item.caution);
}

/**
 * Required PPE for handling an item.
 *  - Hazardous reagents: all three pieces.
 *  - Other bench chemicals: goggles and a coat (standard bench hygiene).
 *  - `full` forces all three, used by the guided titration experiment.
 */
export function requiredPpe(item: Item | undefined, opts: { full?: boolean } = {}): PpeKey[] {
  if (opts.full) return [...PPE_ORDER];
  if (item && isHazardous(item)) return [...PPE_ORDER];
  return ["goggles", "coat"];
}

export function missingPpe(ppe: PpeState, item?: Item, opts: { full?: boolean } = {}): PpeKey[] {
  return requiredPpe(item, opts).filter((k) => !ppe[k]);
}

export function ppeReady(ppe: PpeState, item?: Item, opts: { full?: boolean } = {}): boolean {
  return missingPpe(ppe, item, opts).length === 0;
}

/** Plain-English message naming exactly what is missing. */
export function ppeMessage(missing: PpeKey[], item?: Item): string {
  if (!missing.length) return "";
  const what = missing.map((k) => PPE_LABELS[k]).join(", ");
  return `PPE required before handling ${item?.name ?? "chemicals"}: put on ${what} first.`;
}

/**
 * Whether the learner may handle this item at all. The UI must call this *before*
 * the transfer/pour animation, not after it.
 */
export function canHandle(ppe: PpeState, item?: Item, opts: { full?: boolean } = {}): { ok: boolean; missing: PpeKey[]; message: string } {
  const missing = missingPpe(ppe, item, opts);
  return { ok: missing.length === 0, missing, message: ppeMessage(missing, item) };
}

/** A short label for the assessment log. */
export function safetyClass(item: Item | undefined): "hazardous" | "bench" {
  return isHazardous(item) ? "hazardous" : "bench";
}

/**
 * Corrective feedback for a burette reading taken away from eye level. Parallax makes
 * the meniscus appear higher or lower against the scale, so the reading is only valid
 * from the side, with the eye level with the meniscus.
 */
export function parallaxMessage(atEyeLevel: boolean): string | null {
  if (atEyeLevel) return null;
  return "Parallax: your eye is not level with the meniscus, so the scale appears shifted. Tap the burette tube, bring your eye level with the meniscus and read it there.";
}
