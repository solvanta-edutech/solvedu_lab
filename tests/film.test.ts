// The film on emptied glass has one owner, and is counted once (docs/FILM_CORRECTION.md).
import { beforeEach, describe, expect, it } from "vitest";
import itemsJson from "../src/data/items.json";
import dataJson from "../src/data/reactions.json";
import { FILM_ML } from "../src/engine/chemistry";
import { resetRoom } from "../src/engine/room";
import { differences, LabSession, replay, TICK_S } from "../src/engine/session";
import { PROVISIONAL_RESIDUAL, residualProblems, type ResidualVolume } from "../src/engine/residual";
import { VesselRegistry, VESSEL_TYPES, withResiduals } from "../src/engine/vessels";
import residualJson from "../src/data/residual-volumes.json";
import type { Item, ReactionData } from "../src/engine/types";

const items = itemsJson as Item[];
const data = dataJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;
const json = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const wait = (s: LabSession, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / TICK_S); i++) s.tick();
};
let s: LabSession;
beforeEach(() => {
  resetRoom();
  s = new LabSession(data, 1);
});
const v = (id: string) => s.registry.contents[id];
const film = (id: string) => ({ ml: v(id).film?.ml ?? 0, n: v(id).unrinsed });
/** All of a substance in glass, contents and films together, as the engine has it. */
const inGlass = (x: string, of = s) => of.registry.ids("all").reduce((n, id) => n + (of.registry.contents[id].species[x] ?? 0) + (of.registry.contents[id].unrinsed[x] ?? 0), 0);
const mlInGlass = () => s.registry.ids("all").reduce((n, id) => n + v(id).volumeMl + film(id).ml, 0);
/** The engine and the ledger agree on every place, film included, and nothing is unexplained. */
function agree(of = s, what = "") {
  const l = of.materials.ledger;
  expect(l.audit().off, what).toEqual([]);
  expect(l.places("unexplained"), what).toEqual([]);
  for (const id of of.registry.ids("all")) {
    const c = of.registry.contents[id];
    for (const [place, has] of [[`vessel:${id}`, c.species], [`film:${id}`, c.unrinsed]] as const) {
      const led = l.at(place);
      for (const x of new Set([...Object.keys(has), ...Object.keys(led)])) {
        if (x === "H2O(l)" || x.startsWith("indicator") || !(x in has)) continue;
        expect(Math.abs((led[x] ?? 0) - (has[x] ?? 0)), `${what} ${place} ${x}`).toBeLessThan(1e-10);
      }
    }
  }
}
const CU = "Cu2+";
const fill = (id: string, ml: number, what = "cuso4") => s.bridge.addMeasured(id, item(what), ml);

describe("emptying", () => {
  it("in part leaves no film, and every mole is in one of the two", () => {
    fill("beaker", 40);
    const had = inGlass(CU);
    for (const ml of [1, 5, 13.7, 20]) {
      s.bridge.pour("beaker", "flask", ml);
      expect(film("beaker")).toEqual({ ml: 0, n: {} });
      expect(inGlass(CU)).toBeCloseTo(had, 15);
      expect(mlInGlass()).toBeCloseTo(40, 12);
      agree();
    }
  });
  it.each([
    ["beaker", "flask", undefined, 39.95, 0],
    ["beaker", "flask", 200, null, 0],
    ["beaker", "tube0", 5, 20, 19.95],
  ] as const)("all of it, from %s into %s at %s: the film is taken out of what leaves", (a, b, rate, landed, over) => {
    fill(a, 40);
    const had = v(a).species[CU];
    s.bridge.pour(a, b, 1000, rate);
    expect(v(a).volumeMl).toBe(0);
    expect(film(a).ml).toBe(FILM_ML);
    expect(film(a).n[CU]).toBeCloseTo((had * FILM_ML) / 40, 15);
    if (landed !== null) expect(v(b).volumeMl).toBeCloseTo(landed, 9);
    const lost = s.materials.spills.reduce((n, p) => n + (s.materials.ledger.at(p.id)[CU] ?? 0), 0);
    expect(inGlass(CU) + lost).toBeCloseTo(had, 14);
    if (over) expect(lost).toBeCloseTo((had * over) / 40, 12);
    agree();
  });
  it("into the sink: what is on the glass did not go down it", () => {
    fill("beaker", 40);
    const had = inGlass(CU);
    s.bridge.pourAway("beaker", 40, undefined, "sink");
    expect(s.materials.ledger.at("drain:sink")[CU]).toBeCloseTo(had * (39.95 / 40), 14);
    expect(inGlass(CU)).toBeCloseTo(had * (0.05 / 40), 15);
    agree();
  });
  it("less than a drop all stays, and nothing lands", () => {
    fill("tube0", 0.03);
    expect(s.bridge.pour("tube0", "beaker", 5)).toMatchObject({ ok: true, value: { landedMl: 0 } });
    expect([v("tube0").volumeMl, film("tube0").ml, v("beaker").volumeMl]).toEqual([0, 0.03, 0]);
    agree();
  });
  it("sediment that stays is not in the film as well", () => {
    fill("beaker", 20);
    fill("beaker", 20, "naoh");
    wait(s, 600);
    const had = inGlass("Cu(OH)2(s)");
    expect(v("beaker").settled["Cu(OH)2(s)"]).toBeGreaterThan(0);
    s.bridge.pour("beaker", "flask", 1000);
    expect(inGlass("Cu(OH)2(s)")).toBeCloseTo(had, 14);
    agree();
  });
  it("by filtering: receiver, paper and film add up to what there was", () => {
    fill("beaker", 40);
    s.bridge.filter("beaker", "flask");
    expect(v("flask").volumeMl).toBeCloseTo(38.95, 12);
    expect(film("beaker").ml).toBe(FILM_ML);
    const [paper] = s.materials.papers;
    expect(inGlass(CU) + s.materials.ledger.at(paper.id)[CU]).toBeCloseTo(0.04 * (v("flask").species[CU] / v("flask").volumeMl) * 1000, 12);
    agree();
  });
  it("by pipette: it draws no more than leaves the film, and delivers all it drew", () => {
    fill("beaker", 20);
    const no = s.materials.draw("pipette25", "beaker", 20, "20.0");
    expect(no).toMatchObject({ ok: false });
    expect(v("beaker").volumeMl).toBe(20);
    expect(s.materials.draw("pipette25", "beaker", 19.9, "19.9")).toMatchObject({ ok: true });
    s.materials.runIn("pipette25", "flask");
    expect(v("flask").volumeMl).toBeCloseTo(19.9, 9);
    expect(mlInGlass()).toBeCloseTo(20, 9);
    agree();
  });
});

describe("again and again", () => {
  it("40 pours to and fro end with what there was, to the last bit that matters", () => {
    fill("beaker", 40, "hcl");
    const had = inGlass("H+");
    for (let i = 0; i < 40; i++) {
      s.bridge.pour(i % 2 ? "flask" : "beaker", i % 2 ? "beaker" : "flask", 1000);
      expect(inGlass("H+"), `pour ${i}`).toBeCloseTo(had, 13);
      expect(mlInGlass(), `pour ${i}`).toBeCloseTo(40, 10);
    }
    agree();
  });
  it("round five vessels, small ones overflowing, 200 times", () => {
    const round = ["beaker", "flask", "tube0", "tube1", "tube2"];
    fill("beaker", 60);
    const had = inGlass(CU);
    for (let i = 0; i < 200; i++) {
      s.bridge.pour(round[i % 5], round[(i + 1) % 5], i % 3 ? 1000 : 7, i % 4 ? undefined : 60);
      agree(s, `pour ${i}`);
    }
    const lost = s.materials.spills.reduce((n, p) => n + (s.materials.ledger.at(p.id)[CU] ?? 0), 0);
    expect(inGlass(CU) + lost).toBeCloseTo(had, 12);
  });
});

describe("what takes the film up", () => {
  it("the next liquid, once: its substances and its own 0.05 cm³", () => {
    fill("beaker", 40);
    s.bridge.pour("beaker", "flask", 1000);
    const trace = film("beaker").n[CU];
    fill("beaker", 10, "water");
    expect(v("beaker").volumeMl).toBeCloseTo(10.05, 12);
    expect(v("beaker").species[CU]).toBeCloseTo(trace, 15);
    expect(film("beaker")).toEqual({ ml: 0, n: {} });
    fill("beaker", 10, "water");
    expect(v("beaker").species[CU]).toBeCloseTo(trace, 15);
    agree();
  });
  it("not a solid by itself", () => {
    fill("beaker", 40);
    s.bridge.pour("beaker", "flask", 1000);
    s.bridge.add("beaker", item("caco3"));
    expect(film("beaker").ml).toBe(FILM_ML);
    expect(v("beaker").volumeMl).toBe(0);
    agree();
  });
  it("rinsing: each one leaves a two-hundredth or less, and the washings hold the rest", () => {
    fill("beaker", 40);
    const had = inGlass(CU);
    s.bridge.pour("beaker", "flask", 1000);
    let trace = film("beaker").n[CU];
    for (let i = 0; i < 3; i++) {
      s.bridge.addMeasured("beaker", item("water"), 10, { rinse: true });
      s.bridge.pourAway("beaker", 1000, undefined, "sink");
      const now = film("beaker").n[CU] ?? 0;
      expect(now).toBeCloseTo((trace * 0.05) / 10.05, 15);
      trace = now;
      expect(inGlass(CU) + s.materials.ledger.at("drain:sink")[CU]).toBeCloseTo(had, 14);
      agree(s, `rinse ${i}`);
    }
  });
  it("washing up: film and all, down the drain", () => {
    fill("beaker", 40);
    const had = inGlass(CU);
    s.bridge.pour("beaker", "flask", 1000);
    s.bridge.renew("beaker");
    expect(film("beaker")).toEqual({ ml: 0, n: {} });
    const gone = s.materials.ledger.places("drain").reduce((n, p) => n + (s.materials.ledger.at(p)[CU] ?? 0), 0);
    expect(inGlass(CU) + gone).toBeCloseTo(had, 15);
    agree();
  });
  it("indicator goes with it: the drops are shared out, not copied, and a trace is not listed", () => {
    fill("beaker", 40, "naoh");
    s.bridge.add("beaker", item("phth"));
    const drops = () => s.registry.ids("all").reduce((n, id) => n + (v(id).indicatorDrops.phth ?? v(id).indicatorDrops.phenolphthalein ?? 0) + Object.values(v(id).film?.drops ?? {}).reduce((x, y) => x + y, 0), 0);
    const had = drops();
    expect(had).toBeGreaterThan(0);
    s.bridge.pour("beaker", "flask", 1000);
    expect(drops()).toBeCloseTo(had, 12);
    fill("beaker", 20, "water");
    expect(drops()).toBeCloseTo(had, 12);
    agree();
  });
  it("a vessel with a film has that much less room, so it never holds more than it can", () => {
    fill("tube0", 20);
    s.bridge.pour("tube0", "beaker", 1000);
    expect(fill("tube0", 20)).toMatchObject({ ok: false, code: "full" });
    s.bridge.pour("beaker", "tube0", 1000);
    expect(v("tube0").volumeMl).toBeLessThanOrEqual(20);
    agree();
  });
});

describe("undo, replay and a saved session", () => {
  const empties = () => {
    fill("beaker", 40);
    s.bridge.add("beaker", item("phth"));
    s.bridge.pour("beaker", "flask", 1000);
  };
  it("undo gives the film back to the liquid it came from", () => {
    fill("beaker", 40);
    const p = s.checkpoint();
    const was = json(s.registry.contents.beaker);
    s.bridge.pour("beaker", "flask", 1000);
    s.rollback(p, ["beaker"]);
    expect(json(v("beaker"))).toEqual(was);
    expect(v("flask").volumeMl).toBe(0);
    expect(s.materials.ledger.at("film:beaker")).toEqual({});
    agree();
  });
  it("undo of what took the film up puts it back on the glass", () => {
    empties();
    const was = json([v("beaker"), s.materials.ledger.at("film:beaker")]);
    const p = s.checkpoint();
    fill("beaker", 10, "water");
    expect(film("beaker").ml).toBe(0);
    s.rollback(p, ["beaker"]);
    expect(json([v("beaker"), s.materials.ledger.at("film:beaker")])).toEqual(was);
    agree();
  });
  it("a saved session comes back with its films, and goes on just the same", () => {
    empties();
    const saved = json(s.snapshot());
    const on = (x: LabSession) => {
      x.bridge.addMeasured("beaker", item("naoh"), 10);
      x.bridge.pour("beaker", "tube0", 1000);
      wait(x, 20);
      return x.snapshot();
    };
    const here = on(s);
    resetRoom();
    const back = new LabSession(data, saved.seed, saved);
    expect(back.registry.contents.beaker.film!.ml).toBe(FILM_ML);
    agree(back, "just loaded");
    expect(differences(on(back), here, 0)).toEqual([]);
    agree(back);
  });
  it("and plays back, films, undo and all", () => {
    empties();
    const p = s.checkpoint();
    fill("beaker", 10, "water");
    s.rollback(p, ["beaker"]);
    fill("beaker", 5, "naoh");
    s.bridge.filter("beaker", "tube1");
    const r = json(s.record());
    const again = replay(r, data);
    expect(differences(again.snapshot(), r.end)).toEqual([]);
    agree(again);
  });
});

describe("what stays on the glass, by kind of vessel", () => {
  const weighed: ResidualVolume = { cm3: 0.3, basis: "measured", source: "a test, not a real measurement", readings: 10, spreadCm3: 0.04 };
  it("nothing is established yet, so every vessel says that its figure is an assumption", () => {
    expect(residualJson.vessels).toEqual({});
    for (const id of s.registry.ids("all")) expect(s.registry.residual(id)).toBe(PROVISIONAL_RESIDUAL);
    expect(PROVISIONAL_RESIDUAL).toMatchObject({ cm3: 0.05, basis: "assumption", source: expect.stringMatching(/PROVISIONAL/) });
  });
  it("a measurement changes that kind alone, and the ledger follows without being told", () => {
    const start = s.snapshot();
    const own = new LabSession(data, 1, { ...start, types: withResiduals(start.types, { beaker250: weighed }) });
    s = own;
    fill("beaker", 40);
    const had = inGlass(CU);
    s.bridge.pour("beaker", "flask", 1000);
    expect([film("beaker").ml, v("flask").volumeMl]).toEqual([0.3, 39.7]);
    s.bridge.pour("flask", "beaker", 1000);
    expect(film("flask").ml).toBe(0.05);
    expect(inGlass(CU)).toBeCloseTo(had, 15);
    expect(mlInGlass()).toBeCloseTo(40, 12);
    expect(s.registry.residual("beaker")).toEqual(weighed);
    agree();
    // The session keeps the figure it began with, washed or saved or played back.
    s.bridge.renew("beaker");
    expect(v("beaker").residualMl).toBe(0.3);
    const again = replay(json(s.record()), data);
    expect(differences(again.snapshot(), s.snapshot(), 0)).toEqual([]);
    expect(again.registry.residual("beaker")).toEqual(weighed);
  });
  it("one that is not sound, or does not say where it came from, is refused", () => {
    expect(residualProblems(weighed, 250)).toEqual([]);
    for (const bad of [{ cm3: -1 }, { cm3: NaN }, { cm3: 13 }, { basis: "guess" }, { source: " " }, { readings: 1 }, { spreadCm3: undefined }]) expect(residualProblems({ ...weighed, ...bad } as ResidualVolume, 250), JSON.stringify(bad)).toHaveLength(1);
    expect(() => new VesselRegistry(withResiduals(VESSEL_TYPES, { beaker250: { ...weighed, source: "" } }))).toThrow(/name its source/);
  });
});
