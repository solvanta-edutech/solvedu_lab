import { afterEach, describe, expect, it } from "vitest";
import dataJson from "../src/data/reactions.json";
import itemsJson from "../src/data/items.json";
import { addVolume, createVessel, pressureAtm, readings, seal, step } from "../src/engine/chemistry";
import { fullMol } from "../src/engine/headspace";
import { boilingPointC, getRoom, pressureAtAltitude, resetRoom, setRoom, STANDARD_ROOM } from "../src/engine/room";
import type { Item, ReactionData, Vessel } from "../src/engine/types";

const data = dataJson as unknown as ReactionData;
const items = itemsJson as unknown as Item[];
const item = (id: string) => items.find((i) => i.id === id)!;

function run(v: Vessel, seconds: number, t0 = 0) {
  let t = t0;
  for (let i = 0; i < seconds * 10; i++) {
    t += 0.1;
    step(v, data, 0.1, t);
  }
  return t;
}

afterEach(() => resetRoom());

describe("room conditions", () => {
  it("default to exactly 25 °C and one atmosphere, the values the shared fixtures assume", () => {
    expect(getRoom()).toEqual(STANDARD_ROOM);
    expect(boilingPointC()).toBe(100);
    const v = createVessel(250);
    expect(v.tempC).toBe(25);
  });

  it("air pressure falls with height, and water boils below 100 °C in the hills", () => {
    expect(pressureAtAltitude(0)).toBeCloseTo(101.325, 3);
    expect(pressureAtAltitude(2360)).toBeGreaterThan(75);
    expect(pressureAtAltitude(2360)).toBeLessThan(78);
    expect(boilingPointC(pressureAtAltitude(270))).toBeGreaterThan(99);
    expect(boilingPointC(pressureAtAltitude(270))).toBeLessThan(99.4);
    // About 92 °C in Addis Ababa: a well-known textbook figure is 92-93 °C.
    const addis = boilingPointC(pressureAtAltitude(2360));
    expect(addis).toBeGreaterThan(91.5);
    expect(addis).toBeLessThan(92.8);
  });

  it("water heated in a high lab boils, and stays, at the lower boiling point", () => {
    setRoom({ kPa: pressureAtAltitude(2360) });
    const v = createVessel(250);
    addVolume(v, item("water"), 100, data, 0);
    v.heatW = 400;
    run(v, 120);
    const r = readings(v, data);
    expect(r.boiling).toBe(true);
    expect(v.tempC).toBeCloseTo(boilingPointC(), 3);
    expect(v.tempC).toBeLessThan(93);
    expect(v.volumeMl).toBeLessThan(100); // boiling away
  });

  it("liquids arrive at room temperature and hot ones cool towards the room", () => {
    setRoom({ tempC: 18 });
    const v = createVessel(250);
    addVolume(v, item("water"), 50, data, 0);
    expect(v.tempC).toBeCloseTo(18, 6);
    v.tempC = 60;
    run(v, 1200);
    expect(v.tempC).toBeGreaterThan(18);
    expect(v.tempC).toBeLessThan(18.5);
  });

  it("a warmer room makes a reaction go faster (Arrhenius, through the liquid's temperature)", () => {
    const fizz = (tempC: number) => {
      setRoom({ tempC });
      const v = createVessel(250);
      addVolume(v, item("h2o2"), 10, data, 0);
      addVolume(v, item("water"), 40, data, 0);
      v.species["MnO2(s)"] = 0.0023;
      const before = v.species["H2O2(aq)"] ?? 0;
      run(v, 20);
      return before - (v.species["H2O2(aq)"] ?? 0);
    };
    const cool = fizz(18);
    const warm = fizz(32);
    expect(warm).toBeGreaterThan(cool * 1.3);
  });

  it("a sealed vessel starts from the room's air pressure, and the headspace holds less gas up high", () => {
    const sea = createVessel(250);
    addVolume(sea, item("water"), 50, data, 0);
    const seaFull = fullMol(sea);
    setRoom({ kPa: 80 });
    const high = createVessel(250);
    addVolume(high, item("water"), 50, data, 0);
    seal(high, 0);
    expect(pressureAtm(high)).toBeCloseTo(80 / 101.325, 6);
    expect(fullMol(high) / seaFull).toBeCloseTo(80 / 101.325, 3);
  });

  it("clamps impossible values to what a school lab can be", () => {
    setRoom({ tempC: 200, kPa: 5 });
    expect(getRoom()).toEqual({ tempC: 45, kPa: 60 });
    setRoom({ tempC: Number.NaN });
    expect(getRoom().tempC).toBe(45);
  });
});
