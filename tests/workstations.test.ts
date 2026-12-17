import { describe, expect, it } from "vitest";
import { blocked, findPath } from "../src/scene/collide";
import { BENCH_TOP, colliders, ISLANDS, PLAYER_R, SPOTS } from "../src/scene/layout";
import {
  buildWorkstations,
  categoryOf,
  circleHitsRect,
  facingYaw,
  HAND_KIT,
  SHARED_EQUIPMENT,
  footprintsOverlap,
  type Footprint,
  WORKSTATION_EQUIPMENT,
  localToRoot,
  localToWorld,
  rootToLocal,
  rotate,
  WorkstationManager,
  worldToLocal,
  type P2,
  type SpotKind,
} from "../src/scene/workstations";

const defs = buildWorkstations();
const fresh = () => new WorkstationManager(buildWorkstations());
const near = (a: P2, b: P2, eps = 1e-9) => Math.abs(a.x - b.x) < eps && Math.abs(a.z - b.z) < eps;

describe("workstation registration", () => {
  it("registers the wall bench and both sides of every island in the scene", () => {
    expect(defs.length).toBe(1 + ISLANDS.length * 2);
    expect(defs.filter((d) => d.kind === "island").length).toBe(ISLANDS.length * 2);
    for (let i = 1; i <= ISLANDS.length; i++) {
      for (const side of ["A", "B"]) expect(defs.some((d) => d.island === i && d.side === side)).toBe(true);
    }
  });

  it("gives every workstation a unique, stable id and name", () => {
    const ids = defs.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(defs.map((d) => d.name)).size).toBe(defs.length);
    expect(ids).toEqual(buildWorkstations().map((d) => d.id)); // stable across builds
    expect(ids).toContain("bench-wall-01");
    expect(ids).toContain("bench-island-1a");
    expect(ids).toContain("bench-island-4b");
  });

  it("refuses duplicate ids", () => {
    expect(() => new WorkstationManager([defs[0], { ...defs[1], id: defs[0].id }])).toThrow(/Duplicate/);
  });

  it("each island side sits on its island, at worktop height, and has a usable surface", () => {
    for (const d of defs.filter((x) => x.kind === "island")) {
      const isl = ISLANDS[d.island! - 1];
      expect(d.world.y).toBe(BENCH_TOP);
      // The whole surface lies on the island's worktop, on its own side of the spine
      for (const [x, z] of [
        [d.surface.minX, d.surface.minZ],
        [d.surface.maxX, d.surface.minZ],
        [d.surface.minX, d.surface.maxZ],
        [d.surface.maxX, d.surface.maxZ],
      ]) {
        const w = localToWorld(d, { x, z });
        expect(Math.abs(w.x - isl.cx)).toBeLessThanOrEqual(isl.w / 2);
        expect(Math.abs(w.z - isl.cz)).toBeLessThanOrEqual(isl.d / 2);
        expect(Math.sign(w.z - isl.cz)).toBe(d.side === "A" ? 1 : -1);
      }
      expect(d.size.w).toBeGreaterThan(2.5);
      expect(d.size.d).toBeGreaterThan(0.5);
    }
  });
});

describe("independent placement areas", () => {
  it("no two workstation surfaces overlap", () => {
    // Sample each surface; every sample belongs to exactly that workstation.
    const m = fresh();
    for (const d of defs) {
      for (let i = 0; i <= 8; i++) {
        for (let j = 0; j <= 4; j++) {
          const inset = 1e-6;
          const p = {
            x: d.surface.minX + inset + ((d.surface.maxX - d.surface.minX - 2 * inset) * i) / 8,
            z: d.surface.minZ + inset + ((d.surface.maxZ - d.surface.minZ - 2 * inset) * j) / 4,
          };
          const owners = defs.filter((o) => {
            const q = rootToLocal(o, localToRoot(d, p));
            return q.x >= o.surface.minX - 1e-9 && q.x <= o.surface.maxX + 1e-9 && q.z >= o.surface.minZ - 1e-9 && q.z <= o.surface.maxZ + 1e-9;
          });
          expect(owners.map((o) => o.id)).toEqual([d.id]);
          expect(m.wsAtRoot(localToRoot(d, p))).toBe(d.id);
        }
      }
    }
  });

  it("an object on one bench does not occupy space on another", () => {
    const m = fresh();
    expect(m.place("beaker", "bench-island-1a", { x: 0, z: 0 }, 0.47).ok).toBe(true);
    // The same local spot on every other bench is still free
    for (const d of defs) if (d.id !== "bench-island-1a") expect(m.check(d.id, { x: 0, z: 0 }, 0.47)).toBeNull();
    expect(m.check("bench-island-1a", { x: 0.2, z: 0 }, 0.47)?.reason).toBe("occupied");
  });

  it("cannot place outside a workstation's surface, or in its sink", () => {
    const m = fresh();
    for (const d of defs) {
      expect(m.place("x", d.id, { x: d.surface.maxX + 0.5, z: 0 }, 0.3)).toMatchObject({ ok: false, reason: "outside" });
      expect(m.place("x", d.id, { x: 0, z: d.surface.maxZ - 0.1 }, 0.3)).toMatchObject({ ok: false, reason: "outside" });
      expect(m.stateOf("x")).toBe("away");
      for (const ex of d.exclusions) {
        const c = { x: (ex.minX + ex.maxX) / 2, z: Math.max(d.surface.minZ + 0.3, (ex.minZ + ex.maxZ) / 2) };
        expect(m.place("x", d.id, c, 0.25)).toMatchObject({ ok: false, reason: "excluded" });
      }
    }
  });

  it("every island side's sink exclusion is where the island's sink is", () => {
    for (const d of defs.filter((x) => x.kind === "island")) {
      const isl = ISLANDS[d.island! - 1];
      const sink = localToWorld(d, d.layout.sink);
      expect(sink.x).toBeCloseTo(isl.cx + Math.sign(isl.cx) * 1.1, 6);
      expect(sink.z).toBeCloseTo(isl.cz, 6);
      expect(d.exclusions.length).toBe(1);
      const ex = d.exclusions[0];
      expect(d.layout.sink.x).toBeGreaterThan(ex.minX);
      expect(d.layout.sink.x).toBeLessThan(ex.maxX);
    }
  });

  it("the wall bench keeps the original bench layout (every home spot on its surface)", () => {
    const wall = defs.find((d) => d.kind === "wall")!;
    for (const p of [...Object.values(wall.layout.spots), ...wall.layout.tray, ...Object.values(wall.layout.toolRest)]) {
      expect(p.x >= wall.surface.minX && p.x <= wall.surface.maxX && p.z >= wall.surface.minZ && p.z <= wall.surface.maxZ).toBe(true);
    }
    expect(wall.layout.spots.rig).toEqual({ x: -2.75, z: 0.45 });
    expect(wall.layout.spots.beaker).toEqual({ x: 0, z: 0.55 });
  });

  it("every island side's home spots and tray fit its surface without overlapping", () => {
    const R: Record<SpotKind, Footprint> = { beaker: 0.47, rig: 0.6, hotplate: 0.52, burner: 0.5, bath: 0.78, rack: { hw: 0.5, hd: 0.17 }, toolTile: 0.3 };
    for (const d of defs.filter((x) => x.kind === "island")) {
      const m = new WorkstationManager(buildWorkstations());
      for (const [k, p] of Object.entries(d.layout.spots) as [SpotKind, P2][]) {
        const res = m.place(`spot-${k}`, d.id, p, R[k]);
        expect(res.ok, `${d.id} ${k}: ${"message" in res ? res.message : ""}`).toBe(true);
      }
      d.layout.tray.forEach((p, i) => {
        const res = m.place(`bottle${i}`, d.id, p, 0.2);
        expect(res.ok, `${d.id} tray ${i}`).toBe(true);
      });
    }
  });
});

describe("coordinate frames", () => {
  it("local and root frames round-trip for every workstation", () => {
    for (const d of defs) {
      for (const p of [
        { x: 0, z: 0 },
        { x: 1.7, z: -0.6 },
        { x: -4.2, z: 1.1 },
      ]) {
        expect(near(rootToLocal(d, localToRoot(d, p)), p)).toBe(true);
        expect(near(worldToLocal(d, localToWorld(d, p)), p, 1e-9)).toBe(true);
      }
    }
  });

  it("rotated (far-side) workstations map local axes correctly", () => {
    // Local +z points at the learner; on side B the learner stands on the -z side of the island.
    for (const d of defs.filter((x) => x.kind === "island")) {
      const o = localToWorld(d, { x: 0, z: 0 });
      const towards = localToWorld(d, { x: 0, z: 4 });
      const right = localToWorld(d, { x: 4, z: 0 });
      if (d.side === "A") {
        expect(towards.z).toBeGreaterThan(o.z);
        expect(right.x).toBeGreaterThan(o.x);
      } else {
        expect(towards.z).toBeLessThan(o.z);
        expect(right.x).toBeLessThan(o.x); // the learner's right is world -x on the far side
      }
    }
    expect(rotate({ x: 1, z: 0 }, Math.PI).x).toBeCloseTo(-1);
    expect(rotate({ x: 0, z: 1 }, Math.PI / 2).x).toBeCloseTo(1);
  });

  it("the wall bench frame is the bench scene's own frame (no change for existing layouts)", () => {
    const wall = defs.find((d) => d.id === "bench-wall-01")!;
    expect(wall.origin).toEqual({ x: 0, z: 0 });
    expect(wall.yaw).toBe(0);
    expect(localToRoot(wall, { x: -2.75, z: 0.45 })).toEqual({ x: -2.75, z: 0.45 });
  });

  it("the same local spot lands in a different world place on each bench", () => {
    const pts = defs.map((d) => localToWorld(d, { x: 0, z: 0 }));
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) expect(Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z)).toBeGreaterThan(0.5);
  });

  it("footprints: circles and local rectangles overlap correctly", () => {
    const box = { hw: 0.5, hd: 0.15 };
    expect(footprintsOverlap({ x: 0, z: 0 }, box, { x: 0.9, z: 0 }, 0.45)).toBe(true);
    expect(footprintsOverlap({ x: 0, z: 0 }, box, { x: 0.96, z: 0 }, 0.45)).toBe(false);
    expect(footprintsOverlap({ x: 0, z: 0 }, box, { x: 0, z: 0.4 }, box)).toBe(false);
    expect(footprintsOverlap({ x: 0, z: 0 }, box, { x: 0.9, z: 0.2 }, box)).toBe(true);
    // A thin rack fits against the back edge where a circle of the same length would not
    const m = fresh();
    const d = defs.find((x) => x.id === "bench-island-2b")!;
    const at = { x: 0, z: d.surface.minZ + 0.16 };
    expect(m.check(d.id, at, box)).toBeNull();
    expect(m.check(d.id, at, 0.5)?.reason).toBe("outside");
    m.assign("rack", d.id, at, box);
    expect(m.check(d.id, { x: 0, z: at.z + 0.4 }, 0.2)).toBeNull();
    expect(m.check(d.id, { x: 0.3, z: at.z + 0.2 }, 0.2)?.reason).toBe("occupied");
  });

  it("circleHitsRect", () => {
    const r = { minX: 0, maxX: 1, minZ: 0, maxZ: 1 };
    expect(circleHitsRect({ x: 1.2, z: 0.5 }, 0.3, r)).toBe(true);
    expect(circleHitsRect({ x: 1.4, z: 0.5 }, 0.3, r)).toBe(false);
  });
});

describe("accessibility and active workstation", () => {
  it("every workstation can become active, and changes are reported", () => {
    const m = fresh();
    const seen: string[] = [];
    m.onActiveChange((d, why) => seen.push(`${d.id}:${why}`));
    for (const d of defs) {
      expect(m.setActive(d.id)).toBe(true);
      expect(m.active).toBe(d.id);
      expect(m.activeDef.name).toBe(d.name);
    }
    expect(seen.length).toBe(defs.length - 1); // the first was already active
    expect(m.setActive("bench-nowhere")).toBe(false);
  });

  it("the learner can move between benches repeatedly", () => {
    const m = fresh();
    for (let k = 0; k < 5; k++) {
      for (const id of ["bench-island-1a", "bench-island-2a", "bench-wall-01", "bench-island-3b"]) {
        m.setActive(id, "explicit");
        expect(m.active).toBe(id);
      }
    }
  });

  it("standing at a bench and facing it makes it the candidate, from both sides of every island", () => {
    const m = fresh();
    for (const d of defs) {
      expect(m.candidateAt(d.stand.x, d.stand.z, d.stand.yaw), d.id).toBe(d.id);
      // Turned away from it: not that bench
      expect(m.candidateAt(d.stand.x, d.stand.z, d.stand.yaw + Math.PI)).not.toBe(d.id);
    }
  });

  it("between two islands, the bench the learner faces wins (not merely the nearest)", () => {
    const m = fresh();
    const a = defs.find((d) => d.id === "bench-island-1a")!;
    const b = defs.find((d) => d.id === "bench-island-3b")!;
    // ISLANDS 1 and 3 face each other across the same aisle when 1 is at the back and 3 at the front
    const isl1 = ISLANDS[0];
    const isl3 = ISLANDS[2];
    if (isl1.cx === isl3.cx && isl1.cz < isl3.cz) {
      const mid = { x: isl1.cx, z: (isl1.cz + isl1.d / 2 + isl3.cz - isl3.d / 2) / 2 };
      expect(m.candidateAt(mid.x, mid.z, a.yaw)).toBe(a.id);
      expect(m.candidateAt(mid.x, mid.z, b.yaw)).toBe(b.id);
    }
  });

  it("approaching switches only after a short dwell, and never while something is being handled", () => {
    const m = fresh();
    const d = defs.find((x) => x.id === "bench-island-2a")!;
    expect(m.updateProximity(d.stand.x, d.stand.z, d.stand.yaw, 0)).toBeNull();
    expect(m.updateProximity(d.stand.x, d.stand.z, d.stand.yaw, 0.3)).toBeNull();
    expect(m.updateProximity(d.stand.x, d.stand.z, d.stand.yaw, 0.7)).toBe(d.id);
    expect(m.active).toBe(d.id);
    // Carrying a beaker past another bench does not switch to it
    const e = defs.find((x) => x.id === "bench-island-4b")!;
    m.lock("carry:beaker");
    for (let t = 1; t < 4; t += 0.25) m.updateProximity(e.stand.x, e.stand.z, e.stand.yaw, t);
    expect(m.active).toBe(d.id);
    expect(m.setActive(e.id, "approach")).toBe(false);
    m.unlock("carry:beaker");
    m.updateProximity(e.stand.x, e.stand.z, e.stand.yaw, 5);
    m.updateProximity(e.stand.x, e.stand.z, e.stand.yaw, 6);
    expect(m.active).toBe(e.id);
  });

  it("every bench's standing spot is reachable on foot from the wall bench", () => {
    const cs = colliders();
    const start = SPOTS.find((s) => s.id === "bench")!;
    for (const d of defs) {
      expect(blocked(d.stand.x, d.stand.z, PLAYER_R, cs), `${d.id} stand is clear`).toBe(false);
      const path = findPath(start.x, start.z, d.stand.x, d.stand.z, PLAYER_R, cs);
      expect(path, `path to ${d.id}`).not.toBeNull();
    }
  });
});

describe("object ownership", () => {
  it("equipment can be placed on any bench", () => {
    const m = fresh();
    for (const d of defs) {
      const res = m.place(`beaker-${d.id}`, d.id, d.layout.spots.beaker, 0.47);
      expect(res.ok, d.id).toBe(true);
      expect(m.ownerOf(`beaker-${d.id}`)).toBe(d.id);
      expect(m.objectsOn(d.id)).toEqual([`beaker-${d.id}`]);
    }
  });

  it("an object belongs to one bench at a time; moving it updates both benches", () => {
    const m = fresh();
    m.place("hotplate", "bench-island-1a", { x: -3, z: 0.5 }, 0.52);
    expect(m.objectsOn("bench-island-1a")).toEqual(["hotplate"]);
    const res = m.place("hotplate", "bench-island-2b", { x: 1, z: 0.2 }, 0.52);
    expect(res.ok).toBe(true);
    expect(m.objectsOn("bench-island-1a")).toEqual([]);
    expect(m.objectsOn("bench-island-2b")).toEqual(["hotplate"]);
    expect(m.ownerOf("hotplate")).toBe("bench-island-2b");
    const owners = defs.filter((d) => m.objectsOn(d.id).includes("hotplate"));
    expect(owners.length).toBe(1);
  });

  it("a failed placement leaves the object where it was (never lost)", () => {
    const m = fresh();
    m.place("bath", "bench-island-3a", { x: 0, z: 0 }, 0.78);
    m.place("beaker", "bench-island-1a", { x: 0, z: 0 }, 0.47);
    // No room: the bath is in the way
    const bad = m.place("beaker", "bench-island-3a", { x: 0.3, z: 0 }, 0.47);
    expect(bad.ok).toBe(false);
    expect(m.ownerOf("beaker")).toBe("bench-island-1a");
    expect(m.occupant("beaker")).toMatchObject({ x: 0, z: 0 });
    // Held, then refused: still held, not dropped
    m.hold("beaker");
    expect(m.stateOf("beaker")).toBe("held");
    expect(m.place("beaker", "bench-island-3a", { x: 0.3, z: 0 }, 0.47).ok).toBe(false);
    expect(m.stateOf("beaker")).toBe("held");
    expect(m.objectsOn("bench-island-1a")).toEqual([]);
  });

  it("finds the nearest free spot, or reports a full bench", () => {
    const m = fresh();
    const d = defs.find((x) => x.id === "bench-island-2a")!;
    m.place("bath", d.id, { x: 0, z: 0 }, 0.78);
    const p = m.findFreeSpot(d.id, { x: 0, z: 0 }, 0.47, ["beaker"])!;
    expect(p).not.toBeNull();
    expect(m.check(d.id, p, 0.47)).toBeNull();
    expect(Math.hypot(p.x, p.z)).toBeGreaterThanOrEqual(0.78 + 0.47 - 1e-9);
    // Fill the bench with big things until nothing fits
    let k = 0;
    for (;;) {
      const q = m.findFreeSpot(d.id, { x: 0, z: 0 }, 0.6);
      if (!q) break;
      m.place(`filler${k++}`, d.id, q, 0.6);
      if (k > 200) throw new Error("never filled");
    }
    expect(m.findFreeSpot(d.id, { x: 0, z: 0 }, 0.6)).toBeNull();
  });
});

describe("state preservation", () => {
  it("leaving a bench keeps its arrangement; returning finds it unchanged", () => {
    const m = fresh();
    m.setActive("bench-island-1a");
    m.place("beaker", "bench-island-1a", { x: -0.75, z: 0.3 }, 0.47, 0);
    m.place("rig", "bench-island-1a", { x: -5, z: -0.1 }, 0.45, 0);
    const before = m.arrangement("bench-island-1a");
    // Go and work at bench 2B, put things there, come back
    m.setActive("bench-island-2b", "approach");
    m.place("hotplate", "bench-island-2b", { x: -3.3, z: 0.55 }, 0.52);
    m.place("bath", "bench-island-2b", { x: 2.75, z: 0.3 }, 0.78);
    m.setActive("bench-wall-01", "explicit");
    m.setActive("bench-island-1a", "approach");
    expect(m.arrangement("bench-island-1a")).toEqual(before);
    expect(m.arrangement("bench-island-2b").map((o) => o.id)).toEqual(["bath", "hotplate"]);
  });

  it("switching benches never moves, copies or removes objects", () => {
    const m = fresh();
    m.place("beaker", "bench-island-1a", { x: 0, z: 0 }, 0.47);
    m.place("flask-rig", "bench-island-4a", { x: -5, z: 0 }, 0.45);
    const snap = defs.map((d) => m.arrangement(d.id));
    for (let k = 0; k < 20; k++) m.setActive(defs[k % defs.length].id, k % 2 ? "approach" : "explicit");
    expect(defs.map((d) => m.arrangement(d.id))).toEqual(snap);
    const all = defs.flatMap((d) => m.objectsOn(d.id));
    expect(all.sort()).toEqual(["beaker", "flask-rig"]);
  });

  it("status lists every bench with its object count", () => {
    const m = fresh();
    m.place("beaker", "bench-island-1a", { x: 0, z: 0 }, 0.47);
    const st = m.status();
    expect(st.length).toBe(defs.length);
    expect(st.find((s) => s.id === "bench-island-1a")!.objects).toBe(1);
    expect(st.filter((s) => s.active).length).toBe(1);
  });
});

describe("equipment ownership categories (Stage 4A correction)", () => {
  it("every piece of equipment has exactly one category", () => {
    for (const id of SHARED_EQUIPMENT) expect(categoryOf(id)).toBe("shared");
    for (const id of HAND_KIT) expect(categoryOf(id)).toBe("learner");
    for (const id of WORKSTATION_EQUIPMENT) expect(categoryOf(id)).toBe("workstation");
    expect(categoryOf("stock:hclc")).toBe("workstation");
    const all = [...SHARED_EQUIPMENT, ...HAND_KIT, ...WORKSTATION_EQUIPMENT];
    expect(new Set(all).size).toBe(all.length);
  });

  it("shared resources belong to the wall bench and cannot be set out on an island", () => {
    const m = fresh();
    m.addFixture("balance", { x: 1.95, z: -0.85 }, 0.45);
    m.addFixture("volflask", { x: 1.05, z: -0.5 }, 0.25);
    m.addFixture("waste", { x: -2.72, z: -0.45 }, 0.35);
    m.addFixture("shelf-reagents", { x: 0, z: -1.4 }, 0);
    for (const id of SHARED_EQUIPMENT) {
      expect(m.ownerOf(id)).toBe("bench-wall-01");
      for (const d of defs) expect(m.place(id, d.id, d.layout.spots.beaker, 0.3)).toMatchObject({ ok: false, reason: "not-movable" });
      expect(m.ownerOf(id)).toBe("bench-wall-01");
    }
    // Nothing shared is ever recorded on an island
    for (const d of defs.filter((x) => x.kind === "island")) expect(m.fixturesOn(d.id)).toEqual([]);
    expect(m.fixturesOn("bench-wall-01").sort()).toEqual([...SHARED_EQUIPMENT].sort());
    // They take up room on the wall bench
    expect(m.check("bench-wall-01", { x: 1.95, z: -0.85 }, 0.3)?.reason).toBe("occupied");
    expect(() => m.addFixture("beaker", { x: 0, z: 0 }, 0.4)).toThrow();
  });

  it("the hand kit belongs to the learner: one set, laid out where the learner works, never owned by a bench", () => {
    const m = fresh();
    for (const id of ["tool-tile", "spatula", "forceps", "marker", "splints", "pipette25", "cyl50"]) m.setKitItem(id, true);
    const kit = m.kitItems.sort();
    for (const id of ["bench-island-1a", "bench-island-3b", "bench-wall-01", "bench-island-4a"]) {
      m.setActive(id, "approach");
      expect(m.kitLaidOutAt).toBe(id);
      expect(m.kitItems.sort()).toEqual(kit); // the same items, no copies
      for (const d of defs) for (const t of kit) expect(m.objectsOn(d.id)).not.toContain(t);
    }
    // Using a tool at a bench does not make it that bench's
    expect(m.place("spatula", "bench-island-1a", { x: 0, z: 0 }, 0.1)).toMatchObject({ ok: false, reason: "not-movable" });
    m.assign("spatula", "bench-island-1a", { x: 0, z: 0 }, 0.1);
    expect(m.ownerOf("spatula")).toBeNull();
    expect(() => m.setKitItem("beaker", true)).toThrow();
    m.setKitItem("cyl50", false);
    expect(m.kitItems).not.toContain("cyl50");
  });

  it("an assembled set-up stays at its bench while the learner and the hand kit move on", () => {
    const m = fresh();
    m.setKitItem("spatula", true);
    m.setActive("bench-island-2a");
    m.place("rig", "bench-island-2a", { x: -5, z: -0.1 }, 0.6);
    m.place("beaker", "bench-island-2a", { x: -0.75, z: 0.3 }, 0.47);
    const setup = m.arrangement("bench-island-2a");
    m.setActive("bench-island-4b", "explicit");
    expect(m.kitLaidOutAt).toBe("bench-island-4b");
    m.setActive("bench-island-2a", "approach");
    expect(m.arrangement("bench-island-2a")).toEqual(setup);
  });
});

describe("equipment orientation (Stage 4A correction)", () => {
  it("each bench's equipment faces the learner's working position, worked out from its world frame", () => {
    for (const d of defs) {
      const yaw = facingYaw(d);
      const front = rotate({ x: 0, z: 1 }, yaw); // where an object's front (local +z) points
      const o = localToWorld(d, { x: 0, z: 0 });
      const toLearner = { x: d.stand.x - o.x, z: d.stand.z - o.z };
      const len = Math.hypot(toLearner.x, toLearner.z);
      expect((front.x * toLearner.x + front.z * toLearner.z) / len, d.id).toBeGreaterThan(0.99);
    }
  });

  it("near-side and far-side benches face opposite ways; no single rotation fits all", () => {
    const yaw = (id: string) => facingYaw(defs.find((d) => d.id === id)!);
    for (let n = 1; n <= ISLANDS.length; n++) {
      const a = yaw(`bench-island-${n}a`);
      const b = yaw(`bench-island-${n}b`);
      expect(Math.abs(Math.cos(a - b) + 1)).toBeLessThan(1e-9);
    }
    expect(new Set(defs.map((d) => Math.round(Math.cos(facingYaw(d))))).size).toBe(2);
  });

  it("an assembled stand turned to face the learner keeps its parts' relative arrangement", () => {
    // The flask, burette and clamp are positioned in the stand's own frame; turning the stand
    // turns them together: distances between parts are unchanged.
    const parts = [
      { x: 0, z: 0 },
      { x: -0.07, z: -0.05 },
      { x: 0.03, z: 0.02 },
    ];
    for (const d of defs) {
      const yaw = facingYaw(d);
      const turned = parts.map((p) => rotate(p, yaw));
      for (let i = 0; i < parts.length; i++)
        for (let j = i + 1; j < parts.length; j++)
          expect(Math.hypot(turned[i].x - turned[j].x, turned[i].z - turned[j].z)).toBeCloseTo(Math.hypot(parts[i].x - parts[j].x, parts[i].z - parts[j].z), 12);
      // The burette rod (behind the flask, local -z) stays on the far side from the learner
      const rod = rotate({ x: 0, z: -0.05 }, yaw);
      const front = rotate({ x: 0, z: 1 }, yaw);
      expect(rod.x * front.x + rod.z * front.z).toBeLessThan(0);
    }
  });
});
