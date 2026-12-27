// The colour an indicator gives comes from how much of it is there (docs/INDICATOR_COLOUR.md).
import { beforeEach, describe, expect, it } from "vitest";
import itemsJson from "../src/data/items.json";
import dataJson from "../src/data/reactions.json";
import { readings } from "../src/engine/chemistry";
import { indicatorDisplay, indicatorsSeen, indicatorStrength } from "../src/engine/indicators";
import { resetRoom } from "../src/engine/room";
import { differences, LabSession, replay, TICK_S } from "../src/engine/session";
import type { Item, ReactionData } from "../src/engine/types";

const items = itemsJson as Item[];
const data = dataJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;
let s: LabSession;
beforeEach(() => {
  resetRoom();
  s = new LabSession(data, 1);
});
const v = (id: string) => s.registry.contents[id];
const look = (id: string, of = s) => {
  const r = readings(of.registry.contents[id], data);
  return { label: r.colourLabel, color: r.liquidColor, alpha: r.liquidAlpha };
};
const fill = (id: string, what: string, ml: number) => expect(s.bridge.addMeasured(id, item(what), ml).ok).toBe(true);
const PH = "phenolphthalein";
const strength = (id: string, x = PH) => indicatorStrength(v(id), x);
/** Every drop, wherever it is: in glass, on glass, and in the ledger's other places. */
const drops = (x = PH, of = s) => {
  const l = of.materials.ledger;
  return l.places().filter((p) => !p.startsWith("stock:")).reduce((n, p) => n + (l.at(p)[`indicator:${x}`] ?? 0), 0);
};
const agree = (of = s) => {
  expect(of.materials.ledger.audit().off).toEqual([]);
  expect(of.materials.ledger.places("unexplained")).toEqual([]);
};
/** Red-green-blue distance from plain water. */
const tint = (id: string) => {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [a, b] = [rgb(look(id).color), rgb("#dff1ff")];
  return Math.hypot(...a.map((x, i) => x - b[i]));
};
/** A beaker of pink alkali, 3 drops in 40.15 cm³. */
const pink = () => {
  fill("beaker", "naoh", 40);
  s.bridge.add("beaker", item("phth"));
  expect(look("beaker").label).toBe("pink");
};

describe("emptying a vessel that holds an indicator", () => {
  it("all of it: the drops go with the liquid, and the empty glass has none but its film's", () => {
    pink();
    s.bridge.pour("beaker", "flask", 1000);
    expect(look("flask").label).toBe("pink");
    expect(v("beaker").indicatorDrops[PH] ?? 0).toBe(0);
    expect(v("beaker").film!.drops[PH]).toBeCloseTo((3 * 0.05) / 40.15, 12);
    expect(v("flask").indicatorDrops[PH] + v("beaker").film!.drops[PH]).toBeCloseTo(3, 12);
    expect(indicatorsSeen(v("beaker"))).toEqual([]);
    agree();
  });
  it("in part: both liquids keep the same strength, and so the same colour", () => {
    pink();
    const was = look("beaker");
    s.bridge.pour("beaker", "flask", 15);
    expect([look("beaker"), look("flask")]).toEqual([was, was]);
    expect(v("beaker").indicatorDrops[PH] + v("flask").indicatorDrops[PH]).toBeCloseTo(3, 12);
  });
});

describe("a new liquid in glass used before", () => {
  it("is not given a colour that is not there", () => {
    pink();
    s.bridge.pour("beaker", "flask", 1000);
    fill("beaker", "naoh", 20);
    expect(look("beaker").label).toBe("colourless"); // it was "pink", as strong as the first
    expect(strength("beaker")).toBeCloseTo(((3 * 0.05) / 40.15 / 20.05) * 100, 9);
    expect(v("beaker").indicatorDrops[PH]).toBeGreaterThan(0); // the trace is still counted
    agree();
  });
  it("shows what was really left: 1 cm³ of a strong pink left behind still tints it", () => {
    pink();
    s.bridge.pour("beaker", "flask", 39);
    fill("beaker", "naoh", 40);
    expect(look("beaker").label).toBe("pink");
    expect(strength("beaker")).toBeGreaterThan(0.1);
    expect(strength("beaker")).toBeLessThan(0.3);
    expect(tint("beaker")).toBeLessThan(tint("flask") / 2);
  });
  it("a new dose in it gives the full colour, and the trace adds to it", () => {
    pink();
    s.bridge.pour("beaker", "flask", 1000);
    fill("beaker", "naoh", 20);
    s.bridge.add("beaker", item("phth"));
    expect(look("beaker").label).toBe("pink");
    expect(v("beaker").indicatorDrops[PH]).toBeCloseTo(3 + (3 * 0.05) / 40.15, 12);
  });
  it("a different indicator's trace does not name the colour", () => {
    fill("beaker", "hcl", 40);
    s.bridge.add("beaker", item("mo"));
    expect(look("beaker").label).toBe("red");
    s.bridge.pour("beaker", "flask", 1000);
    fill("beaker", "naoh", 20);
    s.bridge.add("beaker", item("phth"));
    for (let i = 0; i < 5 / TICK_S; i++) s.tick(); // the trace of acid reacts
    expect(look("beaker").label).toBe("pink"); // it was methyl orange's or phenolphthalein's, by the order they were added
    expect(indicatorsSeen(v("beaker"))).toEqual([PH]);
  });
});

describe("washing", () => {
  it("rinsing takes the traces down step by step, and none is lost from the count", () => {
    pink();
    s.bridge.pour("beaker", "flask", 1000);
    let last = v("beaker").film!.drops[PH];
    for (let i = 0; i < 3; i++) {
      s.bridge.addMeasured("beaker", item("water"), 10, { rinse: true });
      expect(look("beaker").label).toBe("colourless");
      s.bridge.pourAway("beaker", 1000, undefined, "sink");
      const now = v("beaker").film!.drops[PH];
      expect(now).toBeCloseTo((last * 0.05) / 10.05, 14);
      last = now;
      expect(drops()).toBeCloseTo(3, 12);
      agree();
    }
  });
  it("washing up leaves none, and says where it went", () => {
    pink();
    s.bridge.renew("beaker");
    expect(v("beaker").indicatorDrops).toEqual({});
    expect(s.materials.ledger.at("drain:waste")[`indicator:${PH}`]).toBeCloseTo(3, 12);
    fill("beaker", "naoh", 20);
    expect(look("beaker")).toEqual({ label: "colourless", color: "#dff1ff", alpha: 0.35 });
    agree();
  });
});

describe("again and again", () => {
  it("40 pours to and fro: the drops add up each time, and the colour stays", () => {
    pink();
    const was = look("beaker");
    for (let i = 0; i < 40; i++) {
      const [a, b] = i % 2 ? ["flask", "beaker"] : ["beaker", "flask"];
      s.bridge.pour(a, b, 1000);
      expect(look(b), `pour ${i}`).toEqual(was);
      expect(drops(), `pour ${i}`).toBeCloseTo(3, 11);
    }
    agree();
  });
  it("diluted by halves it fades evenly, and is never put back by the pouring", () => {
    pink();
    let before = Infinity;
    for (let i = 0; i < 9; i++) {
      const now = strength("beaker");
      expect(now).toBeLessThanOrEqual(before);
      expect(now).toBeCloseTo(Math.min(1, ((v("beaker").indicatorDrops[PH] / v("beaker").volumeMl) * 1000) / 10), 12);
      expect(look("beaker").label).toBe(now >= 0.1 ? "pink" : "colourless");
      before = now;
      s.bridge.pourAway("beaker", v("beaker").volumeMl / 2);
      fill("beaker", "naoh", 20);
    }
    expect(strength("beaker")).toBeLessThan(0.1);
    agree();
  });
});

describe("the display scale", () => {
  it("says that it is an assumption, and is full at every strength a guided titration uses", () => {
    expect(indicatorDisplay.status).toBe("assumption");
    for (const [n, ml] of [[1, 25], [2, 60], [3, 100]]) expect(indicatorStrength({ indicatorDrops: { [PH]: n }, volumeMl: ml }, PH)).toBe(1);
  });
  it("colours nothing without liquid, or without indicator", () => {
    expect(indicatorStrength({ indicatorDrops: { [PH]: 3 }, volumeMl: 0 }, PH)).toBe(0);
    expect(indicatorStrength({ indicatorDrops: {}, volumeMl: 50 }, PH)).toBe(0);
  });
});

describe("undo, replay and a saved session", () => {
  const all = (of = s) => ["beaker", "flask", "tube0"].map((id) => [look(id, of), { ...of.registry.contents[id].indicatorDrops }, { ...of.registry.contents[id].film?.drops }]);
  it("undo gives back the drops and the colour", () => {
    pink();
    const p = s.checkpoint();
    const was = JSON.stringify(all());
    s.bridge.pour("beaker", "flask", 1000);
    const q = s.checkpoint();
    const between = JSON.stringify(all());
    fill("beaker", "naoh", 20);
    s.rollback(q, ["beaker"]);
    expect(JSON.stringify(all())).toBe(between);
    s.rollback(p, ["beaker", "flask"]);
    expect(JSON.stringify(all())).toBe(was);
    agree();
  });
  it("a saved session comes back the same colours, goes on the same, and plays back the same", () => {
    pink();
    s.bridge.pour("beaker", "flask", 1000);
    fill("beaker", "naoh", 20);
    s.bridge.pour("flask", "tube0", 5);
    const saved = JSON.parse(JSON.stringify(s.snapshot()));
    const back = new LabSession(data, saved.seed, saved);
    expect(all(back)).toEqual(all());
    for (const x of [s, back]) {
      x.bridge.pour("beaker", "flask", 1000);
      x.bridge.addMeasured("beaker", item("hcl"), 10);
      for (let i = 0; i < 5 / TICK_S; i++) x.tick();
    }
    expect(all(back)).toEqual(all());
    const r = JSON.parse(JSON.stringify(s.record()));
    const again = replay(r, data);
    expect(differences(again.snapshot(), r.end)).toEqual([]);
    expect(all(again)).toEqual(all());
  });
});
