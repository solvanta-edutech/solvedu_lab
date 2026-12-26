import { describe, expect, it } from "vitest";
import { FLIGHT, GEAR, GearMotion, gearSaid, gearVerb } from "../src/scene/gear-motion";

const run = (m: GearMotion, s: number) => {
  for (let i = 0; i < Math.round(s * 60); i++) m.step(1 / 60);
};

describe("safety gear on the wall", () => {
  it("goes to the learner in about half a second, and back to exactly where it hung", () => {
    const m = new GearMotion();
    m.set("coat", true, false);
    expect(m.look("coat", false).away).toBe(0);
    run(m, FLIGHT / 2);
    expect(m.look("coat", false).away).toBeGreaterThan(0.3);
    expect(m.look("coat", false).away).toBeLessThan(0.7);
    run(m, FLIGHT);
    expect(m.look("coat", false).away).toBe(1);
    expect(m.look("gloves", false).away).toBe(0);
    m.set("coat", false, false);
    run(m, FLIGHT * 1.5);
    expect(m.look("coat", false)).toEqual({ away: 0, glow: 0, lift: 0 });
  });

  it("stays where it hangs through a first frame timed backwards", () => {
    const m = new GearMotion();
    m.hint(GEAR, 10, false);
    m.step(-3);
    expect(m.look("coat", false).away).toBe(0);
  });

  it("does not travel or bob when the learner wants less movement", () => {
    const m = new GearMotion();
    m.set("goggles", true, true);
    expect(m.look("goggles", true).away).toBe(1);
    m.hint(["coat"], 5, true);
    const seen = Array.from({ length: 100 }, () => (m.step(1 / 60), m.look("coat", true)));
    expect(new Set(seen.map((l) => l.glow)).size).toBe(1);
    expect(seen.every((l) => l.glow > 0 && l.lift === 0)).toBe(true);
  });

  it("points out what is missing, never what is worn, and stops by itself", () => {
    const m = new GearMotion();
    m.set("coat", true, true);
    m.hint(GEAR, 5, true);
    run(m, 1);
    expect(m.look("coat", false).glow).toBe(0);
    expect(m.look("goggles", false).glow).toBeGreaterThan(0);
    run(m, 5);
    expect(m.look("goggles", false)).toEqual({ away: 0, glow: 0, lift: 0 });
  });

  it("ends the welcome glow with the first piece, but not the glow of a piece that stopped the learner", () => {
    const m = new GearMotion();
    m.hint(GEAR, 10, false);
    run(m, 1);
    m.set("gloves", true, false);
    expect(m.look("coat", false).glow).toBe(0);
    m.hint(["coat", "goggles"], 5, true);
    run(m, 1);
    m.set("coat", true, false);
    expect(m.look("goggles", false).glow).toBeGreaterThan(0);
  });

  it("says what a tap does and what is still to put on", () => {
    expect(gearVerb("coat", false)).toBe("Put on lab coat");
    expect(gearVerb("coat", true)).toBe("Take off lab coat");
    expect(gearSaid("coat", { coat: true, goggles: false, gloves: false })).toBe("Lab coat on. Still to put on: goggles and gloves.");
    expect(gearSaid("gloves", { coat: true, goggles: true, gloves: true })).toContain("ready");
    expect(gearSaid("goggles", { coat: true, goggles: false, gloves: true })).toBe("Safety goggles are off and back in their place.");
  });
});
