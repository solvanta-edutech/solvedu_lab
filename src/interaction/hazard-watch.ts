/**
 * Which dangers are going on now. A danger is warned of when it begins and counts as one safety slip, however long it
 * lasts and however many times the learner acts in it. When it has ended, the same thing again is a new danger.
 */
import { putRight, stillThere, type Hazard } from "./hazards";
import type { LabFacts } from "./transfer-rules";

/** An action's own danger (a bottle open beside a flame) is over this long after it was last seen, s of lab time. */
const OVER_AFTER_S = 1;

export class HazardWatch {
  private going = new Map<string, Map<string, { h: Hazard; seen: number }>>();

  /** What is dangerous at this moment. Returns what has not been said yet, and what has just become a slip. */
  see(found: readonly Hazard[], t: number): { say: Hazard[]; slips: Hazard[] } {
    const say: Hazard[] = [];
    const slips: Hazard[] = [];
    for (const h of found) {
      let keys = this.going.get(h.danger);
      const begins = !keys;
      if (!keys) this.going.set(h.danger, (keys = new Map()));
      const slipped = [...keys.values()].some((k) => k.h.slip);
      // More protective equipment missing than before is worth saying. So is a danger that has become worse.
      if (begins || (!keys.has(h.key) && (h.kind === "ppe" || (h.slip && !slipped)))) say.push(h);
      if (h.slip && !slipped) slips.push(h);
      keys.set(h.key, { h, seen: t });
    }
    return { say, slips };
  }

  /**
   * Forget the dangers that have ended. `busy`: an action is still on its way (a dose that has not landed yet), so
   * what it began goes on. What the learner has put right (goggles on, burner off) ends at once.
   */
  settle(lab: LabFacts, t: number, busy = false) {
    for (const [danger, keys] of this.going) {
      for (const [key, k] of keys) {
        const over = t - k.seen > OVER_AFTER_S;
        if (busy && !over) k.seen = t;
        if (putRight(k.h, lab) || (over && !stillThere(k.h, lab))) keys.delete(key);
      }
      if (!keys.size) this.going.delete(danger);
    }
  }

  /** The dangers going on, by name. */
  get now(): string[] {
    return [...this.going.keys()];
  }
}
