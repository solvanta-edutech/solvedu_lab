// Stage B5: the same actions, on the same model, from the same start, give the same lab.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import itemsJson from "../src/data/items.json";
import reactionsJson from "../src/data/reactions.json";
import { actionRecord, actionRecords } from "../src/engine/actions";
import { getRoom, resetRoom, setRoom } from "../src/engine/room";
import { Recorder } from "../src/engine/recorder";
import { differences, LabSession, MODEL_VERSION, replay, ReplayError, SimClock, TICK_S, type SessionRecord, type SessionSnapshot } from "../src/engine/session";
import type { Item, ReactionData } from "../src/engine/types";
import type { VesselId } from "../src/engine/vessels";

const data = reactionsJson as unknown as ReactionData;
const items = itemsJson as Item[];
const item = (id: string) => items.find((i) => i.id === id)!;
const json = <T>(x: T): T => JSON.parse(JSON.stringify(x));

function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Anything a learner can do, in any order, with time going by. */
function busy(s: LabSession, seed: number, n: number) {
  const rnd = seeded(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
  const ids = s.registry.ids("all");
  const saved: [VesselId, ReturnType<typeof s.bridge.copy>][] = [];
  const b = s.bridge;
  for (let i = 0; i < n; i++) {
    const [from, into] = [pick(ids), pick(ids)];
    const ml = rnd() * 25;
    const does: (() => unknown)[] = [
      () => b.add(from, pick(items)), () => b.add(from, pick(items)), () => b.addMeasured(from, pick(items), ml), () => b.addMeasured(from, item("water"), ml),
      () => b.pour(from, into, ml, pick([undefined, 3, 25])), () => b.pour(from, into, ml, pick([undefined, 3, 25])), () => b.pourAway(from, ml), () => b.filter(from, into),
      () => b.centrifuge(from), () => b.decant(from, into), () => b.drainLower(from, into), () => b.distil(from, into, pick([60, 80, 100])), () => b.seal(from), () => b.unseal(from),
      () => b.setHeat(from, "hotplate", pick([0, 100, 300])), () => b.setHeat(from, "bath", 0, 60), () => b.splint(from, pick(["lit", "glowing"] as const), rnd()), () => b.gasTest(from, "limewater"),
      () => b.tipOutSolids(from), () => b.renew(from), () => b.forgetFilm(from), () => s.setRoom(pick([18, 25, 31]), rnd() < 0.3 ? { kPa: pick([81.5, 101.325]) } : {}),
      () => saved.push([from, b.copy(from)]), () => saved.length && b.restore(...saved.pop()!), () => s.chance.next(),
    ];
    pick(does)();
    for (let k = Math.floor(rnd() * 30); k > 0; k--) s.tick();
  }
}

beforeEach(resetRoom);
afterEach(resetRoom);

describe("B5 the simulation clock", () => {
  it("counts whole ticks, so an hour carries no rounding", () => {
    const c = new SimClock();
    for (let i = 0; i < 72_000; i++) c.tick++;
    expect(c.t).toBe(3600);
    let added = 0;
    for (let i = 0; i < 72_000; i++) added += TICK_S;
    expect(added).not.toBe(3600); // which is what the lab did before
  });
  it("runs a held-open tap every so many ticks until it is closed, and not while time is skipped", () => {
    const c = new SimClock(7);
    const at: number[] = [];
    const live = () => (c.tick++, c.runJobs());
    const close = c.every(4, (seconds) => at.push(seconds));
    for (let i = 0; i < 12; i++) live();
    c.tick += 100;
    expect(at).toEqual([4, 8, 12].map((n) => n * TICK_S));
    close();
    for (let i = 0; i < 12; i++) live();
    expect(at).toHaveLength(3);
  });
  it("a tap may close itself", () => {
    const c = new SimClock();
    let n = 0;
    const close: () => void = c.every(1, () => ++n === 2 && close());
    for (let i = 0; i < 5; i++) (c.tick++, c.runJobs());
    expect(n).toBe(2);
  });
});

describe("B5 replay", () => {
  it("30 busy sessions of anything a learner can do end the same, from their JSON", () => {
    vi.spyOn(Math, "random").mockImplementation(() => { throw new Error("chance that has no seed"); });
    vi.spyOn(Date, "now").mockImplementation(() => { throw new Error("time from outside the clock"); });
    const ops = new Set<string>();
    try {
      for (let seed = 1; seed <= 30; seed++) {
        resetRoom();
        const s = new LabSession(data, seed);
        busy(s, seed, 150);
        const saved = json(s.record());
        for (const [, op] of saved.journal) ops.add(op);
        const room = getRoom();
        const again = replay(saved, data);
        expect(differences(again.snapshot(), saved.end, 0), `session ${seed}`).toEqual([]);
        expect(getRoom()).toEqual(room); // the lab that is running did not notice
        // And a replay is a session like any other: it can be recorded and played back in its turn.
        expect(json(again.record().journal)).toEqual(saved.journal);
      }
    } finally {
      vi.restoreAllMocks();
    }
    for (const op of ["add", "addMeasured", "pour", "pourAway", "filter", "centrifuge", "decant", "distil", "seal", "unseal", "setHeat", "splint", "tipOutSolids", "renew", "copy", "restore", "room"]) expect(ops.has(op), op).toBe(true);
  }, 60_000);

  it("a vessel added while the lab runs is there in the replay, from the same tick", () => {
    const s = new LabSession(data, 1);
    for (let i = 0; i < 50; i++) s.tick();
    s.registry.defineType({ id: "jar", name: "jar", kitId: "jar", capacityMl: 100, neck: "wide", glassJPerK: 60, glass: "soda glass", heat: [], stopper: false, centrifuge: false });
    s.registry.add({ id: "jar", type: "jar" });
    s.bridge.add("jar", item("hcl"));
    for (let i = 0; i < 50; i++) s.tick();
    expect(differences(replay(json(s.record()), data).snapshot(), s.snapshot(), 0)).toEqual([]);
  });

  it("refused operations are not in the journal, and heat is there only when it changes", () => {
    const s = new LabSession(data, 1);
    s.bridge.pour("beaker", "beaker", 5);
    s.bridge.pour("beaker", "flask", 5);
    s.bridge.add("beaker", item("water"));
    for (let i = 0; i < 20; i++) (s.bridge.setHeat("beaker", "hotplate", 100), s.tick());
    s.bridge.setHeat("beaker", "bench", 0);
    expect(s.record().journal.map(([tick, op]) => [tick, op])).toEqual([[0, "add"], [0, "setHeat"], [20, "setHeat"]]);
  });

  it("notices when something is different", () => {
    const s = new LabSession(data, 1);
    s.bridge.add("beaker", item("hcl"));
    s.bridge.add("beaker", item("naoh"));
    for (let i = 0; i < 40; i++) s.tick();
    const saved = json(s.record());
    const change = (f: (r: SessionRecord) => void) => {
      const r = json(saved);
      f(r);
      return differences(replay(r, data).snapshot(), saved.end);
    };
    expect(change(() => {})).toEqual([]);
    expect(change((r) => (r.journal[1][0] = 5)).join()).toContain("contents.beaker.tempC"); // a quarter of a second later
    expect(change((r) => void r.journal.pop()).join()).toContain("contents.beaker.volumeMl");
  });

  it("refuses what it cannot play back faithfully", () => {
    const s = new LabSession(data, 1);
    s.bridge.add("beaker", item("hcl"));
    const saved = json(s.record());
    const bad = (f: (r: SessionRecord) => void) => () => {
      const r = json(saved);
      f(r);
      replay(r, data);
    };
    setRoom({ tempC: 30 });
    expect(bad((r) => (r.start.model = "older"))).toThrow(/recorded with model older/);
    expect(bad((r) => (r.journal[0][1] = "wrote"))).toThrow(ReplayError);
    expect(bad((r) => (r.journal[0][1] = "constructor"))).toThrow(ReplayError);
    expect(bad((r) => (r.journal[0][2] = "bucket"))).toThrow(/refused/);
    expect(bad((r) => r.journal.push([0, "restore", "beaker", 99]))).toThrow(/nothing to go back to/);
    expect(() => replay(null as never, data)).toThrow(ReplayError);
    expect(getRoom().tempC).toBe(30); // and put the room back each time
  });
});

describe("B5 snapshots", () => {
  it("a session goes on from its JSON as if it had never stopped", () => {
    for (let seed = 1; seed <= 10; seed++) {
      resetRoom();
      const s = new LabSession(data, seed);
      busy(s, seed, 60);
      const saved = json(s.snapshot());
      const onward = (x: LabSession) => {
        busy(x, seed + 100, 60);
        return x.snapshot();
      };
      const here = onward(s);
      resetRoom();
      const there = onward(new LabSession(data, saved.seed, saved));
      expect(differences(there, here, 0), `session ${seed}`).toEqual([]);
    }
  }, 30_000);
  it("is a copy, not a view", () => {
    const s = new LabSession(data, 1);
    const before = s.snapshot();
    s.bridge.add("beaker", item("water"));
    expect(before.contents.beaker.volumeMl).toBe(0);
  });
});

describe("B5 chance", () => {
  it("follows from the seed", () => {
    const five = (seed: number) => Array.from({ length: 5 }, new LabSession(data, seed).chance.next);
    expect(five(3)).toEqual(five(3));
    expect(five(3)).not.toEqual(five(4));
    for (const x of five(3)) expect(x >= 0 && x < 1).toBe(true);
  });
});

/**
 * The golden run. If this fails, the same actions now give another result. If that is meant, change
 * MODEL_VERSION in src/engine/session.ts, say why in the commit, and update the numbers here.
 */
it("B5 the golden run: results have not moved without a new model version", () => {
  const s = new LabSession(data, 2026);
  const b = s.bridge;
  const wait = (seconds: number) => {
    for (let i = 0; i < seconds / TICK_S; i++) s.tick();
  };
  b.add("beaker", item("hcl"));
  b.add("beaker", item("mg"));
  wait(20);
  b.add("flask", item("hcl01"));
  b.addMeasured("flask", item("phth"), 0.1);
  b.addMeasured("flask", item("naoh01"), 9);
  b.setHeat("flask", "hotplate", 100);
  wait(30);
  b.add("tube0", item("cuso4"));
  b.pour("beaker", "tube0", 8, 25);
  b.add("tube1", item("na2co3"));
  b.addMeasured("tube1", item("hcl01"), 10);
  wait(20);
  const round = (x: number) => Number(x.toPrecision(9));
  const { contents } = s.snapshot() as SessionSnapshot;
  const now = Object.fromEntries(["beaker", "flask", "tube0", "tube1"].map((id) => [id, [contents[id].volumeMl, contents[id].tempC, ...Object.keys(contents[id].species).sort().map((k) => contents[id].species[k])].map(round)]));
  expect({ model: MODEL_VERSION, now }).toMatchSnapshot();
});

describe("B5 action records", () => {
  const at = { t: 12.5, tick: 250 };
  const context = { stage: "neut", ppe: { goggles: true, coat: false }, safetySlips: 0, activeVessel: "beaker", volumes: { beaker: 20 }, roomC: 25, roomKPa: 101.3, vesselC: 31.2 };
  it("say what, with what, how much, under what conditions, when, and what came of it", () => {
    const r = actionRecord({ ...at, type: "pour", detail: { ...context, item: "hcl", volumeMl: 10, accepted: true, by: "hand", volumeAfter: 30 } }, 3);
    expect(r).toEqual({
      n: 3, t: 12.5, tick: 250, type: "pour", equipment: { to: "beaker" }, substance: "hcl", quantity: { value: 10, unit: "cm³" },
      conditions: { stage: "neut", roomC: 25, roomKPa: 101.3, vesselC: 31.2, ppe: ["goggles"], volumesMl: { beaker: 20 } },
      outcome: { result: "done" }, more: { by: "hand", volumeAfter: 30 },
    });
  });
  it("tell a refusal from an action, and an action from looking", () => {
    const of = (type: string, detail: object) => actionRecord({ ...at, type: type as never, detail: { ...context, ...detail } }, 1);
    expect(of("pour", { item: "hcl", volumeMl: 0, accepted: false, blocked: true, reason: "No goggles" }).outcome).toEqual({ result: "refused", reason: "No goggles" });
    expect(of("warning", { reason: "overflow", accepted: false }).outcome).toEqual({ result: "refused", reason: "overflow" });
    expect(of("read-label", { item: "hcl" }).outcome.result).toBe("recorded");
    expect(of("pour", { item: "naoh", volumeMl: 9, spiltMl: 2, accepted: true }).outcome.spiltMl).toBe(2);
  });
  it("name both vessels of a transfer, and the unit that was measured in", () => {
    const of = (type: string, detail: object) => actionRecord({ ...at, type: type as never, detail: { ...context, ...detail } }, 1);
    expect(of("separate", { what: "pour", from: "beaker", into: "tube1", ml: 5 })).toMatchObject({ equipment: { from: "beaker", to: "tube1", used: "pour" }, quantity: { value: 5, unit: "cm³" } });
    expect(of("dispose", { vessel: "tube1", to: "waste", ml: 5 }).equipment).toEqual({ from: "tube1", to: "waste" });
    expect(of("weigh", { item: "na2co3", addedG: 0.42 }).quantity).toEqual({ value: 0.42, unit: "g" });
  });
  it("lose nothing that was logged, and leave the log itself as it was", () => {
    const rec = new Recorder();
    rec.context = () => context;
    rec.tick = () => 40;
    rec.log(2, "titre", { initial: 0.1, final: 25.1, rough: false, titre: 25 });
    rec.log(3, "burner", { on: true });
    const [a, b] = actionRecords(rec.events);
    expect([a.n, a.tick, a.quantity, a.more]).toEqual([1, 40, { value: 25, unit: "cm³" }, { initial: 0.1, final: 25.1, rough: false }]);
    expect(b.more).toEqual({ on: true });
    expect(rec.events[1].detail).toEqual({ ...context, on: true });
    expect(json(rec.toJSON()).actions).toHaveLength(2);
  });
});

describe("how things are set and where they stand", () => {
  const at = (x: number) => ({ at: "bench" as const, ws: "wall", x, z: 0 });
  const set = (s: LabSession) => {
    s.controls.set("wearing:goggles", true);
    s.controls.set("hotplate", "high");
    s.controls.set("bath:C", 80);
    s.materials.put("kit:hotplate", at(1.2));
  };
  it("undo puts them back, and leaves what the heat did by itself", () => {
    const s = new LabSession(data, 1);
    s.bridge.addMeasured("beaker", item("water"), 50);
    s.materials.put("kit:hotplate", at(0.4));
    s.controls.set("hotplate", "low");
    const p = s.checkpoint();
    const was = JSON.stringify([s.controls.state(), s.materials.where("kit:hotplate")]);
    set(s);
    s.bridge.setHeat("beaker", "hotplate", 400);
    for (let i = 0; i < 600; i++) s.tick();
    const warm = s.registry.contents.beaker.tempC;
    expect(warm).toBeGreaterThan(26);
    expect(s.rollback(p, [])).toEqual([]);
    expect(JSON.stringify([s.controls.state(), s.materials.where("kit:hotplate")])).toBe(was);
    expect(s.registry.contents.beaker.tempC).toBe(warm);
  });
  it("they are saved, and played back, undo included", () => {
    const s = new LabSession(data, 1);
    s.controls.set("burner:lit", true);
    const p = s.checkpoint();
    set(s);
    s.rollback(p, []);
    s.controls.set("wearing:coat", true);
    s.materials.put("kit:bath", at(-1));
    const r = JSON.parse(JSON.stringify(s.record()));
    const again = replay(r, data);
    expect(differences(again.snapshot(), r.end)).toEqual([]);
    expect(again.controls.state()).toEqual({ "burner:lit": true, "wearing:coat": true });
    const back = new LabSession(data, r.end.seed, r.end);
    expect(back.controls.state()).toEqual(again.controls.state());
    expect(back.materials.where("kit:bath")).toEqual(at(-1));
  });
  it("a setting that is not a number is refused", () => {
    expect(() => new LabSession(data, 1).controls.set("bath:C", NaN)).toThrow(RangeError);
  });
});
