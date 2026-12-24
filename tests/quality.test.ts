import { describe, expect, it } from "vitest";
import { nextQuality, restRatio, type Quality } from "../src/scene/stage";

const start: Quality = { ratio: 1.5, shadows: true, good: 0, poor: 0 };
const after = (ms: number, spells: number, q = start) => Array.from({ length: spells }).reduce<Quality>((x) => nextQuality(x, ms, 2), q);

describe("drawing quality follows the device", () => {
  it("a quick device climbs to the screen's full sharpness and keeps shadows", () => {
    const q = after(8, 20);
    expect(q).toMatchObject({ ratio: 2, shadows: true });
  });
  it("a middling device keeps shadows and gives up a little sharpness", () => {
    expect(after(30, 2)).toMatchObject({ shadows: true });
    expect(after(30, 1).ratio).toBeCloseTo(1.3);
  });
  it("a very slow device is at the cheapest in one step", () => {
    expect(after(200, 1)).toMatchObject({ ratio: 0.6, shadows: false });
    expect(after(60, 2)).toMatchObject({ ratio: 0.6, shadows: false });
  });
  it("a steady pace in between changes nothing", () => {
    expect(after(18, 10)).toMatchObject({ ratio: 1.5, shadows: true });
  });
  it("a still picture is sharp, but never one very long frame", () => {
    expect(restRatio({ ...start, ratio: 1 }, 16, 2)).toBe(2);
    expect(restRatio({ ...start, ratio: 0.6 }, 200, 1)).toBeLessThan(0.8);
  });
});
