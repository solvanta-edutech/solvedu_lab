import { beforeEach, describe, expect, it, vi } from "vitest";
import itemsJson from "../src/data/items.json";
import reactionsJson from "../src/data/reactions.json";
import { ChemistryBridge, type Outcome, type RefusalCode } from "../src/engine/bridge";
import * as chemistry from "../src/engine/chemistry";
import * as separation from "../src/engine/separation";
import type { Item, Observation, ReactionData, Vessel } from "../src/engine/types";
import { VesselRegistry, type VesselId } from "../src/engine/vessels";

// The real engine, wrapped so that one call at a time can be made to fail.
vi.mock("../src/engine/chemistry", async (original) => {
  const real = await original<typeof import("../src/engine/chemistry")>();
  return { ...real, addItem: vi.fn(real.addItem), step: vi.fn(real.step) };
});
vi.mock("../src/engine/separation", async (original) => {
  const real = await original<typeof import("../src/engine/separation")>();
  return { ...real, transfer: vi.fn(real.transfer), filter: vi.fn(real.filter) };
});

const items = itemsJson as unknown as Item[];
const data = reactionsJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;
/** Common salt solution: nothing here reacts with it, so its sodium can be counted. */
const salt: Item = { ...item("water"), id: "salt", name: "Sodium chloride solution", dispense: { volumeMl: 10, adds: { "Na+": 0.01, "Cl-": 0.01 } } };

const SEVEN: VesselId[] = ["beaker", "flask", "tube0", "tube1", "tube2", "tube3", "tube4"];

function lab(extra = false) {
  const reg = new VesselRegistry();
  if (extra) {
    reg.defineType({ id: "beaker100", name: "small beaker", kitId: "beaker100", capacityMl: 100, neck: "wide", glassJPerK: 40, glass: "borosilicate glass", heat: ["hotplate", "tripod", "bath"], stopper: false, centrifuge: false });
    reg.defineType({ id: "tube10", name: "small tube", kitId: "tube10", capacityMl: 10, neck: "narrow", glassJPerK: 8, glass: "soda glass", heat: [], stopper: true, centrifuge: true });
    reg.add({ id: "small", type: "beaker100" });
    reg.add({ id: "mini", type: "tube10" });
  }
  const clock = { t: 0 };
  return { reg, clock, bridge: new ChemistryBridge(reg, data, () => clock.t) };
}
type Lab = ReturnType<typeof lab>;

/** Every vessel, as an object and as a deep copy. */
const shot = ({ reg }: Lab) => reg.ids("all").map((id) => ({ id, v: reg.engineVessel(id), copy: structuredClone(reg.engineVessel(id)) }));
function same(l: Lab, before: ReturnType<typeof shot>) {
  expect(l.reg.ids("all")).toEqual(before.map((b) => b.id));
  for (const b of before) {
    expect(l.reg.engineVessel(b.id), b.id).toBe(b.v);
    expect(l.reg.engineVessel(b.id), b.id).toStrictEqual(b.copy);
  }
}
const good = <T>(r: Outcome<T>): T => {
  if (!r.ok) throw new Error(`refused: ${r.code}: ${r.message}`);
  return r.value;
};
const put = (l: Lab, id: VesselId, what: Item, ml: number) => good(l.bridge.addMeasured(id, what, ml));
function understandable(message: string) {
  expect(message).toMatch(/^[A-Z].*\.$/);
  expect(message.length).toBeGreaterThan(10);
  expect(message).not.toMatch(/undefined|NaN|\[object|null|Error/);
}
/** It is refused with this code, in plain words, and nothing at all has changed. */
function refused(l: Lab, act: () => Outcome<unknown>, code: RefusalCode) {
  const before = shot(l);
  const r = act();
  expect(r.ok).toBe(false);
  if (r.ok) return;
  expect(r.code).toBe(code);
  understandable(r.message);
  same(l, before);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {}); // the bridge logs an engine failure
});

describe.each([
  ["the lab's own vessels", false],
  ["two more kinds of vessel", true],
])("unsound operations change nothing: %s", (_, extra) => {
  const openVessel: VesselId = extra ? "small" : "beaker";
  const tube: VesselId = extra ? "mini" : "tube0";
  let l: Lab;
  beforeEach(() => {
    l = lab(extra);
    put(l, openVessel, item("cuso4"), 20);
    put(l, openVessel, item("naoh"), 10);
    put(l, tube, item("hcl"), 5);
    good(l.bridge.step(openVessel, 1)); // a precipitate, part of it settled
  });

  it("a vessel that does not exist", () => {
    const b = l.bridge;
    for (const bad of ["nowhere", "", "sink", "__proto__", "constructor", null, 3] as unknown as VesselId[]) {
      const acts: (() => Outcome<unknown>)[] = [
        () => b.add(bad, item("hcl")),
        () => b.addMeasured(bad, item("hcl"), 5),
        () => b.pour(bad, tube, 5),
        () => b.pour(openVessel, bad, 5),
        () => b.pourAway(bad, 5),
        () => b.tipOutSolids(bad),
        () => b.filter(bad, tube),
        () => b.filter(openVessel, bad),
        () => b.centrifuge(bad),
        () => b.decant(bad, tube),
        () => b.decant(openVessel, bad),
        () => b.drainLower(bad, tube),
        () => b.drainLower(openVessel, bad),
        () => b.distil(bad, tube, 100),
        () => b.distil(openVessel, bad, 100),
        () => b.seal(bad),
        () => b.unseal(bad),
        () => b.setHeat(bad, "hotplate", 10),
        () => b.splint(bad, "lit"),
        () => b.gasTest(bad, "limewater"),
        () => b.step(bad, 0.1),
        () => b.renew(bad),
        () => b.restore(bad, b.copy(openVessel)),
      ];
      for (const act of acts) {
        const before = shot(l);
        const r = act();
        expect(r).toMatchObject({ ok: false, code: "unknown-vessel" });
        same(l, before);
      }
      const before = shot(l);
      expect(b.roomMl(bad)).toBe(0);
      b.forgetFilm(bad);
      b.note(bad, "x", "info", { type: "system", ruleId: "x" });
      b.tidyNotes(bad, 0, () => []);
      same(l, before);
    }
    refused(l, () => b.pour("nowhere", tube, 5), "unknown-vessel");
  });

  it("a vessel into itself", () => {
    const b = l.bridge;
    refused(l, () => b.pour(openVessel, openVessel, 5), "same-vessel");
    refused(l, () => b.filter(openVessel, openVessel), "same-vessel");
    refused(l, () => b.decant(tube, tube), "same-vessel");
    refused(l, () => b.drainLower(openVessel, openVessel), "same-vessel");
    refused(l, () => b.distil(openVessel, openVessel, 100), "same-vessel");
  });

  it("amounts, speeds, temperatures and times that are not sound", () => {
    const b = l.bridge;
    for (const bad of [NaN, Infinity, -Infinity, 0, -0, -1, "5", null, undefined] as unknown as number[]) {
      refused(l, () => b.addMeasured(tube, item("hcl"), bad), "bad-amount");
      refused(l, () => b.pour(openVessel, tube, bad), "bad-amount");
      refused(l, () => b.pourAway(openVessel, bad), "bad-amount");
      refused(l, () => b.step(openVessel, bad), "bad-amount");
    }
    for (const bad of [NaN, Infinity, -Infinity, -1]) {
      refused(l, () => b.pour(openVessel, tube, 1, bad), "bad-amount");
      refused(l, () => b.pourAway(openVessel, 1, bad), "bad-amount");
      refused(l, () => b.setHeat(openVessel, "hotplate", bad), "bad-amount");
    }
    for (const bad of [NaN, Infinity, -Infinity]) {
      refused(l, () => b.distil(openVessel, tube, bad), "bad-amount");
      refused(l, () => b.setHeat(openVessel, "bath", 0, bad), "bad-amount");
      refused(l, () => b.splint(openVessel, "lit", bad), "bad-amount");
    }
  });

  it("reagents with no sound amounts", () => {
    const b = l.bridge;
    const hcl = item("hcl");
    const malformed = [
      null,
      undefined,
      {},
      { ...hcl, dispense: undefined },
      { ...hcl, dispense: { volumeMl: 10 } },
      { ...hcl, dispense: { volumeMl: NaN, adds: {} } },
      { ...hcl, dispense: { volumeMl: Infinity, adds: {} } },
      { ...hcl, dispense: { volumeMl: -5, adds: {} } },
      { ...hcl, dispense: { volumeMl: 10, adds: { "H+": NaN } } },
      { ...hcl, dispense: { volumeMl: 10, adds: { "H+": -0.01 } } },
      { ...hcl, dispense: { volumeMl: 10, adds: { "H+": "0.01" } } },
      { ...hcl, dispense: { volumeMl: 10, adds: { "H+": 101 } } }, // more than any reagent holds
      { ...hcl, dispense: { volumeMl: 10, adds: { "H+": 1e308, "OH-": 1e308 } } },
    ] as unknown as Item[];
    for (const bad of malformed) {
      refused(l, () => b.add(tube, bad), "bad-item");
      refused(l, () => b.addMeasured(tube, bad, 5), "bad-item");
    }
    refused(l, () => b.addMeasured(openVessel, item("mg"), 5), "bad-item"); // a solid by volume
    refused(l, () => b.addMeasured(openVessel, { ...hcl, dispense: { volumeMl: 0, adds: {} } }, 5), "bad-item");
  });

  it("taking from an empty vessel", () => {
    const b = l.bridge;
    refused(l, () => b.pour("flask", tube, 5), "empty");
    refused(l, () => b.pourAway("flask", 5), "empty");
    refused(l, () => b.filter("flask", tube), "empty");
    refused(l, () => b.decant("flask", tube), "empty");
    refused(l, () => b.drainLower("flask", tube), "empty");
    refused(l, () => b.distil("flask", tube, 100), "empty");
    refused(l, () => b.seal("flask"), "empty");
    good(b.add("flask", item("mg"))); // a solid alone is not liquid
    const r = b.pour("flask", tube, 5);
    expect(r).toMatchObject({ code: "empty", message: "There is no liquid in the conical flask." });
  });

  it("what this kind of vessel cannot do", () => {
    const b = l.bridge;
    refused(l, () => b.seal(openVessel), "unsupported");
    refused(l, () => b.centrifuge(openVessel), "unsupported");
    refused(l, () => b.centrifuge("flask"), "unsupported");
    refused(l, () => b.setHeat(tube, "hotplate", 100), "unsupported");
    refused(l, () => b.setHeat(tube, "tripod", 0), "unsupported");
    refused(l, () => b.setHeat(tube, "bath", 0, 60), "unsupported");
    refused(l, () => b.setHeat("flask", "tripod", 100), "unsupported"); // it stays clamped under the burette
    refused(l, () => b.setHeat(openVessel, "bench", 100), "unsupported"); // nothing there to heat it
    refused(l, () => b.setHeat(openVessel, "bath", 100, 60), "unsupported"); // the bath does the heating
    refused(l, () => b.setHeat(openVessel, "hotplate", 0, 60), "unsupported"); // a bath only in the bath
    refused(l, () => b.setHeat(openVessel, "bench", 0, 60), "unsupported");
    // The volumetric flask is filled at its own station.
    refused(l, () => b.pour(openVessel, "volflask", 5), "unsupported");
    refused(l, () => b.filter(openVessel, "volflask"), "unsupported");
    refused(l, () => b.decant(openVessel, "volflask"), "unsupported");
    refused(l, () => b.drainLower(openVessel, "volflask"), "unsupported");
    refused(l, () => b.distil(openVessel, "volflask", 100), "unsupported");
    good(b.seal(tube));
    refused(l, () => b.splint(tube, "lit"), "unsupported");
    refused(l, () => b.splint(tube, "glowing", 1), "unsupported");
    good(b.unseal(tube));
    expect(good(b.splint(tube, "lit")).splint).toBe("lit");
  });

  it("a copy that is not one of this vessel", () => {
    const b = l.bridge;
    const mine = b.copy(tube);
    refused(l, () => b.restore(tube, b.copy(openVessel)), "bad-item");
    refused(l, () => b.restore(openVessel, mine), "bad-item");
    refused(l, () => b.restore(tube, { ...mine, volumeMl: NaN }), "bad-item");
    refused(l, () => b.restore(tube, { ...mine, species: { "H+": Infinity } }), "bad-item");
    refused(l, () => b.restore("flask", b.copy("beaker")), "bad-item"); // as large, but another shape
    // A volume the engine got wrong (B4) must still be undoable: it is a true copy of what was there.
    for (const volumeMl of [-5, mine.capacityMl + 1]) {
      const other = lab(extra).bridge;
      good(other.restore(tube, { ...mine, volumeMl }));
      expect(other.copy(tube).volumeMl).toBe(volumeMl);
    }
    refused(l, () => b.restore(tube, { ...mine, species: undefined } as never), "bad-item");
    refused(l, () => b.restore(tube, { ...mine, species: [] } as never), "bad-item");
    refused(l, () => b.restore(tube, { ...mine, observations: {} } as never), "bad-item");
    refused(l, () => b.restore("tube1", { capacityMl: 20, volumeMl: -5, tempC: 20, observations: [] } as never), "bad-item");
    for (const bad of [null, undefined, {}, { capacityMl: mine.capacityMl }] as never[]) refused(l, () => b.restore(tube, bad), "bad-item");
  });
});

describe("how much fits", () => {
  it.each([
    ["beaker", 250],
    ["flask", 250],
    ["tube4", 20],
    ["volflask", 300],
    ["small", 100],
    ["mini", 10],
  ] as [VesselId, number][])("%s takes exactly %d cm³ and not a hair more", (id, ml) => {
    const l = lab(true);
    expect(l.bridge.roomMl(id)).toBe(ml);
    put(l, id, item("water"), ml);
    expect(l.reg.contents[id].volumeMl).toBe(ml);
    expect(l.bridge.roomMl(id)).toBe(0);
    good(l.bridge.renew(id));
    const r = l.bridge.addMeasured(id, item("water"), ml * (1 + 1e-12));
    expect(r).toMatchObject({ ok: false, code: "full" });
    expect(l.reg.contents[id].volumeMl).toBe(0);
  });

  it("keeps only the engine's note about an addition that does not fit", () => {
    for (const add of [(l: Lab) => l.bridge.add("tube0", item("hcl")), (l: Lab) => l.bridge.addMeasured("tube0", item("hcl"), 8)]) {
      const l = lab();
      put(l, "tube0", item("cuso4"), 10);
      put(l, "tube0", item("naoh"), 5);
      good(l.bridge.step("tube0", 1));
      good(l.bridge.centrifuge("tube0")); // the engine stirs a pellet up before it finds there is no room
      const before = shot(l);
      const r = add(l);
      expect(r).toMatchObject({ ok: false, code: "full" });
      if (!r.ok) understandable(r.message);
      const notes = l.reg.engineVessel("tube0").observations;
      expect(notes.slice(-1)[0]).toMatchObject({ type: "overflow", ruleId: "law.capacity" });
      notes.pop();
      same(l, before);
      expect(l.reg.contents.tube0.centrifuged).toBe(true);
    }
  });

  it("lets too much run over the side, as the engine does", () => {
    const l = lab();
    put(l, "beaker", salt, 50);
    put(l, "tube0", item("water"), 15);
    const r = l.bridge.pour("beaker", "tube0", 12);
    expect(r).toMatchObject({ ok: true, faults: [] });
    expect(good(r).landedMl).toBe(5);
    expect(good(r).leftMl).toBeCloseTo(12, 9);
    expect(l.reg.contents.tube0.volumeMl).toBe(20);
    expect(l.reg.contents.beaker.volumeMl).toBeCloseTo(38, 9);
    expect(l.reg.contents.beaker.observations.slice(-1)[0]).toMatchObject({ type: "overflow", ruleId: "apparatus.pour.overflow" });
    const again = good(l.bridge.pour("beaker", "tube0", 3)); // now quite full
    expect(again.landedMl).toBe(0);
    expect(again.leftMl).toBeCloseTo(3, 9);
  });

  it("drains a lower layer only into a vessel with room for it", () => {
    const l = lab(true);
    put(l, "flask", salt, 25);
    put(l, "flask", item("hexane"), 10);
    const low = separation.layers(l.reg.engineVessel("flask"))[0];
    expect(low.aqueous).toBe(true);
    refused(l, () => l.bridge.drainLower("flask", "tube0"), "full");
    refused(l, () => l.bridge.drainLower("flask", "mini"), "full");
    // Exactly enough room, and then a little less.
    put(l, "small", item("water"), 100 - low.volumeMl);
    const saved = l.bridge.copy("small");
    const r = l.bridge.drainLower("flask", "small");
    expect(r).toMatchObject({ ok: true, faults: [], value: { aqueous: true } });
    expect(l.reg.contents.small.volumeMl).toBeCloseTo(100, 9);
    expect(l.reg.contents.flask.species["Na+"]).toBeCloseTo(0, 12);

    good(l.bridge.restore("small", saved));
    put(l, "small", item("water"), 0.01);
    put(l, "beaker", salt, 25);
    put(l, "beaker", item("hexane"), 10);
    refused(l, () => l.bridge.drainLower("beaker", "small"), "full");
  });

  it("gives null, and the engine's note, when there is one layer", () => {
    const l = lab();
    put(l, "flask", item("water"), 25);
    expect(good(l.bridge.drainLower("flask", "tube0"))).toBeNull(); // more than the tube holds, but nothing runs
    expect(l.reg.contents.flask.observations.slice(-1)[0]).toMatchObject({ type: "separated", params: { layers: 1 } });
    expect(l.reg.contents.flask.volumeMl).toBe(25);
  });
});

describe("when the engine fails, the vessels are put back", () => {
  function two() {
    const l = lab();
    put(l, "beaker", item("cuso4"), 20);
    put(l, "beaker", item("naoh"), 10);
    good(l.bridge.step("beaker", 1));
    put(l, "tube0", item("hcl"), 5);
    return l;
  }
  const wreck = (a: Vessel, b: Vessel) => {
    a.volumeMl = 1;
    a.species = { "H+": 5 };
    delete a.forms;
    a.boilingSince = 3;
    a.observations.push({ t: 0, text: "half done", kind: "info" });
    b.species["Cu2+"] = 9;
    b.observations.push({ t: 0, text: "half done", kind: "info" });
  };

  it("if it throws half way through", () => {
    const l = two();
    const notes = [l.reg.engineVessel("beaker").observations, l.reg.engineVessel("tube0").observations];
    vi.mocked(separation.transfer).mockImplementationOnce((a, b) => {
      wreck(a, b);
      throw new Error("broken");
    });
    refused(l, () => l.bridge.pour("beaker", "tube0", 5), "engine-error");
    expect(console.error).toHaveBeenCalledTimes(1); // the learner sees plain words; the cause is logged
    expect(console.error).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ message: "broken" }));
    vi.mocked(separation.filter).mockImplementationOnce((a, b) => {
      wreck(a, b);
      throw new Error("broken");
    });
    refused(l, () => l.bridge.filter("beaker", "tube0"), "engine-error");
    expect(l.reg.engineVessel("beaker").observations).toBe(notes[0]);
    expect(l.reg.engineVessel("tube0").observations).toBe(notes[1]);
    expect(good(l.bridge.pour("beaker", "tube0", 5)).landedMl).toBe(5); // and it goes on working
  });

  it.each<[string, (a: Vessel, b: Vessel) => void]>([
    ["volume", (a) => (a.volumeMl = NaN)],
    ["temperature of the receiver", (_, b) => (b.tempC = Infinity)],
    ["amount", (_, b) => (b.species["H+"] = NaN)],
    ["indicator", (a) => (a.indicatorDrops.mo = NaN)],
    ["trapped gas", (a) => (a.headGas["H2(g)"] = NaN)],
    ["gas above the liquid", (a) => (a.openGas["H2(g)"] = -Infinity)],
    ["sediment", (a) => (a.settled["Cu(OH)2(s)"] = NaN)],
    ["traces", (_, b) => (b.unrinsed["H+"] = NaN)],
  ])("if it leaves a number that is not one: %s", (_, spoil) => {
    const l = two();
    vi.mocked(separation.transfer).mockImplementationOnce((a, b) => {
      wreck(a, b);
      spoil(a, b);
      return 5;
    });
    refused(l, () => l.bridge.pour("beaker", "tube0", 5), "engine-error");
  });

  it("if a reagent's amounts overflow, with the real engine", () => {
    const l = two();
    const vast: Item = { ...salt, dispense: { volumeMl: 1e-307, adds: { "Na+": 100 } } }; // each amount is allowed on its own
    refused(l, () => l.bridge.addMeasured("tube0", vast, 1), "engine-error");
  });

  it("keeps what the engine said when it turns an addition down, but nothing it did", () => {
    const l = two();
    const before = shot(l);
    vi.mocked(chemistry.addItem).mockImplementationOnce((v) => {
      v.species["H+"] = 9;
      v.observations.push({ t: 0, text: "Not here.", kind: "warning", type: "overflow" });
      return false;
    });
    expect(l.bridge.add("tube0", item("hcl"))).toMatchObject({ ok: false, code: "full" });
    expect(l.reg.engineVessel("tube0").observations.pop()?.text).toBe("Not here.");
    same(l, before);
  });
});

describe("the faults that Stage B4 corrected in the engine, and what the bridge says if one comes back", () => {
  it("a quick pour of more than fits a nearly full tube leaves nothing negative", () => {
    const l = lab();
    put(l, "beaker", salt, 10);
    put(l, "tube0", item("water"), 18);
    // 2 cm³ fit and 7.95 run over: that is all there was but the film, so nothing is left to splash.
    expect(l.bridge.pour("beaker", "tube0", 10, 5)).toEqual({ ok: true, value: { landedMl: 2, leftMl: 9.95 }, faults: [] });
    expect(l.reg.contents.beaker.species["Na+"]).toBeCloseTo(0, 12);
    expect(l.reg.contents.beaker.species["Na+"]).toBeGreaterThanOrEqual(0);

    // A fault that was there before is not blamed on a later operation.
    vi.mocked(separation.transfer).mockImplementationOnce((a) => {
      a.species["Na+"] = -1e-3;
      return 0;
    });
    put(l, "beaker", item("water"), 1);
    expect(l.bridge.pour("beaker", "tube1", 1)).toMatchObject({ ok: true, faults: ["negative-amount"] });
    expect(l.bridge.addMeasured("beaker", item("water"), 1)).toMatchObject({ ok: true, faults: [] });
    expect(l.bridge.pour("beaker", "tube1", 0.5)).toMatchObject({ ok: true, faults: [] });
    expect(l.bridge.gasTest("beaker", "splint")).toMatchObject({ ok: true, faults: [] });
  });

  it("nor do its indicator drops go negative", () => {
    const l = lab();
    put(l, "beaker", item("water"), 10);
    good(l.bridge.add("beaker", item("phth")));
    put(l, "tube0", item("water"), 18);
    expect(l.bridge.pour("beaker", "tube0", 10.15, 5)).toMatchObject({ ok: true, faults: [] });
    expect(Object.values(l.reg.contents.beaker.indicatorDrops)[0]).toBeGreaterThanOrEqual(0);
  });

  it("the same pour done slowly, or into a tube with room, has no fault", () => {
    for (const [inTube, rate] of [[18, 4], [18, undefined], [5, 5]] as [number, number | undefined][]) {
      const l = lab();
      put(l, "beaker", salt, 10);
      put(l, "tube0", item("water"), inTube);
      expect(l.bridge.pour("beaker", "tube0", 10, rate)).toMatchObject({ ok: true, faults: [] });
    }
  });

  it("filtering 100 cm³ into a tube accounts for all of it", () => {
    const l = lab();
    put(l, "beaker", salt, 100);
    expect(l.bridge.filter("beaker", "tube0")).toMatchObject({ ok: true, faults: [] });
    expect(l.reg.contents.beaker.observations.slice(-1)[0]).toMatchObject({ type: "overflow", params: { lostMl: 78.95 } }); // 100 = 20 + 1 in the paper + 0.05 on the glass + 78.95
    expect(l.reg.contents.beaker.volumeMl).toBe(0);
    expect(l.reg.contents.tube0.volumeMl).toBe(20);
    put(l, "beaker", salt, 100);
    expect(l.bridge.filter("beaker", "flask")).toMatchObject({ ok: true, faults: [] }); // the paper's 1 cm³ is no fault
    expect(l.reg.contents.flask.volumeMl).toBeCloseTo(99, 9);
  });

  it("more than a vessel holds: over-capacity", () => {
    const l = lab();
    put(l, "beaker", salt, 30);
    vi.mocked(separation.transfer).mockImplementationOnce((a, b) => {
      a.volumeMl -= 25;
      b.volumeMl += 25;
      return 25;
    });
    expect(l.bridge.pour("beaker", "tube0", 25)).toMatchObject({ ok: true, faults: ["over-capacity"] });
  });
});

describe("every operation, on every vessel", () => {
  const all = lab(true).reg.ids("all");
  it("has the seven, the volumetric flask and the two that were added", () => expect(all).toEqual([...SEVEN, "volflask", "small", "mini"]));

  it.each(all)("on its own: %s", (id) => {
    const l = lab(true);
    const b = l.bridge;
    const type = l.reg.type(id);
    const did = (r: Outcome<unknown>) => expect(r).toMatchObject({ ok: true, faults: [] });
    did(b.addMeasured(id, item("hcl"), 5));
    did(b.add(id, item("mg")));
    did(b.step(id, 0.5));
    expect(l.reg.contents[id].gasRate["H2(g)"]).toBeGreaterThan(0);
    did(b.splint(id, "lit", 7)); // a depth past the liquid counts as down to it
    did(b.gasTest(id, "splint"));
    if (type.stopper) {
      did(b.seal(id));
      expect(l.reg.contents[id].sealed).toBe(true);
      did(b.unseal(id));
    } else expect(b.seal(id)).toMatchObject({ code: "unsupported" });
    expect(l.reg.contents[id].sealed).toBe(false);
    if (type.centrifuge) {
      did(b.centrifuge(id));
      expect(l.reg.contents[id].centrifuged).toBe(true);
    } else expect(b.centrifuge(id)).toMatchObject({ code: "unsupported" });
    const warm = b.setHeat(id, "hotplate", 200);
    if (type.heat.includes("hotplate")) {
      did(warm);
      const was = l.reg.contents[id].tempC;
      did(b.step(id, 1));
      expect(l.reg.contents[id].tempC).toBeGreaterThan(was);
    } else expect(warm).toMatchObject({ code: "unsupported" });
    if (type.heat.includes("bath")) {
      did(b.setHeat(id, "bath", 0, 60));
      expect(l.reg.contents[id]).toMatchObject({ heatW: 0, bathC: 60 });
    }
    did(b.setHeat(id, "bench", 0));
    expect(l.reg.contents[id]).toMatchObject({ heatW: 0, bathC: null });
    expect(b.tipOutSolids(id)).toMatchObject({ ok: true, value: true });
    expect(b.tipOutSolids(id)).toMatchObject({ ok: true, value: false });
    expect(good(b.pourAway(id, 2)).leftMl).toBeCloseTo(2, 9);
    did(b.renew(id));
    expect(l.reg.contents[id]).toStrictEqual(l.reg.fresh(id));
  });

  it("between any two", () => {
    for (const from of all)
      for (const into of all) {
        if (from === into || into === "volflask") continue; // that one takes nothing from other glassware
        const l = lab(true);
        const b = l.bridge;
        const did = <T>(r: Outcome<T>) => {
          expect(r, `${from} into ${into}`).toMatchObject({ ok: true, faults: [] });
          return good(r);
        };
        const start = () => {
          did(b.renew(from));
          did(b.renew(into));
          did(b.addMeasured(from, salt, 5));
          did(b.addMeasured(from, item("hexane"), 3));
        };
        start();
        expect(did(b.pour(from, into, 2, 3))).toEqual({ landedMl: 2, leftMl: 2 });
        start();
        did(b.filter(from, into));
        expect(l.reg.contents[into].volumeMl).toBeCloseTo(6.95, 9); // 1 in the paper, 0.05 on the glass
        start();
        expect(did(b.decant(from, into))).toBeCloseTo(8 - separation.sepData.decantLeavesMl, 9);
        start();
        expect(did(b.drainLower(from, into))).toMatchObject({ aqueous: true });
        expect(l.reg.contents[into].species["Na+"]).toBeCloseTo(0.005, 12);
        start();
        const run = did(b.distil(from, into, 80));
        expect(run.fractions).toEqual(["hexane (bp 69 °C)"]);
        expect(run.collectedMl).toBeCloseTo(3, 1);
        expect(l.reg.contents[into].volumeMl).toBeCloseTo(run.collectedMl, 9);
      }
  });
});

describe("copies, washing, notes and time", () => {
  it("comes back to a copy, which later work does not change", () => {
    const l = lab(true);
    for (const id of ["beaker", "tube2", "mini"] as VesselId[]) {
      put(l, id, item("hcl"), 5);
      const saved = l.bridge.copy(id);
      const then = structuredClone(saved);
      good(l.bridge.add(id, item("mg")));
      good(l.bridge.step(id, 1));
      expect(saved).toStrictEqual(then);
      expect(l.reg.contents[id]).not.toEqual(then);
      expect(l.bridge.restore(id, saved)).toMatchObject({ ok: true, faults: [] });
      expect(l.reg.contents[id]).toStrictEqual(then);
      put(l, id, item("water"), 1); // the copy stays a copy, so it can be used again
      expect(saved).toStrictEqual(then);
    }
  });

  it("renews one vessel and leaves the others", () => {
    const l = lab();
    put(l, "tube0", salt, 5);
    put(l, "tube1", salt, 5);
    good(l.bridge.renew("tube0"));
    expect(l.reg.contents.tube0).toMatchObject({ volumeMl: 0, capacityMl: 20, neck: "narrow", species: {}, unrinsed: {}, observations: [] });
    expect(l.reg.contents.tube1.volumeMl).toBe(5);
  });

  it("forgets a film too thin to matter, and no other", () => {
    const l = lab();
    const v = l.reg.engineVessel("beaker");
    v.unrinsed = { "Na+": 1e-7 };
    l.bridge.forgetFilm("beaker");
    expect(v.unrinsed).toEqual({});
    v.unrinsed = { "Na+": 1e-3 };
    l.bridge.forgetFilm("beaker");
    expect(v.unrinsed).toEqual({ "Na+": 1e-3 });
    v.unrinsed = { "Na+": 1e-7 };
    v.volumeMl = 5; // not emptied
    l.bridge.forgetFilm("beaker");
    expect(v.unrinsed).toEqual({ "Na+": 1e-7 });
  });

  it("writes a note at the time it is, and tidies only the new ones", () => {
    const l = lab();
    const texts = () => l.reg.contents.beaker.observations.map((o) => o.text);
    const say = (text: string) => l.bridge.note("beaker", text, "info", { type: "system", ruleId: "test" });
    l.clock.t = 12;
    say("a");
    expect(l.reg.contents.beaker.observations[0]).toMatchObject({ t: 12, text: "a", kind: "info", type: "system", ruleId: "test" });
    say("b");
    say("c");
    const list = l.reg.engineVessel("beaker").observations;
    let given: Observation[] = [];
    l.bridge.tidyNotes("beaker", 1, (made) => ((given = made), [{ ...made[0], text: "b and c" }]));
    expect(given.map((o) => o.text)).toEqual(["b", "c"]);
    expect(texts()).toEqual(["a", "b and c"]);
    expect(l.reg.engineVessel("beaker").observations).toBe(list);
    l.bridge.tidyNotes("beaker", 1, () => []);
    expect(texts()).toEqual(["a"]);
  });

  it("dissolves air in new liquid, in every vessel, once", () => {
    const l = lab(true);
    for (const id of l.reg.ids("all")) put(l, id, item("water"), 10);
    l.bridge.airTick();
    const o2 = (id: VesselId) => l.reg.contents[id].species["O2(g)"];
    const first = o2("beaker");
    expect(first).toBeGreaterThan(0);
    for (const id of l.reg.ids("all")) expect(o2(id), id).toBeCloseTo(first, 15);
    l.bridge.airTick();
    expect(o2("beaker")).toBe(first);
    l.reg.engineVessel("beaker").tempC = 80; // warming drives some off
    l.bridge.airTick();
    expect(o2("beaker")).toBeLessThan(first);
    l.reg.engineVessel("small").volumeMl = 5; // half taken out
    l.bridge.airTick();
    expect(o2("small")).toBeCloseTo(first / 2, 12);
  });

  it("lets time pass in one vessel, and takes it back if the engine fails", () => {
    const l = lab();
    for (const id of ["beaker", "tube0"] as VesselId[]) {
      put(l, id, item("hcl"), 10);
      good(l.bridge.add(id, item("mg")));
    }
    good(l.bridge.step("beaker", 1));
    expect(l.reg.contents.beaker.species["Mg(s)"]).toBeLessThan(0.004);
    expect(l.reg.contents.tube0.species["Mg(s)"]).toBe(0.004);
    vi.mocked(chemistry.step).mockImplementationOnce((v) => void (v.tempC = NaN));
    refused(l, () => l.bridge.step("beaker", 1), "engine-error");
    vi.mocked(chemistry.step).mockImplementationOnce((v) => {
      v.species = {};
      v.observations.push({ t: 0, text: "half done", kind: "info" });
      throw new Error("broken");
    });
    refused(l, () => l.bridge.step("beaker", 1), "engine-error");
    expect(console.error).toHaveBeenCalledTimes(1);
  });
});

/* ---------- a long, mixed-up session ---------- */

/** Small seeded generator (mulberry32), so a failure can be repeated. */
function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Where a number that is not one is, or null. */
function notANumber(x: unknown, path: string): string | null {
  if (typeof x === "number") return Number.isFinite(x) ? null : path;
  if (x && typeof x === "object")
    for (const [k, y] of Object.entries(x)) {
      const bad = notANumber(y, `${path}.${k}`);
      if (bad) return bad;
    }
  return null;
}

/** A vessel as text, whatever order its fields are in (putting one back can change that). */
const asText = (v: Vessel) => JSON.stringify(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)));

describe("3000 random operations", () => {
  it("never throw, never change anything when refused, and lose nothing without saying so", () => {
    const rnd = seeded(20261223);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
    const l = lab(true);
    const { reg, bridge: b } = l;
    const ids = reg.ids("all");
    const COUNTED = ["Na+", "C6H14(l)"]; // nothing here reacts with either
    const anyId = () => (rnd() < 0.04 ? "nowhere" : pick(ids));
    const anyMl = () => (rnd() < 0.12 ? pick([NaN, Infinity, 0, -3]) : pick([0.05, 1, 3, 8, 15, 40, 120]) * (0.5 + rnd()));
    const anyRate = () => pick([undefined, undefined, 1, 3, 6, 20, NaN, -1]);
    const reagents = [salt, salt, item("water"), item("hexane"), item("mg"), item("phth")];
    const count = { ok: 0, refused: 0 };
    const amount = (v: Vessel, s: string) => (s === "volume" ? v.volumeMl : (v.species[s] ?? 0));
    const film = (v: Vessel, s: string) => (s === "volume" ? (v.film?.ml ?? 0) : (v.unrinsed[s] ?? 0));

    for (let i = 0; i < 3000; i++) {
      l.clock.t = i;
      const from = anyId();
      const into = anyId();
      const ml = anyMl();
      const rate = anyRate();
      const what = pick(reagents);
      const op = pick(["add", "measure", "measure", "measure", "pour", "pour", "pour", "away", "filter", "decant", "drain", "distil", "spin", "seal", "unseal", "heat", "splint", "gas", "tip", "step", "step", "renew", "undo"] as const);
      const was = new Map(ids.map((id) => [id, { v: reg.engineVessel(id), json: asText(reg.engineVessel(id)), copy: b.copy(id) as Vessel }]));
      const act = (): Outcome<unknown> => {
        switch (op) {
          case "add": return b.add(from, what);
          case "measure": return b.addMeasured(from, what, ml);
          case "pour": return b.pour(from, into, ml, rate);
          case "away": return b.pourAway(from, ml, rate);
          case "filter": return b.filter(from, into);
          case "decant": return b.decant(from, into);
          case "drain": return b.drainLower(from, into);
          case "distil": return b.distil(from, into, pick([60, 75, 100, NaN]));
          case "spin": return b.centrifuge(from);
          case "seal": return b.seal(from);
          case "unseal": return b.unseal(from);
          case "heat": return b.setHeat(from, pick(["bench", "hotplate", "tripod", "bath"] as const), pick([0, 0, 300, -1]), pick([null, null, 60, NaN]));
          case "splint": return b.splint(from, pick(["lit", "glowing"] as const), pick([0, 1, NaN]));
          case "gas": return b.gasTest(from, pick(["splint", "limewater"] as const));
          case "tip": return b.tipOutSolids(from);
          case "step": return b.step(from, pick([0.05, 0.5, 5, 0, NaN]));
          case "renew": return b.renew(from);
          case "undo": return reg.has(from) ? b.restore(from, b.copy(pick(ids))) : b.restore(from, b.copy("beaker"));
        }
      };
      const at = `operation ${i}: ${op} ${from} ${into} ${ml} ${rate} ${what.id}`;
      const r = act();

      for (const id of ids) expect(notANumber(reg.engineVessel(id), id), at).toBeNull();

      if (!r.ok) {
        count.refused++;
        understandable(r.message.replace('"nowhere"', "x"));
        for (const [id, w] of was) {
          const v = reg.engineVessel(id);
          expect(v, at).toBe(w.v);
          if (r.code === "full" && id === from && (op === "add" || op === "measure")) {
            expect(v.observations.length, at).toBe(w.copy.observations.length + 1);
            expect(asText({ ...v, observations: v.observations.slice(0, -1) }), at).toBe(w.json);
          } else expect(asText(v), at).toBe(w.json);
        }
        continue;
      }
      count.ok++;

      // A vessel that took no part is untouched.
      const two = ["pour", "filter", "decant", "drain", "distil"].includes(op);
      for (const [id, w] of was) if (id !== from && !(two && id === into)) expect(asText(reg.engineVessel(id)), at).toBe(w.json);

      expect(r.faults, at).toEqual([]);
      if (op !== "renew" && op !== "undo") {
        const a0 = was.get(from)!.copy;
        const receiver = two ? into : from;
        const c0 = was.get(receiver)!.copy;
        const poured = r.value as { landedMl: number; leftMl: number };
        for (const s of [...COUNTED, "volume"]) {
          const total = (vs: Vessel[]) => vs.reduce((n, v) => n + amount(v, s) + film(v, s), 0); // the film is one more place, and nothing is in two
          const before = total([...was.values()].map((w) => w.copy));
          const after = total(ids.map((id) => reg.engineVessel(id)));
          let expected = before;
          if (op === "add") expected += s === "volume" ? what.dispense.volumeMl : (what.dispense.adds[s] ?? 0);
          if (op === "measure") expected += s === "volume" ? ml : ((what.dispense.adds[s] ?? 0) * ml) / what.dispense.volumeMl;
          if (op === "pour") expected -= (amount(a0, s) * (poured.leftMl - poured.landedMl)) / a0.volumeMl;
          if (op === "away") expected -= (amount(a0, s) * poured.leftMl) / (s === "volume" ? a0.volumeMl : Math.max(a0.volumeMl, 1e-9)); // the engine takes no share from a film thinner than this
          if (op === "filter") {
            const clung = film(reg.engineVessel(from), "volume") - film(a0, "volume");
            const lostMl = a0.volumeMl - clung - (reg.contents[into].volumeMl - c0.volumeMl - film(c0, "volume"));
            const spilt = reg.contents[from].observations.slice(a0.observations.length).reduce((n, o) => n + (o.type === "overflow" ? Number(o.params!.lostMl) : 0), 0);
            expect(lostMl - spilt, at).toBeLessThanOrEqual(separation.sepData.filterPaperRetainsMl + 0.006); // the note is rounded
            expected -= (amount(a0, s) * lostMl) / a0.volumeMl;
          }
          if (op === "step" && s === "volume") expect(after, at).toBeLessThanOrEqual(before + 1e-9); // it may boil away
          else expect(Math.abs(after - expected), `${at}: ${s}`).toBeLessThan(s === "volume" ? 1e-7 : 1e-10);
        }
      }
      if (i % 25 === 0) {
        b.airTick();
        b.forgetFilm(from);
        b.tidyNotes(from, 5, () => []); // keep the lists short
      }
    }
    // It was a real mixture.
    expect(count.ok).toBeGreaterThan(1000);
    expect(count.refused).toBeGreaterThan(300);
  });
});
