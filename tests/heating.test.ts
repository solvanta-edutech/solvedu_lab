import { describe, expect, it } from "vitest";
import { addVolume, arrhenius, createVessel, readings, step } from "../src/engine/chemistry";
import itemsJson from "../src/data/items.json";
import reactionsJson from "../src/data/reactions.json";
import type { Item, ReactionData, Vessel } from "../src/engine/types";

const items = itemsJson as unknown as Item[];
const data = reactionsJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;

function run(v: Vessel, seconds: number, t0 = 0, dt = 0.1) {
  let t = t0;
  for (let i = 0; i < seconds / dt; i++) step(v, data, dt, (t += dt));
  return t;
}

describe("heating", () => {
  it("a hot plate warms 50 cm³ of water at about 0.45 K/s at 100 W", () => {
    const v = createVessel(250);
    addVolume(v, item("water"), 50, data, 0);
    v.heatW = 100;
    run(v, 60);
    // 100 W × 60 s / (50 g × 4.18 J/g K) = 28.7 K, less a little lost to the room
    expect(v.tempC).toBeGreaterThan(48);
    expect(v.tempC).toBeLessThan(54);
  });

  it("boils at 100 °C and water boils away", () => {
    const v = createVessel(250);
    addVolume(v, item("water"), 50, data, 0);
    v.heatW = 300;
    run(v, 300);
    expect(v.tempC).toBeCloseTo(100, 6);
    expect(readings(v, data).boiling).toBe(true);
    expect(v.volumeMl).toBeLessThan(50);
    expect(v.observations.some((o) => /boiling/.test(o.text))).toBe(true);
  });

  it("cools back towards room temperature when the heat is off", () => {
    const v = createVessel(250);
    addVolume(v, item("water"), 50, data, 0);
    v.tempC = 70;
    run(v, 600);
    expect(v.tempC).toBeLessThan(35);
  });

  it("a water bath brings the flask to its set temperature", () => {
    const v = createVessel(250);
    addVolume(v, item("water"), 50, data, 0);
    v.bathC = 65;
    run(v, 600);
    expect(v.tempC).toBeGreaterThan(63);
    expect(v.tempC).toBeLessThan(65.01);
  });
});

describe("temperature-dependent rates", () => {
  it("Arrhenius: 80 kJ/mol is about 45× faster at 65 °C than at 25 °C", () => {
    expect(arrhenius(80, 25)).toBeCloseTo(1, 6);
    const f = arrhenius(80, 65);
    expect(f).toBeGreaterThan(40);
    expect(f).toBeLessThan(50);
    expect(arrhenius(undefined, 80)).toBe(1);
  });

  /** Acidified oxalic acid in a flask, as for the hot oxalate titration. */
  function oxalateFlask(tempC: number) {
    const v = createVessel(250);
    addVolume(v, item("oxa"), 25, data, 0); // 25.0 cm³ of 0.05 M ethanedioic acid
    addVolume(v, item("h2so4b"), 20, data, 0); // acidify with 1.0 M sulphuric acid
    if (tempC > 25) v.bathC = tempC;
    run(v, 900);
    v.bathC = tempC > 25 ? tempC : undefined; // keep it hot while titrating
    return v;
  }

  /** Seconds for one portion of permanganate to be decolourised. */
  function decolourTime(v: Vessel, cm3: number) {
    addVolume(v, item("kmno4"), cm3, data, 0, { quiet: true });
    const start = v.species["MnO4-"];
    let t = 0;
    while (t < 600 && (v.species["MnO4-"] ?? 0) > start * 0.05) {
      step(v, data, 0.1, t);
      t += 0.1;
    }
    return t;
  }

  it("the first drops of permanganate decolourise slowly cold but quickly at 60–70 °C", () => {
    const cold = decolourTime(oxalateFlask(25), 0.05);
    const hot = decolourTime(oxalateFlask(65), 0.05);
    expect(cold).toBeGreaterThan(30);
    expect(hot).toBeLessThan(cold / 10);
  });

  it("Mn²⁺ formed by the reaction speeds it up (autocatalysis)", () => {
    const v = oxalateFlask(25);
    const first = decolourTime(v, 0.05);
    decolourTime(v, 5); // 5 cm³ more makes plenty of Mn²⁺
    const later = decolourTime(v, 0.05);
    expect(later).toBeLessThan(first / 3);
  });

  it("hot oxalate titration: 0.02 M KMnO4 against 25.0 cm³ of 0.05 M ethanedioic acid ends at 25 cm³", () => {
    // 2MnO4⁻ + 5H2C2O4: 25.0 cm³ × 0.05 M = 1.25 mmol acid → 0.50 mmol MnO4⁻ → 25.0 cm³ of 0.02 M
    const v = oxalateFlask(65);
    let added = 0;
    let t = 0;
    while (added < 40) {
      const cm3 = added < 24 ? 1 : 0.05;
      addVolume(v, item("kmno4"), cm3, data, t, { quiet: true });
      added += cm3;
      // Swirl for up to 30 s; a pale pink you can still see after 30 s is the end point
      // (the engine shows permanganate from 2 × 10⁻⁶ mol/dm³, the same rule the learner sees).
      const pink = () => /pink|purple/.test(readings(v, data).colourLabel);
      for (let i = 0; i < 300 && pink(); i++) step(v, data, 0.1, (t += 0.1));
      if (pink()) break;
    }
    expect(added).toBeGreaterThan(24.9);
    expect(added).toBeLessThan(25.2);
  });
});
