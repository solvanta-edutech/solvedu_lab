import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import dataJson from "../src/data/reactions.json";
import itemsJson from "../src/data/items.json";
import { recordFor, withInventory } from "../src/data/inventory";
import { actionRecord } from "../src/engine/actions";
import { LabSession } from "../src/engine/session";
import type { Item, ReactionData } from "../src/engine/types";
import type { VesselId } from "../src/engine/vessels";
import { HazardWatch } from "../src/interaction/hazard-watch";
import { besideFlame, hazardsOf, MIXTURES, propanoneFlashC, RATED_JUMP_C, standingHazards, stillThere, type Hazard } from "../src/interaction/hazards";
import { checkTransfer, fitting, type LabFacts, type Route, type TransferAttempt } from "../src/interaction/transfer-rules";

/* Stage 1: the matrix in docs/STAGE1_RULE_MATRIX.md, against the real vessels, reagents and engine. May it move? What is dangerous? */

const items = withInventory(itemsJson as Item[]);
const item = (id: string) => items.find((i) => i.id === id)!;
const DRESSED = { goggles: true, coat: true, gloves: true };

function lab(o: Partial<Pick<LabFacts, "ppe" | "burnerLit" | "roomC">> & { glass?: Record<string, number> } = {}) {
  const s = new LabSession(dataJson as unknown as ReactionData, 1);
  const facts: LabFacts = {
    ppe: o.ppe ?? DRESSED,
    burnerLit: o.burnerLit ?? false,
    roomC: o.roomC ?? 25,
    vessel: (id) => ({ name: s.registry.name(id), type: s.registry.type(id), contents: s.registry.contents[id], glassC: o.glass?.[id] ?? 25 }),
  };
  const fill = (id: VesselId, what: string, ml?: number) => {
    const r = ml === undefined ? s.bridge.add(id, item(what)) : s.bridge.addMeasured(id, item(what), ml);
    expect(r.ok, `${what} into ${id}`).toBe(true);
  };
  return { s, facts, fill, ask: (a: TransferAttempt) => checkTransfer(a, facts), hazards: (a: TransferAttempt) => hazardsOf(a, facts) };
}
/** It may go ahead whole. */
const GOES = { ok: true, spillsMl: 0 };

/** Every route, with something ordinary moving along it. The beaker and the volumetric flask hold salt water of a sort. */
const ROUTES: Record<Route, TransferAttempt> = {
  bottle: { route: "bottle", item: item("hcl"), to: "tube0" },
  dose: { route: "dose", item: item("hcl"), to: "tube0" },
  "fill-tool": { route: "fill-tool", item: item("hcl") },
  tool: { route: "tool", item: item("hcl"), to: "tube0", doseMl: 5 },
  "fill-burette": { route: "fill-burette", item: item("naoh") },
  burette: { route: "burette", item: item("naoh"), to: "flask", doseMl: 1 },
  volflask: { route: "volflask", item: item("water"), to: "volflask" },
  weigh: { route: "weigh", item: item("oxs") },
  boat: { route: "boat", item: item("oxs"), to: "volflask" },
  glass: { route: "glass", from: "beaker", to: "tube0" },
  drain: { route: "drain", from: "beaker" },
  "tool-drain": { route: "tool-drain", item: item("hcl") },
  "panel-pour": { route: "panel-pour", from: "beaker", to: "tube0" },
  "panel-separate": { route: "panel-separate", from: "beaker", to: "tube0" },
  "guided-acid": { route: "guided-acid", item: item("hcl01"), to: "flask", doseMl: 25 },
  "guided-indicator": { route: "guided-indicator", item: item("phth"), to: "flask" },
};
const all = Object.entries(ROUTES) as [Route, TransferAttempt][];
const saline = () => {
  const l = lab();
  l.fill("beaker", "hcl", 40);
  return l;
};

describe("1. protective equipment", () => {
  it.each(all)("%s: allowed when dressed", (_, a) => {
    expect(saline().ask(a)).toEqual(GOES);
    expect(saline().hazards(a)).toEqual([]);
  });
  it.each(all)("%s: with no goggles or coat it goes ahead, with a warning and a slip", (_, a) => {
    const { facts } = saline();
    const bare = { ...facts, ppe: { goggles: false, coat: false, gloves: true } };
    expect(checkTransfer(a, bare)).toEqual(GOES);
    expect(hazardsOf(a, bare)).toMatchObject([{ kind: "ppe", missing: ["goggles", "coat"], slip: true, shows: "not-modelled" }]);
  });
  it("asks for gloves when the label carries a hazard, and not for a mixture it knows nothing about", () => {
    const { facts } = saline();
    const noGloves = { ...facts, ppe: { goggles: true, coat: true, gloves: false } };
    expect(hazardsOf(ROUTES.weigh, noGloves)).toMatchObject([{ kind: "ppe", missing: ["gloves"] }]);
    expect(hazardsOf(ROUTES.volflask, noGloves)).toEqual([]); // water
    expect(hazardsOf(ROUTES.glass, noGloves)).toEqual([]);
  });
});

describe("2. flammable substances and flames", () => {
  const fromBottle: Route[] = ["bottle", "dose", "fill-tool", "tool", "fill-burette", "burette", "volflask"];
  it.each(fromBottle)("%s: propanone beside a flame goes ahead, with a warning and a slip", (route) => {
    const a = { ...ROUTES[route], item: item("acetone") };
    const l = lab({ burnerLit: true });
    expect(l.ask(a)).toEqual(GOES);
    expect(l.hazards(a)).toMatchObject([{ kind: "flame", danger: "flame", slip: true, shows: "not-modelled" }]);
    expect(l.hazards(a)[0].message).toMatch(/does not simulate fire/);
    expect(lab().hazards(a)).toEqual([]);
  });
  it("covers the indicators, which are dissolved in ethanol", () => {
    expect(lab({ burnerLit: true }).hazards(ROUTES["guided-indicator"])).toMatchObject([{ kind: "flame", slip: true }]);
  });
  const fromGlass: Route[] = ["glass", "drain", "panel-pour", "panel-separate"];
  it.each(fromGlass)("%s: neat solvent is a warning and a slip, salt water is not", (route) => {
    const l = lab({ burnerLit: true });
    l.fill("beaker", "hcl", 40);
    expect(l.hazards(ROUTES[route])).toEqual([]);
    for (const solvent of ["acetone", "hexane", "etac", "kerosene"]) {
      const m = lab({ burnerLit: true });
      m.fill("beaker", solvent, 20);
      expect(m.ask(ROUTES[route]), solvent).toEqual(GOES);
      expect(m.hazards(ROUTES[route]), solvent).toMatchObject([{ kind: "flame", where: "beaker", slip: true }]);
      expect(hazardsOf(ROUTES[route], { ...m.facts, burnerLit: false }), solvent).toEqual([]);
    }
  });
  it("uses the measured flash points of propanone in water, and guesses nothing below them", () => {
    expect([5, 10, 20, 100].map(propanoneFlashC)).toEqual([29.5, 16, 3, -23.5]);
    expect(propanoneFlashC(15)).toBeCloseTo(9.5);
    expect(propanoneFlashC(4.9)).toBeNull();
  });
  const water = (acetoneMl: number, waterMl: number) => {
    const l = lab({ burnerLit: true });
    l.fill("beaker", "water", waterMl);
    l.fill("beaker", "acetone", acetoneMl);
    return l;
  };
  it("a mixture above its flash point is a slip; one below it, or too weak to have been measured, is a warning only", () => {
    expect(water(20, 80).hazards(ROUTES.glass)).toMatchObject([{ kind: "flame", slip: true }]); // flashes at 3 °C
    for (const [a, w] of [[6, 94], [2, 98]]) {
      expect(water(a, w).hazards(ROUTES.glass)).toMatchObject([{ kind: "flame", slip: false }]);
    }
  });
  it("a solvent floating on water is the solvent; ethyl ethanoate that has all dissolved is not known", () => {
    const float = lab({ burnerLit: true });
    float.fill("beaker", "water", 100);
    float.fill("beaker", "hexane", 5);
    expect(besideFlame(float.s.registry.contents.beaker)).toEqual({ can: "ignite", what: "hexane" });
    const dissolved = lab();
    dissolved.fill("beaker", "water", 100);
    dissolved.fill("beaker", "etac", 5);
    expect(besideFlame(dissolved.s.registry.contents.beaker)).toMatchObject({ can: "maybe" });
  });
  it("less than a drop is not judged", () => {
    const l = lab({ burnerLit: true });
    l.fill("beaker", "water", 100);
    l.fill("beaker", "hexane", 0.02);
    expect(l.hazards(ROUTES.glass)).toEqual([]);
  });
  it("what is in the receiving vessel counts too, by every way in", () => {
    for (const [route, a] of all) {
      if (!a.to || a.to === "volflask") continue;
      const l = lab({ burnerLit: true });
      l.fill(a.to, "acetone", 10);
      if (a.from) l.fill(a.from, "water", 40);
      const water = a.from ? a : { ...a, item: item("water"), doseMl: undefined };
      if (route === "boat") continue; // a solid
      expect(l.hazards(water), route).toMatchObject([{ kind: "flame", where: a.to, slip: true }]);
    }
  });
  it("a solvent left open while the burner is lit is dangerous with nobody pouring; stoppered, or by no flame, it is not", () => {
    const l = lab({ burnerLit: true });
    l.fill("flask", "acetone", 30);
    l.fill("beaker", "water", 30);
    expect(standingHazards(["beaker", "flask"], l.facts)).toMatchObject([{ kind: "flame", where: "flask" }]);
    expect(standingHazards(["beaker", "flask"], { ...l.facts, burnerLit: false })).toEqual([]);
    l.s.bridge.seal("flask");
    expect(standingHazards(["beaker", "flask"], l.facts)).toEqual([]);
  });
});

describe("3. thermal shock", () => {
  const hot = (id: string, c: number) => lab({ glass: { [id]: c } });
  const pours: TransferAttempt[] = [
    { route: "bottle", item: item("water"), to: "beaker" }, { route: "dose", item: item("water"), to: "tube0" }, { route: "tool", item: item("water"), to: "beaker" },
    { route: "burette", item: item("water"), to: "flask" }, { route: "volflask", item: item("water"), to: "volflask" }, { route: "guided-acid", item: item("hcl01"), to: "flask" },
  ];
  it("a sudden change of temperature is a warning on every route, however great, and never a slip", () => {
    for (const a of pours) {
      const l = hot(a.to!, 400);
      expect(l.ask(a), a.route).toEqual(GOES);
      expect(l.hazards(a), a.route).toMatchObject([{ kind: "thermal-shock", slip: false, shows: "not-modelled" }]);
    }
  });
  it("the old breaking limits, which had no source, are nowhere in the app", () => {
    const sources = ["src/main.ts", "src/scene/lab.ts", "src/engine/vessels.ts", "src/interaction/transfer-rules.ts", "src/interaction/hazards.ts"].map((f) => readFileSync(f, "utf8")).join();
    expect(sources).not.toMatch(/shockLimit|crackVessel|shockCheck/);
    expect(sources).not.toMatch(/cracks above|how === "shock"/);
  });
  it("warns from the makers' rating, 100 °C and 30 °C", () => {
    expect(RATED_JUMP_C).toEqual({ "borosilicate glass": 100, "soda glass": 30 });
    const at = (to: string, c: number) => hot(to, c).hazards({ route: "tool", item: item("water"), to }).length;
    expect([at("beaker", 124), at("beaker", 125), at("tube0", 54), at("tube0", 55)]).toEqual([0, 1, 0, 1]);
  });
  it("says nothing about solids", () => {
    expect(hot("beaker", 400).hazards({ route: "dose", item: item("caco3"), to: "beaker" })).toEqual([]);
  });
});

describe("4. stoppers and unsuitable apparatus", () => {
  it("nothing goes into a stoppered vessel or out of it, by any route", () => {
    for (const [route, a] of all) {
      const l = saline();
      for (const id of [a.to, a.from]) {
        if (!id || !l.s.registry.type(id).stopper) continue;
        l.fill(id, "water", 1);
        expect(l.s.bridge.seal(id).ok).toBe(true);
        expect(l.ask(a), route).toMatchObject({ ok: false, rule: "stoppered", because: "impossible" });
        l.s.bridge.unseal(id);
        expect(l.ask(a).ok, route).toBe(true);
      }
    }
    const l = lab();
    l.fill("flask", "hcl", 20);
    l.s.bridge.seal("flask");
    for (const route of ["glass", "drain", "panel-pour", "panel-separate"] as const) expect(l.ask({ route, from: "flask", to: route === "drain" ? undefined : "beaker" }), route).toMatchObject({ rule: "stoppered" });
  });
  it("the bridge still refuses glassware poured into the volumetric flask", () => {
    const l = saline();
    expect(l.s.bridge.pour("beaker", "volflask", 5)).toMatchObject({ ok: false, code: "unsupported" });
  });
});

describe("5. capacity", () => {
  it("a measured dose that does not fit runs over, and the lab knows by how much; a stream runs over too", () => {
    const l = saline();
    l.fill("tube0", "water", 18);
    const v = l.ask({ ...ROUTES.tool, doseMl: 5 });
    expect(v.ok && v.spillsMl).toBeCloseTo(3, 5);
    expect(l.ask({ ...ROUTES.tool, doseMl: 2 })).toEqual(GOES);
    for (const route of ["bottle", "glass", "panel-pour"] as const) expect(l.ask(ROUTES[route]).ok, route).toBe(true);
  });
  it("what lands and what is spilt make up the whole, and the engine takes what is said to fit", () => {
    for (const [has, ml] of [[18, 5], [19.9999, 25], [20, 1], [0, 20], [0, 20.1], [13.37, 6.63], [13.37, 6.6300001], [7.1, 12.9]]) {
      const l = lab();
      if (has) l.fill("tube0", "water", has);
      const v = l.s.registry.contents.tube0;
      const before = v.volumeMl;
      const fits = fitting(v, ml);
      if (fits > 0) expect(l.s.bridge.addMeasured("tube0", item("hcl"), fits), `${has} + ${ml}`).toMatchObject({ ok: true, faults: [] });
      const after = l.s.registry.contents.tube0;
      expect(after.volumeMl - before + (ml - fits)).toBeCloseTo(ml, 9);
      expect(after.species["Cl-"] ?? 0).toBeCloseTo(fits * 1e-3, 12); // 1.0 mol/dm³: only what landed
      expect(after.volumeMl).toBeLessThanOrEqual(20);
      if (before + ml <= 20) expect(fits).toBe(ml); // unchanged to the last bit
    }
  });
});

describe("6. compatibility", () => {
  it("sodium goes wherever it is put, weighed or not; a narrow neck or little water is a warning and a slip", () => {
    for (const route of ["dose", "boat"] as const) {
      const a = (to: VesselId): TransferAttempt => ({ route, item: item("na"), to });
      const l = lab();
      const VESSELS = ["flask", "tube0", "volflask", "beaker"];
      for (const to of VESSELS) {
        expect(l.ask(a(to)), to).toEqual(GOES);
        expect(l.hazards(a(to)), `${to}, dry`).toMatchObject([{ kind: "sodium", slip: false }]);
        l.fill(to, "water", 10);
        expect(l.ask(a(to)), to).toEqual(GOES);
        expect(l.hazards(a(to)), `${to}, 10 cm³`).toMatchObject([{ kind: "sodium", slip: true, shows: "partly" }]);
      }
      l.fill("beaker", "water", 40);
      l.fill("flask", "water", 100);
      expect(l.hazards(a("beaker"))).toEqual([]);
      expect(l.hazards(a("flask"))).toMatchObject([{ kind: "sodium", slip: true }]); // its neck, however much water
    }
  });
  it("water or a solution onto sodium is the same danger, by every way in", () => {
    for (const [route, a] of all) {
      if (!a.to || route === "boat") continue;
      const l = lab();
      l.fill(a.to, "na");
      if (a.from) l.fill(a.from, "water", 40);
      expect(l.ask(a), route).toEqual(GOES);
      expect(l.hazards(a), route).toMatchObject([{ kind: "sodium", where: a.to, slip: true }]);
    }
    const l = lab();
    l.fill("beaker", "water", 100);
    l.fill("beaker", "na");
    expect(l.hazards({ route: "dose", item: item("phth"), to: "beaker" })).toEqual([]); // the practical: plenty of water already
    expect(l.hazards({ route: "dose", item: item("acetone"), to: "beaker" })).toEqual([]); // brings no water
  });
  it("sodium into a solvent goes in, and is said to be not modelled: not impossible, and not a slip", () => {
    for (const solvent of ["acetone", "hexane", "etac", "kerosene"]) for (const ml of [5, 60]) {
      const l = lab();
      l.fill("beaker", solvent, ml);
      const a: TransferAttempt = { route: "dose", item: item("na"), to: "beaker" };
      expect(l.ask(a)).toEqual(GOES);
      const [h] = l.hazards(a);
      expect(h, solvent).toMatchObject({ kind: "sodium", slip: false, shows: "not-modelled" });
      expect(h.message).not.toMatch(/impossible/i);
    }
  });
  it("water into concentrated acid is a warning; acid into water, and dilute acid, are not", () => {
    for (const strong of ["hclc", "hno3c"]) {
      const l = lab();
      l.fill("beaker", strong);
      for (const route of ["bottle", "dose", "tool"] as const) expect(l.hazards({ route, item: item("water"), to: "beaker" }), strong).toMatchObject([{ kind: "acid", slip: false }]);
      expect(l.hazards({ route: "dose", item: item(strong), to: "beaker" })).toEqual([]); // more of the same
      const m = lab();
      m.fill("beaker", "water", 100);
      expect(m.hazards({ route: "dose", item: item(strong), to: "beaker" })).toEqual([]);
      m.fill("beaker", strong);
      expect(m.hazards({ route: "dose", item: item("water"), to: "beaker" })).toEqual([]);
    }
    for (const dilute of ["hcl", "hcl01", "h2so4b"]) {
      const l = lab();
      l.fill("beaker", dilute);
      expect(l.hazards({ route: "dose", item: item("water"), to: "beaker" }), dilute).toEqual([]);
    }
  });
  it.each([
    ["hno3c", "acetone", "oxidiser-solvent"], ["kmno4s", "hexane", "oxidiser-solvent"], ["kmno4", "hcl", "permanganate-hcl"], ["hclc", "mno2", "mno2-hcl"], ["iodine", "nh3buf", "iodine-ammonia"],
  ])("%s into %s goes ahead with a warning that no result is modelled", (coming, there, id) => {
    const l = lab();
    l.fill("beaker", there);
    const a: TransferAttempt = { route: "dose", item: item(coming), to: "beaker" };
    expect(l.ask(a)).toEqual(GOES);
    expect(l.hazards(a)).toMatchObject([{ kind: "incompatible", key: `incompatible:${id}:beaker`, slip: false, shows: "not-modelled" }]);
  });
  it("sees the same thing when one mixture is poured into another", () => {
    const l = lab();
    l.fill("beaker", "hno3c");
    l.fill("flask", "acetone");
    for (const route of ["glass", "panel-pour"] as const) expect(l.hazards({ route, from: "beaker", to: "flask" })).toMatchObject([{ kind: "incompatible" }]);
  });
  it("leaves the practicals' own mixtures alone", () => {
    for (const [there, coming] of [["h2so4b", "kmno4"], ["oxa", "kmno4"], ["hcl", "naoh"], ["cuso4", "naoh"], ["hcl", "mg"], ["hcl", "caco3"], ["na2co3", "hcl"], ["cuso4", "mg"]]) {
      const l = lab();
      l.fill("beaker", there);
      expect(l.hazards({ route: "dose", item: item(coming), to: "beaker" }), `${there} + ${coming}`).toEqual([]);
    }
  });
  it("every mixture is in the inventory records it is said to come from", () => {
    const words: Record<string, RegExp> = { "oxidiser-solvent": /organic|oxidiser/i, "permanganate-hcl": /hydrochloric acid \(chlorine\)/i, "mno2-hcl": /concentrated hydrochloric acid \(chlorine\)/i, "iodine-ammonia": /ammonia \(can form unstable/i };
    for (const m of MIXTURES) for (const id of m.records) expect(recordFor(item(id))!.safety.incompatibilities.join("; "), `${m.id}: ${id}`).toMatch(words[m.id]);
  });
});

describe("the rules as a whole", () => {
  it("a check changes nothing, whatever it answers", () => {
    const l = lab({ burnerLit: true, ppe: { goggles: false, coat: true, gloves: false }, glass: { tube0: 400, flask: 300 } });
    l.fill("beaker", "water", 60);
    l.fill("beaker", "acetone", 10);
    l.fill("tube0", "hno3c");
    const now = () => JSON.stringify([l.s.snapshot(), l.s.record().journal, l.facts.ppe, items]);
    const before = now();
    for (const ppe of [l.facts.ppe, DRESSED]) for (const burnerLit of [true, false]) for (const [, a] of all) for (let n = 0; n < 20; n++) {
      const facts = { ...l.facts, ppe, burnerLit };
      checkTransfer(a, facts);
      hazardsOf(a, facts).forEach((h) => stillThere(h, facts));
      standingHazards(["beaker", "flask", "tube0"], facts);
    }
    expect(now()).toBe(before);
  });
  it("gives the same answer twice", () => {
    for (const [, a] of all) expect([saline().ask(a), saline().hazards(a)]).toEqual([saline().ask(a), saline().hazards(a)]);
  });

  it("a hazard is on record as something said, and a dose that ran over as something done", () => {
    expect(actionRecord({ t: 1, tick: 20, type: "hazard", detail: { hazard: "flame", slip: true, route: "tool", into: "beaker" } }, 1).outcome).toEqual({ result: "recorded" });
    expect(actionRecord({ t: 1, tick: 20, type: "warning", detail: { reason: "overflow", accepted: true, spiltMl: 3, into: "tube0" } }, 1).outcome).toMatchObject({ result: "done", spiltMl: 3 });
  });
  it("no danger refuses an action: with everything wrong at once, only a stopper does", () => {
    for (const [route, a] of all) {
      const l = lab({ burnerLit: true, ppe: { goggles: false, coat: false, gloves: false }, glass: { tube0: 500, flask: 500, beaker: 500, volflask: 500 } });
      for (const id of ["beaker", "tube0", "flask", "volflask"]) {
        l.fill(id, "na");
        l.fill(id, "acetone", 5);
        l.fill(id, "hno3c", 2);
      }
      expect(l.ask(a), route).toMatchObject({ ok: true });
      expect(l.hazards(a).length, route).toBeGreaterThan(0);
    }
  });
  it("permission knows nothing of danger, and hazards refuse nothing", () => {
    const rules = readFileSync("src/interaction/transfer-rules.ts", "utf8");
    expect(rules).not.toMatch(/missingPpe|isFlammable|flash|slip\b.*:|from "\.\/hazards"/);
    expect(readFileSync("src/interaction/hazards.ts", "utf8")).not.toMatch(/ok: false|because:/);
  });
  it("whatever is not modelled is said not to be, and never said to be impossible", () => {
    const seen = new Set<string>();
    const hear = (hs: Hazard[]) => hs.forEach((h) => {
      seen.add(h.kind);
      expect(h.basis.length, h.key).toBeGreaterThan(5);
      expect(h.message).not.toMatch(/impossible/i);
      if (h.shows !== "simulated" && h.key !== "flame-unsure:beaker") expect(h.message, h.key).toMatch(/not simulate|not model/);
    });
    const bare = { burnerLit: true, ppe: { goggles: false, coat: false, gloves: false }, glass: { beaker: 500 } };
    for (const there of ["na", "acetone", "hno3c", "hclc", "kmno4", "iodine", "water", "mno2"]) for (const it of items) {
      const l = lab(bare);
      l.fill("beaker", there);
      hear(l.hazards({ route: "dose", item: it, to: "beaker" }));
    }
    expect([...seen].sort()).toEqual(["acid", "flame", "incompatible", "ppe", "sodium", "thermal-shock"]);
  });

  /* Types cannot say "ask first", so this counts. A new way of moving material has to be added here, with its rule check. */
  const main = readFileSync("src/main.ts", "utf8");
  it("every place that moves material is known, and each route asks", () => {
    expect(main.match(/bridge\.(add|addMeasured|pour|pourAway|filter|decant|drainLower|distil)\(/g)).toHaveLength(11); // 7 that pour or add, and 4 that separate
    expect(main.match(/materials\.(draw|runIn)\(/g)).toHaveLength(2); // Stage 2: what is drawn up is in the pipette, and not in the flask still
    const asked = new Set([...main.matchAll(/mayTransfer\(([^;]*?)\)(?:\.ok|;)/gs)].flatMap(([, a]) => [...a.matchAll(/"([a-z-]+)"/g)].map((m) => m[1])).filter((x) => x in ROUTES));
    if (/const attempt: TransferAttempt = drain \? \{ route: "drain", from \} : \{ route: "glass", from, to \}/.test(main)) asked.add("glass"); // asked as \`attempt\`
    expect([...asked].sort()).toEqual(all.map(([r]) => r).sort());
  });
  it("no route keeps a rule of its own", () => {
    expect(main).not.toMatch(/canHandle\(|missingPpe\(|canAccept\(|guardChemical\(/);
    expect(main.match(/safetySlips\+\+/g)).toHaveLength(3); // dropped glass, and a wrong drain: for glassware, and for a pipette or cylinder
    expect(main.match(/safetySlips \+= slips\.length/g)).toHaveLength(1); // every hazard
  });
  it("the module has no 3D, no page and no state in it", () => {
    for (const f of ["transfer-rules", "hazards", "hazard-watch"]) expect(readFileSync(`src/interaction/${f}.ts`, "utf8"), f).not.toMatch(/from "three"|\/scene\/|\/ui\/|document\.|window\.|^let /m);
  });
});

describe("one slip for each danger, from its start to its end", () => {
  const h = (l: ReturnType<typeof lab>, a: TransferAttempt) => l.hazards(a);
  it("pouring again and again with no goggles is one slip; dressed and undressed again, another", () => {
    const ppe = { goggles: false, coat: true, gloves: true };
    const l = lab({ ppe });
    const w = new HazardWatch();
    let slips = 0;
    for (let t = 0; t < 60; t += 0.5) {
      slips += w.see(t % 5 ? [] : h(l, ROUTES.bottle), t).slips.length;
      w.settle(l.facts, t);
    }
    expect(slips).toBe(1);
    ppe.goggles = true;
    w.settle(l.facts, 62);
    expect(w.now).toEqual([]);
    ppe.goggles = false;
    expect(w.see(h(l, ROUTES.bottle), 63).slips).toHaveLength(1);
  });
  it("a dose that takes a while to land is one danger with what it leaves in the glass", () => {
    const l = lab({ burnerLit: true });
    const w = new HazardWatch();
    expect(w.see(h(l, { route: "dose", item: item("acetone"), to: "beaker" }), 0).slips).toHaveLength(1);
    for (let t = 0.5; t <= 4; t += 0.5) w.settle(l.facts, t, true); // in the air
    l.fill("beaker", "acetone");
    w.settle(l.facts, 4.5);
    expect(w.see(standingHazards(["beaker"], l.facts), 4.5)).toEqual({ say: [], slips: [] });
  });
  it("more missing than before is said, and is not another slip", () => {
    const ppe = { goggles: false, coat: true, gloves: false };
    const l = lab({ ppe });
    const w = new HazardWatch();
    expect(w.see(h(l, ROUTES.volflask), 0)).toMatchObject({ say: [{ missing: ["goggles"] }], slips: [{}] }); // water
    expect(w.see(h(l, ROUTES.weigh), 1)).toMatchObject({ say: [{ missing: ["goggles", "gloves"] }], slips: [] });
    expect(w.see(h(l, ROUTES.weigh), 2)).toEqual({ say: [], slips: [] });
  });
  it("a solvent poured beside a flame, and left there, is one danger until the burner is off", () => {
    const l = lab({ burnerLit: true });
    const w = new HazardWatch();
    const pour: TransferAttempt = { route: "bottle", item: item("acetone"), to: "beaker" };
    expect(w.see(h(l, pour), 0).slips).toHaveLength(1);
    l.fill("beaker", "acetone", 20);
    for (let t = 0.5; t < 20; t += 0.5) {
      expect(w.see([...(t < 4 ? h(l, pour) : []), ...standingHazards(["beaker"], l.facts)], t)).toEqual({ say: [], slips: [] });
      w.settle(l.facts, t);
    }
    l.facts.burnerLit = false;
    w.settle(l.facts, 22);
    expect(w.now).toEqual([]);
    l.facts.burnerLit = true;
    expect(w.see(standingHazards(["beaker"], l.facts), 23).slips).toHaveLength(1);
  });
  it("a mixture that crosses its flash point as it is poured becomes a slip then, and not before", () => {
    const l = lab({ burnerLit: true });
    const w = new HazardWatch();
    l.fill("beaker", "water", 100);
    l.fill("beaker", "acetone", 2);
    expect(w.see(standingHazards(["beaker"], l.facts), 0)).toMatchObject({ say: [{ slip: false }], slips: [] });
    l.fill("beaker", "acetone", 20);
    expect(w.see(standingHazards(["beaker"], l.facts), 1)).toMatchObject({ say: [{ slip: true }], slips: [{}] });
    l.fill("beaker", "water", 120);
    l.s.bridge.pourAway("beaker", 200);
    l.fill("beaker", "water", 200); // diluted again: the danger is over
    w.settle(l.facts, 3);
    expect(w.now).not.toContain("flame");
  });
  it("sodium put in dry is no slip; the water after it is one, until the sodium is gone", () => {
    const l = lab();
    const w = new HazardWatch();
    const na: TransferAttempt = { route: "dose", item: item("na"), to: "beaker" };
    const water: TransferAttempt = { route: "bottle", item: item("water"), to: "beaker" };
    expect(w.see(h(l, na), 0)).toMatchObject({ say: [{ slip: false }], slips: [] });
    l.fill("beaker", "na");
    w.settle(l.facts, 5);
    expect(w.see(h(l, water), 6)).toMatchObject({ say: [{ slip: true }], slips: [{}] });
    l.fill("beaker", "water", 20);
    expect(w.see(h(l, water), 7).slips).toEqual([]);
    for (let i = 0; i < 2400; i++) l.s.tick();
    w.settle(l.facts, 130);
    expect(w.now).toEqual([]);
  });
});
