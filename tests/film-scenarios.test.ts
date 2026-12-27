// The film on emptied glass, the same on the web and on the phone (docs/PHONE_FILM_CORRECTION.md).
// fixtures/scenarios/film.json holds the runs and what this engine gives for them. app/test/film_test.dart reads
// the same file, so the phone app's own engine has to give the same volumes, substances, films, temperatures and pH.
//
// To write the file again after a change that was meant:
//   REGEN_FIXTURE=1 npx vitest run tests/film-scenarios.test.ts

import { readFileSync, writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import itemsJson from "../src/data/items.json";
import reactionsJson from "../src/data/reactions.json";
import { addItem, addVolume, createVessel, fastForward, pH } from "../src/engine/chemistry";
import { resetRoom } from "../src/engine/room";
import { centrifuge, decant, distil, drainLowerLayer, filter, transfer } from "../src/engine/separation";
import type { Item, ReactionData, Vessel } from "../src/engine/types";

const FILE = new URL("../fixtures/scenarios/film.json", import.meta.url);
const data = reactionsJson as unknown as ReactionData;
const item = (id: string) => (itemsJson as unknown as Item[]).find((i) => i.id === id)!;

type Num = Record<string, number>;
/** What to do. `v` is the vessel acted on, `to` the one that receives. Vessels: a and b hold 250 cm³, c 60, t and u 20. */
type Action =
  | { op: "add"; v: string; item: string; ml?: number } // without ml: one dose
  | { op: "pour"; v: string; to: string; ml: number; rate?: number }
  | { op: "draw"; v: string; to: string; ml: number } // by an instrument that delivers all it holds
  | { op: "filter" | "decant" | "lower"; v: string; to: string }
  | { op: "distil"; v: string; to: string; headC: number }
  | { op: "centrifuge" | "wash" | "keep" | "undo"; v: string } // keep and undo: a copy taken, and put back
  | { op: "temp"; v: string; c: number }
  | { op: "ticks"; v: string; n: number };
interface State { volumeMl: number; tempC: number; pH: number | null; species: Num; unrinsed: Num; film: { ml: number; drops: Num } | null; drops: Num }
interface Run { id: string; actions: Action[]; expect: Record<string, State> }

const CAPACITY: Num = { a: 250, b: 250, c: 60, t: 20, u: 20 };
const ALL = 1000;

function scenarios(): Omit<Run, "expect">[] {
  const out: Omit<Run, "expect">[] = [];
  const add = (v: string, what: string, ml?: number): Action => ({ op: "add", v, item: what, ...(ml === undefined ? {} : { ml }) });
  const pour = (v: string, to: string, ml = ALL, rate?: number): Action => ({ op: "pour", v, to, ml, ...(rate === undefined ? {} : { rate }) });
  const ticks = (v: string, n: number): Action => ({ op: "ticks", v, n });
  // Each reagent, and one that does something with it.
  const pairs = [["hcl", "naoh"], ["naoh", "cuso4"], ["cuso4", "naoh"], ["h2so4b", "naoh01"], ["hcl01", "naoh01"], ["kmno4", "fas"], ["iodine", "thio"], ["ki", "h2o2"], ["hclc", "koh01"]];
  for (const [x, y] of pairs) {
    const start = [add("a", x, 40)];
    const both = [add("a", x, 20), add("a", y, 20), ticks("a", 40)];
    const run = (name: string, ...actions: Action[]) => out.push({ id: `${x}: ${name}`, actions });
    run("poured in part", ...start, pour("a", "b", 13.7), pour("a", "b", 5));
    run("poured out, with room", ...start, pour("a", "b"));
    run("poured out over the brim", ...start, pour("a", "t"));
    run("poured in part, quickly", ...start, pour("a", "b", 10, 60));
    run("poured quickly, the last of it splashing", ...start, pour("a", "b", 35, 60));
    run("poured quickly over the brim of a small tube", ...start, pour("a", "t", 38, 60));
    run("all of it, quickly, over the brim", ...start, pour("a", "t", ALL, 60), add("a", y, 10), ticks("a", 5));
    run("poured out warm into cold", ...start, { op: "temp", v: "a", c: 72.5 }, add("b", y, 10), pour("a", "b"), ticks("b", 20));
    run("mixed and filtered", ...both, { op: "filter", v: "a", to: "b" }, ticks("b", 5));
    run("filtered over the brim", ...both, { op: "filter", v: "a", to: "t" });
    run("decanted", ...both, { op: "centrifuge", v: "a" }, { op: "decant", v: "a", to: "b" });
    run("decanted into unrinsed glass", ...both, add("b", y, 15), pour("b", "t"), { op: "decant", v: "a", to: "b" }, ticks("b", 10));
    run("decanted into a small tube with a film", ...both, add("t", y, 15), pour("t", "b"), { op: "decant", v: "a", to: "t" });
    run("refilled without rinsing", ...start, pour("a", "b"), add("a", y, 25), ticks("a", 40), add("a", "water", 10));
    run("rinsed three times", ...start, pour("a", "b"), ...[1, 2, 3].flatMap(() => [add("a", "water", 10), pour("a", "c")]), add("a", y, 10), ticks("a", 5));
    run("washed", ...start, pour("a", "b"), { op: "wash", v: "a" }, add("a", y, 10), ticks("a", 5));
    run("to and fro 40 times", ...start, ...Array.from({ length: 40 }, (_, i) => (i % 2 ? pour("b", "a") : pour("a", "b"))));
    run("round four vessels, small ones running over", ...both, ...Array.from({ length: 24 }, (_, i) => pour("abtu"[i % 4], "abtu"[(i + 1) % 4], i % 3 ? ALL : 7)));
    run("less than a drop", add("t", x, 0.03), pour("t", "b"), add("t", y, 5), ticks("t", 5));
    run("glass with a film, filled to the brim", add("t", x, 20), pour("t", "b"), add("t", y, 20), add("t", y, 19.96), add("t", y, 19.95), pour("b", "t"));
    run("a solid alone, then liquid", ...start, pour("a", "b"), add("a", "caco3"), ticks("a", 5), add("a", "water", 20), ticks("a", 20));
    run("indicator shared out", ...start, add("a", "phth"), add("a", "univ"), pour("a", "b", 10), pour("a", "b"), add("a", y, 20), pour("a", "t"), { op: "filter", v: "b", to: "c" }, add("b", "water", 5));
    run("undone", ...start, add("a", "mo"), pour("a", "b"), { op: "keep", v: "a" }, add("a", y, 10), ticks("a", 5), { op: "undo", v: "a" }, add("a", "water", 5));
    run("drawn up and delivered", ...start, { op: "draw", v: "a", to: "t", ml: 10 }, { op: "draw", v: "t", to: "b", ml: 10 });
  }
  const run = (id: string, ...actions: Action[]) => out.push({ id, actions });
  const cloudy = [add("a", "cuso4", 20), add("a", "naoh", 20)];
  for (const n of [200, 2400, 12000]) run(`sediment left behind after ${n / 20} s`, ...cloudy, ticks("a", n), pour("a", "b"), add("a", "water", 10), ticks("a", 5));
  run("pieces of a solid stay when poured", add("a", "hcl", 40), add("a", "mg"), ticks("a", 40), pour("a", "b"), add("a", "water", 10), ticks("a", 20));
  run("a carbonate in acid, poured on", add("a", "hcl", 40), add("a", "caco3"), ticks("a", 200), pour("a", "b"), add("a", "naoh", 10), ticks("a", 20), ticks("b", 20));
  run("a carbonate solution, poured and refilled", add("a", "water", 40), add("a", "na2co3"), ticks("a", 40), pour("a", "b"), add("a", "hcl01", 10), ticks("a", 20), ticks("b", 20));
  for (const oil of ["hexane", "kerosene", "etac"])
    for (const x of ["cuso4", "hcl", "iodine"]) {
      run(`${oil} on ${x}: lower layer run off`, add("a", x, 30), add("a", oil, 20), { op: "lower", v: "a", to: "b" }, add("a", "water", 5));
      run(`${oil} on ${x}: lower layer run into unrinsed glass`, add("b", "naoh", 20), add("b", "phth"), pour("b", "c"), add("a", x, 30), add("a", oil, 20), { op: "lower", v: "a", to: "b" }, pour("a", "c"));
    }
  for (const [x, headC] of [["acetone", 60], ["etac", 80], ["hcl", 100], ["cuso4", 100]] as const) {
    run(`${x} distilled at ${headC}`, add("a", "water", 40), add("a", x, 10), { op: "distil", v: "a", to: "b", headC });
    run(`${x} distilled at ${headC} into unrinsed glass, and poured on`, add("b", "ki", 20), pour("b", "c"), add("a", "water", 40), add("a", x, 10), { op: "distil", v: "a", to: "b", headC }, pour("b", "c"), add("b", "water", 5));
  }
  return out;
}

function play(actions: Action[]): Record<string, Vessel> {
  const vs: Record<string, Vessel> = {};
  for (const [id, ml] of Object.entries(CAPACITY)) vs[id] = createVessel(ml);
  const kept: Record<string, Vessel> = {};
  let t = 0;
  for (const a of actions) {
    const v = vs[a.v];
    if (a.op === "add") a.ml === undefined ? addItem(v, item(a.item), data, t) : addVolume(v, item(a.item), a.ml, data, t);
    else if (a.op === "pour") transfer(v, vs[a.to], a.ml, t, a.rate);
    else if (a.op === "draw") transfer(v, vs[a.to], a.ml, t, undefined, false);
    else if (a.op === "filter") filter(v, vs[a.to], t);
    else if (a.op === "decant") decant(v, vs[a.to], t);
    else if (a.op === "lower") drainLowerLayer(v, vs[a.to], t);
    else if (a.op === "distil") distil(v, vs[a.to], a.headC, t);
    else if (a.op === "centrifuge") centrifuge(v, t);
    else if (a.op === "wash") vs[a.v] = createVessel(v.capacityMl);
    else if (a.op === "keep") kept[a.v] = structuredClone(v);
    else if (a.op === "undo") vs[a.v] = kept[a.v];
    else if (a.op === "temp") v.tempC = a.c;
    else if (a.op === "ticks") t = fastForward(v, data, a.n * 0.05, t);
  }
  return vs;
}

function state(v: Vessel): State {
  const p = pH(v);
  return {
    volumeMl: v.volumeMl,
    tempC: v.tempC,
    pH: Number.isNaN(p) ? null : p,
    species: { ...v.species },
    unrinsed: { ...v.unrinsed },
    film: v.film ? { ml: v.film.ml, drops: { ...v.film.drops } } : null,
    drops: { ...v.indicatorDrops },
  };
}
/** The vessels that the run used. */
function outcome(actions: Action[]): Record<string, State> {
  const used = new Set(actions.flatMap((a) => ("to" in a ? [a.v, a.to] : [a.v])));
  const vs = play(actions);
  return Object.fromEntries(Object.keys(CAPACITY).filter((id) => used.has(id)).map((id) => [id, state(vs[id])]));
}

if (process.env.REGEN_FIXTURE) {
  resetRoom();
  const lines = scenarios().map((r) => JSON.stringify({ ...r, expect: outcome(r.actions) }));
  writeFileSync(FILE, `{"about": "Made by tests/film-scenarios.test.ts from the web engine. Read by it and by app/test/film_test.dart.",\n"capacityMl": ${JSON.stringify(CAPACITY)},\n"runs": [\n${lines.join(",\n")}\n]}\n`);
}
const { runs } = JSON.parse(readFileSync(FILE, "utf8")) as { runs: Run[] };

describe("the film, on the web and on the phone: fixtures/scenarios/film.json", () => {
  beforeEach(resetRoom);
  it("holds the runs that are written here", () => {
    expect(runs.map(({ id, actions }) => ({ id, actions }))).toEqual(scenarios());
    expect(new Set(runs.map((r) => r.id)).size).toBe(runs.length);
  });
  it.each(runs.map((r) => [r.id, r] as const))("%s", (_, r) => {
    const near = (got: unknown, want: unknown, at: string) => {
      if (typeof want === "number") {
        expect(typeof got, at).toBe("number");
        expect(Math.abs((got as number) - want), at).toBeLessThanOrEqual(1e-9 * Math.abs(want));
      } else if (want && typeof want === "object") {
        expect(Object.keys(got as object).sort(), at).toEqual(Object.keys(want).sort());
        for (const k in want) near((got as Record<string, unknown>)[k], (want as Record<string, unknown>)[k], `${at} ${k}`);
      } else expect(got, at).toBe(want);
    };
    near(outcome(r.actions), r.expect, r.id);
  });
});
