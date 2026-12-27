// Stage 3: observations — precipitate settling, indicator colour blending and
// settled-pour rules. Unit tests plus the shared fixture fixtures/scenarios/
// observations.json, which is the SAME file run by app/test/observations_test.dart,
// so both engines must agree on settled amounts, labels and liquid colours.
//
// Golden values are produced by the TS engine:
//   REGEN_FIXTURE=1 npx vitest run tests/observations.test.ts    (PowerShell: $env:REGEN_FIXTURE=1; ...)
// then committed; the Dart run must reproduce them within the tolerances below.

import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fixture from "../fixtures/scenarios/observations.json";
import itemsJson from "../src/data/items.json";
import reactionsJson from "../src/data/reactions.json";
import { addItem, createVessel, fastForward, readings, settleTau } from "../src/engine/chemistry";
import { centrifuge, decant, filter, transfer } from "../src/engine/separation";
import type { Item, ReactionData, Vessel } from "../src/engine/types";

const items = itemsJson as unknown as Item[];
const data = reactionsJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;

/** Advance whole fixed ticks (0.05 s each). */
const ticks = (v: Vessel, n: number) => fastForward(v, data, n * 0.05, 0);

/** Copper(II) hydroxide: the instant reaction makes 0.005 mol of blue precipitate in 50 mL. */
function cuoh2() {
  const v = createVessel();
  v.volumeMl = 50;
  v.species["Cu2+"] = 0.005;
  v.species["OH-"] = 0.012;
  return v;
}

/** A vessel at a chosen pH in 50 mL (acid below 7, alkali above). */
function atPH(p: number, indicators?: string[]) {
  const v = createVessel();
  v.volumeMl = 50;
  if (p < 7) v.species["H+"] = Math.pow(10, -p) * 0.05;
  else if (p > 7) v.species["OH-"] = Math.pow(10, p - 14) * 0.05;
  for (const i of indicators ?? []) v.indicatorDrops[i] = 3; // a usual dose
  return v;
}

describe("precipitate settling", () => {
  it("sinks with the τ from separation.json and conserves the total moles", () => {
    const v = cuoh2();
    ticks(v, 1); // the instant reaction forms the precipitate
    const total = v.species["Cu(OH)2(s)"];
    expect(total).toBeCloseTo(0.005, 12);
    expect(settleTau("Cu(OH)2(s)")).toBe(60);
    ticks(v, 399); // 20 s in all
    const settled = v.settled["Cu(OH)2(s)"] ?? 0;
    // exponential: settled = total × (1 − e^(−t/τ))
    expect(settled).toBeCloseTo(total * (1 - Math.exp(-20 / 60)), 9);
    expect(settled).toBeGreaterThan(0);
    expect(settled).toBeLessThan(total);
    expect(v.species["Cu(OH)2(s)"]).toBeCloseTo(total, 12); // sinking moves no moles
  });

  it("keeps the per-species τ and the default from separation.json", () => {
    expect(settleTau("S(s)")).toBe(300); // colloidal sulphur settles slowly
    expect(settleTau("Cu(s)")).toBe(45);
    expect(settleTau("DNP-hydrazone(s)")).toBe(120); // defaultTauS
    const v = createVessel();
    v.volumeMl = 50;
    v.species["S(s)"] = 0.01;
    ticks(v, 1200); // 60 s
    expect(v.settled["S(s)"]).toBeCloseTo(0.01 * (1 - Math.exp(-60 / 300)), 9);
  });

  it("fires the settling observation once, when it has sunk", () => {
    const v = cuoh2();
    ticks(v, 1);
    expect(v.observations.some((o) => o.text.includes("settles to the bottom"))).toBe(false);
    ticks(v, 12000); // 600 s ≫ 5τ
    const notes = v.observations.filter((o) => o.text.includes("settles to the bottom"));
    expect(notes).toHaveLength(1);
    expect(notes[0].text).toBe("The pale blue precipitate settles to the bottom of the flask.");
    expect(v.settled["Cu(OH)2(s)"]).toBeCloseTo(v.species["Cu(OH)2(s)"], 12); // snapped to all of it
    ticks(v, 400);
    expect(v.observations.filter((o) => o.text.includes("settles to the bottom"))).toHaveLength(1); // no repeat
  });

  it("label: cloudy while suspended, settled once it has sunk", () => {
    const v = cuoh2();
    ticks(v, 1);
    expect(readings(v, data).colourLabel).toBe("colourless, cloudy pale blue precipitate");
    ticks(v, 12000);
    expect(readings(v, data).colourLabel).toBe("colourless, settled pale blue precipitate");
    // The total stays visible for the drawing; only the label changes.
    expect(readings(v, data).solids.precipitate).toBeCloseTo(0.005, 9);
  });

  it("stirring keeps particles suspended and lifts settled sediment", () => {
    const v = cuoh2();
    ticks(v, 400);
    expect(v.settled["Cu(OH)2(s)"]).toBeGreaterThan(0);
    v.stirred = true;
    ticks(v, 1);
    expect(v.settled).toEqual({});
    v.stirred = false;
    ticks(v, 400);
    expect(v.settled["Cu(OH)2(s)"] ?? 0).toBeGreaterThan(0);
  });

  it("adding anything resuspends the sediment", () => {
    const v = cuoh2();
    ticks(v, 400);
    expect(v.settled["Cu(OH)2(s)"]).toBeGreaterThan(0);
    addItem(v, item("water"), data, 0);
    expect(v.settled).toEqual({});
    expect(v.centrifuged).toBe(false);
  });

  it("chunky pieces are never tracked as settled", () => {
    const v = createVessel();
    v.volumeMl = 50;
    addItem(v, item("mg"), data, 0);
    ticks(v, 12000);
    expect(v.settled).toEqual({});
    expect(v.species["Mg(s)"]).toBeGreaterThan(0);
  });

  it("a settled precipitate stays when you pour; a fresh one goes with the liquid", () => {
    const settled = cuoh2();
    ticks(settled, 12000);
    const tube1 = createVessel(250);
    decant(settled, tube1, 0);
    expect(tube1.species["Cu(OH)2(s)"] ?? 0).toBe(0); // all sediment stayed behind
    expect(settled.species["Cu(OH)2(s)"]).toBeCloseTo(0.005, 9);

    const fresh = cuoh2();
    ticks(fresh, 1); // barely settled: 99% still suspended
    const tube2 = createVessel(250);
    decant(fresh, tube2, 0);
    expect(tube2.species["Cu(OH)2(s)"]).toBeGreaterThan(0.004);

    // The same split applies to a test-tube pour (transfer).
    const poured = cuoh2();
    ticks(poured, 12000);
    const tube3 = createVessel(250);
    transfer(poured, tube3, 5, 0);
    expect(tube3.species["Cu(OH)2(s)"] ?? 0).toBe(0);
  });

  it("centrifuging packs the sediment; filtering clears the state", () => {
    const v = cuoh2();
    ticks(v, 400);
    centrifuge(v, 0);
    expect(v.settled["Cu(OH)2(s)"]).toBeCloseTo(v.species["Cu(OH)2(s)"], 12);
    const flask = createVessel(250);
    const res = filter(v, flask, 0);
    expect(v.settled).toEqual({});
    expect(res.species["Cu(OH)2(s)"]).toBeCloseTo(0.005, 9); // everything was on the paper
  });
});

describe("indicator colour blending", () => {
  const label = (p: number, ind: string) => readings(atPH(p, [ind]), data).colourLabel;

  it("keeps the old labels in every band", () => {
    expect(label(3, "phenolphthalein")).toBe("colourless");
    expect(label(11, "phenolphthalein")).toBe("pink");
    expect(label(2, "methyl-orange")).toBe("red");
    expect(label(3.5, "methyl-orange")).toBe("orange");
    expect(label(5, "methyl-orange")).toBe("yellow");
    expect(label(1, "universal")).toBe("red");
    expect(label(4, "universal")).toBe("orange");
    expect(label(6, "universal")).toBe("yellow");
    expect(label(7, "universal")).toBe("green");
    expect(label(10, "universal")).toBe("blue");
    expect(label(12, "universal")).toBe("purple");
  });

  it("fades across the boundary instead of snapping", () => {
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const dist = (a: string, b: string) => Math.max(...rgb(a).map((c, i) => Math.abs(c - rgb(b)[i])));
    const hex = (p: number) => readings(atPH(p, ["methyl-orange"]), data).liquidColor;
    let maxStep = 0;
    let prev = hex(3.0);
    for (let p = 3.1; p <= 5.0001; p = +(p + 0.1).toFixed(1)) {
      const cur = hex(p);
      maxStep = Math.max(maxStep, dist(prev, cur));
      prev = cur;
    }
    expect(maxStep).toBeLessThan(40); // no snap at the 3.1 boundary (old engine jumped ~156)
    expect(dist(hex(3.0), hex(5.0))).toBeGreaterThan(80); // …but the colour really does change
  });

  it("shows a weak faint-pink tint mid-transition, not either endpoint", () => {
    const base = readings(atPH(8.35), data).liquidColor;
    const partial = readings(atPH(8.35, ["phenolphthalein"]), data);
    const full = readings(atPH(11, ["phenolphthalein"]), data).liquidColor;
    expect(partial.liquidColor).not.toBe(base);
    expect(partial.liquidColor).not.toBe(full);
    expect(partial.colourLabel).toBe("faint pink");
    expect(partial.liquidAlpha).toBeCloseTo(0.35, 6);
  });

  it("changes from colourless to faint pink at 8.2 and to deep pink at 10.0", () => {
    expect(label(8.2, "phenolphthalein")).toBe("colourless");
    expect(label(8.21, "phenolphthalein")).toBe("faint pink");
    expect(label(10, "phenolphthalein")).toBe("faint pink");
    expect(label(10.01, "phenolphthalein")).toBe("pink");
  });

  it("leaves the solution colour untouched below the transition", () => {
    expect(readings(atPH(3, ["phenolphthalein"]), data).liquidColor).toBe(readings(atPH(3), data).liquidColor);
    expect(readings(atPH(3, ["phenolphthalein"]), data).colourLabel).toBe("colourless");
  });
});

// ---------------------------------------------------------------- shared fixture

interface FixSetup {
  volumeMl?: number;
  tempC?: number;
  species?: Record<string, number>;
  indicators?: string[];
  stirred?: boolean;
}
interface FixExpect {
  species?: Record<string, number>;
  settled?: Record<string, number>;
  colourLabel?: string;
  liquidColor?: string;
  liquidAlpha?: number;
  settledNote?: string;
}
interface FixRun {
  id: string;
  description: string;
  setup: FixSetup;
  ticks: number;
  decant?: boolean;
  expect: FixExpect;
}

const runs = (fixture as unknown as { runs: FixRun[] }).runs;

function run(r: FixRun) {
  const v = createVessel();
  v.volumeMl = r.setup.volumeMl ?? 0;
  v.tempC = r.setup.tempC ?? 25;
  for (const [s, n] of Object.entries(r.setup.species ?? {})) v.species[s] = n;
  for (const i of r.setup.indicators ?? []) v.indicatorDrops[i] = 3; // a usual dose
  v.stirred = r.setup.stirred ?? false;
  fastForward(v, data, r.ticks * 0.05, 0);
  if (r.decant) decant(v, createVessel(250), 0);
  const rd = readings(v, data);
  return { v, rd };
}

function compute(r: FixRun): FixExpect {
  const { v, rd } = run(r);
  const out: FixExpect = {
    species: { ...v.species },
    settled: { ...v.settled },
    colourLabel: rd.colourLabel,
    liquidColor: rd.liquidColor,
    liquidAlpha: rd.liquidAlpha,
  };
  const note = v.observations.find((o) => o.text.includes("settles to the bottom"));
  if (note) out.settledNote = note.text;
  return out;
}

if (process.env.REGEN_FIXTURE) {
  writeFileSync(
    new URL("../fixtures/scenarios/observations.json", import.meta.url),
    `${JSON.stringify({ ...fixture, runs: runs.map((r) => ({ ...r, expect: compute(r) })) }, null, 2)}\n`,
  );
}

describe("stage 3 shared fixture: fixtures/scenarios/observations.json", () => {
  for (const r of runs) {
    it(`${r.id}: ${r.description}`, () => {
      const { v, rd } = run(r);
      const e = r.expect;
      if (e.species) {
        expect(Object.keys(v.species).sort(), "species keys").toEqual(Object.keys(e.species).sort());
        for (const [s, n] of Object.entries(e.species)) expect(v.species[s] ?? 0, `species ${s}`).toBeCloseTo(n, 9);
      }
      if (e.settled) {
        expect(Object.keys(v.settled).sort(), "settled keys").toEqual(Object.keys(e.settled).sort());
        for (const [s, n] of Object.entries(e.settled)) expect(v.settled[s], `settled ${s}`).toBeCloseTo(n, 9);
      }
      if (e.colourLabel !== undefined) expect(rd.colourLabel).toBe(e.colourLabel);
      if (e.liquidColor !== undefined) expect(rd.liquidColor).toBe(e.liquidColor);
      if (e.liquidAlpha !== undefined) expect(rd.liquidAlpha).toBeCloseTo(e.liquidAlpha, 6);
      if (e.settledNote !== undefined) expect(v.observations.some((o) => o.text === e.settledNote)).toBe(true);
    });
  }
});
