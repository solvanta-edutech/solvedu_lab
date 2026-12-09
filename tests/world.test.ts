import { describe, expect, it } from "vitest";
import { blocked, hits, move, rect, wall } from "../src/scene/collide";
import { colliders, DOORS, PLAYER_R, ROOMS, roomAt, SPOTS, STATIONS, stationStand, STOCK_UNITS, STORE_UNITS } from "../src/scene/layout";
import apparatus from "../src/data/apparatus.json";
import itemsJson from "../src/data/items.json";
import inventory from "../src/data/chemicals_inventory.json";

const boxes = colliders();

/** Flood-fill the walkable floor on a 10 cm grid from a start point. */
function reachable(fromX: number, fromZ: number) {
  const step = 0.1;
  const key = (x: number, z: number) => `${Math.round(x / step)},${Math.round(z / step)}`;
  const seen = new Set<string>([key(fromX, fromZ)]);
  const queue: [number, number][] = [[fromX, fromZ]];
  while (queue.length) {
    const [x, z] = queue.pop()!;
    for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < -15 || nx > 15 || nz < -7 || nz > 13) continue;
      const k = key(nx, nz);
      if (seen.has(k) || blocked(nx, nz, PLAYER_R, boxes)) continue;
      seen.add(k);
      queue.push([nx, nz]);
    }
  }
  return (x: number, z: number) => seen.has(key(x, z));
}

describe("collisions", () => {
  it("stops at walls and slides along them", () => {
    const w = wall("x", 0, -5, 5);
    expect(hits(0, 0.2, 0.3, w[0])).toBe(true);
    const [x, z] = move(0, 1, 1, -2, 0.3, w);
    expect(z).toBeGreaterThanOrEqual(0.3 + 0.06 - 1e-9);
    expect(x).toBeCloseTo(1, 5);
  });

  it("cannot tunnel through a thin wall on a big step", () => {
    const [, z] = move(0, 1, 0, -10, 0.3, wall("x", 0, -5, 5));
    expect(z).toBeGreaterThan(0);
  });

  it("leaves door gaps open", () => {
    const w = wall("z", 0, -5, 5, [[-1, 1]]);
    expect(w).toHaveLength(2);
    expect(blocked(0, 0, 0.3, w)).toBe(false);
    expect(blocked(0, 3, 0.3, w)).toBe(true);
    expect(rect(0, 0, 2, 2).maxX).toBe(1);
  });
});

describe("building layout", () => {
  it("every tap-to-go spot is on open floor in its room", () => {
    for (const s of SPOTS) {
      expect(blocked(s.x, s.z, PLAYER_R, boxes), s.id).toBe(false);
      expect(roomAt(s.x, s.z)?.id, s.id).toBe(s.room);
    }
  });

  it("you can walk from your bench to the stockroom and the equipment store", () => {
    const bench = SPOTS.find((s) => s.id === "bench")!;
    const can = reachable(bench.x, bench.z);
    for (const s of SPOTS) expect(can(s.x, s.z), s.id).toBe(true);
  });

  it("the instrument-room door is open (Phase 3) and every station can be reached", () => {
    const bench = SPOTS.find((s) => s.id === "bench")!;
    expect(DOORS.find((d) => d.id === "to-instruments")!.open).toBe(true);
    const can = reachable(bench.x, bench.z);
    expect(can(0, 8)).toBe(true);
    for (const st of STATIONS) {
      const p = stationStand(st);
      expect(roomAt(st.cx, st.cz)?.id, st.id).toBe("instruments");
      expect(can(p.x, p.z), `stand point of ${st.id}`).toBe(true);
    }
  });

  it("rooms do not overlap", () => {
    for (const a of ROOMS) for (const b of ROOMS) {
      if (a === b) continue;
      const overlap = a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;
      expect(overlap, `${a.id}/${b.id}`).toBe(false);
    }
  });
});

describe("stockroom and equipment store contents", () => {
  const items = itemsJson as { id: string; shelf?: string; chemId?: string }[];
  const cats = new Map((inventory as { chemicals: { chemical_id: string; category: string }[] }).chemicals.map((c) => [c.chemical_id, c.category]));

  it("every stockroom bottle has a storage unit for its category", () => {
    for (const it of items.filter((i) => i.shelf === "stock")) {
      const cat = cats.get(it.chemId!)!;
      expect(STOCK_UNITS.some((u) => u.categories.includes(cat)), `${it.id} (${cat})`).toBe(true);
    }
  });

  it("flammables are kept apart from oxidisers and acids", () => {
    const unit = (c: string) => STOCK_UNITS.find((u) => u.categories.includes(c))!.id;
    expect(unit("F Solvents")).not.toBe(unit("G Oxidisers"));
    expect(unit("F Solvents")).not.toBe(unit("A Acids"));
    expect(unit("A Acids")).not.toBe(unit("B Bases and alkalis"));
  });

  it("every apparatus item has a cupboard, a use and a safety note", () => {
    const ids = new Set<string>();
    for (const a of apparatus.items) {
      expect(ids.has(a.id), a.id).toBe(false);
      ids.add(a.id);
      expect(STORE_UNITS.some((u) => u.categories.includes(a.category)), a.id).toBe(true);
      expect(a.use.length).toBeGreaterThan(10);
      expect(a.safety.length).toBeGreaterThan(3);
      expect(["works", "phase2"]).toContain(a.status);
    }
  });
});

import { clearLine, findPath } from "../src/scene/collide";

describe("tap-to-go routes", () => {
  it("routes from your bench into the stockroom and the store through the doors", () => {
    const bench = SPOTS.find((s) => s.id === "bench")!;
    for (const id of ["stockroom", "store"]) {
      const to = SPOTS.find((s) => s.id === id)!;
      const path = findPath(bench.x, bench.z, to.x, to.z, PLAYER_R, boxes);
      expect(path, id).not.toBeNull();
      // every leg is walkable
      let px = bench.x, pz = bench.z;
      for (const p of path!) {
        expect(clearLine(px, pz, p.x, p.z, PLAYER_R * 0.95, boxes)).toBe(true);
        px = p.x; pz = p.z;
      }
      expect(path![path!.length - 1]).toEqual({ x: to.x, z: to.z });
    }
  });

  it("goes round an island bench instead of through it", () => {
    const path = findPath(-4, -2.6, -4, 0.2, PLAYER_R, boxes)!;
    expect(path.length).toBeGreaterThan(1);
  });

  it("walks through the open door into the instrument room", () => {
    expect(findPath(0, 0, 0, 8, PLAYER_R, boxes)).not.toBeNull();
  });
});

import { PRACTICALS, stepContext } from "../src/features/practicals";
import type { LabEvent } from "../src/engine/recorder";

describe("the beaker comes from the equipment store", () => {
  it("is an apparatus item set up on your own bench", () => {
    const b = apparatus.items.find((a) => a.id === "beaker250")!;
    expect(b.category).toBe("volumetric");
    expect(b.status).toBe("works");
  });

  it("every practical starts by collecting its equipment from the store", () => {
    for (const p of Object.values(PRACTICALS)) expect(p.steps[0][0]).toMatch(/^Collect/);
    // The beaker practicals still start with the beaker
    for (const id of ["h2", "co2", "neut", "ppt", "disp", "carb"]) expect(PRACTICALS[id].steps[0][0]).toMatch(/beaker/i);
  });

  it("titration practicals check steps done with the burette, pipette and cylinder", () => {
    const e = (type: string, detail: Record<string, unknown>) => ({ t: 1, type, detail }) as unknown as LabEvent;
    const ctx = stepContext({}, [e("burette-fill", { item: "kmno4" }), e("pipette", { item: "oxa" }), e("cylinder", { item: "h2so4b" })], 0);
    const hot = PRACTICALS.hotox.steps;
    expect(hot[1][1](ctx)).toBe(true); // burette filled with KMnO4
    expect(hot[2][1](ctx)).toBe(true); // oxalate pipetted
    expect(hot[3][1](ctx)).toBe(true); // acid by cylinder counts as added
    expect(hot[4][1](ctx)).toBe(false); // not yet hot
    expect(hot[4][1]({ ...ctx, flags: { hot: true } })).toBe(true);
    expect(PRACTICALS.hotox.test?.expectedTitre).toBe(25);
  });

  it("the standard solution practical needs the mark hit within 0.05 cm³", () => {
    const e = (type: string, detail: Record<string, unknown>) => ({ t: 1, type, detail }) as unknown as LabEvent;
    const step = PRACTICALS.std.steps[4][1];
    expect(step(stepContext({}, [e("volflask-topup", { offsetCm3: 0.03, spoiled: false })], 0))).toBe(true);
    expect(step(stepContext({}, [e("volflask-topup", { offsetCm3: -0.4, spoiled: false })], 0))).toBe(false);
    expect(step(stepContext({}, [e("volflask-topup", { offsetCm3: 0.2, spoiled: true })], 0))).toBe(false);
    const weigh = PRACTICALS.std.steps[2][1];
    expect(weigh(stepContext({}, [e("weigh", { item: "oxs", reading: "3.12 g" })], 0))).toBe(true);
    expect(weigh(stepContext({}, [e("weigh", { item: "oxs", reading: "2.40 g" })], 0))).toBe(false);
  });

  it("has() follows collecting and returning", () => {
    const ev = (type: string, item: string, t: number) => ({ t, type, detail: { item } }) as unknown as LabEvent;
    const events = [ev("take-apparatus", "beaker250", 1)];
    expect(stepContext({}, events, 0).has("beaker250")).toBe(true);
    expect(stepContext({}, [...events, ev("return-apparatus", "beaker250", 2)], 0).has("beaker250")).toBe(false);
    expect(stepContext({}, events, 0).has("conical")).toBe(false);
  });
});
