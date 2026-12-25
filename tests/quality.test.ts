import { describe, expect, it } from "vitest";
import { nextQuality, restRatio, type Quality } from "../src/scene/stage";

const start = (ratio: number): Quality => ({ ratio, shadows: true, good: 0 });
/** A device whose frame takes `pace(quality)` ms, watched for so many spells. */
const live = (pace: (q: Quality) => number, spells: number, max: number, q = start(Math.min(max, 1.5))) => {
  const seen = [q];
  for (let i = 0; i < spells; i++) seen.push((q = nextQuality(q, pace(q), max)));
  return { q, seen };
};
const screen60 = (ms: number) => Math.max(16.7, ms);

describe("drawing quality follows the device", () => {
  it("an everyday laptop (Intel HD 620: 21 ms with shadows, 17 without) stays sharp with shadows, moving or not", () => {
    const { seen } = live((q) => (q.shadows ? 21.5 : 16.7), 60, 1);
    expect(seen.every((q) => q.ratio === 1 && q.shadows)).toBe(true);
  });
  it("a quick device on a 60 Hz screen climbs to full sharpness", () => {
    expect(live(() => 16.7, 20, 2).q).toMatchObject({ ratio: 2, shadows: true });
  });
  it("shadows go before sharpness", () => {
    const { seen } = live((q) => (q.shadows ? 40 : 25), 3, 1);
    expect(seen[1]).toMatchObject({ ratio: 1, shadows: false });
    expect(seen[3].ratio).toBe(1);
  });
  it("where fewer pixels do not help, sharpness comes straight back and stays", () => {
    const { seen } = live(() => 80, 30, 1);
    expect(seen[1].ratio).toBe(0.6);
    expect(seen.slice(2).every((q) => q.ratio === 1)).toBe(true);
  });
  it("a very slow device, slow for its pixels, settles at the coarsest", () => {
    expect(live((q) => 300 * q.ratio ** 2, 12, 1).q).toMatchObject({ ratio: 0.6, shadows: false });
  });
  it("a busy moment does not leave the picture blurred", () => {
    let q = start(1);
    for (const ms of [200, 90, 16.7, 16.7, 16.7, 16.7, 16.7, 16.7, 16.7, 16.7, 16.7, 16.7, 16.7]) q = nextQuality(q, ms, 1);
    expect(q.ratio).toBe(1);
  });
  it("does not go back and forth for ever", () => {
    const { seen } = live((q) => screen60(26 * q.ratio ** 2 + (q.shadows ? 12 : 0)), 200, 2);
    const changes = seen.slice(100).filter((q, i, a) => i && (q.ratio !== a[i - 1].ratio || q.shadows !== a[i - 1].shadows)).length;
    expect(changes).toBeLessThanOrEqual(12);
  });
  it("a still picture is sharp, but never one very long frame", () => {
    expect(restRatio({ ...start(1) }, 16, 2)).toBe(2);
    expect(restRatio({ ...start(0.6) }, 200, 1)).toBeLessThan(0.8);
  });
});
