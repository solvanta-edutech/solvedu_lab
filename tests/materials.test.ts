// Stage 2: nothing is created or destroyed, wherever it goes; and every state can be undone, saved and replayed.
import { describe, expect, it } from "vitest";
import itemsJson from "../src/data/items.json";
import dataJson from "../src/data/reactions.json";
import { resetRoom } from "../src/engine/room";
import { differences, LabSession, replay, TICK_S } from "../src/engine/session";
import type { Item, ReactionData } from "../src/engine/types";
import { chemistryDomain, composition, contentsOf, WATER } from "../src/materials/chemistry";
import { fitting } from "../src/interaction/transfer-rules";
import supplyJson from "../src/data/supply.json";
import { declaredSupply } from "../src/materials/bench";
import { Ledger, LedgerError, type Domain, type Material } from "../src/materials/ledger";

const items = itemsJson as Item[];
const data = dataJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;
const json = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const wait = (s: LabSession, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / TICK_S); i++) s.tick();
};
const lab = (seed = 1) => (resetRoom(), new LabSession(data, seed));
/** Every atom, charge and drop is somewhere, and the engine made or lost nothing that is not accounted for. */
function sound(s: LabSession, what = "") {
  const a = s.materials.ledger.audit();
  expect(a.off.map((k) => `${k}: ${a.net[k]}`), what).toEqual([]);
  expect(s.materials.ledger.places("unexplained"), what).toEqual([]);
}

describe("the ledger", () => {
  // Three other subjects, to show that it is not chemistry's.
  const biology: Domain = { id: "biology", material: (id) => (id === "yeast cell" ? { id, unit: "cell", state: "living", parts: null } : null) };
  const physics: Domain = {
    id: "physics",
    material: (id) => ({ "charge energy": { id, unit: "J", state: "stored", parts: { energy: 1 } }, heat: { id, unit: "J", state: "heat", parts: { energy: 1 } }, motion: { id, unit: "J", state: "kinetic", parts: { energy: 1 } } })[id] ?? null,
  };
  const robotics: Domain = {
    id: "robotics",
    material: (id) => ({ motor: { id, unit: "piece", state: "part", parts: { motor: 1 } }, wheel: { id, unit: "piece", state: "part", parts: { wheel: 1 } }, "drive unit": { id, unit: "piece", state: "assembled", parts: { motor: 1, wheel: 2 } } } as Record<string, Material>)[id] ?? null,
  };
  const kinds = [{ kind: "store", what: "the store", open: "it is refilled" }, { kind: "battery", what: "a battery" }, { kind: "bench", what: "the bench" }, { kind: "dish", what: "a dish" }];
  const book = () => new Ledger([chemistryDomain(), biology, physics, robotics], kinds);

  it("takes materials of any subject, and holds each to its own conservation", () => {
    const l = book();
    l.post({ cause: "charge", kind: "act", moves: [{ what: "charge energy", amount: 500, from: "store:mains", to: "battery:1" }] });
    l.post({ cause: "run", kind: "time", changes: [{ at: "battery:1", by: "a motor", takes: { "charge energy": 100 }, makes: { motion: 60, heat: 40 }, own: { "charge energy": -100, motion: 60, heat: 40 } }] });
    l.post({ cause: "fetch", kind: "act", moves: [{ what: "motor", amount: 1, from: "store:parts", to: "bench:1" }, { what: "wheel", amount: 2, from: "store:parts", to: "bench:1" }] });
    l.post({ cause: "build", kind: "act", changes: [{ at: "bench:1", by: "assembly", takes: { motor: 1, wheel: 2 }, makes: { "drive unit": 1 }, own: { motor: -1, wheel: -2, "drive unit": 1 } }] });
    l.post({ cause: "plate", kind: "act", moves: [{ what: "yeast cell", amount: 1000, from: "store:culture", to: "dish:1" }] });
    expect(l.at("battery:1")).toEqual({ "charge energy": 400, motion: 60, heat: 40 });
    expect(l.at("bench:1")).toEqual({ "drive unit": 1 });
    expect(l.audit().ok).toBe(true);
    expect(() => l.post({ cause: "run", kind: "time", changes: [{ at: "battery:1", by: "a perpetual motion machine", takes: { "charge energy": 100 }, makes: { motion: 101 } }] })).toThrow(/does not conserve energy/);
    expect(() => l.post({ cause: "build", kind: "act", changes: [{ at: "bench:1", by: "assembly", takes: { motor: 1, wheel: 1 }, makes: { "drive unit": 1 } }] })).toThrow(/does not conserve wheel/);
  });
  it("refuses what cannot be, and is then as it was", () => {
    const l = book();
    l.post({ cause: "fetch", kind: "act", moves: [{ what: "motor", amount: 1, from: "store:parts", to: "bench:1" }] });
    const before = json(l.state());
    const no = (moves: object[], why: RegExp) => {
      expect(() => l.post({ cause: "x", kind: "act", moves: moves as never })).toThrow(why);
      expect(() => l.post({ cause: "x", kind: "act", moves: moves as never })).toThrow(LedgerError);
    };
    no([{ what: "motor", amount: 2, from: "bench:1", to: "dish:1" }], /has not that much motor/);
    no([{ what: "motor", amount: -1, from: "bench:1", to: "dish:1" }], /not an amount/);
    no([{ what: "motor", amount: NaN, from: "bench:1", to: "dish:1" }], /not an amount/);
    no([{ what: "phlogiston", amount: 1, from: "store:x", to: "dish:1" }], /No subject here knows/);
    no([{ what: "motor", amount: 1, from: "bench:1", to: "nowhere:1" }], /not a place/);
    no([{ what: "motor", amount: 1, from: "bench:1", to: "dish:1" }, { what: "motor", amount: 1, from: "bench:1", to: "dish:2" }], /has not that much/);
    expect(json(l.state())).toEqual(before);
  });
  it("goes back to a mark, and carries on from its JSON", () => {
    const l = book();
    const fetch = (n: number) => l.post({ cause: "fetch", kind: "act", moves: [{ what: "wheel", amount: n, from: "store:parts", to: "bench:1" }] });
    fetch(1);
    const m = l.mark();
    const then = json(l.state().own);
    fetch(2);
    fetch(3);
    expect(l.entries).toHaveLength(2); // the second and third are one thing going on; the first is before the mark
    const saved = json(l.state());
    l.takeBack(m);
    expect(json(l.state().own)).toEqual(then);
    const other = book();
    other.load(saved);
    expect(other.at("bench:1")).toEqual({ wheel: 6 });
  });
});

describe("what a substance is made of", () => {
  it("is read from its formula: charge, brackets, water of crystallisation", () => {
    expect(composition("HCO3-")).toEqual({ H: 1, C: 1, O: 3, charge: -1 });
    expect(composition("Cu2+")).toEqual({ Cu: 1, charge: 2 });
    expect(composition("CO3^2-")).toEqual({ C: 1, O: 3, charge: -2 });
    expect(composition("NH4+")).toEqual({ N: 1, H: 4, charge: 1 });
    expect(composition("MnO4-")).toEqual({ Mn: 1, O: 4, charge: -1 });
    expect(composition("(NH4)2Fe(SO4)2·6H2O(s)")).toEqual({ N: 2, H: 20, Fe: 1, S: 2, O: 14 });
    expect(composition("CH3COOC2H5(l)")).toEqual({ C: 4, H: 8, O: 2 });
    expect(composition("H2EDTA^2-")).toEqual({ C: 10, H: 14, N: 2, O: 8, charge: -2 });
    expect(composition("EBT(s)")).toEqual({ C: 20, H: 12, N: 3, Na: 1, O: 7, S: 1 });
    for (const x of ["kerosene(l)", "starch(aq)", "nonsense", ""]) expect(composition(x), x).toBeNull();
  });
  it("is known for every substance in the lab, or is followed as itself", () => {
    const l = new Ledger([chemistryDomain()], []);
    const all = new Set([...items.flatMap((i) => Object.keys(i.dispense.adds)), ...data.reactions.flatMap((r) => [...Object.keys(r.reactants), ...Object.keys(r.products)]), ...data.carbonate!.species]);
    for (const s of all) expect(() => l.material(s), s).not.toThrow();
  });
  it("five are followed by name only, and every audit that meets one says so", () => {
    const l = new Ledger([chemistryDomain()], []);
    const all = [...new Set([...items.flatMap((i) => [...Object.keys(i.dispense.adds), ...(i.indicator ? [`indicator:${i.indicator}`] : [])]), ...data.reactions.flatMap((r) => [...Object.keys(r.reactants), ...Object.keys(r.products)])])];
    const byName = all.filter((s) => l.material(s).byName).sort();
    expect(byName).toEqual(["indicator:methyl-orange", "indicator:phenolphthalein", "indicator:universal", "kerosene(l)", "starch(aq)"]);
    // No reaction makes or uses one, so the atoms of every reaction are checked in full.
    for (const r of data.reactions) for (const s of [...Object.keys(r.reactants), ...Object.keys(r.products)]) expect(byName, r.id).not.toContain(s);
    const s = lab();
    s.bridge.add("beaker", item("hcl"));
    expect(s.materials.ledger.audit().byName).toEqual([]);
    s.bridge.add("beaker", item("starch"));
    s.bridge.add("beaker", item("phth"));
    expect(s.materials.ledger.audit().byName).toEqual(["indicator:phenolphthalein", "starch(aq)"]);
    s.bridge.pour("beaker", "flask", 1000);
    sound(s); // their amounts are still all somewhere
  });
  it("lets every reaction be written with its water, and come out even", () => {
    const s = lab();
    for (const r of (s.materials as unknown as { reactions: { id: string; takes: object; makes: object; water: number }[] }).reactions) expect(s.materials.ledger.unbalanced(r.takes as never, r.makes as never), r.id).toEqual([]);
  });
});

describe("conservation", () => {
  it("every pair of reagents, mixed, heated, and moved every way there is", () => {
    for (const a of items)
      for (const b of items) {
        const s = lab();
        const br = s.bridge;
        br.addMeasured("beaker", item("water"), 20);
        br.add("beaker", a);
        br.add("beaker", b);
        br.setHeat("beaker", "hotplate", 60);
        wait(s, 1);
        br.pour("beaker", "tube0", 6, 40); // splashes
        br.pour("beaker", "flask", 5);
        br.filter("beaker", "flask");
        br.pourAway("tube0", 3, undefined, "sink");
        wait(s, 0.5);
        sound(s, `${a.id} + ${b.id}`);
      }
  }, 120_000);
  it("the separations, each with a mixture it is for", () => {
    const s = lab();
    const b = s.bridge;
    b.addMeasured("flask", item("water"), 60);
    b.addMeasured("flask", item("hexane"), 20);
    b.add("flask", item("cuso4"));
    b.drainLower("flask", "beaker");
    b.distil("flask", "tube0", 80);
    b.add("tube1", item("cuso4"));
    b.add("tube1", item("naoh"));
    wait(s, 5);
    b.centrifuge("tube1");
    b.decant("tube1", "tube2");
    b.tipOutSolids("tube1");
    b.renew("beaker");
    b.forgetFilm("tube1");
    sound(s);
    expect(s.materials.ledger.places("drain").length).toBeGreaterThan(0);
  });
  it("boiling dry: the water and the organic liquid are in the air, and the salt is still there", () => {
    const s = lab();
    s.bridge.addMeasured("beaker", item("hcl"), 5);
    s.bridge.addMeasured("beaker", item("naoh"), 5);
    s.bridge.addMeasured("beaker", item("acetone"), 5);
    s.bridge.setHeat("beaker", "tripod", 300);
    wait(s, 240);
    expect(s.registry.contents.beaker.volumeMl).toBeLessThan(1e-6);
    sound(s);
    const air = s.materials.ledger.at("air:room");
    expect(air["H2O(g)"]).toBeGreaterThan(0.5);
    expect(air["CH3COCH3(g)"]).toBeCloseTo(0.068, 6);
    expect(Math.abs(s.materials.ledger.kept("vessel:beaker")[WATER] ?? 0)).toBeLessThan(1e-9);
  });
  it("gas: made, held under a stopper, let out, and popped", () => {
    const s = lab();
    s.bridge.add("tube0", item("hcl"));
    s.bridge.seal("tube0");
    s.bridge.add("tube0", item("mg"));
    wait(s, 3);
    expect(s.materials.ledger.at("headspace:tube0")["H2(g)"]).toBeGreaterThan(0);
    sound(s, "stoppered");
    s.bridge.unseal("tube0");
    sound(s, "opened");
    const r = s.bridge.splint("tube0", "lit");
    expect(r.ok && r.value.outcome).toBe("pop");
    sound(s, "popped");
    expect(s.materials.ledger.at("air:room")["H2O(g)"]).toBeGreaterThan(0);
    wait(s, 60);
    sound(s, "a minute later");
  });
  it("water that a reaction makes is counted, though the engine's volume does not show it", () => {
    const s = lab();
    s.bridge.addMeasured("beaker", item("hcl"), 10);
    s.bridge.addMeasured("beaker", item("naoh"), 10);
    wait(s, 1);
    const made = s.materials.ledger.kept("vessel:beaker")[WATER];
    const salt = Math.min(contentsOf(item("hcl"), 10)["H+"], contentsOf(item("naoh"), 10)["OH-"]);
    expect(made).toBeCloseTo(salt, 9);
    s.bridge.pour("beaker", "flask", 10);
    expect(s.materials.ledger.kept("vessel:flask")[WATER]).toBeCloseTo(salt / 2, 9); // and goes with the rest of the water
    sound(s);
  });
});

describe("equipment keeps what it holds", () => {
  const cylinder = (s: LabSession) => s.materials.fill("cyl25", item("hcl"), { ml: 24.93, recorded: "25.0" });
  it("a measuring cylinder: filled, put down, picked up, poured in, and the rest over the brim", () => {
    const s = lab();
    cylinder(s);
    const full = s.materials.ledger.at("instrument:cyl25");
    for (const where of [{ at: "hand" }, { at: "bench", ws: "wall", x: 1, z: 0.4 }, { at: "hand" }] as const) s.materials.put("cyl25", where);
    wait(s, 30);
    expect(s.materials.ledger.at("instrument:cyl25")).toEqual(full);
    expect(() => cylinder(s)).toThrow(/not empty/);
    s.bridge.addMeasured("tube0", item("water"), 10);
    const f = s.materials.launch("cyl25");
    expect(s.materials.load("cyl25")).toBeNull();
    sound(s, "in the air");
    const room = fitting(s.registry.contents.tube0, 24.93);
    expect(s.bridge.addMeasured("tube0", item("hcl"), room, { from: f }).ok).toBe(true);
    s.materials.spill(item("hcl"), s.materials.flight(f)!.ml, "tube0", f);
    expect(s.materials.flight(f)).toBeNull();
    expect(s.materials.spills).toHaveLength(1);
    expect(s.materials.volumeOf(s.materials.spills[0].id)).toBeCloseTo(24.93 - room, 6);
    sound(s);
  });
  it("a measured volume sent straight from a bottle, and one that is washed away before it lands", () => {
    const s = lab();
    const [a, b] = [s.materials.send(item("hcl"), 10), s.materials.send(item("hcl"), 5)];
    sound(s, "on their way");
    s.bridge.addMeasured("beaker", item("hcl"), 10, { from: a });
    s.materials.loseFlight(b);
    s.materials.loseFlight(b);
    expect(s.materials.ledger.places("stream")).toEqual([]);
    sound(s);
    const r = json(s.record());
    expect(differences(replay(r, data).snapshot(), r.end)).toEqual([]);
  });
  it("a pipette filled from a vessel takes the mixture out of it", () => {
    const s = lab();
    s.bridge.addMeasured("volflask", item("water"), 100);
    s.bridge.add("volflask", item("cuso4"));
    const before = s.registry.contents.volflask.volumeMl;
    expect(s.materials.draw("pipette25", "volflask", 24.98, "25.0").ok).toBe(true);
    expect(s.registry.contents.volflask.volumeMl).toBeCloseTo(before - 24.98, 9);
    sound(s, "in the pipette");
    expect(s.materials.runIn("pipette25", "flask")).toMatchObject({ ok: true });
    expect(s.registry.contents.flask.volumeMl).toBeCloseTo(24.98, 9);
    expect(s.materials.load("pipette25")).toBeNull();
    sound(s);
  });
  it("a pipette run into a nearly full tube: what does not fit is spilt", () => {
    const s = lab();
    s.bridge.addMeasured("beaker", item("cuso4"), 60);
    s.bridge.addMeasured("tube0", item("water"), 10);
    s.materials.draw("pipette25", "beaker", 25, "25.0");
    s.materials.runIn("pipette25", "tube0");
    expect(s.registry.contents.tube0.volumeMl).toBeCloseTo(s.registry.type("tube0").capacityMl, 9);
    expect(s.materials.ledger.at(s.materials.spills[0].id)["Cu2+"]).toBeGreaterThan(0);
    sound(s);
  });
  it("the burette: filled, run, with a bubble in the jet, refilled with something else, emptied", () => {
    const s = lab();
    const { burette } = s.instruments;
    const m = s.materials;
    const fill = (id: string) => {
      const before = m.buretteBefore();
      burette.fill(id);
      m.buretteFilled(before, item(id));
    };
    fill("naoh01");
    sound(s, "filled");
    const v = burette.run(2);
    const f = m.buretteRan(v - 0.3, 0.3)!;
    sound(s, "running");
    s.bridge.addMeasured("flask", item("naoh01"), v - 0.3, { from: f });
    sound(s, "landed");
    fill("naoh01");
    sound(s, "topped up");
    fill("hcl01");
    sound(s, "another solution");
    expect(s.materials.ledger.at("drain:waste")["OH-"]).toBeGreaterThan(0);
    const d = burette.drop();
    const drop = m.buretteRan(d, 0)!;
    burette.refund(d);
    m.buretteBack(drop);
    sound(s, "refused, and put back");
    const last = m.buretteBefore();
    burette.empty();
    m.buretteEmptied(last);
    expect(m.ledger.at("instrument:burette")).toEqual({});
    sound(s, "emptied");
  });
  it("the weighing boat: spatula by spatula, then tipped in", () => {
    const s = lab();
    const na = item("na2co3");
    s.materials.fill("boat", na, { ml: 0, recorded: "0.50 g", g: 0.5, species: "Na2CO3(s)", mol: 0.5 / 105.99 });
    s.materials.fill("boat", na, { ml: 0, recorded: "1.10 g", g: 0.6, species: "Na2CO3(s)", mol: 0.6 / 105.99 });
    const { mol } = s.materials.load("boat")!;
    expect(mol).toBeCloseTo(1.1 / 105.99, 9);
    s.bridge.add("volflask", { ...na, dispense: { volumeMl: 0, adds: { "Na2CO3(s)": mol! } } }, { from: "boat:boat" });
    expect(s.materials.load("boat")).toBeNull();
    sound(s);
  });
  it("a filter paper keeps its residue and the liquid it soaked up, until it is thrown away", () => {
    const s = lab();
    s.bridge.add("beaker", item("cuso4"));
    s.bridge.add("beaker", item("naoh"));
    wait(s, 1);
    const cu = s.registry.contents.beaker.species["Cu(OH)2(s)"];
    s.bridge.filter("beaker", "flask");
    const [paper] = s.materials.papers;
    expect(paper).toMatchObject({ from: "beaker", where: "funnel" });
    const film = s.materials.ledger.at("film:beaker")["Cu(OH)2(s)"];
    expect(film).toBeGreaterThan(0);
    const on = s.materials.ledger.at(paper.id)["Cu(OH)2(s)"];
    expect(on + film).toBeCloseTo(cu, 15); // it was suspended, so a trace stays with the film on the glass
    expect(s.materials.volumeOf(paper.id)).toBeCloseTo(1, 1);
    s.bridge.add("beaker", item("water"));
    s.bridge.filter("beaker", "flask");
    expect(s.materials.papers.map((p) => p.where)).toEqual(["aside", "funnel"]);
    expect(s.materials.ledger.at(paper.id)["Cu(OH)2(s)"]).toBe(on);
    s.materials.discard(paper.id, "waste");
    expect(s.materials.papers).toHaveLength(1);
    expect(s.materials.ledger.at("drain:waste")["Cu(OH)2(s)"]).toBeCloseTo(on, 12);
    sound(s);
  });
  it("a spill lies where it fell, and is wiped into the waste", () => {
    const s = lab();
    s.materials.put("tube0", { at: "bench", ws: "island-1", x: 0.5, z: 0.2 });
    s.bridge.addMeasured("beaker", item("cuso4"), 60);
    s.bridge.pour("beaker", "tube0", 40);
    const [spill] = s.materials.spills;
    expect(spill).toMatchObject({ on: "bench", ws: "island-1", x: 0.5, z: 0.2, beside: "tube0" });
    s.bridge.pour("beaker", "tube0", 5);
    expect(s.materials.spills).toHaveLength(1); // the same puddle
    s.materials.put("tube0", { at: "bench", ws: "island-1", x: 0.9, z: 0.2 });
    s.bridge.pour("beaker", "tube0", 5);
    expect(s.materials.spills).toHaveLength(2);
    s.materials.wipe(spill.id);
    expect(s.materials.spills).toHaveLength(1);
    sound(s);
  });
  it("glass that breaks, once a model can say so, spills what it held; nothing in the lab says so now", () => {
    const s = lab();
    s.bridge.addMeasured("beaker", item("cuso4"), 60);
    s.materials.put("beaker", { at: "floor", ws: "wall", x: 0, z: 2 });
    const held = s.materials.ledger.at("vessel:beaker");
    const spill = s.materials.breakGlass("beaker");
    expect(s.materials.isBroken("beaker")).toBe(true);
    expect(s.materials.ledger.at(spill)).toEqual(held);
    expect(s.materials.spills[0]).toMatchObject({ on: "floor", ws: "wall" });
    s.materials.replaceBroken("beaker");
    expect(s.materials.isBroken("beaker")).toBe(false);
    sound(s);
  });
  it("a bottle that has been said to run out does", () => {
    resetRoom();
    const s = new LabSession(data, 1, undefined, (id) => (id === "hcl" ? { kind: "finite", ml: 30 } : { kind: "endless", because: "test" }));
    expect(s.materials.canTake(item("hcl"), 25)).toBe(true);
    cylinder(s);
    expect(s.materials.canTake(item("hcl"), 25)).toBe(false);
    expect(s.materials.canTake(item("hcl"), 5)).toBe(true);
    expect(s.materials.canTake(item("naoh"), 5000)).toBe(true);
  });
});

describe("where everything came from", () => {
  it("every bottle says whether it runs out; one that does not say may not be taken from", () => {
    for (const i of items) expect(declaredSupply(i.id), i.id).toMatchObject({ kind: "endless", because: expect.stringMatching(/\w+/) });
    expect(Object.keys(supplyJson.bottles).sort()).toEqual(items.map((i) => i.id).sort());
    expect(() => declaredSupply("new-bottle")).toThrow(/Nobody has said/);
  });
  it("nothing in the lab is new: all of it was given by a named source, which says why it could", () => {
    const s = lab(9);
    wander(s, 9, 80);
    const l = s.materials.ledger;
    const sources = l.sources();
    for (const x of sources) expect(x, x.place).toMatchObject({ place: expect.stringMatching(/^(stock:|air:|opening:)/), because: expect.stringMatching(/\w+/) });
    // Atom for atom, what the sources gave is what the lab holds.
    const given = l.parts(sources.reduce((sum, x) => Object.entries(x.given).reduce((o, [id, n]) => ({ ...o, [id]: (o[id] ?? 0) + n }), sum), {} as Record<string, number>));
    const from = new Set(sources.map((x) => x.place));
    const held: Record<string, number> = {};
    for (const p of l.places()) for (const [id, n] of Object.entries(l.at(p))) if (!(from.has(p) && n < 0)) held[id] = (held[id] ?? 0) + n;
    const has = l.parts(held);
    for (const k of new Set([...Object.keys(given), ...Object.keys(has)])) expect(Math.abs((given[k] ?? 0) - (has[k] ?? 0)), k).toBeLessThan(1e-9);
  });
  it("and what each bottle has given is counted, though it never runs dry", () => {
    const s = lab();
    for (let i = 0; i < 6; i++) s.bridge.addMeasured("beaker", item("hcl"), 30);
    s.bridge.add("flask", item("caco3"));
    expect(s.materials.taken(item("hcl"))).toBeCloseTo(180, 9);
    expect(s.materials.taken(item("caco3"))).toBeCloseTo(1, 9);
    expect(s.materials.ledger.sources().find((x) => x.place === "stock:hcl")!.because).toMatch(/tops the bottle up/);
  });
});

/* ---------- undo, saving and replaying, over sessions nobody planned ---------- */

const TOOLS = ["cyl25", "cyl50", "pipette25"];
const TUBES = ["beaker", "flask", "tube0", "tube1", "tube2"];
/** A learner who does anything at all, from one number. */
function wander(s: LabSession, seed: number, steps: number, onStep: (what: string) => void = () => {}, undoing = true) {
  let x = seed >>> 0;
  const rnd = () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296);
  const pick = <T,>(of: readonly T[]) => of[Math.floor(rnd() * of.length)];
  const points: { p: ReturnType<LabSession["checkpoint"]>; ids: string[] }[] = [];
  const liquids = items.filter((i) => i.kind === "liquid");
  const m = s.materials;
  const b = s.bridge;
  for (let i = 0; i < steps; i++) {
    const [a, c] = [pick(TUBES), pick(TUBES)];
    const tool = pick(TOOLS);
    const it = pick(liquids);
    const before = m.buretteBefore();
    const acts: Record<string, () => unknown> = {
      add: () => b.add(a, pick(items)),
      water: () => b.addMeasured(a, item("water"), 1 + rnd() * 20),
      pour: () => b.pour(a, c, rnd() * 30, pick([undefined, 5, 60])),
      away: () => b.pourAway(a, rnd() * 20, pick([undefined, 60]), pick(["sink", "waste"] as const)),
      filter: () => b.filter(a, c),
      decant: () => b.decant(a, c),
      drain: () => b.drainLower(a, c),
      distil: () => b.distil(a, c, pick([60, 80, 100])),
      tip: () => b.tipOutSolids(a),
      renew: () => b.renew(a),
      seal: () => (s.registry.contents[a].sealed ? b.unseal(a) : b.seal(a)),
      heat: () => b.setHeat("beaker", "hotplate", pick([0, 150, 400])),
      splint: () => b.splint(a, "lit"),
      fill: () => m.load(tool) || m.fill(tool, it, { ml: 5 + rnd() * 20, recorded: "?" }),
      draw: () => m.draw(tool, a, 1 + rnd() * 20, "?"),
      empty: () => {
        const l = m.load(tool);
        if (!l) return;
        if (l.portion) return m.runIn(tool, a);
        const f = m.launch(tool);
        const fits = fitting(s.registry.contents[a], l.ml);
        if (fits > 0) b.addMeasured(a, l.item!, fits, { from: f });
        if (m.flight(f)) m.spill(l.item!, m.flight(f)!.ml, a, f);
      },
      discard: () => m.load(tool) && m.discard(`instrument:${tool}`, "sink"),
      paper: () => m.papers.length && m.discard(pick(m.papers).id, "waste"),
      wipe: () => m.spills.length && m.wipe(pick(m.spills).id),
      buretteFill: () => (s.instruments.burette.fill(it.id), m.buretteFilled(before, it)),
      burette: () => {
        const v = s.instruments.burette.run(rnd() * 5);
        if (!(v > 0)) return;
        const f = m.buretteRan(v * 0.9, v * 0.1)!;
        const fits = fitting(s.registry.contents.flask, v * 0.9);
        if (fits > 0) b.addMeasured("flask", before.item!, fits, { from: f });
        if (m.flight(f)) m.spill(before.item!, m.flight(f)!.ml, "flask", f);
      },
      move: () => m.put(a, { at: "bench", ws: "wall", x: Math.round(rnd() * 10) / 10, z: 0.3 }),
      time: () => wait(s, rnd() * 8),
      weigh: () => m.fill("boat", item("na2co3"), { ml: 0, recorded: "?", g: 0.5, species: "Na2CO3(s)", mol: 0.005 }),
      break: () => (m.breakGlass(a), m.replaceBroken(a)),
    };
    const what = pick(Object.keys(acts));
    if (undoing && rnd() < 0.15 && points.length) {
      const u = points.pop()!;
      s.rollback(u.p, u.ids);
      onStep("undo");
      continue;
    }
    if (undoing && !["time", "heat", "move"].includes(what)) points.push({ p: s.checkpoint(), ids: [a, c, "volflask"] });
    acts[what]();
    onStep(what);
  }
}

describe("whatever a learner does", () => {
  it("nothing is created or destroyed, undo included", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = lab(seed);
      let n = 0;
      wander(s, seed, 80, (what) => sound(s, `session ${seed}, step ${++n}: ${what}`));
    }
  }, 120_000);
  it("undoing everything leaves nothing behind but what went on by itself", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = lab(seed);
      const at = s.checkpoint();
      const before = s.snapshot();
      wander(s, seed, 50);
      s.rollback(at, s.registry.ids("all"));
      const after = s.snapshot();
      expect(differences({ ...before, tick: 0, random: 0, room: before.room, materials: undefined }, { ...after, tick: 0, random: 0, room: before.room, materials: undefined }), `session ${seed}`).toEqual([]);
      expect(after.materials!.ledger.entries, `session ${seed}`).toEqual([]);
      for (const p of Object.values(after.materials!.ledger.own)) for (const n of Object.values(p)) expect(Math.abs(n)).toBeLessThan(1e-12);
      expect([after.materials!.loads, after.materials!.flights, after.materials!.papers, after.materials!.spills]).toEqual([{}, {}, [], []]);
      expect(after.materials!.burette).toMatchObject({ itemId: null, scale: 0 });
    }
  }, 120_000);
  it("a session goes on from its JSON as if it had never stopped, material and all", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = lab(seed);
      wander(s, seed, 60);
      const saved = json(s.snapshot());
      const onward = (x: LabSession) => (wander(x, seed + 500, 40), x.snapshot());
      const here = onward(s);
      resetRoom();
      const back = new LabSession(data, saved.seed, saved);
      sound(back, `session ${seed}, just loaded`);
      expect(differences(onward(back), here, 0), `session ${seed}`).toEqual([]);
    }
  }, 120_000);
  it("a session plays back from its journal to the same material in the same places", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = lab(seed);
      wander(s, seed, 80);
      const r = json(s.record());
      const again = replay(r, data);
      expect(differences(again.snapshot(), r.end), `session ${seed}`).toEqual([]);
      sound(again, `session ${seed}, played back`);
    }
  }, 120_000);
  it("and so does one that began from a saved one", () => {
    const s = lab(3);
    wander(s, 3, 60);
    const saved = json(s.snapshot());
    resetRoom();
    const next = new LabSession(data, saved.seed, saved);
    wander(next, 77, 60);
    const r = json(next.record());
    expect(differences(replay(r, data).snapshot(), r.end)).toEqual([]);
  });
  it("a record from before the ledger still loads: what its vessels held is written down as found", () => {
    const s = lab(4);
    s.bridge.addMeasured("beaker", item("hcl"), 30);
    const old = json(s.snapshot());
    delete old.materials;
    resetRoom();
    const back = new LabSession(data, old.seed, old);
    expect(back.materials.ledger.kept("opening:bench")["H+"]).toBeLessThan(0);
    sound(back);
  });
});

it("undo of a step puts back what it moved, and leaves another vessel's own time alone", () => {
  const s = lab();
  s.bridge.add("flask", item("hcl"));
  s.bridge.add("flask", item("mg"));
  s.bridge.addMeasured("beaker", item("cuso4"), 30);
  const p = s.checkpoint();
  s.materials.fill("cyl25", item("water"), { ml: 10, recorded: "10.0" });
  s.bridge.pour("beaker", "tube0", 28, 60);
  wait(s, 5);
  const flask = structuredClone(s.registry.contents.flask.species);
  expect(s.rollback(p, ["beaker"])).toEqual(["beaker", "tube0"]); // the tube was poured into: it goes back too
  expect(s.registry.contents.tube0.volumeMl).toBe(0);
  expect(s.registry.contents.beaker.volumeMl).toBe(30);
  expect(s.registry.contents.flask.species).toEqual(flask);
  expect(s.materials.load("cyl25")).toBeNull();
  expect(s.materials.spills).toEqual([]);
  sound(s);
});

describe("the nine practicals", () => {
  /** Each at the engine, as docs/STAGE2_MATERIALS.md says: what is put in, how long it stands, what is heated and tested. */
  const run = (name: string, work: (s: LabSession, b: LabSession["bridge"], wait: (n: number) => void, set: LabSession["instruments"]) => void) =>
    it(`${name}: every atom is accounted for, all the way through, and it plays back the same`, () => {
      const s = lab(2026);
      work(s, s.bridge, (n) => (wait(s, n), sound(s, `${name} at ${s.clock.t.toFixed(0)} s`)), s.instruments);
      sound(s, name);
      const r = json(s.record());
      expect(differences(replay(r, data).snapshot(), r.end)).toEqual([]);
    });
  const I = item;
  run("tit", (s, b, w, set) => { b.addMeasured("flask", I("hcl01"), set.pipettes[0].trueVolumeCm3); b.add("flask", I("phth")); for (let k = 0; k < 24; k++) { b.addMeasured("flask", I("naoh01"), 1, { quiet: true }); w(2); } for (let k = 0; k < 30; k++) { b.addMeasured("flask", I("naoh01"), 0.05, { quiet: true }); w(1); } w(30); });
  run("hotox", (s, b, w, set) => { b.addMeasured("flask", I("oxa"), set.pipettes[0].trueVolumeCm3); b.addMeasured("flask", I("h2so4b"), 10); b.setHeat("flask", "hotplate", 100); w(80); b.setHeat("flask", "hotplate", 40); for (let k = 0; k < 26; k++) { b.addMeasured("flask", I("kmno4"), 1, { quiet: true }); w(8); } });
  run("std", (s, b, w) => { b.add("volflask", { ...I("oxs"), dispense: { volumeMl: 0, adds: { "H2C2O4·2H2O(s)": 0.025 } } }); for (let k = 0; k < 25; k++) { b.addMeasured("volflask", I("water"), 10, { quiet: true }); w(1); } w(20); b.pour("volflask", "flask", 25); w(5); });
  run("carb", (s, b, w) => { b.add("beaker", I("na2co3")); b.add("beaker", I("water")); b.add("beaker", I("phth")); w(5); for (let k = 0; k < 6; k++) { b.add("beaker", I("hcl01")); w(5); if (k === 2) b.add("beaker", I("mo")); } w(10); });
  run("h2", (s, b, w) => { b.add("beaker", I("hcl")); b.add("beaker", I("mg")); w(20); b.splint("beaker", "lit", 0); b.gasTest("beaker", "splint"); w(40); });
  run("co2", (s, b, w) => { b.add("beaker", I("hcl")); b.add("beaker", I("caco3")); w(30); b.gasTest("beaker", "limewater"); w(60); });
  run("neut", (s, b, w) => { b.add("beaker", I("naoh")); b.add("beaker", I("phth")); w(5); for (let k = 0; k < 3; k++) { b.add("beaker", I("hcl")); w(5); } });
  run("ppt", (s, b, w) => { b.add("beaker", I("cuso4")); b.add("beaker", I("naoh")); w(120); });
  run("disp", (s, b, w) => { b.add("beaker", I("cuso4")); b.add("beaker", I("mg")); w(120); });
});
