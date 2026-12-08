import { describe, expect, it } from "vitest";
import {
  Balance,
  Burette,
  InstrumentSet,
  instrumentSpecs as S,
  roundTo,
  seededRandom,
  summariseTitration,
  titreOf,
} from "../src/engine/instruments";
import { addVolume, createVessel, readings, step } from "../src/engine/chemistry";
import itemsJson from "../src/data/items.json";
import reactionsJson from "../src/data/reactions.json";
import type { Item, ReactionData } from "../src/engine/types";

const items = itemsJson as unknown as Item[];
const data = reactionsJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;

describe("instrument specs (sourced tolerances)", () => {
  it("uses Class B limits", () => {
    expect(S.burette.toleranceCm3).toBe(0.1);
    expect(S.burette.readToCm3).toBe(0.05);
    expect(S.pipettes.find((p) => p.capacityCm3 === 25)!.toleranceCm3).toBe(0.06);
    expect(S.cylinders.map((c) => [c.capacityCm3, c.toleranceCm3])).toEqual([[10, 0.2], [25, 0.5], [50, 1], [100, 1]]);
    expect(S.volumetricFlask.toleranceCm3).toBe(0.3);
    expect(S.titration.concordanceCm3).toBe(0.1);
  });
});

describe("seeded glassware", () => {
  it("is repeatable and stays inside its class", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const a = new InstrumentSet(seed);
      const b = new InstrumentSet(seed);
      expect(a.burette.calFactor).toBe(b.burette.calFactor);
      expect(Math.abs((a.burette.calFactor - 1) * 50)).toBeLessThan(S.burette.toleranceCm3);
      for (const p of a.pipettes) expect(Math.abs(p.trueVolumeCm3 - p.spec.capacityCm3)).toBeLessThan(p.spec.toleranceCm3);
      expect(Math.abs(a.flaskTrueCm3 - 250)).toBeLessThan(0.3);
      expect(Math.abs(a.thermometer.offsetC)).toBeLessThan(1);
    }
  });

  it("matches the app's generator (cross-platform golden values)", () => {
    const r = seededRandom(42);
    expect([r(), r(), r()].map((x) => x.toFixed(9))).toEqual(GOLDEN_RAND_42);
    const set = new InstrumentSet(42);
    expect(set.pipettes[0].trueVolumeCm3.toFixed(6)).toBe(GOLDEN_PIPETTE_42);
  });
});

describe("burette", () => {
  it("rounds readings to 0.05 and checks the learner's reading", () => {
    const b = new Burette(S.burette, seededRandom(7));
    b.fill("naoh01");
    b.scale = 23.47;
    expect(b.correctReading()).toBe(23.45);
    expect(b.checkReading("23.45").ok).toBe(true);
    expect(b.checkReading("23.5").ok).toBe(false); // needs 2 d.p.
    expect(b.checkReading("23.47").ok).toBe(false); // last digit 0 or 5
    expect(b.checkReading("23.60").ok).toBe(false); // too far from the meniscus
  });

  it("reads dark solutions at the top of the meniscus", () => {
    const b = new Burette(S.burette, seededRandom(7));
    b.fill("kmno4");
    b.scale = 10.02;
    expect(b.readsTop()).toBe(true);
    expect(b.correctReading()).toBe(10.0);
    expect(b.checkReading("10.00").ok).toBe(true);
  });

  it("starts a little below 0.00 and delivers drops of about 0.05 cm³", () => {
    const b = new Burette(S.burette, seededRandom(3));
    b.fill("naoh01");
    expect(b.scale).toBeGreaterThanOrEqual(0);
    expect(b.scale).toBeLessThan(S.burette.fillStartMaxCm3);
    for (let i = 0; i < 20; i++) {
      const d = b.drop();
      expect(d).toBeGreaterThanOrEqual(0.04);
      expect(d).toBeLessThanOrEqual(0.06);
    }
  });

  it("delivers the full 50 cm³ within ±0.10 and stops when empty", () => {
    const b = new Burette(S.burette, seededRandom(11));
    b.fill("naoh01");
    b.scale = 0;
    let total = 0;
    for (let i = 0; i < 200; i++) total += b.run(1);
    expect(Math.abs(total - 50)).toBeLessThan(0.1);
    expect(b.run(1)).toBe(0);
  });
});

describe("measuring cylinder, thermometer and balance", () => {
  it("cylinder accuracy is within tolerance plus a quarter division", () => {
    const set = new InstrumentSet(5);
    const c = set.cylinders.find((x) => x.spec.capacityCm3 === 50)!;
    const m = c.measure(30);
    expect(m.recorded).toBe(30);
    expect(Math.abs(m.trueCm3 - 30)).toBeLessThan(1 * 0.6 + 0.25);
    expect(c.validTarget(0.5)).toMatch(/division/);
    expect(c.validTarget(80)).toMatch(/bigger/);
  });

  it("thermometer reads to 0.5 °C within its range", () => {
    const set = new InstrumentSet(9);
    const r = set.thermometer.reading(25)!;
    expect(Math.abs(r - 25)).toBeLessThanOrEqual(1.25);
    expect((r * 2) % 1).toBe(0);
    expect(set.thermometer.reading(200)).toBeNull();
  });

  it("balance shows 0.01 g and tares", () => {
    const b = new Balance(S.balance);
    expect(b.reading(12.3456)).toBe(12.35);
    b.tare(50.123);
    expect(b.reading(52.6)).toBe(2.48);
    expect(b.reading(250)).toBeNull();
  });
});

describe("titration results table", () => {
  it("finds concordant titres and ignores the rough one", () => {
    const rows = [
      { initial: 0.0, final: 24.6, rough: true },
      { initial: 0.1, final: 24.2, rough: false },
      { initial: 0.2, final: 24.4, rough: false },
      { initial: 0.0, final: 24.75, rough: false },
    ];
    expect(rows.map(titreOf)).toEqual([24.6, 24.1, 24.2, 24.75]);
    const s = summariseTitration(rows);
    expect(s.concordant).toEqual([1, 2]);
    expect(s.average).toBe(24.15);
  });

  it("asks for a repeat when nothing agrees", () => {
    const s = summariseTitration([
      { initial: 0, final: 24.0, rough: false },
      { initial: 0, final: 24.5, rough: false },
    ]);
    expect(s.average).toBeNull();
    expect(s.message).toMatch(/repeat/);
  });

  it("roundTo avoids float tails", () => {
    expect(roundTo(24.150000001, 0.01)).toBe(24.15);
    expect(roundTo(0.1 + 0.2, 0.05)).toBe(0.3);
  });
});

describe("a full simulated titration", () => {
  it("0.1 M NaOH from a burette neutralises 25.0 cm³ of 0.1 M HCl at about 25 cm³", () => {
    const set = new InstrumentSet(2024);
    const v = createVessel(250);
    let t = 0;
    addVolume(v, item("hcl01"), set.pipettes[0].trueVolumeCm3, data, t, { shown: "25.0 cm³ by pipette" });
    addVolume(v, item("phth"), item("phth").dispense.volumeMl, data, t);
    set.burette.fill("naoh01");
    const start = set.burette.scale;
    // Run fast to 23 cm³, then drop-wise until the flask stays pink.
    while (set.burette.scale - start < 23) addVolume(v, item("naoh01"), set.burette.run(1), data, t, { quiet: true });
    let drops = 0;
    for (; drops < 200; drops++) {
      for (let i = 0; i < 5; i++) step(v, data, 0.1, (t += 0.1));
      if (/pink/.test(readings(v, data).colourLabel)) break;
      addVolume(v, item("naoh01"), set.burette.drop(), data, t, { quiet: true });
    }
    const titre = set.burette.scale - start;
    expect(titre).toBeGreaterThan(24.7);
    expect(titre).toBeLessThan(25.3);
  });
});

// Golden values shared with app/test/instruments_test.dart.
const GOLDEN_RAND_42 = ["0.601103752", "0.448290559", "0.852465793"];
const GOLDEN_PIPETTE_42 = "24.994415";
