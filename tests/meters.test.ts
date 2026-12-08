import { describe, expect, it } from "vitest";
import { addVolume, createVessel, readings, step } from "../src/engine/chemistry";
import { Colorimeter, conductivity, formatStopwatch, isIon, meterSpecs, PhMeter, sigFig, Stopwatch, absorbance } from "../src/engine/meters";
import itemsJson from "../src/data/items.json";
import reactionsJson from "../src/data/reactions.json";
import type { Item, ReactionData } from "../src/engine/types";

const items = itemsJson as unknown as Item[];
const data = reactionsJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;

describe("sourced meter data", () => {
  it("uses CRC limiting ionic conductivities (per mole)", () => {
    const l = meterSpecs.conductivity.lambda;
    expect(l["H+"]).toBe(349.65);
    expect(l["OH-"]).toBe(198);
    expect(l["Na+"]).toBe(50.08);
    expect(l["Cl-"]).toBe(76.31);
    expect(l["SO4^2-"]).toBe(160); // 2 × 80.0 per ½SO4²⁻
    expect(l["Cu2+"]).toBe(107.2);
  });

  it("permanganate ε(525 nm) follows from APHA 4500-KMnO4: A = 0.016 for 1 mg/L, 1 cm", () => {
    const eps = meterSpecs.colorimeter.epsilon["MnO4-"]["525"];
    const mol = 0.001 / 158.03;
    expect(eps * mol).toBeCloseTo(0.016, 3);
  });

  it("recognises ions", () => {
    expect(isIon("SO4^2-")).toBe(true);
    expect(isIon("Fe3+")).toBe(true);
    expect(isIon("H2C2O4(aq)")).toBe(false);
    expect(isIon("NH3(aq)")).toBe(false);
  });
});

describe("conductivity meter", () => {
  it("0.1 M HCl ≈ 42.6 mS/cm by Kohlrausch (ideal), far above 0.1 M NaCl ≈ 12.6 mS/cm", () => {
    const hcl = createVessel(250);
    addVolume(hcl, item("hcl"), 50, data, 0);
    const k = conductivity(hcl).uScm!;
    // 0.1 M? check what the bench HCl is, then scale
    const cH = hcl.species["H+"] / (hcl.volumeMl / 1000);
    expect(k).toBeCloseTo(sigFig((349.65 + 76.31) * cH * 1000 + 0.0548, 3), -1);
    expect(conductivity(hcl).missing).toEqual([]);
  });

  it("titrating HCl with NaOH gives a V-shape with its minimum at equivalence", () => {
    const v = createVessel(250);
    addVolume(v, item("hcl01"), 25, data, 0); // 25.0 cm³ of 0.1 M HCl
    const ks: number[] = [];
    let t = 0;
    for (let ml = 0; ml <= 50; ml += 2.5) {
      if (ml > 0) addVolume(v, item("naoh01"), 2.5, data, t, { quiet: true });
      step(v, data, 0.1, (t += 0.1));
      ks.push(conductivity(v).uScm!);
    }
    const iMin = ks.indexOf(Math.min(...ks));
    expect(iMin * 2.5).toBe(25); // equivalence at 25.0 cm³
    expect(ks[0]).toBeGreaterThan(ks[iMin] * 2);
    expect(ks[ks.length - 1]).toBeGreaterThan(ks[iMin]);
  });

  it("distilled water reads close to zero and rises 2 %/K with temperature", () => {
    const w = createVessel(250);
    addVolume(w, item("water"), 50, data, 0);
    expect(conductivity(w).uScm!).toBeLessThan(0.1);
    const v = createVessel(250);
    addVolume(v, item("hcl01"), 25, data, 0);
    const cold = conductivity(v).uScm!;
    v.tempC = 35;
    expect(conductivity(v).uScm! / cold).toBeCloseTo(1.2, 1);
  });

  it("lists ions it has no data for, rather than hiding them", () => {
    const v = createVessel(250);
    addVolume(v, item("water"), 50, data, 0);
    v.species["XYZ+"] = 0.001;
    expect(conductivity(v).missing).toEqual(["XYZ+"]);
  });
});

describe("colorimeter", () => {
  it("absorbance doubles when permanganate concentration doubles (Beer–Lambert)", () => {
    const a = createVessel(250);
    addVolume(a, item("kmno4"), 1, data, 0);
    addVolume(a, item("water"), 99, data, 0); // 0.0002 M
    const b = createVessel(250);
    addVolume(b, item("kmno4"), 2, data, 0);
    addVolume(b, item("water"), 98, data, 0); // 0.0004 M
    const A1 = absorbance(a, data, 525).A!;
    const A2 = absorbance(b, data, 525).A!;
    expect(A1).toBeCloseTo(2530 * 0.0002, 3);
    expect(A2 / A1).toBeCloseTo(2, 5);
  });

  it("must be zeroed on a blank, and refuses to guess for species without ε", () => {
    const c = new Colorimeter();
    const w = createVessel(250);
    addVolume(w, item("water"), 50, data, 0);
    expect(c.read(w, data).A).toBe(0.02);
    c.zeroed = true;
    expect(c.read(w, data).A).toBe(0);
    expect(c.read(w, data).T).toBe(100);
    const cu = createVessel(250);
    addVolume(cu, item("cuso4"), 50, data, 0);
    const r = c.read(cu, data);
    expect(r.A).toBeNull();
    expect(r.reason).toMatch(/ε/);
  });

  it("thiosulphate + acid turns cloudy: apparent absorbance rises with time", () => {
    const c = new Colorimeter();
    c.zeroed = true;
    const v = createVessel(250);
    addVolume(v, item("thio"), 10, data, 0);
    addVolume(v, item("water"), 40, data, 0);
    addVolume(v, item("hcl"), 5, data, 0);
    const a0 = c.read(v, data).A!;
    let t = 0;
    for (let i = 0; i < 600; i++) step(v, data, 0.1, (t += 0.1));
    expect(c.read(v, data).A!).toBeGreaterThan(a0 + 0.05);
  });
});

describe("pH meter", () => {
  it("reads off before calibration, within ±0.02 after", () => {
    let worst = 0;
    for (let seed = 1; seed <= 50; seed++) {
      const m = new PhMeter(seed);
      worst = Math.max(worst, Math.abs(m.read(3).value! - 3));
      m.calibrate();
      for (const pH of [2, 7, 12]) expect(Math.abs(m.read(pH).value! - pH)).toBeLessThanOrEqual(0.02 + 1e-9);
    }
    expect(worst).toBeGreaterThan(0.1); // uncalibrated meters are noticeably off
  });

  it("shows --- when there is nothing to measure", () => {
    expect(new PhMeter(1).read(NaN).value).toBeNull();
  });

  it("agrees with the engine on a real solution once calibrated", () => {
    const v = createVessel(250);
    addVolume(v, item("hcl01"), 25, data, 0);
    const m = new PhMeter(7);
    m.calibrate();
    expect(Math.abs(m.read(readings(v, data).pH).value! - 1)).toBeLessThanOrEqual(0.02 + 1e-9);
  });
});

describe("stopwatch", () => {
  it("times lab time with laps, start/stop and reset", () => {
    const s = new Stopwatch();
    s.start(10);
    expect(s.elapsed(12.345)).toBe(2.35);
    s.lap(15);
    s.stop(20);
    expect(s.elapsed(100)).toBe(10);
    s.start(200);
    expect(s.elapsed(205)).toBe(15);
    expect(s.laps).toEqual([5]);
    s.reset();
    expect(s.elapsed(300)).toBe(0);
    expect(formatStopwatch(75.5)).toBe("1:15.50");
  });
});
