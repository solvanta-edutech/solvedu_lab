/**
 * The sandbox's flagship experiment, the one the interaction was designed around:
 * magnesium ribbon and dilute hydrochloric acid in a stoppered test tube. Hydrogen
 * collects in the headspace, the pressure climbs, and the stopper pops.
 *
 * This is the engine half of the demo, so it is tested without a DOM. It guards the
 * two things that make the sandbox worth using: the pressure is real (ideal gas law on
 * the hydrogen actually produced) and the failure is the safe one a teacher would want
 * shown — the stopper leaves first, with a reason.
 */
import { describe, expect, it } from "vitest";
import { addItem, addVolume, createVessel, pressureAtm, seal, step } from "../src/engine/chemistry";
import itemsJson from "../src/data/items.json";
import reactions from "../src/data/reactions.json";
import instruments from "../src/data/instruments.json";
import type { Item, ReactionData } from "../src/engine/types";

const items = itemsJson as unknown as Item[];
const data = reactions as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;
const burstAtm = (instruments as { apparatus: { pressure: { burstAtm: number } } }).apparatus.pressure.burstAtm;

/** Run the demo and report what happened, second by second. */
function runDemo(acidId = "hcl01", capacityMl = 20) {
  const v = createVessel(capacityMl);
  addVolume(v, item(acidId), 10, data, 0);
  addItem(v, item("mg"), data, 0.1);
  seal(v, 0.2);
  const curve: number[] = [];
  let t = 0.2;
  let poppedAt: number | null = null;
  for (let s = 0; s < 120 && poppedAt === null; s++) {
    for (let k = 0; k < 20; k++) {
      step(v, data, 0.05, t);
      t += 0.05;
    }
    if (v.sealed) curve.push(pressureAtm(v)!);
    else poppedAt = t;
  }
  return { v, curve, poppedAt };
}

describe("sandbox demo: magnesium and acid in a stoppered tube", () => {
  it("builds pressure steadily, fast enough to watch but slow enough to follow", () => {
    const { curve, poppedAt } = runDemo();
    expect(poppedAt).not.toBeNull();
    // Watchable: the stopper should go somewhere between five seconds and a minute.
    expect(poppedAt!).toBeGreaterThan(5);
    expect(poppedAt!).toBeLessThan(60);
    // Monotonic climb from roughly room pressure to the burst limit.
    expect(curve[0]).toBeGreaterThan(1);
    expect(curve[0]).toBeLessThan(1.1);
    for (let i = 1; i < curve.length; i++) expect(curve[i]).toBeGreaterThan(curve[i - 1]);
    expect(curve[curve.length - 1]).toBeGreaterThanOrEqual(burstAtm - 0.05);
  });

  it("the pressure is the ideal gas law on the hydrogen actually made, not a script", () => {
    const v = createVessel(20);
    addVolume(v, item("hcl01"), 10, data, 0);
    addItem(v, item("mg"), data, 0.1);
    seal(v, 0.2);
    let t = 0.2;
    for (let k = 0; k < 100; k++) {
      step(v, data, 0.05, t);
      t += 0.05;
    }
    const n = v.headGas["H2(g)"] ?? 0;
    expect(n).toBeGreaterThan(0);
    const headL = (v.capacityMl - v.volumeMl) / 1000;
    const expected = 1 + (n * 8.314 * (v.tempC + 273.15)) / (headL * 1e-3 * 101325) / 1;
    // p = 1 atm + nRT/V, within rounding of the engine's own constants.
    expect(pressureAtm(v)!).toBeCloseTo(expected, 1);
  });

  it("fails safely: the stopper leaves first and says why", () => {
    const { v } = runDemo();
    expect(v.sealed).toBe(false);
    const warning = v.observations.filter((o) => o.type === "pressure").pop();
    expect(warning).toBeDefined();
    expect(warning!.kind).toBe("warning");
    expect(warning!.text).toMatch(/stopper pops out/i);
    expect(warning!.text).toMatch(/never seal/i);
    // The headspace is vented, so the tube is safe to pick up again.
    expect(Object.values(v.headGas).reduce((a, b) => a + b, 0)).toBe(0);
  });

  it("a wider vessel takes longer to reach the limit, because the headspace is bigger", () => {
    const tube = runDemo("hcl01", 20).poppedAt!;
    const flask = runDemo("hcl01", 250).poppedAt;
    // A 250 cm³ flask has far more headspace, so within two minutes it may not pop at all.
    expect(flask === null || flask > tube).toBe(true);
  });

  it("stronger acid reaches the limit sooner", () => {
    const weak = runDemo("hcl01").poppedAt!;
    const strong = runDemo("hcl").poppedAt!;
    expect(strong).toBeLessThan(weak);
  });
});
