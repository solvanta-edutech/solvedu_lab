import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { bevelBox, plyBoard, resin } from "../src/scene/surfaces";
import { placeInTable } from "../src/scene/wallcharts";

describe("room surfaces", () => {
  it("a bevelled box keeps its outside size and faces outwards all over", () => {
    const g = bevelBox(2, 1, 3, 0.1);
    g.computeBoundingBox();
    const size = g.boundingBox!.getSize(new THREE.Vector3());
    expect(size.toArray().map((v) => +v.toFixed(6))).toEqual([2, 1, 3]);
    expect(g.index!.count / 3).toBe(44);
    const pos = g.getAttribute("position");
    const v = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, g.index!.getX(i));
    for (let t = 0; t < g.index!.count; t += 3) {
      const n = v(t + 1).sub(v(t)).cross(v(t + 2).sub(v(t)));
      expect(n.length()).toBeGreaterThan(0);
      expect(n.dot(v(t).add(v(t + 1)).add(v(t + 2)))).toBeGreaterThan(0);
    }
  });

  it("a board thinner than its bevels still closes", () => {
    const g = plyBoard(4, 0.01, 0.5, 0.02, 4, 0);
    g.computeBoundingBox();
    expect(g.boundingBox!.max.y).toBeCloseTo(0.005, 6);
  });

  it("each texture is made once", () => {
    expect(resin()).toBe(resin());
  });
});

describe("the periodic table chart", () => {
  it("puts every element in a place of its own, and familiar ones where they belong", () => {
    const all = Array.from({ length: 118 }, (_, i) => placeInTable(i + 1).join());
    expect(new Set(all).size).toBe(118);
    const known: [number, number, number][] = [
      [1, 1, 1],
      [2, 1, 18],
      [6, 2, 14],
      [11, 3, 1],
      [17, 3, 17],
      [26, 4, 8],
      [29, 4, 11],
      [35, 4, 17],
      [47, 5, 11],
      [56, 6, 2],
      [57, 8, 3],
      [72, 6, 4],
      [79, 6, 11],
      [82, 6, 14],
      [92, 9, 6],
      [118, 7, 18],
    ];
    for (const [z, row, col] of known) expect(placeInTable(z), String(z)).toEqual([row, col]);
  });
});
