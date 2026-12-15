import { describe, expect, it } from "vitest";
import { cylinder, headOverLip, levelFor, onsetTilt, volumeBelow, weirRateMlS } from "../src/live/tilt";

describe("liquid in a tipped vessel", () => {
  const can = cylinder(1, 0, 4);

  it("upright, the volume below a level is a plain cylinder", () => {
    expect(volumeBelow(can, 0, 2)).toBeCloseTo(Math.PI * 2, 6);
    expect(levelFor(can, 0, Math.PI * 3)).toBeCloseTo(3, 4);
  });

  it("tipped, the level keeps the volume", () => {
    for (const th of [0.3, 0.7, 1.1]) {
      const c = levelFor(can, th, Math.PI * 1.5);
      expect(volumeBelow(can, th, c)).toBeCloseTo(Math.PI * 1.5, 3);
    }
  });

  it("a half-full can starts to pour at tan θ = (H − h)/r", () => {
    expect(onsetTilt(can, Math.PI * 2)).toBeCloseTo(Math.atan(2), 2);
  });

  it("an emptier vessel must be tipped further before it pours", () => {
    expect(onsetTilt(can, Math.PI * 1)).toBeGreaterThan(onsetTilt(can, Math.PI * 3));
    expect(headOverLip(can, 0.2, Math.PI * 2)).toBe(0);
  });

  it("gives bench-realistic pour rates", () => {
    // A test tube (7.2 mm inner radius, 15 cm) with 10 cm³, tipped a little past its onset
    const tube = cylinder(0.0072, 0, 0.15);
    const th = onsetTilt(tube, 10e-6);
    const gentle = weirRateMlS(tube, th + 0.05, 10);
    expect(gentle).toBeGreaterThan(0.2);
    expect(gentle).toBeLessThan(8);
    // A 250 cm³ beaker, half full, tipped well over: a fast stream
    const beaker = cylinder(0.034, 0, 0.095);
    const fast = weirRateMlS(beaker, onsetTilt(beaker, 125e-6) + 0.25, 125);
    expect(fast).toBeGreaterThan(10);
    expect(fast).toBeLessThan(150);
    // tipping further pours faster
    expect(weirRateMlS(beaker, onsetTilt(beaker, 125e-6) + 0.1, 125)).toBeLessThan(fast);
  });
});
