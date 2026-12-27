// Stage B3: does going through the bridge give exactly the chemistry the lab had before?
//
// Two labs side by side. The OLD one is plain Vessel objects worked by direct engine calls, written
// the way src/main.ts wrote them before B3. The NEW one is a VesselRegistry and a ChemistryBridge.
// Both get the same operations at the same moments, and after each one every vessel is compared, all
// fields and notes, to the last bit. The few differences that are meant are asserted, never skipped.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import itemsJson from "../src/data/items.json";
import dataJson from "../src/data/reactions.json";
import { ChemistryBridge, type FaultCode, type Outcome, type Poured } from "../src/engine/bridge";
import { addItem, addVolume, createVessel, filmMl, gasTest, note, seal, splintTest, step, unseal, type AddOptions } from "../src/engine/chemistry";
import { judgeDisposal, tipOutSolids } from "../src/engine/disposal";
import { instrumentSpecs } from "../src/engine/instruments";
import { resetRoom, setRoom } from "../src/engine/room";
import { centrifuge, decant, distil, drainLowerLayer, filter, layers, sepData, transfer } from "../src/engine/separation";
import { canAccept } from "../src/engine/transfer";
import type { Item, Observation, ReactionData, Vessel } from "../src/engine/types";
import { VesselRegistry, type BuiltInVesselId } from "../src/engine/vessels";
import { PRACTICALS } from "../src/features/practicals";
import { degassedOnWarming, seedDissolvedAir } from "../src/live/air";

const data = dataJson as unknown as ReactionData;
const items = itemsJson as unknown as Item[];
const itemOf = (id: string) => items.find((i) => i.id === id)!;

type Id = BuiltInVesselId | "volflask";
type Place = "bench" | "hotplate" | "tripod" | "bath";
const BENCH: BuiltInVesselId[] = ["beaker", "flask", "tube0", "tube1", "tube2", "tube3", "tube4"];
const ALL: Id[] = [...BENCH, "volflask"];
const HEAT = instrumentSpecs.heating;
const SIM_DT = 0.05;
const FRAME = 1 / 60;
const isTube = (id: Id) => id.startsWith("tube");

/** Same to the last bit (a missing field and an undefined one count as the same, as in toEqual). */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  for (const k in x) if (!same(x[k], y[k])) return false;
  for (const k in y) if (!(k in x) && y[k] !== undefined) return false;
  return true;
}
function expectSame(got: unknown, want: unknown, what: string) {
  if (!same(got, want)) {
    expect(got, what).toEqual(want);
    throw new Error(`${what}: not the same to the last bit`);
  }
}

/** One note of each kind for a held pour, with its running total (as src/main.ts does it). */
const POUR_NOTES = new Set(["poured", "splash", "overflow", "hot", "shock"]);
function collapse(made: Observation[]): Observation[] {
  const first = new Map<string, Observation>();
  const kept: Observation[] = [];
  for (const o of made) {
    const kind = o.type ?? "";
    const f = POUR_NOTES.has(kind) ? first.get(kind) : undefined;
    if (!f) {
      if (POUR_NOTES.has(kind)) first.set(kind, o);
      kept.push(o);
      continue;
    }
    const key = kind === "poured" ? "volumeMl" : kind === "splash" || kind === "overflow" ? "lostMl" : null;
    if (key && f.params && o.params) {
      const sum = Math.round((Number(f.params[key]) + Number(o.params[key])) * 100) / 100;
      f.params[key] = sum;
      f.text = f.text.replace(/[\d.]+ cm³/, `${sum.toFixed(1)} cm³`);
    }
  }
  return kept;
}
/** The same remark once in a pour from a bottle. */
function onceEach(made: Observation[]): Observation[] {
  const said = new Set<string>();
  return made.filter((o) => {
    const key = `${o.type}|${o.ruleId}|${o.type === "added" || o.type === "indicator" ? o.ruleId : o.text}`;
    return !said.has(key) && !!said.add(key);
  });
}

/* ---------- the lab before B3 ---------- */

function freshVessel(id: BuiltInVesselId): Vessel {
  const v = createVessel(id === "beaker" || id === "flask" ? 250 : sepData.testTubeMl);
  v.neck = id === "beaker" ? "wide" : "narrow";
  return v;
}

class OldLab {
  vessels = Object.fromEntries(BENCH.map((id) => [id, freshVessel(id)])) as Record<BuiltInVesselId, Vessel>;
  readonly vol = createVessel(300);
  readonly drain = createVessel(1e6);
  airSeen = new WeakMap<Vessel, { ml: number; tempC: number }>();
  of(id: Id): Vessel {
    return id === "volflask" ? this.vol : this.vessels[id];
  }
  airTick() {
    for (const v of [...Object.values(this.vessels), this.vol]) {
      const last = this.airSeen.get(v) ?? { ml: 0, tempC: v.tempC };
      if (v.volumeMl > last.ml + 0.01) seedDissolvedAir(v, v.volumeMl - last.ml, v.tempC);
      else if (v.volumeMl < last.ml - 0.01 && last.ml > 0) {
        const keep = Math.max(0, v.volumeMl / last.ml);
        for (const g of ["O2(g)", "N2(g)"]) if (v.species[g]) v.species[g] *= keep;
      }
      if (v.tempC > last.tempC + 0.5) {
        const off = degassedOnWarming(v, last.tempC, v.tempC);
        for (const [g, n] of Object.entries(off)) if (v.species[g]) v.species[g] = Math.max(0, v.species[g] - n);
      }
      this.airSeen.set(v, { ml: v.volumeMl, tempC: Math.abs(v.tempC - last.tempC) > 0.5 ? v.tempC : last.tempC });
    }
  }
  /** Put a vessel back as it was, the same object (only this test does that, never the old lab). */
  putBack(id: Id, was: Vessel) {
    const v = this.of(id);
    for (const k of Object.keys(v) as (keyof Vessel)[]) delete v[k];
    Object.assign(v, was);
  }
}

/* ---------- both labs ---------- */

/** Dissolved air can stop being a number far below absolute zero: see the last test. */
const notNumbers = (v: Vessel) => [v.volumeMl, v.tempC, ...Object.values(v.species)].some((n) => !Number.isFinite(n));
class NotNumbers extends Error {}

type Difference = "refused-add" | "drain-no-room" | "drain-empty" | "distil-empty";

class Labs {
  t = 0;
  readonly old = new OldLab();
  readonly registry = new VesselRegistry();
  readonly bridge = new ChemistryBridge(this.registry, data, () => this.t);
  place: Record<"beaker" | "flask", Place> = { beaker: "bench", flask: "bench" };
  hotplate: "off" | "low" | "medium" | "high" = "off";
  burnerOn = false;
  bathC = 65;
  /** How often each intended difference, and each known fault, came up. */
  seen: Record<string, number> = {};
  private acc = 0;
  private frame = 0;
  private undos: { old: [BuiltInVesselId, Vessel][]; now: [BuiltInVesselId, ReturnType<ChemistryBridge["copy"]>][] }[] = [];

  new(id: Id) {
    return this.registry.contents[id];
  }
  compare(what: string, ids: Id[] = ALL) {
    for (const id of ids) {
      // The one field that is new: the volumetric flask now says its neck is wide, which was the default.
      const want = id === "volflask" ? { ...this.old.vol, neck: "wide" } : this.old.of(id);
      expectSame(this.new(id), want, `${id} after ${what}`);
    }
  }
  private count(k: Difference | FaultCode) {
    this.seen[k] = (this.seen[k] ?? 0) + 1;
  }
  /** Check the result, then every vessel. */
  private both<T, U = T>(what: string, before: U, now: Outcome<T>, read: (v: T) => U) {
    if (now.ok) {
      now.faults.forEach((f) => this.count(f));
      expectSame(read(now.value), before, `the result of ${what}`);
    }
    this.compare(what);
  }

  /* ---------- putting things in ---------- */

  /** A refusal for want of room: the note is the same, but the sediment is no longer stirred up. */
  private put(what: string, id: Id, old: (v: Vessel) => boolean, now: () => Outcome<true>): boolean {
    const v = this.old.of(id);
    const was = { settled: v.settled, centrifuged: v.centrifuged };
    const ok = old(v);
    const r = now();
    expect(r.ok, what).toBe(ok);
    if (!r.ok && r.code === "full") {
      expect(v.settled).toEqual({});
      expect(v.centrifuged).toBe(false);
      Object.assign(v, was);
      this.count("refused-add");
    } else if (!r.ok) expect(r.code, what).toBe("bad-item");
    else r.faults.forEach((f) => this.count(f));
    this.compare(what, [id]);
    return ok;
  }
  add(id: Id, itemId: string, opts: AddOptions = {}) {
    const item = itemOf(itemId);
    const v = this.old.of(id);
    const rinse = item.id === "water" && !(v.volumeMl > 0) && Object.keys(v.unrinsed ?? {}).length > 0;
    return this.put(`adding ${itemId} to ${id}`, id, (x) => addItem(x, item, data, this.t, { ...opts, rinse }), () => this.bridge.add(id, item, { ...opts, rinse }));
  }
  /** A solid weighed on the balance and tipped in. */
  tipWeighed(id: Id, itemId: string, mol: number) {
    const item = itemOf(itemId);
    const dose: Item = { ...item, dispense: { volumeMl: 0, adds: { [Object.keys(item.dispense.adds)[0]]: mol } } };
    const opts = { shown: "3.15 g weighed on the balance" };
    return this.put(`tipping ${itemId} into ${id}`, id, (x) => addItem(x, dose, data, this.t, opts), () => this.bridge.add(id, dose, opts));
  }
  /** Pipette, cylinder, burette or wash bottle; `check` asks for room first, as deliverMeasured does. */
  measure(id: Id, itemId: string, ml: number, opts: AddOptions = {}, check = true) {
    if (check && !canAccept(this.old.of(id), ml).ok) {
      expect(canAccept(this.new(id) as Vessel, ml).ok).toBe(false);
      return false;
    }
    const item = itemOf(itemId);
    return this.put(`measuring ${ml} of ${itemId} into ${id}`, id, (x) => addVolume(x, item, ml, data, this.t, opts), () => this.bridge.addMeasured(id, item, ml, opts));
  }
  /** Tilting a bottle over a vessel: a little each frame. */
  tiltBottle(id: BuiltInVesselId, itemId: string, mlEach: number, frames: number) {
    const item = itemOf(itemId);
    const start = this.old.of(id).observations.length;
    const rinse = item.id === "water" && !(this.old.of(id).volumeMl > 0) && Object.keys(this.old.of(id).unrinsed).length > 0;
    let poured = 0;
    for (let i = 0; i < frames; i++) {
      const v = this.old.of(id);
      const fits = Math.min(mlEach, Math.max(0, v.capacityMl - v.volumeMl - filmMl(v) - 1e-6));
      expect(Math.min(mlEach, Math.max(0, this.bridge.roomMl(id) - 1e-6))).toBe(fits);
      const opts = poured > 0 ? { quiet: true } : { rinse };
      if (fits > 0) {
        const ok = addVolume(v, item, fits, data, this.t, opts);
        const r = this.bridge.addMeasured(id, item, fits, opts);
        expect(r.ok, r.ok ? "" : r.code).toBe(ok);
        if (ok) poured += fits;
      }
      const made = onceEach(v.observations.slice(start));
      if (made.length !== v.observations.length - start) v.observations.splice(start, v.observations.length - start, ...made);
      this.bridge.tidyNotes(id, start, onceEach);
      this.compare(`tilting ${itemId} over ${id}`, [id]);
      this.frames(1);
    }
  }

  /* ---------- from one to another ---------- */

  pour(from: Id, into: Id, ml: number, rate?: number) {
    const a = this.old.of(from);
    const before = a.volumeMl;
    const landedMl = transfer(a, this.old.of(into), ml, this.t, rate);
    const r = this.bridge.pour(from, into, ml, rate);
    if (!r.ok) expect([r.code, before > 0, landedMl]).toEqual(["empty", false, 0]);
    this.both<Poured>(`pouring ${ml} from ${from} into ${into} at ${rate}`, { landedMl, leftMl: Math.max(0, before - a.volumeMl - filmMl(a)) }, r, (x) => x);
  }
  /** A glass tilted in the hand over another, a sink or the waste container (onVesselPour, onTipOut and its end). */
  handPour(from: BuiltInVesselId, to: BuiltInVesselId | "sink" | "waste", rate: number, frames: number) {
    const drain = to === "sink" || to === "waste";
    const a = this.old.of(from);
    let fromStart = a.observations.length;
    const toStart = drain ? 0 : this.old.of(to).observations.length;
    if (drain) {
      const verdict = judgeDisposal(a, to);
      expect(judgeDisposal(this.new(from) as Vessel, to)).toEqual(verdict);
      const event = { type: "disposed", ruleId: `disposal.${verdict.reasons[0]}` } as const;
      note(a, this.t, verdict.text, verdict.ok ? "info" : "warning", event);
      this.bridge.note(from, verdict.text, verdict.ok ? "info" : "warning", event);
      fromStart = a.observations.length;
    }
    for (let i = 0; i < frames; i++) {
      const v = this.old.of(from);
      const before = v.volumeMl;
      transfer(v, drain ? Object.assign(this.old.drain, createVessel(1e6)) : this.old.of(to), rate * FRAME, this.t, rate);
      const out = Math.max(0, before - v.volumeMl - filmMl(v));
      v.observations.splice(fromStart, v.observations.length - fromStart, ...collapse(v.observations.slice(fromStart)));
      const r = drain ? this.bridge.pourAway(from, rate * FRAME, rate) : this.bridge.pour(from, to, rate * FRAME, rate);
      this.bridge.tidyNotes(from, fromStart, collapse);
      expect(r.ok ? r.value.leftMl : 0).toBe(out);
      if (r.ok) r.faults.forEach((f) => this.count(f));
      else expect([r.code, before > 0]).toEqual(["empty", false]);
      if (!drain) {
        const b = this.old.of(to);
        b.observations.splice(toStart, b.observations.length - toStart, ...collapse(b.observations.slice(toStart)));
        this.bridge.tidyNotes(to, toStart, collapse);
      }
      this.compare(`a hand pour from ${from} to ${to}`, drain ? [from] : [from, to]);
      this.frames(1);
    }
    if (!drain) return;
    const v = this.old.of(from);
    if (!(v.volumeMl > 0.05)) {
      const any = tipOutSolids(v);
      expect(this.bridge.tipOutSolids(from)).toMatchObject({ ok: true, value: any });
    }
    const traces = Object.values(v.unrinsed ?? {}).reduce((x, y) => x + y, 0);
    if (!(v.volumeMl > 0.05) && traces < 1e-6) {
      v.unrinsed = {};
      delete v.film;
    }
    this.bridge.forgetFilm(from);
    this.compare(`emptying ${from} into the ${to}`);
  }
  filter(from: Id, into: Id) {
    // The old button asked for liquid first.
    if (!(this.old.of(from).volumeMl > 0)) return expect(this.bridge.filter(from, into)).toMatchObject({ ok: false, code: "empty" });
    const r = this.bridge.filter(from, into);
    expect(r.ok).toBe(true);
    this.both("filtering", filter(this.old.of(from), this.old.of(into), this.t), r, (x) => x);
  }
  centrifuge(id: Id) {
    const r = this.bridge.centrifuge(id);
    if (!isTube(id)) expect(r).toMatchObject({ ok: false, code: "unsupported" }); // nor did the old button
    else {
      expect(r.ok).toBe(true);
      centrifuge(this.old.of(id), this.t);
    }
    this.compare(`centrifuging ${id}`);
  }
  decant(from: Id, into: Id) {
    const empty = !(this.old.of(from).volumeMl > 0);
    const ml = decant(this.old.of(from), this.old.of(into), this.t);
    const r = this.bridge.decant(from, into);
    if (empty) expect([ml, r]).toMatchObject([0, { ok: false, code: "empty" }]); // the engine did nothing either
    else expect(r.ok).toBe(true);
    this.both("decanting", ml, r, (x) => x);
  }
  drain(from: Id, into: Id) {
    const a = this.old.of(from);
    const b = this.old.of(into);
    const was = [structuredClone(a), structuredClone(b)];
    const low = drainLowerLayer(a, b, this.t);
    const r = this.bridge.drainLower(from, into);
    if (!r.ok) {
      if (r.code === "full") {
        // Since Stage B4 the engine itself refuses too, with a note.
        expect(low).toBeNull();
        expect(a.observations.slice(-1)[0]).toMatchObject({ type: "overflow", ruleId: "law.capacity" });
        this.count("drain-no-room");
      } else {
        // Before, an empty vessel was told that it had only one layer. Nothing else changed.
        expect([r.code, was[0].volumeMl > 0, low]).toEqual(["empty", false, null]);
        expect(a.observations.pop()).toMatchObject({ type: "separated", params: { layers: 1 } });
        expectSame([a, b], was, "draining an empty vessel, before B3");
        this.count("drain-empty");
      }
      this.old.putBack(from, was[0]);
      this.old.putBack(into, was[1]);
    }
    this.both("running off the lower layer", low, r, (x) => x);
  }
  distil(from: Id, into: Id, headC: number) {
    const a = this.old.of(from);
    const b = this.old.of(into);
    const was = [structuredClone(a), structuredClone(b)];
    const got = distil(a, b, headC, this.t);
    const r = this.bridge.distil(from, into, headC);
    if (!r.ok) {
      expect([r.code, was[0].volumeMl > 0]).toEqual(["empty", false]);
      expect(b.observations.length).toBeGreaterThan(was[1].observations.length);
      this.count("distil-empty");
      this.old.putBack(from, was[0]);
      this.old.putBack(into, was[1]);
    }
    this.both("distilling", got, r, (x) => x);
  }

  /* ---------- stopper, tests, washing, undo ---------- */

  stopper(id: Id) {
    const v = this.old.of(id);
    const now = this.new(id).sealed ? this.bridge.unseal(id) : this.bridge.seal(id);
    if (v.sealed) unseal(v, this.t);
    else if (id !== "beaker" && v.volumeMl > 0) seal(v, this.t);
    else expect(now).toMatchObject({ ok: false, code: id === "beaker" ? "unsupported" : "empty" }); // nor did the old button
    this.compare(`the stopper of ${id}`);
  }
  splint(id: Id, splint: "lit" | "glowing", depth: number) {
    const r = this.bridge.splint(id, splint, depth);
    const v = this.old.of(id);
    if (v.sealed) expect(r).toMatchObject({ ok: false, code: "unsupported" }); // nor did the old scene
    else {
      expect(r.ok).toBe(true);
      this.both("a splint", splintTest(v, splint, this.t, depth), r, (x) => x);
    }
    this.compare("a splint");
  }
  gasTest(id: Id, test: "splint" | "limewater"): string {
    const text = gasTest(this.old.of(id), test, this.t);
    const r = this.bridge.gasTest(id, test);
    expect(r.ok).toBe(true);
    this.both("a gas test", text, r, (x) => x);
    return text;
  }
  wash(id: BuiltInVesselId) {
    this.old.vessels[id] = freshVessel(id);
    this.bridge.renew(id);
    this.compare(`washing ${id}`);
  }
  /** The old lab washed the volumetric flask by setting its fields afresh, not by taking a new object. */
  washVolflask() {
    Object.assign(this.old.vol, createVessel(300));
    this.bridge.renew("volflask");
  }
  snapshot(ids: Id[]) {
    const bench = [...new Set(ids)].filter((id): id is BuiltInVesselId => id !== "volflask");
    // Stage B4: undo no longer gives a vessel its dissolved air a second time. The old lab is told what it has.
    const oldCopy = (v: Vessel) => {
      const c = structuredClone(v);
      const air = this.old.airSeen.get(v);
      if (air) this.old.airSeen.set(c, { ...air });
      return c;
    };
    this.undos.push({ old: bench.map((id) => [id, oldCopy(this.old.vessels[id])]), now: bench.map((id) => [id, this.bridge.copy(id)]) });
    if (this.undos.length > 30) this.undos.shift();
  }
  undo() {
    const u = this.undos.pop();
    if (!u) return;
    for (const [id, v] of u.old) this.old.vessels[id] = v;
    for (const [id, v] of u.now) expect(this.bridge.restore(id, v).ok, `undo ${id} ${v.volumeMl}`).toBe(true);
    this.compare("undo");
  }

  /* ---------- time ---------- */

  private heat() {
    for (const id of ["beaker", "flask"] as const) {
      const p = this.place[id];
      const v = this.old.vessels[id];
      v.heatW = p === "hotplate" ? HEAT.hotplateW[this.hotplate] : p === "tripod" && this.burnerOn ? HEAT.bunsenW : 0;
      v.bathC = p === "bath" ? this.bathC : null;
      if (!this.bridge.setHeat(id, p, v.heatW, v.bathC).ok) throw new Error(`heat of ${id}`);
    }
  }
  /** The main loop: fixed steps of 0.05 s inside frames of 1/60 s, and dissolved air every sixth frame. */
  frames(n: number) {
    for (let i = 0; i < n; i++) {
      this.acc += FRAME;
      while (this.acc >= SIM_DT) {
        this.t += SIM_DT;
        this.heat();
        for (const id of BENCH) step(this.old.vessels[id], data, SIM_DT, this.t);
        step(this.old.vol, data, SIM_DT, this.t);
        for (const id of this.registry.ids("all")) if (!this.bridge.step(id, SIM_DT).ok) throw new Error(`step of ${id}`);
        this.acc -= SIM_DT;
      }
      if (this.frame++ % 6 === 0) {
        this.old.airTick();
        this.bridge.airTick();
        if (ALL.some((id) => notNumbers(this.old.of(id)))) {
          // An intended difference: the bridge keeps the last sound amount. All else is the same.
          this.compare("dissolved air", ALL.filter((id) => !notNumbers(this.old.of(id))));
          expect(ALL.some((id) => notNumbers(this.registry.engineVessel(id)))).toBe(false);
          throw new NotNumbers();
        }
      }
    }
  }
  /** Seconds go by, compared four times a second. */
  wait(seconds: number) {
    for (let n = Math.round(seconds * 60); n > 0; n -= 15) {
      this.frames(Math.min(n, 15));
      this.compare(`waiting, at ${this.t.toFixed(2)} s`);
    }
  }
}

beforeEach(() => {
  resetRoom();
  // The engine and the bridge must not use chance.
  vi.spyOn(Math, "random").mockImplementation(() => {
    throw new Error("Math.random was used");
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  resetRoom();
});

/* ---------- the practicals ---------- */

const SCRIPTS: Record<string, (l: Labs) => void> = {
  h2: (l) => {
    for (let i = 0; i < 5; i++) (l.add("beaker", "hcl"), l.wait(0.7));
    l.add("beaker", "mg", { shown: "0.10 g on the balance" });
    l.wait(4);
    expect(l.gasTest("beaker", "splint")).toMatch(/squeaky pop/);
    l.splint("beaker", "lit", 0);
    l.splint("beaker", "lit", 0.8);
    l.wait(20);
    // The same in a stoppered tube, opened again.
    l.pour("beaker", "tube0", 10, 3);
    l.add("tube0", "mg");
    l.stopper("tube0");
    l.wait(2);
    l.splint("tube0", "lit", 0);
    if (l.new("tube0").sealed) l.stopper("tube0");
    l.splint("tube0", "lit", 0);
    l.wait(5);
  },
  co2: (l) => {
    for (let i = 0; i < 3; i++) l.add("beaker", "hcl");
    l.wait(0.5);
    l.add("beaker", "caco3");
    l.wait(10);
    expect(l.gasTest("beaker", "limewater")).toMatch(/milky/);
    l.splint("beaker", "lit", 1);
    l.splint("beaker", "glowing", 0.5);
    l.wait(60);
    l.handPour("beaker", "waste", 25, 90);
    l.add("beaker", "water");
    l.wait(1);
    l.handPour("beaker", "sink", 25, 60);
  },
  neut: (l) => {
    for (let i = 0; i < 3; i++) (l.add("beaker", "naoh"), l.wait(0.4));
    l.add("beaker", "phth");
    l.wait(1);
    for (let i = 0; i < 3; i++) (l.snapshot(["beaker"]), l.add("beaker", "hcl"), l.wait(1.3));
    expect(l.new("beaker").tempC).toBeGreaterThan(27);
    l.undo();
    l.wait(2);
    l.tiltBottle("beaker", "hcl", 0.4, 60);
    l.wait(30);
  },
  ppt: (l) => {
    l.add("beaker", "cuso4");
    l.wait(0.5);
    l.add("beaker", "naoh");
    l.add("beaker", "naoh");
    l.wait(3);
    expect(l.new("beaker").species["Cu(OH)2(s)"]).toBeGreaterThan(0);
    l.pour("beaker", "tube0", 8, 3);
    l.pour("beaker", "tube1", 8, 25);
    l.centrifuge("tube0");
    l.decant("tube0", "tube2");
    l.wait(40); // the rest settles
    l.decant("tube1", "tube3");
    l.filter("beaker", "flask");
    l.add("beaker", "naoh"); // not rinsed
    l.wait(2);
  },
  disp: (l) => {
    l.add("beaker", "cuso4");
    l.add("beaker", "water");
    l.wait(0.5);
    l.add("beaker", "mg");
    l.wait(90);
    expect(l.new("beaker").species["Cu(s)"]).toBeGreaterThan(0);
    l.filter("beaker", "flask");
    l.wait(1);
  },
  carb: (l) => {
    l.add("beaker", "na2co3");
    l.wait(1);
    l.add("beaker", "water");
    l.wait(2);
    l.add("beaker", "phth");
    l.wait(1);
    for (let i = 0; i < 3; i++) (l.add("beaker", "hcl01"), l.wait(1.5));
    l.add("beaker", "mo");
    for (let i = 0; i < 4; i++) (l.add("beaker", "hcl01"), l.wait(1.5));
    l.wait(15);
  },
  std: (l) => {
    l.wait(0.5);
    l.tipWeighed("volflask", "oxs", 3.15 / 126.07);
    while (l.old.vol.volumeMl < 249.98) {
      const gap = 250.02 - l.old.vol.volumeMl;
      l.measure("volflask", "diwater", (gap > 12 ? 20 : gap > 2 ? 2 : 0.15) * 0.12, { quiet: true }, false);
      l.frames(7);
    }
    l.wait(3);
    l.pour("volflask", "flask", 25.02);
    l.wait(1);
    l.add("flask", "h2so4b");
    l.add("volflask", "naoh");
    l.wait(3);
  },
  hotox: (l) => {
    l.measure("flask", "oxa", 25.03, { shown: "25.0 cm³ by pipette" });
    l.wait(1);
    l.measure("flask", "h2so4b", 10.1, { shown: "10.0 cm³ by cylinder" });
    l.place.flask = "hotplate";
    l.hotplate = "medium";
    while (l.new("flask").tempC < 65) l.wait(1);
    l.hotplate = "low";
    for (let i = 0; i < 24; i++) (l.measure("flask", "kmno4", 1, { quiet: true }), l.wait(1.5));
    for (let i = 0; i < 40; i++) (l.measure("flask", "kmno4", 0.05, { quiet: true }), l.wait(0.5));
    l.place.flask = "bench";
    l.wait(10);
    // Too hot to hold, and hot liquid into a cold tube.
    l.pour("flask", "tube0", 10, 3);
    l.wait(2);
    // A bath, and boiling over the Bunsen.
    l.add("beaker", "water");
    l.place.beaker = "bath";
    l.wait(20);
    l.place.beaker = "tripod";
    l.burnerOn = true;
    l.wait(60);
    expect(l.new("beaker").boilingSince).toBeDefined();
  },
  tit: (l) => {
    l.measure("flask", "hcl01", 25.03, { shown: "25.0 cm³ by pipette" });
    l.add("flask", "phth");
    l.wait(1);
    for (let i = 0; i < 24; i++) (l.measure("flask", "naoh01", 1, { quiet: true }), l.wait(0.5));
    for (let i = 0; i < 30; i++) (l.measure("flask", "naoh01", 0.05, { quiet: true }), l.wait(0.35));
    expect(l.new("flask").species["OH-"]).toBeGreaterThan(0);
    l.wait(30);
  },
};

describe("the bridge gives the chemistry the lab had before B3", () => {
  it("has a script for every practical", () => expect(Object.keys(SCRIPTS).sort()).toEqual(Object.keys(PRACTICALS).sort()));

  it.each(Object.keys(SCRIPTS))("practical %s, done by hand", (id) => {
    const l = new Labs();
    SCRIPTS[id](l);
    l.compare("the practical");
  });

  it("separations: layers, distilling and a small filtration", () => {
    const l = new Labs();
    l.add("beaker", "water");
    l.add("beaker", "hexane");
    l.add("beaker", "mo");
    l.add("beaker", "acetone");
    l.wait(1);
    l.drain("beaker", "flask");
    l.distil("flask", "tube0", 60);
    l.distil("flask", "tube1", 100);
    l.distil("tube0", "tube2", 80);
    l.drain("tube0", "tube2");
    l.filter("tube0", "tube3");
    l.wait(2);
  });
});

/* ---------- chance ---------- */

/** mulberry32: the same sequence every time for one seed. */
function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const OPS = ["add", "add", "add", "add", "add", "measure", "measure", "measure", "drops", "tilt", "weighed", "pour", "pour", "pour", "handPour", "empty", "filter", "centrifuge", "centrifuge", "decant", "drain", "drain", "distil", "stopper", "stopper", "splint", "gasTest", "wash", "undo", "heat", "room"] as const;

function randomRun(l: Labs, seed: number, count: number, ran: Record<string, number>) {
  const r = prng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  // A few vessels and reagents each time, so that they meet often enough to matter.
  const ids: Id[] = [pick(BENCH), pick(BENCH), pick(BENCH), pick(ALL)];
  if (new Set(ids.slice(0, 3)).size < 2) ids.push(ids[0] === "beaker" ? "tube0" : "beaker");
  const shelf = Array.from({ length: 7 }, () => pick(items).id);
  const bench = () => pick(ids.filter((x): x is BuiltInVesselId => x !== "volflask"));
  // Nothing was ever poured from other glassware into the volumetric flask.
  const other = (not: Id) => pick(ids.filter((x) => x !== not && x !== "volflask"));
  const ml = () => pick([0.05, 0.5, 2, 5, 10, 25, 100, r() * 20, r() * 120]);
  for (let i = 0; i < count; i++) {
    const op = pick(OPS);
    ran[op] = (ran[op] ?? 0) + 1;
    const id = pick(ids);
    const to = other(id);
    if (op !== "undo") l.snapshot([id, to]);
    if (op === "add") {
      const x = pick(shelf);
      for (let n = pick([1, 1, 1, 2, 4]); n > 0; n--) l.add(id, x, r() < 0.2 ? { shown: "0.25 g on the balance" } : {});
      ran[`item ${x}`] = 1;
    } else if (op === "measure") l.measure(id, pick(shelf), ml(), r() < 0.5 ? { quiet: true } : { shown: "by cylinder" }, r() < 0.7);
    else if (op === "drops") for (let n = 0; n < 6; n++) (l.measure(id, pick(shelf), 0.05, { quiet: true }), l.frames(2));
    else if (op === "tilt") l.tiltBottle(bench(), pick(shelf), r() * 0.8, 12);
    else if (op === "weighed") l.tipWeighed(id, pick(items.filter((x) => x.kind === "solid")).id, r() * 0.01);
    else if (op === "pour") l.pour(id, to, ml(), pick([undefined, 3, 8, 25, r() * 60]));
    else if (op === "handPour") {
      const from = bench();
      const into = ids.filter((x): x is BuiltInVesselId => x !== "volflask" && x !== from);
      if (into.length) l.handPour(from, pick(into), r() * 60, 12);
    } else if (op === "empty") l.handPour(bench(), pick(["sink", "waste"] as const), 20 + r() * 300, 15);
    else if (op === "filter") l.filter(id, to);
    else if (op === "centrifuge") l.centrifuge(id);
    else if (op === "decant") l.decant(id, to);
    else if (op === "drain") l.drain(id, to);
    else if (op === "distil") l.distil(id, to, pick([60, 72, 80, 100]));
    else if (op === "stopper") l.stopper(id);
    else if (op === "splint") l.splint(id, pick(["lit", "glowing"] as const), r());
    else if (op === "gasTest") l.gasTest(id, pick(["splint", "limewater"] as const));
    else if (op === "wash") l.wash(bench());
    else if (op === "undo") l.undo();
    else if (op === "heat") {
      l.place = { beaker: pick(["bench", "hotplate", "tripod", "bath"]), flask: pick(["bench", "hotplate", "bath"]) };
      l.hotplate = pick(["off", "low", "medium", "high"]);
      l.burnerOn = r() < 0.7;
      l.bathC = 30 + r() * 65;
    } else setRoom({ tempC: 5 + r() * 40, kPa: 75 + r() * 27 });
    // Mostly a moment, now and then long enough to heat, settle or boil dry.
    l.frames(r() < 0.03 ? 300 : Math.floor(r() * 14));
    l.compare(`time after ${op} (seed ${seed}, operation ${i})`);
  }
}

describe("and in any order", () => {
  it("200 random runs of 40 operations are the same after each one", () => {
    const ran: Record<string, number> = {};
    const seen: Record<string, number> = {};
    for (let seed = 1; seed <= 200; seed++) {
      resetRoom();
      const l = new Labs();
      try {
        randomRun(l, seed, 40, ran);
      } catch (e) {
        if (!(e instanceof NotNumbers)) throw Object.assign(e as Error, { message: `seed ${seed}: ${(e as Error).message}` });
        l.seen["not-a-number"] = 1; // the same in both labs up to here
      }
      for (const [k, n] of Object.entries(l.seen)) seen[k] = (seen[k] ?? 0) + n;
    }
    for (const op of OPS) expect(ran[op], op).toBeGreaterThan(20);
    for (const x of items) expect(ran[`item ${x.id}`], x.id).toBe(1);
    // Every intended difference came up on the way.
    for (const k of ["refused-add", "drain-no-room", "drain-empty", "distil-empty"]) expect(seen[k], k).toBeGreaterThan(0);
    // Stage B4 corrected the engine: its old faults no longer come up at all.
    for (const k of ["negative-amount", "over-capacity", "liquid-lost"]) expect(seen[k], k).toBeUndefined();
  }, 60_000);
});

/* ---------- what is meant to differ, and what was found ---------- */

describe("differences from before B3", () => {
  it("a reagent that does not fit no longer stirs up the sediment", () => {
    const l = new Labs();
    l.add("tube0", "cuso4");
    l.add("tube0", "naoh");
    l.wait(0.2);
    l.centrifuge("tube0");
    const pellet = { ...l.new("tube0").settled };
    expect(pellet["Cu(OH)2(s)"]).toBeGreaterThan(0);
    while (l.add("tube0", "water")); // `add` asserts that the old lab lost it, and that all else is the same
    expect(l.seen["refused-add"]).toBe(1);
    const again = new Labs();
    again.add("tube0", "cuso4");
    again.add("tube0", "naoh");
    again.wait(0.2);
    again.centrifuge("tube0");
    for (const room = again.new("tube0"); room.volumeMl + 20 <= room.capacityMl; ) again.measure("tube0", "water", 1);
    again.centrifuge("tube0");
    again.add("tube0", "water");
    expect(again.new("tube0")).toMatchObject({ centrifuged: true, settled: { "Cu(OH)2(s)": pellet["Cu(OH)2(s)"] } });
  });

  it("a lower layer is not run into a vessel without room for it", () => {
    const l = new Labs();
    for (let i = 0; i < 3; i++) l.add("beaker", "water");
    l.add("beaker", "hexane");
    const before = structuredClone(l.new("beaker"));
    l.drain("beaker", "tube0"); // `drain` asserts that the engine refuses too
    expect(l.seen).toEqual({ "drain-no-room": 1 });
    expect(l.new("beaker")).toEqual(before);
    expect(l.new("tube0").volumeMl).toBe(0);
  });

  it("nothing is taken from a vessel without liquid", () => {
    const l = new Labs();
    // The receiver was emptied without rinsing.
    l.add("tube0", "cuso4");
    l.pour("tube0", "beaker", 10);
    expect(l.new("tube0").unrinsed["Cu2+"]).toBeGreaterThan(0);
    // These did nothing before either: `pour` and `decant` assert it.
    l.pour("flask", "tube0", 5, 3);
    l.decant("flask", "tube0");
    // The funnel used to say "Only one layer".
    l.drain("flask", "tube0");
    // The still used to rinse the receiver's traces into it, and to say that nothing distilled.
    const old = structuredClone(l.old.of("tube0"));
    distil(createVessel(), old, 100, l.t);
    expect(old.species["Cu2+"]).toBeGreaterThan(l.old.of("tube0").species["Cu2+"]);
    expect(old.unrinsed).toEqual({});
    l.distil("flask", "tube0", 100);
    expect(l.seen).toEqual({ "drain-empty": 1, "distil-empty": 1 });
    // Before, only the button stood in the way of these two.
    const dry = createVessel();
    addItem(dry, itemOf("caco3"), data, 0);
    expect(filter(dry, createVessel(), 0).species["CaCO3(s)"]).toBeGreaterThan(0); // it took the solid
    seal(dry, 0);
    expect(dry.sealed).toBe(true);
    l.filter("flask", "tube0");
    l.stopper("flask");
  });

  it("a liquid that has boiled away is gone, and is not there to distil", () => {
    const l = new Labs();
    l.measure("beaker", "kerosene", 5);
    l.measure("beaker", "hexane", 5);
    l.place.beaker = "hotplate";
    l.hotplate = "high";
    while (l.new("beaker").volumeMl > 0) l.wait(5);
    // Before Stage B4 its amount stayed behind, and the still collected it from a dry beaker.
    expect(l.new("beaker").species["C6H14(l)"]).toBe(0);
    l.distil("beaker", "flask", 72);
    expect(l.seen["distil-empty"]).toBe(1);
  });

  it("the washed volumetric flask is a new object: only the memory of its last temperature is gone", () => {
    const l = new Labs();
    const warm = (cm3: number) => {
      l.measure("volflask", "water", 100);
      l.wait(0.3);
      l.measure("volflask", "hclc", cm3);
      l.measure("volflask", "naoh", cm3 * 12);
      l.wait(0.3);
    };
    warm(5);
    l.wait(600);
    l.washVolflask();
    l.old.vol.centrifuged = undefined; // left at false in the old lab; it means the same
    l.compare("washing the volumetric flask");
    l.wait(1);
    const air = () => [l.old.vol, l.new("volflask")].map((v) => v.species["O2(g)"]);
    l.measure("volflask", "water", 200);
    l.frames(12);
    l.compare("filling it again");
    // Warmed by just over half a degree: the new lab drives a little air off, and the old one did not yet.
    l.measure("volflask", "hclc", 1.5);
    l.measure("volflask", "naoh", 9);
    l.frames(12);
    const [before, now] = air();
    expect(now).toBeLessThan(before);
    expect(now / before).toBeGreaterThan(0.97);
    const rest = (v: object) => ({ ...v, neck: "wide", species: { ...(v as Vessel).species, "O2(g)": 0, "N2(g)": 0 } });
    expectSame(rest(l.new("volflask")), rest(l.old.vol), "the rest of it");
  });

  // Not meant. Below about -257 °C, which the engine reaches when much urea dissolves in a drop or two,
  // the dissolved air stops being a number. The bridge now keeps the last sound amount.
  it("dissolved air no longer stops being a number", () => {
    const l = new Labs();
    l.add("flask", "phth");
    l.wait(0.5);
    for (let i = 0; i < 5; i++) l.add("flask", "urea");
    expect(() => l.wait(5)).toThrow(NotNumbers);
    expect(l.old.of("flask").tempC).toBeLessThan(-250); // the engine's fault, still there
    expect(l.old.of("flask").species["O2(g)"]).toBeNaN();
    expect(l.new("flask").species["O2(g)"] ?? 0).not.toBeNaN();
    expect(l.new("flask").tempC).toBe(l.old.of("flask").tempC);
    // And, as in the old lab, the flask can still be used.
    expect(l.bridge.add("flask", itemOf("water")).ok).toBe(true);
  });
});
