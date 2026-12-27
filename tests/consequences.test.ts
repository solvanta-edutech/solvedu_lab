// Stage 4: consequences — pour splashes and overflow, stoppered-vessel pressure,
// contamination carry-over and hot-apparatus handling. Unit tests plus the shared
// fixture fixtures/scenarios/consequences.json, which is the SAME file run by
// app/test/consequences_test.dart, so both engines must agree on losses, pressures,
// trace carry-over and the notes they raise.
//
// Golden values are produced by the TS engine:
//   $env:REGEN_FIXTURE="1"; npx vitest run tests/consequences.test.ts
// then committed; the Dart run must reproduce them within the tolerances below.

import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fixture from "../fixtures/scenarios/consequences.json";
import itemsJson from "../src/data/items.json";
import reactionsJson from "../src/data/reactions.json";
import {
  addItem,
  addVolume,
  createVessel,
  fastForward,
  pressureAtm,
  readings,
  seal,
  unseal,
} from "../src/engine/chemistry";
import { centrifuge, decant, filter, transfer } from "../src/engine/separation";
import type { Item, ReactionData, Vessel } from "../src/engine/types";

const items = itemsJson as unknown as Item[];
const data = reactionsJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;

const ticks = (v: Vessel, n: number) => fastForward(v, data, n * 0.05, 0);
const notes = (v: Vessel) => v.observations.map((o) => o.text);
const hasNote = (v: Vessel, sub: string) => notes(v).some((x) => x.includes(sub));

/** 50 cm³ of salt water in a 250 cm³ flask. */
function salty() {
  const v = createVessel(250);
  v.volumeMl = 50;
  v.species["Na+"] = 0.005;
  v.species["Cl-"] = 0.005;
  return v;
}

describe("pouring has consequences", () => {
  it("a quick pour into a test tube splashes a quarter away", () => {
    const v = salty();
    const tube = createVessel(20);
    expect(transfer(v, tube, 10, 0, 25)).toBe(10); // 10 cm³ landed…
    expect(v.volumeMl).toBeCloseTo(37.5, 9); // …but 12.5 left the flask
    expect(v.species["Na+"]).toBeCloseTo(0.00375, 9);
    expect(tube.volumeMl).toBeCloseTo(10, 9);
    expect(tube.species["Na+"]).toBeCloseTo(0.001, 9);
    expect(hasNote(v, "Poured too quickly: 2.5 cm³ splashed out and was lost.")).toBe(true);
  });

  it("a careful pour lands every drop", () => {
    const v = salty();
    const tube = createVessel(20);
    transfer(v, tube, 10, 0, 3);
    expect(v.volumeMl).toBeCloseTo(40, 9);
    expect(v.species["Na+"]).toBeCloseTo(0.004, 9);
    expect(tube.volumeMl).toBeCloseTo(10, 9);
    expect(hasNote(v, "splashed")).toBe(false);
  });

  it("pouring more than the room spills the excess onto the bench", () => {
    const v = salty();
    const tube = createVessel(20);
    expect(transfer(v, tube, 30, 0)).toBe(20); // only the room lands in the tube
    expect(v.volumeMl).toBeCloseTo(20, 9); // 30 cm³ left the flask in total
    expect(v.species["Na+"]).toBeCloseTo(0.002, 9);
    expect(tube.volumeMl).toBeCloseTo(20, 9);
    expect(hasNote(v, "The receiving vessel was full: 10.0 cm³ ran onto the bench and was lost.")).toBe(true);
  });

  it("without a rate no splash is judged (scripts pour carefully)", () => {
    const v = salty();
    const tube = createVessel(20);
    transfer(v, tube, 10, 0);
    expect(v.volumeMl).toBeCloseTo(40, 9);
    expect(hasNote(v, "splashed")).toBe(false);
  });

  it("the splash leaves the solute behind in proportion", () => {
    const v = salty();
    const tube = createVessel(20);
    transfer(v, tube, 10, 0, 25);
    // Concentration is unchanged by the loss: 0.00375 mol in 37.5 cm³ = 0.001 in 10.
    expect(v.species["Na+"] / v.volumeMl).toBeCloseTo(0.005 / 50, 12);
    expect(tube.species["Na+"] / tube.volumeMl).toBeCloseTo(0.005 / 50, 12);
  });
});

describe("hot apparatus", () => {
  it("handling a vessel above 50 °C warns every time", () => {
    const hot = () => {
      const v = createVessel(250);
      v.volumeMl = 40;
      v.tempC = 85;
      v.species["Na+"] = 0.004;
      return v;
    };
    const a = hot();
    transfer(a, createVessel(20), 5, 0);
    expect(hasNote(a, "too hot to handle: use tongs or a heatproof mat.")).toBe(true);

    const b = hot();
    filter(b, createVessel(250), 0);
    expect(hasNote(b, "too hot to handle")).toBe(true);

    const c = hot();
    centrifuge(c, 0);
    expect(hasNote(c, "too hot to handle")).toBe(true);

    const d = hot();
    decant(d, createVessel(250), 0);
    expect(hasNote(d, "too hot to handle")).toBe(true);
  });

  it("hot liquid into a cold tube risks cracking, but not into warm glass or a beaker", () => {
    const hot = () => {
      const v = createVessel(250);
      v.volumeMl = 40;
      v.tempC = 85;
      v.species["Na+"] = 0.004;
      return v;
    };
    const coldTube = hot();
    transfer(coldTube, createVessel(20), 5, 0); // receiver at 25 °C
    expect(hasNote(coldTube, "glass can crack from the sudden change")).toBe(true);

    const warmTube = hot();
    const tube2 = createVessel(20);
    tube2.tempC = 50; // already warmed
    transfer(warmTube, tube2, 5, 0);
    expect(hasNote(warmTube, "glass can crack")).toBe(false);

    const beaker = hot();
    transfer(beaker, createVessel(250), 5, 0); // wide mouth: no shock warning
    expect(hasNote(beaker, "glass can crack")).toBe(false);
  });
});

describe("stoppered vessels", () => {
  it("sealing and unsealing note the change and reset the pressure", () => {
    const v = createVessel(250);
    v.volumeMl = 40;
    seal(v, 0);
    expect(v.sealed).toBe(true);
    expect(pressureAtm(v)).toBe(1); // only the air already in the headspace
    expect(hasNote(v, "The vessel is stoppered")).toBe(true);

    v.headGas["H2(g)"] = 0.004;
    unseal(v, 0);
    expect(v.sealed).toBe(false);
    expect(pressureAtm(v)).toBeUndefined();
    expect(v.headGas).toEqual({});
    expect(hasNote(v, "The stopper is out: the trapped gas escapes into the room.")).toBe(true);
  });

  it("open vessels have no gauge pressure at all", () => {
    const v = createVessel(250);
    v.volumeMl = 40;
    expect(pressureAtm(v)).toBeUndefined();
    expect(readings(v, data).pressureAtm).toBeUndefined();
  });

  it("pressure grows while the flask is stoppered and giving off gas", () => {
    const v = createVessel(250);
    v.volumeMl = 40;
    v.species["Mg(s)"] = 0.004;
    v.species["H+"] = 0.02;
    v.species["Cl-"] = 0.02;
    seal(v, 0);
    ticks(v, 400);
    expect(v.sealed).toBe(true);
    expect(v.headGas["H2(g)"]).toBeGreaterThan(0.001);
    const p = pressureAtm(v)!;
    expect(p).toBeGreaterThan(1);
    expect(p).toBeLessThan(1.5); // below the burst point
    expect(readings(v, data).pressureAtm).toBeCloseTo(p, 12);
  });

  it("the stopper pops out before anything bursts", () => {
    const v = createVessel(250);
    v.volumeMl = 40;
    v.species["Mg(s)"] = 0.05;
    v.species["H+"] = 0.04;
    v.species["Cl-"] = 0.04;
    seal(v, 0);
    ticks(v, 800);
    expect(v.sealed).toBe(false);
    expect(v.headGas).toEqual({});
    expect(pressureAtm(v)).toBeUndefined();
    expect(hasNote(v, "The stopper pops out")).toBe(true);
    expect(hasNote(v, "far too much for a stoppered vessel")).toBe(true);
  });
});

describe("contamination from an unrinsed vessel", () => {
  /** The blue-mixture flask: sodium sulphate solution with copper(II) hydroxide. */
  function dirtyFlask() {
    const v = createVessel(250);
    v.volumeMl = 40;
    v.species["Na+"] = 0.04;
    v.species["SO4^2-"] = 0.02;
    v.species["Cu(OH)2(s)"] = 0.02;
    return v;
  }

  it("filtering records one drop of the old contents", () => {
    const v = dirtyFlask();
    filter(v, createVessel(250), 0);
    expect(v.volumeMl).toBe(0);
    expect(v.unrinsed["Na+"]).toBeCloseTo(0.04 * (0.05 / 40), 12); // 0.05 cm³ of 40 cm³
    expect(v.unrinsed["Cu(OH)2(s)"]).toBeCloseTo(0.02 * (0.05 / 40), 12);
    expect(v.film).toEqual({ ml: 0.05, drops: {} });
    expect(hasNote(v, "not rinsed")).toBe(false); // only warns when they join new contents
  });

  it("the traces join whatever you add next, with a warning", () => {
    const v = dirtyFlask();
    filter(v, createVessel(250), 0);
    addVolume(v, item("water"), 10, data, 0);
    expect(v.volumeMl).toBeCloseTo(10.05, 9); // with the film's own liquid
    expect(v.species["Na+"]).toBeCloseTo(0.04 * (0.05 / 40), 12);
    expect(v.species["SO4^2-"]).toBeCloseTo(0.02 * (0.05 / 40), 12);
    expect(v.species["Cu(OH)2(s)"]).toBeCloseTo(0.02 * (0.05 / 40), 12);
    expect(v.unrinsed).toEqual({}); // flushed once — no double counting
    expect(hasNote(v, "This vessel was not rinsed after its last use")).toBe(true);
  });

  it("adding to a clean vessel raises no contamination warning", () => {
    const v = createVessel(250);
    addVolume(v, item("water"), 10, data, 0);
    expect(hasNote(v, "not rinsed")).toBe(false);
    expect(v.unrinsed).toEqual({});
  });

  it("pouring from an emptied vessel keeps a trace behind for its own next use", () => {
    const v = createVessel(250);
    v.volumeMl = 20;
    v.species["Na+"] = 0.002;
    const tube = createVessel(20);
    transfer(v, tube, 20, 0); // drains the flask completely
    expect(v.volumeMl).toBe(0);
    expect(v.unrinsed["Na+"]).toBeCloseTo(0.002 * (0.05 / 20), 12);
    // The tube you poured into was clean, so it warns about nothing…
    expect(tube.unrinsed).toEqual({});
    // …but re-using the drained flask itself flushes its own traces back in.
    addVolume(v, item("water"), 5, data, 0);
    expect(v.species["Na+"]).toBeCloseTo(0.002 * (0.05 / 20), 12);
    expect(hasNote(v, "This vessel was not rinsed after its last use")).toBe(true);
  });
});

describe("particle forms travel with the solid", () => {
  it("pouring moves the forms in proportion to the solid", () => {
    const v = createVessel(250);
    v.volumeMl = 40;
    v.species["Cu(OH)2(s)"] = 0.02;
    (v.forms ??= {})["Cu(OH)2(s)"] = { powder: 0.015, granules: 0.005 };
    const tube = createVessel(20);
    transfer(v, tube, 10, 0);
    expect(tube.species["Cu(OH)2(s)"]).toBeCloseTo(0.005, 9);
    expect(tube.forms?.["Cu(OH)2(s)"]?.powder).toBeCloseTo(0.00375, 9);
    expect(tube.forms?.["Cu(OH)2(s)"]?.granules).toBeCloseTo(0.00125, 9);
    expect(v.forms?.["Cu(OH)2(s)"]?.powder).toBeCloseTo(0.01125, 9);
    expect(v.forms?.["Cu(OH)2(s)"]?.granules).toBeCloseTo(0.00375, 9);
  });

  it("filtering clears the forms of the solids that left with the paper", () => {
    const v = createVessel(250);
    v.volumeMl = 40;
    v.species["Cu(OH)2(s)"] = 0.02;
    (v.forms ??= {})["Cu(OH)2(s)"] = { powder: 0.02 };
    filter(v, createVessel(250), 0);
    expect(v.forms ?? {}).toEqual({});
  });
});

// ---------------------------------------------------------------- shared fixture

interface FixSetup {
  capacityMl?: number;
  volumeMl?: number;
  tempC?: number;
  species?: Record<string, number>;
  indicators?: string[];
  forms?: Record<string, Record<string, number>>;
  sealed?: boolean;
  receiver?: { capacityMl?: number; volumeMl?: number; tempC?: number; species?: Record<string, number> };
}
interface FixAction {
  op: "ticks" | "seal" | "unseal" | "transfer" | "filter" | "decant" | "centrifuge" | "addVolume" | "addItem";
  n?: number;
  ml?: number;
  rateMlS?: number;
  item?: string;
  volumeMl?: number;
}
interface FixSide {
  species?: Record<string, number>;
  volumeMl?: number;
  tempC?: number;
  sealed?: boolean;
  pressureAtm?: number | null;
  headGas?: Record<string, number>;
  unrinsed?: Record<string, number>;
  forms?: Record<string, Record<string, number>>;
  notes?: string[];
  noNotes?: string[];
}
interface FixRun {
  id: string;
  description: string;
  setup: FixSetup;
  actions: FixAction[];
  expect: FixSide & { receiver?: FixSide };
}

/**
 * The phone app reads the same file, and its own engine still counts the film twice (docs/FILM_CORRECTION.md). So
 * the file keeps what the phone app gives, and what the corrected engine gives is said here. Both go when the phone
 * app is corrected: that is a change to it, which needs approval of its own.
 */
const FILM_CORRECTED: Record<string, Partial<FixRun["expect"]>> = {
  "contamination-after-filter": {
    volumeMl: 10.05,
    receiver: { species: { "Na+": (0.04 * 38.95) / 40, "SO4^2-": (0.02 * 38.95) / 40 }, volumeMl: 38.95, tempC: 25, unrinsed: {}, forms: {} },
  },
};
const runs = (fixture as unknown as { runs: FixRun[] }).runs.map((r) => ({ ...r, expect: { ...r.expect, ...FILM_CORRECTED[r.id] } }));

function run(r: FixRun) {
  const v = createVessel(r.setup.capacityMl ?? 250);
  v.volumeMl = r.setup.volumeMl ?? 0;
  v.tempC = r.setup.tempC ?? 25;
  for (const [s, n] of Object.entries(r.setup.species ?? {})) v.species[s] = n;
  for (const i of r.setup.indicators ?? []) v.indicatorDrops[i] = 3; // a usual dose
  for (const [s, by] of Object.entries(r.setup.forms ?? {})) (v.forms ??= {})[s] = { ...by };
  v.sealed = r.setup.sealed ?? false;
  let recv: Vessel | null = null;
  if (r.setup.receiver) {
    const rc = r.setup.receiver;
    recv = createVessel(rc.capacityMl ?? 250);
    recv.volumeMl = rc.volumeMl ?? 0;
    recv.tempC = rc.tempC ?? 25;
    for (const [s, n] of Object.entries(rc.species ?? {})) recv.species[s] = n;
  }
  let t = 0;
  for (const a of r.actions) {
    switch (a.op) {
      case "ticks":
        t = fastForward(v, data, (a.n ?? 0) * 0.05, t);
        break;
      case "seal":
        seal(v, t);
        break;
      case "unseal":
        unseal(v, t);
        break;
      case "transfer":
        transfer(v, recv!, a.ml ?? 0, t, a.rateMlS);
        break;
      case "filter":
        filter(v, recv!, t);
        break;
      case "decant":
        decant(v, recv!, t);
        break;
      case "centrifuge":
        centrifuge(v, t);
        break;
      case "addVolume":
        addVolume(v, item(a.item!), a.volumeMl ?? 0, data, t);
        break;
      case "addItem":
        addItem(v, item(a.item!), data, t);
        break;
    }
  }
  return { v, recv };
}

function sideState(v: Vessel): FixSide {
  return {
    species: { ...v.species },
    volumeMl: v.volumeMl,
    tempC: v.tempC,
    sealed: v.sealed,
    pressureAtm: pressureAtm(v) ?? null,
    headGas: { ...v.headGas },
    unrinsed: { ...v.unrinsed },
    forms: JSON.parse(JSON.stringify(v.forms ?? {})),
  };
}

function compute(r: FixRun): FixSide & { receiver?: FixSide } {
  const { v, recv } = run(r);
  const out: FixSide & { receiver?: FixSide } = { ...sideState(v) };
  if (r.setup.receiver && recv) out.receiver = sideState(recv);
  return out;
}

if (process.env.REGEN_FIXTURE) {
  writeFileSync(
    new URL("../fixtures/scenarios/consequences.json", import.meta.url),
    `${JSON.stringify({ ...fixture, runs: runs.filter((r) => !FILM_CORRECTED[r.id]).map((r) => ({ ...r, expect: { ...r.expect, ...compute(r) } })) }, null, 2)}\n`,
  );
}

function expectSide(v: Vessel, e: FixSide, label: string) {
  if (e.species) {
    expect(Object.keys(v.species).sort(), `${label} species keys`).toEqual(Object.keys(e.species).sort());
    for (const [s, n] of Object.entries(e.species)) expect(v.species[s] ?? 0, `${label} species ${s}`).toBeCloseTo(n, 9);
  }
  if (e.volumeMl !== undefined) expect(v.volumeMl, `${label} volumeMl`).toBeCloseTo(e.volumeMl, 9);
  if (e.tempC !== undefined) expect(v.tempC, `${label} tempC`).toBeCloseTo(e.tempC, 6);
  if (e.sealed !== undefined) expect(v.sealed, `${label} sealed`).toBe(e.sealed);
  if (e.pressureAtm !== undefined) {
    if (e.pressureAtm === null) expect(pressureAtm(v) ?? null, `${label} pressureAtm`).toBeNull();
    else expect(pressureAtm(v)!, `${label} pressureAtm`).toBeCloseTo(e.pressureAtm, 9);
  }
  if (e.headGas) {
    expect(Object.keys(v.headGas).sort(), `${label} headGas keys`).toEqual(Object.keys(e.headGas).sort());
    for (const [s, n] of Object.entries(e.headGas)) expect(v.headGas[s] ?? 0, `${label} headGas ${s}`).toBeCloseTo(n, 9);
  }
  if (e.unrinsed) {
    expect(Object.keys(v.unrinsed).sort(), `${label} unrinsed keys`).toEqual(Object.keys(e.unrinsed).sort());
    for (const [s, n] of Object.entries(e.unrinsed)) expect(v.unrinsed[s] ?? 0, `${label} unrinsed ${s}`).toBeCloseTo(n, 12);
  }
  if (e.forms) {
    expect(Object.keys(v.forms ?? {}).sort(), `${label} forms keys`).toEqual(Object.keys(e.forms).sort());
    for (const [s, by] of Object.entries(e.forms)) {
      const got = v.forms?.[s] ?? {};
      expect(Object.keys(got).sort(), `${label} forms ${s} keys`).toEqual(Object.keys(by).sort());
      for (const [f, n] of Object.entries(by)) expect((got as Record<string, number>)[f] ?? 0, `${label} forms ${s}/${f}`).toBeCloseTo(n, 9);
    }
  }
  const all = v.observations.map((o) => o.text);
  for (const sub of e.notes ?? []) expect(all.some((x) => x.includes(sub)), `${label} note "${sub}"`).toBe(true);
  for (const sub of e.noNotes ?? []) expect(all.some((x) => x.includes(sub)), `${label} no note "${sub}"`).toBe(false);
}

describe("stage 4 shared fixture: fixtures/scenarios/consequences.json", () => {
  for (const r of runs) {
    it(`${r.id}: ${r.description}`, () => {
      const { v, recv } = run(r);
      expectSide(v, r.expect, r.id);
      if (r.expect.receiver) {
        expect(recv, `${r.id} receiver exists`).not.toBeNull();
        expectSide(recv!, r.expect.receiver, `${r.id} receiver`);
      }
    });
  }
});
