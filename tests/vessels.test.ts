import { afterEach, describe, expect, it } from "vitest";
import apparatusJson from "../src/data/apparatus.json";
import { createVessel } from "../src/engine/chemistry";
import { headspaceMixAt, lingerS, openGasStep } from "../src/engine/headspace";
import { resetRoom, setRoom } from "../src/engine/room";
import { sepData } from "../src/engine/separation";
import type { Vessel } from "../src/engine/types";
import { BENCH_VESSELS, typeProblems, VESSEL_TYPES, VesselError, VesselRegistry, type VesselType } from "../src/engine/vessels";

const TUBES = ["tube0", "tube1", "tube2", "tube3", "tube4"];
const SEVEN = ["beaker", "flask", ...TUBES];

/** What main.ts said about each vessel before B3, copied from it. */
const isTube = (id: string) => id.startsWith("tube");
const before = {
  vesselName: (id: string) => (id === "beaker" ? "beaker" : id === "flask" ? "conical flask" : `test tube ${Number(id.slice(4)) + 1}`),
  kit: (id: string) => (id === "beaker" ? "beaker250" : id === "flask" ? "conical" : "testtubes"),
  glassJPerK: (id: string) => (id === "beaker" ? 85 : id === "flask" ? 110 : 14),
  shockLimitC: (id: string) => (isTube(id) ? 70 : 150),
  glassKind: (id: string) => (isTube(id) ? "soda glass" : "borosilicate glass"),
  heat: (id: string) => (isTube(id) ? [] : id === "flask" ? ["hotplate", "bath"] : ["hotplate", "tripod", "bath"]),
  freshVessel(id: string): Vessel {
    const v = createVessel(id === "beaker" || id === "flask" ? 250 : sepData.testTubeMl);
    v.neck = id === "beaker" ? "wide" : "narrow";
    return v;
  },
};

const jar: VesselType = { id: "jar", name: "gas jar", kitId: "gasjar", capacityMl: 400, neck: "wide", glassJPerK: 200, shockLimitC: 60, glass: "soda glass", heat: ["bath"], stopper: true, centrifuge: false };

/** Everything a registry can be asked, to show that a refusal changed nothing. */
const stateOf = (r: VesselRegistry) => structuredClone({ all: r.ids("all"), bench: r.ids(), station: r.ids("station"), entries: r.ids("all").map((id) => r.entry(id)), keys: Object.keys(r.contents), contents: { ...r.contents } });

/** `act` must throw a VesselError that says `message`, and leave the registry as it was. */
function refused(r: VesselRegistry, act: () => unknown, message: RegExp) {
  const was = stateOf(r);
  const objects = r.ids("all").map((id) => r.contents[id]);
  let error: unknown;
  try {
    act();
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(VesselError);
  expect((error as Error).message).toMatch(message);
  expect(stateOf(r)).toEqual(was);
  r.ids("all").forEach((id, i) => expect(r.contents[id]).toBe(objects[i]));
}

afterEach(() => resetRoom());

describe("the lab's own vessels", () => {
  const r = new VesselRegistry();

  it("has the seven bench vessels in order, and the volumetric flask at its station", () => {
    expect(r.ids()).toEqual(SEVEN);
    expect(r.ids("bench")).toEqual(SEVEN);
    expect(r.ids("station")).toEqual(["volflask"]);
    expect(r.ids("all")).toEqual([...SEVEN, "volflask"]);
    expect(Object.keys(r.contents)).toEqual(r.ids("all"));
  });

  it.each(SEVEN)("%s has the facts it had before B3", (id) => {
    const type = r.type(id);
    expect(type.capacityMl).toBe(isTube(id) ? sepData.testTubeMl : 250);
    expect(type.neck).toBe(id === "beaker" ? "wide" : "narrow");
    expect(r.name(id)).toBe(before.vesselName(id));
    expect(type.kitId).toBe(before.kit(id));
    expect(type.glassJPerK).toBe(before.glassJPerK(id));
    expect(type.shockLimitC).toBe(before.shockLimitC(id));
    expect(type.glass).toBe(before.glassKind(id));
    expect(type.heat).toEqual(before.heat(id));
    expect(type.stopper).toBe(id !== "beaker");
    expect(type.centrifuge).toBe(isTube(id));
    expect(r.entry(id)).toMatchObject({ id, use: "bench" });
  });

  it.each(SEVEN)("%s is made exactly as the old freshVessel made it", (id) => {
    expect(r.fresh(id)).toStrictEqual(before.freshVessel(id));
    expect(r.contents[id]).toStrictEqual(before.freshVessel(id));
  });

  it("makes a clean vessel at the temperature the room has now", () => {
    setRoom({ tempC: 31 });
    expect(r.fresh("tube2").tempC).toBe(31);
    expect(r.fresh("tube2")).toStrictEqual(before.freshVessel("tube2"));
  });

  it("collects each type as a piece of equipment that the store has", () => {
    const known = new Set(apparatusJson.items.map((a) => a.id));
    for (const t of VESSEL_TYPES) expect(known.has(t.kitId), t.kitId).toBe(true);
  });

  it("gives the volumetric flask 300 cm³ and its own name", () => {
    expect(r.type("volflask")).toMatchObject({ capacityMl: 300, kitId: "volflask" });
    expect(r.name("volflask")).toBe("volumetric flask");
    const { neck, ...rest } = r.fresh("volflask");
    expect(neck).toBe("wide");
    // Before B3 it was createVessel(300), with no neck given.
    const { neck: none, ...old } = createVessel(300);
    expect(none).toBeUndefined();
    expect(rest).toStrictEqual(old);
  });

  it("the volumetric flask's wide neck behaves the same as no neck given", () => {
    const now = r.fresh("volflask");
    const old = createVessel(300);
    for (const gas of ["CO2(g)", "H2(g)", "NH3(g)", "O2(g)"]) expect(lingerS(now, gas)).toBe(lingerS(old, gas));
    for (const v of [now, old]) {
      v.volumeMl = 120;
      v.openGas = { "CO2(g)": 0.004, "H2(g)": 0.001 };
      for (let i = 0; i < 100; i++) openGasStep(v, 0.05);
    }
    expect(now.openGas["CO2(g)"]).toBeGreaterThan(0);
    expect(now.openGas).toEqual(old.openGas);
    expect(headspaceMixAt(now, 0.5)).toEqual(headspaceMixAt(old, 0.5));
    // A narrow one would not: the check above can tell the difference.
    expect(lingerS({ ...now, neck: "narrow" }, "CO2(g)")).not.toBe(lingerS(old, "CO2(g)"));
  });

  it("passes its own checks", () => {
    for (const t of VESSEL_TYPES) expect(typeProblems(t)).toEqual([]);
    for (const v of BENCH_VESSELS) expect(VESSEL_TYPES.some((t) => t.id === v.type)).toBe(true);
  });
});

describe("vessels added while the lab is running", () => {
  it("adds a new type to the bench and to a station", () => {
    const r = new VesselRegistry();
    expect(r.defineType(jar)).toEqual(jar);
    expect(r.ids("all")).toHaveLength(8); // a type alone puts nothing in the lab
    expect(r.add({ id: "jar1", type: "jar" })).toEqual({ id: "jar1", type: jar, name: "gas jar", use: "bench" });
    r.add({ id: "jar2", type: "jar", name: "gas jar 2", use: "station" });
    expect(r.ids()).toEqual([...SEVEN, "jar1"]);
    expect(r.ids("station")).toEqual(["volflask", "jar2"]);
    expect(r.ids("all")).toEqual([...SEVEN, "volflask", "jar1", "jar2"]);
    expect([r.has("jar1"), r.has("jar2"), r.has("jar3"), r.has("jar")]).toEqual([true, true, false, false]);
    expect([r.name("jar1"), r.name("jar2")]).toEqual(["gas jar", "gas jar 2"]);
    expect(r.type("jar2")).toBe(r.type("jar1"));
    expect(r.entry("jar2").use).toBe("station");
    expect(r.contents.jar1).toStrictEqual({ ...createVessel(400), neck: "wide" });
  });

  it("adds another vessel of a type the lab already has", () => {
    const r = new VesselRegistry();
    r.add({ id: "beaker-2", type: "beaker250", name: "second beaker" });
    expect(r.type("beaker-2")).toBe(r.type("beaker"));
    expect(r.contents["beaker-2"]).toStrictEqual(before.freshVessel("beaker"));
  });

  it("keeps two vessels of one type independent", () => {
    const r = new VesselRegistry([jar], [{ id: "a", type: "jar" }, { id: "b", type: "jar", name: "second jar" }]);
    const a = r.engineVessel("a");
    a.volumeMl = 100;
    a.species["Cu2+"] = 0.01;
    a.indicators.push("litmus");
    a.headGas["H2(g)"] = 1;
    expect(r.contents.b).toStrictEqual({ ...createVessel(400), neck: "wide" });
    expect(r.fresh("a")).toStrictEqual({ ...createVessel(400), neck: "wide" });
  });

  it("accepts the largest and smallest sound values", () => {
    const r = new VesselRegistry([], []);
    expect(r.ids("all")).toEqual([]);
    expect(() => r.defineType({ ...jar, id: "a", capacityMl: 10_000, glassJPerK: 10_000, shockLimitC: 1000 })).not.toThrow();
    expect(() => r.defineType({ ...jar, id: `a${"b".repeat(39)}`, capacityMl: 0.1, heat: [] })).not.toThrow();
  });
});

describe("definitions that are not sound", () => {
  const numbers: [string, unknown][] = [["NaN", NaN], ["Infinity", Infinity], ["-Infinity", -Infinity], ["0", 0], ["a negative", -5], ["a string", "250"], ["null", null], ["missing", undefined], ["an array", [250]], ["a bigint", 250n]];
  const words: [string, unknown][] = [["blank", ""], ["only spaces", "  \t"], ["missing", undefined], ["null", null], ["a number", 5], ["an array", ["x"]]];
  const badIds: [string, unknown][] = [
    ["reserved: sink", "sink"], ["reserved: waste", "waste"], ["reserved: __proto__", "__proto__"], ["reserved: constructor", "constructor"], ["reserved: prototype", "prototype"],
    ["with a space", "gas jar"], ["with a space after", "jar "], ["with a new line after", "jar\n"], ["a capital first", "Jar"], ["a digit first", "2jar"], ["empty", ""], ["markup", "a<b>"], ["with a dot", "a.b"], ["41 characters", "a".repeat(41)], ["a number", 7], ["an object", {}],
  ];
  const wrong = <F extends string>(field: F, values: [string, unknown][], message: RegExp) => values.map(([what, value]) => [field, what, value, message] as const);

  const cases = [
    ...wrong("id", badIds, /its id must be/),
    ...wrong("name", words, /needs a name/),
    ...wrong("kitId", words, /id of the equipment/),
    ...wrong("capacityMl", [...numbers, ["too large", 10_001]], /capacity must be/),
    ...wrong("glassJPerK", [...numbers, ["too large", 10_001]], /heat its glass takes up/),
    ...wrong("shockLimitC", [...numbers, ["too large", 1001]], /thermal-shock limit/),
    ...wrong("neck", [["unknown", "medium"], ["a capital", "Wide"], ["missing", undefined], ["null", null]], /neck must be/),
    ...wrong("glass", [["unknown", "plastic"], ["missing", undefined], ["null", null]], /glass must be/),
    ...wrong("heat", [["unknown place", ["oven"]], ["one unknown place", ["bath", "oven"]], ["the same place twice", ["bath", "bath"]], ["a string", "bath"], ["missing", undefined], ["null", null], ["an undefined place", [undefined]], ["a nested list", [["bath"]]], ["a set", new Set(["bath"])]], /places it can be heated/),
    ...wrong("stopper", [["a string", "yes"], ["a number", 1], ["missing", undefined], ["null", null]], /takes a stopper/),
    ...wrong("centrifuge", [["a string", "no"], ["a number", 0], ["missing", undefined], ["null", null]], /fits the centrifuge/),
  ];

  it.each(cases)("refuses a type whose %s is %s", (field, _what, value, message) => {
    const r = new VesselRegistry();
    const bad = { ...jar, [field]: value } as unknown as VesselType;
    expect(typeProblems(bad)).toHaveLength(1); // only the field that is wrong
    refused(r, () => r.defineType(bad), message);
    // Nothing of it was kept: a sound type may still use the name, and until then it is unknown.
    refused(r, () => r.add({ id: "x", type: "jar" }), /unknown type/);
    r.defineType(jar);
    r.add({ id: "x", type: "jar" });
    expect(r.type("x")).toEqual(jar);
  });

  it.each([["null", null], ["undefined", undefined], ["a string", "jar"], ["a number", 3]])("refuses a type definition that is %s", (_what, value) => {
    const r = new VesselRegistry();
    refused(r, () => r.defineType(value as unknown as VesselType), /not a definition/);
  });

  it("names every problem at once, and the type", () => {
    const r = new VesselRegistry();
    const bad = { ...jar, name: "", capacityMl: -1, neck: "round" } as unknown as VesselType;
    expect(typeProblems(bad)).toHaveLength(3);
    refused(r, () => r.defineType(bad), /"jar".*needs a name.*capacity must be.*neck must be/);
  });

  it("refuses a second type with an id in use, and keeps the first", () => {
    const r = new VesselRegistry();
    refused(r, () => r.defineType({ ...jar, id: "testtube" }), /already a vessel type "testtube"/);
    r.add({ id: "tube5", type: "testtube" });
    expect(r.type("tube5").capacityMl).toBe(sepData.testTubeMl);
  });

  it.each(badIds)("refuses a vessel whose id is %s", (_what, id) => {
    const r = new VesselRegistry();
    refused(r, () => r.add({ id: id as string, type: "testtube" }), /cannot be the id of a vessel/);
    expect(r.has(id)).toBe(false);
  });

  it.each([
    ["a duplicate id", { id: "beaker", type: "testtube" }, /already a vessel "beaker"/],
    ["a duplicate station id", { id: "volflask", type: "testtube" }, /already a vessel "volflask"/],
    ["an unknown type", { id: "x", type: "bucket" }, /unknown type, "bucket"/],
    ["a type named like an object's own key", { id: "x", type: "toString" }, /unknown type/],
    ["no type", { id: "x" }, /unknown type/],
    ["a blank name", { id: "x", type: "testtube", name: " " }, /needs a name/],
    ["an empty name", { id: "x", type: "testtube", name: "" }, /needs a name/],
    ["a null name", { id: "x", type: "testtube", name: null }, /needs a name/],
    ["a number for a name", { id: "x", type: "testtube", name: 4 }, /needs a name/],
    ["an unknown use", { id: "x", type: "testtube", use: "shelf" }, /bench or for a station/],
    ["a null use", { id: "x", type: "testtube", use: null }, /bench or for a station/],
  ])("refuses a vessel with %s", (_what, v, message) => {
    const r = new VesselRegistry();
    r.engineVessel("beaker").volumeMl = 40; // work in progress must survive the refusal
    refused(r, () => r.add(v as unknown as Parameters<VesselRegistry["add"]>[0]), message);
    expect(r.contents.beaker.volumeMl).toBe(40);
    expect(r.has("x")).toBe(false);
  });

  it("refuses unsound definitions given to the constructor", () => {
    expect(() => new VesselRegistry([{ ...jar, capacityMl: 0 }], [])).toThrow(VesselError);
    expect(() => new VesselRegistry([jar, jar], [])).toThrow(/already a vessel type/);
    expect(() => new VesselRegistry([jar], [{ id: "a", type: "beaker250" }])).toThrow(/unknown type/);
  });
});

describe("a definition after it is registered", () => {
  it("does not change with the caller's object or list", () => {
    const r = new VesselRegistry();
    const heat: ("hotplate" | "tripod" | "bath")[] = ["bath"];
    const mine = { ...jar, heat };
    r.defineType(mine);
    const v = { id: "jar1", type: "jar", name: "gas jar 1" };
    r.add(v);
    mine.capacityMl = -1;
    mine.name = "";
    heat.push("tripod");
    v.id = "other";
    v.name = "other";
    expect(r.type("jar1")).toEqual(jar);
    expect(r.entry("jar1")).toEqual({ id: "jar1", type: jar, name: "gas jar 1", use: "bench" });
    expect(r.fresh("jar1").capacityMl).toBe(400);
  });

  it("is frozen all the way down", () => {
    const r = new VesselRegistry();
    for (const id of r.ids("all")) {
      const e = r.entry(id);
      expect([e, e.type, e.type.heat].every(Object.isFrozen), id).toBe(true);
    }
    const type = r.type("beaker") as { -readonly [K in keyof VesselType]: VesselType[K] };
    expect(() => (type.capacityMl = 1)).toThrow(TypeError);
    expect(() => (type.heat as string[]).push("oven")).toThrow(TypeError);
    expect(() => ((r.entry("beaker") as { name: string }).name = "x")).toThrow(TypeError);
    expect(r.type("beaker")).toEqual(VESSEL_TYPES[0]);
  });

  it("does not change when the lists it hands out are altered", () => {
    const r = new VesselRegistry();
    r.ids().length = 0;
    r.ids("all").reverse();
    expect(r.ids()).toEqual(SEVEN);
  });
});

describe("contents and lookups", () => {
  it("shows the new object after replace, also through a reference taken before", () => {
    const r = new VesselRegistry();
    const contents = r.contents;
    const old = contents.flask;
    const next = r.fresh("flask");
    next.volumeMl = 25;
    r.replace("flask", next);
    expect(contents.flask).toBe(next);
    expect(r.contents.flask).toBe(next);
    expect(r.engineVessel("flask")).toBe(next);
    expect(old.volumeMl).toBe(0);
    r.add({ id: "tube5", type: "testtube" });
    expect(contents.tube5.capacityMl).toBe(sepData.testTubeMl);
  });

  it("makes a fresh vessel without putting it in the lab", () => {
    const r = new VesselRegistry();
    const held = r.contents.beaker;
    expect(r.fresh("beaker")).not.toBe(r.fresh("beaker"));
    expect(r.contents.beaker).toBe(held);
  });

  it.each(["toString", "hasOwnProperty", "valueOf", "constructor", "__proto__", "prototype", "sink", "waste", "Beaker", "beaker ", "tube5", "", "beaker250"])("%j is not a vessel", (id) => {
    const r = new VesselRegistry();
    expect(r.has(id)).toBe(false);
    expect(r.contents[id]).toBeUndefined();
    for (const ask of [() => r.entry(id), () => r.type(id), () => r.name(id), () => r.fresh(id), () => r.engineVessel(id), () => r.replace(id, createVessel())]) refused(r, ask, /There is no vessel/);
  });

  it.each([[undefined], [null], [0], [{}], [["beaker"]], [Symbol("beaker")]])("has() is false for an id that is not text: %#", (id) => {
    expect(new VesselRegistry().has(id)).toBe(false);
  });

  it("allows an ordinary word that is also an object's own key", () => {
    const r = new VesselRegistry();
    r.add({ id: "toString", type: "testtube" });
    expect(r.has("toString")).toBe(true);
    expect(r.contents.toString).toStrictEqual(before.freshVessel("tube0"));
    expect(String({})).toBe("[object Object]");
  });

  it("shares nothing between two registries", () => {
    const a = new VesselRegistry();
    const b = new VesselRegistry();
    const was = stateOf(b);
    a.defineType(jar);
    a.add({ id: "jar1", type: "jar" });
    a.engineVessel("beaker").volumeMl = 80;
    a.engineVessel("beaker").species["Na+"] = 1;
    a.replace("flask", createVessel(5));
    expect(stateOf(b)).toEqual(was);
    expect(b.has("jar1")).toBe(false);
    expect(() => b.add({ id: "jar1", type: "jar" })).toThrow(/unknown type/);
    for (const id of b.ids("all")) {
      expect(a.contents[id]).not.toBe(b.contents[id]);
      expect(a.type(id)).not.toBe(b.type(id));
      expect(a.type(id).heat).not.toBe(b.type(id).heat);
    }
  });
});

describe("B3 registry: careless and hostile definitions", () => {
  const T = VESSEL_TYPES[0];
  it("ids that are not text are refused, and cannot reach an existing vessel", () => {
    const r = new VesselRegistry();
    r.engineVessel("beaker").volumeMl = 50;
    const ids = r.ids("all");
    for (const id of [["beaker"], ["sink"], undefined, null, true, 7, Symbol("x")]) {
      expect(() => r.add({ id, type: "testtube" } as never), String(id)).toThrow(VesselError);
      expect(() => r.defineType({ ...T, id } as never), String(id)).toThrow(VesselError);
    }
    expect(() => r.add(undefined as never)).toThrow(VesselError);
    expect(() => r.add(null as never)).toThrow(VesselError);
    expect(r.ids("all")).toEqual(ids);
    expect(r.contents.beaker).toMatchObject({ volumeMl: 50, capacityMl: 250 });
  });
  it("what is checked is what is kept: holes and inherited fields", () => {
    const r = new VesselRegistry();
    expect(() => r.defineType({ ...T, id: "jar", heat: [,] } as never)).toThrow(VesselError);
    expect(() => r.defineType(Object.create({ ...T, id: "jar" }))).toThrow(VesselError);
  });
  it("names are plain text", () => {
    const r = new VesselRegistry();
    expect(() => r.defineType({ ...T, id: "jar", name: "<b>jar</b>" })).toThrow(VesselError);
    expect(() => r.add({ id: "jar", type: "beaker250", name: "a & b" })).toThrow(VesselError);
  });
  it("two vessels never share their contents", () => {
    const r = new VesselRegistry();
    expect(() => r.replace("flask", r.engineVessel("beaker"))).toThrow(VesselError);
    expect(() => r.replace("beaker", undefined as never)).toThrow(VesselError);
  });
});

describe("B3 registry: names and equipment", () => {
  it("two vessels cannot have the same name: a learner could not tell them apart", () => {
    const r = new VesselRegistry();
    expect(() => r.add({ id: "tube5", type: "testtube", name: "test tube 1" })).toThrow(VesselError);
    expect(() => r.add({ id: "beaker2", type: "beaker250" })).toThrow(VesselError);
    expect(r.add({ id: "beaker2", type: "beaker250", name: "second beaker" }).name).toBe("second beaker");
  });
  it("every built-in type is collected as equipment that the store has", () => {
    const store = new Set((apparatusJson as { items: { id: string }[] }).items.map((a) => a.id));
    for (const d of VESSEL_TYPES) expect(store.has(d.kitId), d.id).toBe(true);
  });
});
