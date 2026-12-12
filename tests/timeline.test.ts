// Stage 6: the Node timeline CLI (scripts/timeline.ts) is part of the deliverable, so it is
// tested like the engine: a fixture run must produce a deterministic, fully typed timeline
// with reading curves, and the human-readable formatter must show both.

import { describe, expect, it } from "vitest";
import fixture from "../fixtures/scenarios/events.json";
import { formatTimeline, playRun, type FixRun } from "../scripts/timeline";

const runs = (fixture as unknown as { runs: FixRun[] }).runs;
const byId = (id: string) => runs.find((r) => r.id === id)!;

describe("timeline CLI core", () => {
  it("replays a fixture run into a typed timeline and curves", () => {
    const tl = playRun(byId("acid-metal"), 0.5);
    expect(tl.id).toBe("acid-metal");
    expect(tl.events.length).toBeGreaterThan(2);
    expect(tl.events[0].type).toBe("added");
    expect(tl.events.some((e) => e.type === "reaction" && e.ruleId === "rxn-acid-metal-mg")).toBe(true);
    for (const e of tl.events) {
      expect(e.type).toBeTruthy();
      expect(e.ruleId).toBeTruthy();
      expect(e.why.length).toBeGreaterThan(10);
    }
    expect(tl.curves[0].t).toBe(0);
    const last = tl.curves[tl.curves.length - 1];
    expect(last.t).toBeGreaterThan(0);
    expect(last.volumeMl).toBeCloseTo(tl.final.volumeMl, 9);
  });

  it("is deterministic: the same run plays back identically", () => {
    expect(playRun(byId("hot-shock"), 1)).toEqual(playRun(byId("hot-shock"), 1));
  });

  it("keeps receiver events tagged as such", () => {
    const tl = playRun(byId("quick-pour"), 1);
    expect(tl.events.map((e) => e.vessel)).toEqual(["source", "receiver"]);
    expect(tl.events[0].type).toBe("splash");
    expect(tl.events[1].type).toBe("poured");
  });

  it("the formatted output shows the timeline, the why line and the curve table", () => {
    const text = formatTimeline(playRun(byId("seal-unseal"), 0.5));
    expect(text).toContain("run seal-unseal");
    expect(text).toContain("rxn-acid-metal-mg");
    expect(text).toContain("why:");
    expect(text).toContain("curve:");
    expect(text).toContain("bubbles");
  });

  it("every fixture run can be played", () => {
    for (const r of runs) {
      const tl = playRun(r, 1);
      expect(tl.events.length, `${r.id} has events`).toBeGreaterThan(0);
      expect(tl.curves.length, `${r.id} has curves`).toBeGreaterThan(0);
    }
  });
});
