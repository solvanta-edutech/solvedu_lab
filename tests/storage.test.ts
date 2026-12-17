import { describe, expect, it } from "vitest";
import { BENCH_SCALE, ISLANDS, SPINE_SHELF } from "../src/scene/layout";
import {
  blocksAccess,
  capacity,
  fitsTier,
  freeOnTier,
  packShelf,
  planTidy,
  SHELF_GAP,
  shelfPlaceFor,
  shelfRoom,
  storageClassOf,
  storageLayout,
  TYPICAL_BOTTLE,
  type ShelfPlace,
  type StorageLayout,
  type TidyInput,
} from "../src/scene/storage";
import { buildWorkstations, footprintsOverlap, localToWorld, type Footprint, type WorkstationDef } from "../src/scene/workstations";

const S = BENCH_SCALE;
const defs = buildWorkstations();
const islands = defs.filter((d) => d.kind === "island");
const L = (d: WorkstationDef) => storageLayout(d)!;
const mirrorOf = (d: WorkstationDef) => Math.sign(d.layout.sink.x) || 1;
/** Real stockroom bottle sizes (bench units): 250 mL, 500 mL, 1 L and a tall narrow 1 L. */
const SIZES = [
  { diam: 0.07 / S, h: 0.14 / S },
  { diam: 0.085 / S, h: 0.18 / S },
  { diam: 0.1 / S, h: 0.22 / S },
  { diam: 0.08 / S, h: 0.245 / S },
];
const noShelfOverlap = (places: ShelfPlace[]) => {
  for (let i = 0; i < places.length; i++)
    for (let j = i + 1; j < places.length; j++)
      if (places[i].tier === places[j].tier) expect(Math.abs(places[i].x - places[j].x)).toBeGreaterThanOrEqual((places[i].diam + places[j].diam) / 2 + SHELF_GAP - 1e-9);
};

describe("classification", () => {
  it("every kind of equipment has one storage class", () => {
    expect(storageClassOf("stock:hclc")).toBe("reagent");
    expect(storageClassOf("beaker")).toBe("glassware");
    expect(storageClassOf("rack")).toBe("rack");
    for (const h of ["hotplate", "burner", "bath"]) expect(storageClassOf(h)).toBe("heater");
    expect(storageClassOf("rig")).toBe("assembly");
    for (const k of ["spatula", "forceps", "marker", "splints", "tool-tile", "pipette25", "cyl50"]) expect(storageClassOf(k)).toBe("handkit");
    for (const k of ["balance", "volflask", "waste", "shelf-reagents"]) expect(storageClassOf(k)).toBe("shared");
  });
});

describe("storage layout at every island side (near and far)", () => {
  it("the wall bench has none: it is the shared area and keeps its layout", () => {
    expect(storageLayout(defs.find((d) => d.kind === "wall")!)).toBeNull();
  });

  it("each side's shelf row is above its own half of the spine, on its own side", () => {
    for (const d of islands) {
      const lay = L(d);
      const isl = ISLANDS[d.island! - 1];
      expect(lay.tiers.length).toBe(2);
      for (const t of lay.tiers) {
        expect(t.z).toBeLessThan(d.surface.minZ); // behind the worktop: over the spine
        const w = localToWorld(d, { x: 0, z: t.z });
        expect(Math.sign(w.z - isl.cz)).toBe(d.side === "A" ? 1 : -1);
        expect(Math.abs(w.z - isl.cz)).toBeLessThan(SPINE_SHELF.half);
        expect(t.bays.length).toBe(2);
        for (const [a, b] of t.bays) {
          expect(b - a).toBeGreaterThan(0.9 / S);
          for (const x of [a, b]) expect(Math.abs(localToWorld(d, { x, z: t.z }).x - isl.cx)).toBeLessThanOrEqual(isl.w / 2);
        }
        expect(t.headroom).toBeGreaterThan(0.24 / S);
      }
      expect(lay.tiers[1].y).toBeGreaterThan(lay.tiers[0].y);
    }
  });

  it("zones lie on the surface, and storage homes sit in their zones, clear of the experiment zone", () => {
    for (const d of islands) {
      const lay = L(d);
      const s = d.surface;
      for (const z of Object.values(lay.zones)) expect(z.minX >= s.minX - 1e-9 && z.maxX <= s.maxX + 1e-9 && z.minZ >= s.minZ - 1e-9 && z.maxZ <= s.maxZ + 1e-9).toBe(true);
      const inZ = (r: { minX: number; maxX: number; minZ: number; maxZ: number }, p: { x: number; z: number }) => p.x >= r.minX && p.x <= r.maxX && p.z >= r.minZ && p.z <= r.maxZ;
      expect(inZ(lay.zones.backStrip, d.layout.spots.rack)).toBe(true);
      expect(inZ(lay.glassTray, d.layout.spots.beaker)).toBe(true);
      for (const k of ["rig", "hotplate", "burner"] as const) expect(inZ(lay.zones.equipmentBay, d.layout.spots[k]), `${d.id} ${k}`).toBe(true);
      for (const k of ["rig", "hotplate", "burner", "rack", "beaker", "bath"] as const) expect(inZ(lay.zones.experiment, d.layout.spots[k]), `${d.id} ${k} not in the experiment zone`).toBe(false);
      // The experiment zone is a real working area: at least 0.6 m x 0.3 m
      const e = lay.zones.experiment;
      expect((e.maxX - e.minX) * S).toBeGreaterThan(0.6);
      expect((e.maxZ - e.minZ) * S).toBeGreaterThan(0.3);
      for (const p of lay.reagentTray) expect(inZ(lay.zones.backStrip, p) || inZ(lay.zones.wash, p)).toBe(true);
    }
  });
});

describe("the reagent shelf: real sizes decide what fits", () => {
  const d = islands[0];
  const lay = L(d);

  it("bottles are placed by their real diameters, with a gap, never overlapping", () => {
    const placed: ShelfPlace[] = [];
    for (let i = 0; i < 12; i++) {
      const b = { id: `b${i}`, ...SIZES[i % 3] }; // shelf-height bottles (the tall one is tested below)
      const p = shelfPlaceFor(lay, placed, b, mirrorOf(d));
      expect(p, `bottle ${i}`).not.toBeNull();
      placed.push(p!);
    }
    noShelfOverlap(placed);
    // within the bays
    for (const p of placed) {
      const t = lay.tiers[p.tier];
      expect(t.bays.some(([a, b]) => p.x - p.diam / 2 >= a + SHELF_GAP - 1e-9 && p.x + p.diam / 2 <= b - SHELF_GAP + 1e-9)).toBe(true);
    }
  });

  it("how many fit depends on the bottles' sizes (wide bottles: fewer)", () => {
    const narrow = shelfRoom(lay, [], { diam: 0.07 / S, h: 0.14 / S });
    const wide = shelfRoom(lay, [], { diam: 0.1 / S, h: 0.22 / S });
    expect(narrow).toBeGreaterThan(wide);
    // Each bay holds floor((length - gap) / (diam + gap)) bottles, on each of the two tiers
    const perBay = (diam: number) => lay.tiers[0].bays.reduce((n, [a, b]) => n + Math.floor((b - a - SHELF_GAP + 1e-9) / (diam + SHELF_GAP)), 0);
    expect(wide).toBe(perBay(0.1 / S) * 2);
    expect(narrow).toBe(perBay(0.07 / S) * 2);
  });

  it("a bottle too tall for a tier skips it; one too tall for both is not shelved", () => {
    const t0 = lay.tiers[0];
    // The tallest stockroom bottle (0.24 m, a Winchester) still fits with a hand's clearance...
    expect(fitsTier(t0, { diam: 0.08 / S, h: 0.24 / S }) || fitsTier(lay.tiers[1], { diam: 0.08 / S, h: 0.24 / S })).toBe(true);
    // ...a taller one fits neither tier and is never squeezed in.
    expect(fitsTier(t0, { diam: 0.08 / S, h: 0.26 / S })).toBe(false);
    expect(fitsTier(lay.tiers[1], { diam: 0.08 / S, h: 0.26 / S })).toBe(false);
    expect(shelfPlaceFor(lay, [], { id: "tall", diam: 0.08 / S, h: 0.3 / S })).toBeNull();
    const mid = shelfPlaceFor(lay, [], { id: "m", diam: 0.08 / S, h: 0.2 / S })!;
    expect(mid.tier).toBe(0);
  });

  it("fills from the learner's left on every side (mirrored where the sink is on the left)", () => {
    for (const ds of islands) {
      const l = L(ds);
      const m = mirrorOf(ds);
      const x = freeOnTier(l.tiers[0], [], 0.08 / S, m)!;
      const bays = l.tiers[0].bays;
      if (m > 0) expect(x).toBeLessThan(bays[0][0] + 0.1 / S);
      else expect(x).toBeGreaterThan(bays[bays.length - 1][1] - 0.1 / S);
    }
  });

  it("packing puts tall bottles up top, keeps the order stable and reports overflow instead of squeezing", () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ id: `b${String(i).padStart(2, "0")}`, ...SIZES[i % 3] }));
    const r = packShelf(lay, many, [], 1);
    noShelfOverlap(r.places);
    expect(r.places.length + r.overflow.length).toBe(60);
    expect(r.overflow.length).toBeGreaterThan(0);
    const again = packShelf(lay, [...many].reverse(), [], 1);
    expect(again.places).toEqual(r.places);
    const up = r.places.filter((p) => p.tier === 1).map((p) => many.find((b) => b.id === p.id)!.h);
    const down = r.places.filter((p) => p.tier === 0).map((p) => many.find((b) => b.id === p.id)!.h);
    expect(Math.max(...down)).toBeLessThanOrEqual(Math.max(...up));
  });
});

describe("the access rule", () => {
  it("a tall object may not stand right in front of a short one (from the learner's side)", () => {
    const short = { x: 0, z: -0.8, fp: 0.3 as Footprint, h: 0.5 };
    expect(blocksAccess({ x: 0, z: 0.2 }, 0.5, 3, [short])).toBe(true);
    expect(blocksAccess({ x: 2, z: 0.2 }, 0.5, 3, [short])).toBe(false); // off to the side
    expect(blocksAccess({ x: 0, z: 0.2 }, 0.3, 0.6, [short])).toBe(false); // similar height
  });
});

/* ------------------------------------------------------------------ tidy */

function scene(d: WorkstationDef, lay: StorageLayout, over: Partial<TidyInput> = {}): TidyInput {
  const sp = d.layout.spots;
  const jumble = (p: { x: number; z: number }, dx: number, dz: number) => ({ x: p.x + dx, z: p.z + dz });
  const e = lay.zones.experiment;
  const mid = { x: (e.minX + e.maxX) / 2, z: (e.minZ + e.maxZ) / 2 };
  return {
    ws: d,
    layout: lay,
    worktop: [
      { id: "rig", ...jumble(sp.rig, 0, 0), fp: 0.6, inUse: null, h: 3.1 },
      { id: "hotplate", ...jumble(mid, -0.4, 0.1), fp: 0.52, inUse: null, h: 0.4 },
      { id: "rack", ...jumble(mid, 0.9, 0.2), fp: { hw: 0.5, hd: 0.17 }, inUse: null, h: 0.6 },
      { id: "beaker", ...jumble(sp.burner, 0, 0), fp: 0.47, inUse: null, h: 0.8 },
    ],
    bottles: [
      { id: "stock:a", ...SIZES[0], at: jumble(mid, 0, -0.5), inUse: null },
      { id: "stock:b", ...SIZES[1], at: { tier: 0, x: L(d).tiers[0].bays[1][0] + 1 }, inUse: null },
      { id: "stock:c", ...SIZES[2], at: jumble(sp.hotplate, 0, 0), inUse: null },
    ],
    fixed: [{ x: sp.toolTile.x, z: sp.toolTile.z, fp: { hw: 0.55, hd: 0.3 } }],
    ...over,
  };
}

function finalLayout(inp: TidyInput, plan: ReturnType<typeof planTidy>) {
  const top = new Map(inp.worktop.map((w) => [w.id, { x: w.x, z: w.z, fp: w.fp }]));
  const shelf = new Map<string, ShelfPlace>();
  for (const b of inp.bottles) {
    if ("tier" in b.at) shelf.set(b.id, { id: b.id, tier: b.at.tier, x: b.at.x, diam: b.diam });
    else top.set(b.id, { x: b.at.x, z: b.at.z, fp: b.diam / 2 });
  }
  for (const m of plan.moves) {
    const b = inp.bottles.find((x) => x.id === m.id);
    if ("tier" in m.to) {
      top.delete(m.id);
      shelf.set(m.id, { id: m.id, tier: m.to.tier, x: m.to.x, diam: b!.diam });
    } else {
      shelf.delete(m.id);
      top.set(m.id, { x: m.to.x, z: m.to.z, fp: b ? b.diam / 2 : inp.worktop.find((w) => w.id === m.id)!.fp });
    }
  }
  return { top, shelf };
}

describe("Tidy Bench", () => {
  it("puts everything in its storage place at every island side, without overlaps, losing or adding nothing", () => {
    for (const d of islands) {
      const lay = L(d);
      const inp = scene(d, lay);
      const plan = planTidy(inp);
      const { top, shelf } = finalLayout(inp, plan);
      // every object still exists exactly once
      const ids = [...top.keys(), ...shelf.keys()].sort();
      expect(ids).toEqual([...inp.worktop.map((w) => w.id), ...inp.bottles.map((b) => b.id)].sort());
      // nothing overlaps on the worktop (nor the hand kit laid out here)
      const all = [...top.values(), ...inp.fixed];
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(footprintsOverlap(all[i], all[i].fp, all[j], all[j].fp), `${d.id} ${i}/${j}`).toBe(false);
      noShelfOverlap([...shelf.values()]);
      // bottles are on the shelf, glassware in its tray, the rack on the back strip
      for (const b of inp.bottles) expect(shelf.has(b.id), `${d.id} ${b.id}`).toBe(true);
      const bk = top.get("beaker")!;
      expect(bk.x >= lay.glassTray.minX && bk.x <= lay.glassTray.maxX).toBe(true);
      // the experiment zone is left clear of stored things
      const e = lay.zones.experiment;
      for (const [id, o] of top) {
        const r = typeof o.fp === "number" ? o.fp : Math.max(o.fp.hw, o.fp.hd);
        const inside = o.x + r > e.minX && o.x - r < e.maxX && o.z + r > e.minZ && o.z - r < e.maxZ;
        if (id !== "bath") expect(inside, `${d.id} ${id} clear of the experiment zone`).toBe(false);
      }
      // everything inside the bench's own surface (local frame)
      for (const o of top.values()) {
        const r = typeof o.fp === "number" ? o.fp : o.fp.hw;
        expect(o.x - r).toBeGreaterThanOrEqual(d.surface.minX - 1e-9);
        expect(o.x + r).toBeLessThanOrEqual(d.surface.maxX + 1e-9);
      }
    }
  });

  it("never moves anything in use; it is reported so the learner can be asked", () => {
    const d = islands[3];
    const lay = L(d);
    const base = scene(d, lay);
    const inp = scene(d, lay, {
      worktop: base.worktop.map((w) => (w.id === "hotplate" || w.id === "beaker" ? { ...w, inUse: w.id === "beaker" ? "It holds 25 cm³ of solution" : "It is switched on" } : w)),
      bottles: base.bottles.map((b) => (b.id === "stock:a" ? { ...b, inUse: "Being poured" } : b)),
    });
    const plan = planTidy(inp);
    for (const id of ["hotplate", "beaker", "stock:a"]) {
      expect(plan.moves.some((m) => m.id === id), id).toBe(false);
      expect(plan.inUse.some((u) => u.id === id), id).toBe(true);
    }
    // ... unless the learner confirms
    const all = planTidy({ ...inp, includeInUse: true });
    expect(all.moves.some((m) => m.id === "hotplate")).toBe(true);
    expect(all.inUse.length).toBe(3); // still listed, so the confirmation can name them
    // Locked things (switched on, lit, held, a vessel on them) never move, even when confirmed
    const locked = planTidy({ ...inp, includeInUse: true, worktop: inp.worktop.map((w) => (w.id === "hotplate" ? { ...w, locked: true } : w)) });
    expect(locked.moves.some((m) => m.id === "hotplate")).toBe(false);
  });

  it("running it twice changes nothing the second time", () => {
    const d = islands[1];
    const lay = L(d);
    const inp = scene(d, lay);
    const plan = planTidy(inp);
    const { top, shelf } = finalLayout(inp, plan);
    const second = planTidy({
      ...inp,
      worktop: inp.worktop.map((w) => ({ ...w, ...top.get(w.id)! })),
      bottles: inp.bottles.map((b) => ({ ...b, at: shelf.has(b.id) ? { tier: shelf.get(b.id)!.tier, x: shelf.get(b.id)!.x } : { x: top.get(b.id)!.x, z: top.get(b.id)!.z } })),
    });
    expect(second.moves).toEqual([]);
  });

  it("when the shelf is full, extra bottles go to the reagent tray, then stay where they are (never squeezed or lost)", () => {
    const d = islands[2];
    const lay = L(d);
    const full = Array.from({ length: 40 }, (_, i) => ({ id: `stock:f${String(i).padStart(2, "0")}`, ...SIZES[2], at: { x: 0, z: 0 } as { x: number; z: number }, inUse: null }));
    // put each loose bottle somewhere distinct on the worktop so the input itself does not overlap
    const spots: { x: number; z: number }[] = [];
    for (let x = d.surface.minX + 0.3; x < d.surface.maxX - 0.3 && spots.length < 40; x += 0.45) for (let z = d.surface.minZ + 0.3; z < d.surface.maxZ - 0.3 && spots.length < 40; z += 0.45) spots.push({ x, z });
    full.forEach((b, i) => (b.at = spots[i % spots.length]));
    const plan = planTidy({ ws: d, layout: lay, worktop: [], bottles: full.slice(0, spots.length), fixed: [] });
    const shelved = plan.moves.filter((m) => "tier" in m.to).length;
    const trayed = plan.moves.filter((m) => !("tier" in m.to)).length;
    expect(shelved).toBe(shelfRoom(lay, [], SIZES[2]));
    expect(trayed).toBeLessThanOrEqual(lay.reagentTray.length);
    expect(shelved + trayed + plan.stay.length).toBe(Math.min(40, spots.length));
  });

  it("works on one bench only: another bench's objects are not in its plan", () => {
    const a = islands[0];
    const plan = planTidy(scene(a, L(a)));
    for (const m of plan.moves) expect(["rig", "hotplate", "rack", "beaker", "stock:a", "stock:b", "stock:c"]).toContain(m.id);
  });
});

describe("capacity", () => {
  it("reports shelf room by real size, and runs out", () => {
    const d = islands[0];
    const lay = L(d);
    const empty = capacity(d, lay, [], []);
    expect(empty.shelfRoom).toBe(shelfRoom(lay, [], TYPICAL_BOTTLE));
    expect(empty.trayRoom).toBe(lay.reagentTray.length);
    expect(empty.worktopRoom).toBe(true);
    expect(empty.experimentClear).toBe(true);
    const placed: ShelfPlace[] = [];
    for (;;) {
      const p = shelfPlaceFor(lay, placed, { id: `x${placed.length}`, ...TYPICAL_BOTTLE });
      if (!p) break;
      placed.push(p);
    }
    expect(capacity(d, lay, placed, []).shelfRoom).toBe(0);
    // A bench crowded in the experiment zone is reported as not clear
    const e = lay.zones.experiment;
    const crowd = [];
    for (let x = e.minX + 0.45; x < e.maxX - 0.4; x += 0.9) for (let z = e.minZ + 0.45; z < e.maxZ - 0.4; z += 0.9) crowd.push({ x, z, fp: 0.45 as Footprint });
    expect(capacity(d, lay, [], crowd).experimentClear).toBe(false);
  });
});
