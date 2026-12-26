import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import dataJson from "../src/data/reactions.json";
import itemsJson from "../src/data/items.json";
import { recordFor, withInventory } from "../src/data/inventory";
import { actionRecord } from "../src/engine/actions";
import { LabSession } from "../src/engine/session";
import type { Item, ReactionData } from "../src/engine/types";
import type { VesselId } from "../src/engine/vessels";
import { besideFlame, checkTransfer, MIXTURES, propanoneFlashC, RATED_JUMP_C, thermalShock, type LabFacts, type Route, type TransferAttempt } from "../src/interaction/transfer-rules";

/* Step 1: the matrix in docs/STEP1_RULE_MATRIX.md, cell by cell, against the real vessels, reagents and engine. */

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
  return { s, facts, fill, ask: (a: TransferAttempt) => checkTransfer(a, facts) };
}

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
    expect(saline().ask(a)).toEqual({ ok: true, cautions: [], breaks: null });
  });
  it.each(all)("%s: stopped with no goggles or coat", (_, a) => {
    const { s, facts } = saline();
    const v = checkTransfer(a, { ...facts, ppe: { goggles: false, coat: false, gloves: true } });
    expect(v).toMatchObject({ ok: false, rule: "ppe", because: "unsafe", missing: ["goggles", "coat"] });
    expect(s.registry.contents.tube0.volumeMl).toBe(0);
  });
  it("asks for gloves when the label carries a hazard, and not for a mixture it knows nothing about", () => {
    const { facts } = saline();
    const noGloves = { ...facts, ppe: { goggles: true, coat: true, gloves: false } };
    expect(checkTransfer(ROUTES.weigh, noGloves)).toMatchObject({ rule: "ppe", missing: ["gloves"] });
    expect(checkTransfer(ROUTES.volflask, noGloves).ok).toBe(true); // water
    expect(checkTransfer(ROUTES.glass, noGloves).ok).toBe(true);
  });
});

describe("2. flammable substances and flames", () => {
  const fromBottle: Route[] = ["bottle", "dose", "fill-tool", "tool", "fill-burette", "burette", "volflask"];
  it.each(fromBottle)("%s: propanone is stopped beside a flame, and only then", (route) => {
    const a = { ...ROUTES[route], item: item("acetone") };
    expect(lab({ burnerLit: true }).ask(a)).toMatchObject({ ok: false, rule: "flame", because: "unsafe" });
    expect(lab().ask(a).ok).toBe(true);
  });
  it("covers the indicators, which are dissolved in ethanol", () => {
    expect(lab({ burnerLit: true }).ask(ROUTES["guided-indicator"])).toMatchObject({ rule: "flame" });
  });
  const fromGlass: Route[] = ["glass", "drain", "panel-pour", "panel-separate"];
  it.each(fromGlass)("%s: neat solvent is stopped, salt water is not", (route) => {
    const l = lab({ burnerLit: true });
    l.fill("beaker", "hcl", 40);
    expect(l.ask(ROUTES[route])).toEqual({ ok: true, cautions: [], breaks: null });
    for (const solvent of ["acetone", "hexane", "etac", "kerosene"]) {
      const m = lab({ burnerLit: true });
      m.fill("beaker", solvent, 20);
      expect(m.ask(ROUTES[route]), solvent).toMatchObject({ ok: false, rule: "flame", because: "unsafe" });
      expect(checkTransfer(ROUTES[route], { ...m.facts, burnerLit: false }).ok, solvent).toBe(true);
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
  it("a mixture above its flash point is stopped; one below it, or too weak to have been measured, is a caution", () => {
    expect(water(20, 80).ask(ROUTES.glass)).toMatchObject({ ok: false, rule: "flame" }); // flashes at 3 °C
    for (const [a, w] of [[6, 94], [2, 98]]) {
      const v = water(a, w).ask(ROUTES.glass);
      expect(v).toMatchObject({ ok: true, cautions: [{ rule: "flame" }] });
    }
  });
  it("a solvent floating on water is the solvent; ethyl ethanoate that has all dissolved is only a caution", () => {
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
    expect(l.ask(ROUTES.glass)).toEqual({ ok: true, cautions: [], breaks: null });
  });
});

describe("3. thermal shock", () => {
  const hot = (id: string, c: number) => lab({ glass: { [id]: c } });
  it("breaks glass where it always did, at the same limits", () => {
    for (const route of ["bottle", "dose"] as const) {
      const a: TransferAttempt = { route, item: item("water"), to: "beaker" };
      expect(thermalShock(a, hot("beaker", 175).facts).breaks).toEqual({ what: "beaker", glassC: 175, liquidC: 25 });
      expect(thermalShock(a, hot("beaker", 174).facts).breaks).toBeNull();
      expect(thermalShock({ ...a, to: "tube0" }, hot("tube0", 95).facts).breaks).not.toBeNull();
    }
  });
  it("never breaks it on any other route, however hot: there is no source for the limits", () => {
    const pours: TransferAttempt[] = [{ route: "tool", item: item("water"), to: "beaker" }, { route: "burette", item: item("water"), to: "flask" }, { route: "volflask", item: item("water"), to: "volflask" }, { route: "guided-acid", item: item("hcl01"), to: "flask" }];
    for (const a of pours) {
      const v = hot(a.to!, 400).ask(a);
      expect(v, a.route).toMatchObject({ ok: true, breaks: null, cautions: [{ rule: "thermal-shock" }] });
    }
  });
  it("cautions from the makers' rating, 100 °C and 30 °C", () => {
    expect(RATED_JUMP_C).toEqual({ "borosilicate glass": 100, "soda glass": 30 });
    const at = (to: string, c: number) => (hot(to, c).ask({ route: "tool", item: item("water"), to }) as { cautions: unknown[] }).cautions.length;
    expect([at("beaker", 124), at("beaker", 125), at("tube0", 54), at("tube0", 55)]).toEqual([0, 1, 0, 1]);
  });
  it("says nothing about solids", () => {
    expect(hot("beaker", 400).ask({ route: "dose", item: item("caco3"), to: "beaker" })).toEqual({ ok: true, cautions: [], breaks: null });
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
  it("a measured dose has to fit; a stream may run over", () => {
    const l = saline();
    l.fill("tube0", "water", 18);
    expect(l.ask({ ...ROUTES.tool, doseMl: 5 })).toMatchObject({ ok: false, rule: "overflow", because: "not-modelled", roomMl: 2 });
    expect(l.ask({ ...ROUTES.tool, doseMl: 2 }).ok).toBe(true);
    for (const route of ["bottle", "glass", "panel-pour"] as const) expect(l.ask(ROUTES[route]).ok, route).toBe(true);
  });
});

describe("6. compatibility", () => {
  it("sodium needs a wide vessel with plenty of water, weighed or not", () => {
    for (const route of ["dose", "boat"] as const) {
      const a = (to: VesselId): TransferAttempt => ({ route, item: item("na"), to });
      const l = lab();
      for (const to of ["flask", "tube0", "volflask", "beaker"]) expect(l.ask(a(to)), to).toMatchObject({ ok: false, rule: "sodium", because: "unsafe" });
      l.fill("beaker", "water", 50);
      expect(l.ask(a("beaker")).ok).toBe(true);
    }
  });
  it.each([
    ["hno3c", "acetone", "oxidiser-solvent"], ["kmno4s", "hexane", "oxidiser-solvent"], ["kmno4", "hcl", "permanganate-hcl"], ["hclc", "mno2", "mno2-hcl"], ["iodine", "nh3buf", "iodine-ammonia"],
  ])("%s into %s is a caution, not a refusal", (coming, there, id) => {
    const l = lab();
    l.fill("beaker", there);
    expect(l.ask({ route: "dose", item: item(coming), to: "beaker" })).toMatchObject({ ok: true, cautions: [{ rule: "incompatible", key: `incompatible:${id}:beaker` }] });
  });
  it("sees the same thing when one mixture is poured into another", () => {
    const l = lab();
    l.fill("beaker", "hno3c");
    l.fill("flask", "acetone");
    for (const route of ["glass", "panel-pour"] as const) expect(l.ask({ route, from: "beaker", to: "flask" })).toMatchObject({ cautions: [{ rule: "incompatible" }] });
  });
  it("leaves the practicals' own mixtures alone", () => {
    for (const [there, coming] of [["h2so4b", "kmno4"], ["oxa", "kmno4"], ["hcl", "naoh"], ["cuso4", "naoh"], ["hcl", "mg"], ["hcl", "caco3"], ["na2co3", "hcl"], ["cuso4", "mg"]]) {
      const l = lab();
      l.fill("beaker", there);
      expect(l.ask({ route: "dose", item: item(coming), to: "beaker" }), `${there} + ${coming}`).toEqual({ ok: true, cautions: [], breaks: null });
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
    for (const ppe of [l.facts.ppe, DRESSED]) for (const burnerLit of [true, false]) for (const [, a] of all) checkTransfer(a, { ...l.facts, ppe, burnerLit });
    expect(now()).toBe(before);
  });
  it("gives the same answer twice", () => {
    for (const [, a] of all) expect(saline().ask(a)).toEqual(saline().ask(a));
  });

  it("a caution is on record as something said, not as something done", () => {
    expect(actionRecord({ t: 1, tick: 20, type: "caution", detail: { rule: "thermal-shock", route: "tool", into: "beaker" } }, 1).outcome).toEqual({ result: "recorded" });
  });

  /* Types cannot say "ask first", so this counts. A new way of moving material has to be added here, with its rule check. */
  const main = readFileSync("src/main.ts", "utf8");
  it("every place that moves material is known, and each route asks", () => {
    expect(main.match(/bridge\.(add|addMeasured|pour|pourAway|filter|decant|drainLower|distil)\(/g)).toHaveLength(20); // 16 that pour or add, and 4 that separate
    const asked = new Set([...main.matchAll(/route: (?:how === "burette" \? "burette" : )?"([a-z-]+)"/g)].map((m) => m[1]));
    asked.add("burette");
    expect([...asked].sort()).toEqual(all.map(([r]) => r).sort());
  });
  it("no route keeps a rule of its own", () => {
    expect(main).not.toMatch(/canHandle\(|missingPpe\(|canAccept\(|guardChemical\(/);
    expect(main.match(/safetySlips\+\+/g)).toHaveLength(3); // broken glass, a wrong drain, and the rules
  });
  it("the module has no 3D, no page and no state in it", () => {
    const source = readFileSync("src/interaction/transfer-rules.ts", "utf8");
    expect(source).not.toMatch(/from "three"|\/scene\/|\/ui\/|document\.|window\.|^let /m);
  });
});
