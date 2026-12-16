import { describe, expect, it } from "vitest";
import { blocked, findPath, hits, type Rect } from "../src/scene/collide";
import {
  BACK_WALL_FACE,
  colliders,
  DESKS,
  DOORS,
  doorLeaves,
  FUME_CUPBOARDS,
  ISLANDS,
  MY_BENCH,
  PARTITION,
  PERIMETER,
  PLAYER_R,
  ROOF,
  ROOM_CEILING,
  roomAt,
  SPOTS,
  STATIONS,
  STOCK_UNITS,
  STORE_UNITS,
  WINDOWS,
} from "../src/scene/layout";

const boxes = colliders();
const overlaps = (a: Rect, b: Rect) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;

describe("Stage 2 building shell", () => {
  it("walls and the glass partition block movement except at open doors", () => {
    // Glass partition between the main lab and the instrument room
    for (const x of [-6, -3, 3, 6]) expect(blocked(x, PARTITION.at, PLAYER_R, boxes), `glass at x ${x}`).toBe(true);
    expect(blocked(0, PARTITION.at, PLAYER_R, boxes)).toBe(false);
    // Side-room walls either side of their doors
    expect(blocked(-8, -3, PLAYER_R, boxes)).toBe(true);
    expect(blocked(-8, -0.1, PLAYER_R, boxes)).toBe(false);
    expect(blocked(8, -3, PLAYER_R, boxes)).toBe(true);
    expect(blocked(8, -0.1, PLAYER_R, boxes)).toBe(false);
  });

  it("the main entrance is a closed door: solid, not a way out of the building", () => {
    const e = DOORS.find((d) => d.id === "entrance")!;
    expect(e.open).toBe(false);
    expect(blocked(-8, (e.from + e.to) / 2, PLAYER_R, boxes)).toBe(true);
  });

  it("windows never open a gap in the walls", () => {
    for (const w of WINDOWS) {
      const mid = (w.from + w.to) / 2;
      const [x, z] = w.axis === "z" ? [w.at, mid] : [mid, w.at];
      expect(blocked(x, z, PLAYER_R, boxes), w.id).toBe(true);
      expect(w.sill).toBeLessThan(w.head);
    }
  });

  it("every window fits under the ceilings of the rooms on both sides of it", () => {
    for (const w of WINDOWS) {
      const mid = (w.from + w.to) / 2;
      const inside = w.axis === "z" ? roomAt(w.at + (w.at < 0 ? 0.1 : -0.1), mid) : roomAt(mid, w.at + (w.at < 0 ? 0.1 : -0.1));
      expect(inside, w.id).toBeDefined();
      expect(w.head, w.id).toBeLessThanOrEqual(ROOM_CEILING[inside!.id]);
      if (w.interior) {
        const other = roomAt(w.at + (w.at < 0 ? -0.3 : 0.3), mid)!;
        expect(w.head, w.id).toBeLessThanOrEqual(ROOM_CEILING[other.id]);
      }
    }
    expect(Math.max(...Object.values(ROOM_CEILING))).toBeLessThanOrEqual(ROOF);
  });

  it("held-open door leaves flank their doorways without narrowing them", () => {
    const leaves = doorLeaves();
    expect(leaves.length).toBe(4);
    for (const d of DOORS.filter((x) => x.open && x.axis === "z")) {
      // The full opening stays clear for a learner of PLAYER_R (0.3 m).
      for (const z of [d.from + PLAYER_R + 0.02, (d.from + d.to) / 2, d.to - PLAYER_R - 0.02]) {
        for (const x of [d.at - 0.6, d.at, d.at + 0.6]) expect(blocked(x, z, PLAYER_R, boxes), `${d.id} at ${x},${z}`).toBe(false);
      }
    }
  });

  it("door leaves stand clear of every piece of furniture and every standing spot", () => {
    const furniture: Rect[] = [];
    const r = (c: { cx: number; cz: number; w: number; d: number }) => ({ minX: c.cx - c.w / 2, maxX: c.cx + c.w / 2, minZ: c.cz - c.d / 2, maxZ: c.cz + c.d / 2 });
    for (const f of [MY_BENCH, ...ISLANDS, ...FUME_CUPBOARDS, ...DESKS, ...STOCK_UNITS, ...STORE_UNITS, ...STATIONS]) furniture.push(r(f));
    for (const p of PERIMETER) furniture.push({ minX: p.x0, maxX: p.x1, minZ: p.z0, maxZ: p.z1 });
    for (const leaf of doorLeaves()) {
      for (const f of furniture) expect(overlaps(leaf, f)).toBe(false);
      for (const s of SPOTS) expect(hits(s.x, s.z, PLAYER_R, leaf), s.id).toBe(false);
    }
  });

  it("nothing in the main lab or the side rooms stands inside the back wall", () => {
    for (const f of [MY_BENCH, ...FUME_CUPBOARDS, ...STOCK_UNITS, ...STORE_UNITS]) {
      expect(f.cz - f.d / 2, JSON.stringify(f)).toBeGreaterThanOrEqual(BACK_WALL_FACE - 1e-9);
    }
  });

  it("perimeter benches sit against a wall, inside the main lab, and leave every standing spot clear", () => {
    for (const p of PERIMETER) {
      expect(p.x0 < p.x1 && p.z0 < p.z1, p.id).toBe(true);
      const touchesWall = Math.abs(p.z0 - BACK_WALL_FACE) < 1e-9 || p.x0 === -8 || p.x1 === 8;
      expect(touchesWall, p.id).toBe(true);
      expect(p.x0 >= -8 && p.x1 <= 8 && p.z0 >= BACK_WALL_FACE - 1e-9 && p.z1 <= 6, p.id).toBe(true);
      for (const s of SPOTS) expect(hits(s.x, s.z, PLAYER_R, { minX: p.x0, maxX: p.x1, minZ: p.z0, maxZ: p.z1 }), `${p.id} vs ${s.id}`).toBe(false);
    }
  });

  it("a learner can walk from the bench into every room and back, and is never trapped", () => {
    const start = SPOTS.find((s) => s.id === "bench")!;
    for (const s of SPOTS) {
      const there = findPath(start.x, start.z, s.x, s.z, PLAYER_R, boxes);
      expect(there, `to ${s.id}`).not.toBeNull();
      const back = findPath(s.x, s.z, start.x, start.z, PLAYER_R, boxes);
      expect(back, `back from ${s.id}`).not.toBeNull();
    }
  });
});
