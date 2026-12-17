import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildFurniture } from "../src/scene/furniture";
import { BENCH_TOP, FUME_CUPBOARDS, ISLANDS } from "../src/scene/layout";

// The furniture paints its labels and louvres on canvases. Tests run without a DOM, so give it a
// stand-in canvas whose 2D context accepts every call and draws nothing.
if (typeof document === "undefined") {
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, k) =>
      k === "measureText"
        ? () => ({ width: 0 })
        : k === "createLinearGradient" || k === "createRadialGradient"
          ? () => ({ addColorStop: () => undefined })
          : () => undefined,
    set: () => true,
  });
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }),
  };
}
const f = buildFurniture();
const meshes: THREE.Mesh[] = [];
f.group.updateMatrixWorld(true);
f.group.traverse((o) => {
  if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
});

describe("Stage 3 furniture", () => {
  it("draws in a few merged batches, with only the fume-cupboard glass transparent", () => {
    const batched = meshes.filter((m) => m.name.startsWith("furniture:"));
    expect(batched.length).toBeGreaterThan(10);
    expect(batched.length).toBeLessThanOrEqual(26);
    const transparent = meshes.filter((m) => (m.material as THREE.Material).transparent);
    expect(transparent.map((m) => m.name)).toEqual(["furniture:glass"]);
  });

  it("stools are instanced: two at each side of every island", () => {
    const stools = meshes.filter((m) => (m as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh[];
    // seat, black plastic parts, chrome, polished-aluminium base
    expect(stools.length).toBe(4);
    for (const s of stools) expect(s.count).toBe(ISLANDS.length * 4);
  });

  it("keeps one tap target per fume cupboard, carrying the same info key as before", () => {
    expect(f.fumeTargets.length).toBe(FUME_CUPBOARDS.length);
    FUME_CUPBOARDS.forEach((fc, i) => {
      const t = f.fumeTargets[i];
      expect(t.userData.info).toBe("fume");
      expect(t.position.x).toBeCloseTo(fc.cx);
      expect(t.position.z).toBeCloseTo(fc.cz);
      const hit = t.children[0] as THREE.Mesh;
      expect((hit.material as THREE.MeshBasicMaterial).visible).toBe(false);
    });
  });

  it("worktops sit at bench height and nothing rises past the media ceiling's air beam (2.88 m)", () => {
    const top = meshes.find((m) => m.name === "furniture:top")!;
    top.geometry.computeBoundingBox();
    expect(top.geometry.boundingBox!.max.y).toBeCloseTo(BENCH_TOP + 0.1, 3);
    for (const m of meshes) {
      const b = new THREE.Box3().setFromObject(m);
      expect(b.max.y, m.name).toBeLessThanOrEqual(2.88);
      expect(b.min.y, m.name).toBeGreaterThanOrEqual(-1e-6);
    }
  });

  it("every island keeps its footprint (worktop edges on the layout rectangle)", () => {
    const top = meshes.find((m) => m.name === "furniture:top")!;
    const pos = top.geometry.getAttribute("position");
    for (const isl of ISLANDS) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        if (Math.abs(z - isl.cz) <= isl.d / 2 + 1e-6 && Math.abs(x - isl.cx) <= isl.w / 2 + 1e-6) {
          lo = Math.min(lo, x);
          hi = Math.max(hi, x);
        }
      }
      expect(lo).toBeCloseTo(isl.cx - isl.w / 2, 5);
      expect(hi).toBeCloseTo(isl.cx + isl.w / 2, 5);
    }
  });

  it("each island spine has a service drop that reaches the media ceiling over that island", () => {
    const steel = meshes.find((m) => m.name === "furniture:steel")!;
    const pos = steel.geometry.getAttribute("position");
    for (const isl of ISLANDS) {
      let top = 0;
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getX(i) - isl.cx) < isl.w / 2 && Math.abs(pos.getZ(i) - isl.cz) < 0.06) top = Math.max(top, pos.getY(i));
      }
      expect(top).toBeCloseTo(2.875, 3);
    }
  });

  it("disposes cleanly", () => {
    const g = buildFurniture();
    expect(() => g.dispose()).not.toThrow();
  });
});
