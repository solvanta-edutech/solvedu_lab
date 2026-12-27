/**
 * What an indicator does to the look of a liquid. Three different things, kept apart:
 *
 *  - how much indicator there is: `Vessel.indicatorDrops`, moved with the liquid and never made or lost. The only record of it;
 *  - what colour the liquid is: worked out here, each time, from that amount, the volume it is in, and the pH;
 *  - what is left on used glass: the film (`Vessel.film.drops`), which colours nothing until liquid takes it up, and then
 *    counts for exactly what it is.
 *
 * So nothing has to be reset when a vessel is emptied, filled or washed.
 */
import displayJson from "../data/indicator-display.json";
import type { Vessel } from "./types";

export const indicatorDisplay = displayJson;

/** How much of its full colour an indicator shows at this dilution: 0 to 1. */
export function indicatorStrength(v: Pick<Vessel, "indicatorDrops" | "volumeMl">, id: string): number {
  const drops = v.indicatorDrops[id] ?? 0;
  if (!(drops > 0) || !(v.volumeMl > 0)) return 0;
  return Math.min(1, ((drops / v.volumeMl) * 1000) / displayJson.fullDropsPerDm3);
}

/** The indicators there is enough of for the liquid to be called by their colour (whatever that is at its pH). */
export const indicatorsSeen = (v: Pick<Vessel, "indicatorDrops" | "volumeMl">): string[] =>
  Object.keys(v.indicatorDrops).filter((id) => indicatorStrength(v, id) >= displayJson.namedDropsPerDm3 / displayJson.fullDropsPerDm3);
