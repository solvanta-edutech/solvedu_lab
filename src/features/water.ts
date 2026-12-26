/**
 * Good habits at the sink: flush what went down it, and do not leave the water running. It only ever advises:
 * nothing here is a mark, a safety slip or chemistry.
 */

/** How long a tap runs (seconds of lab time) before the learner is reminded, once for each opening. */
export const REMIND_AFTER_S = 60;

export class WaterAdvice {
  /** Taps running now: when each was opened, and whether the reminder has been given. */
  private readonly running = new Map<string, { since: number; told: boolean }>();
  /** Sinks that something was emptied into and that have not been flushed yet. */
  private readonly unflushed = new Set<string>();

  /** A tap was turned. Returns what to say, if anything. */
  turned(id: string, open: boolean, t: number): string | null {
    if (!open) {
      this.running.delete(id);
      return null;
    }
    this.running.set(id, { since: t, told: false });
    return this.unflushed.delete(id) ? "Good. Let the water run for a short while, then turn it off." : null;
  }

  /** Something that may go down the sink was emptied into it. */
  emptied(id: string): string {
    if (this.running.has(id)) return "Good: the running water is flushing it down the drain.";
    this.unflushed.add(id);
    return "Now turn on the tap and flush it down with plenty of water.";
  }

  /** Taps that have just been running too long. */
  forgotten(t: number): string[] {
    const out: string[] = [];
    for (const [id, r] of this.running) {
      if (r.told || t - r.since < REMIND_AFTER_S) continue;
      r.told = true;
      out.push(id);
    }
    return out;
  }
}
