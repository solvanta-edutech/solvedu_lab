import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import inventory from "../src/data/chemicals_inventory.json";
import { LoadQueue, pixelsAcross, SMALL_PX, wantFull } from "../src/scene/label-images";

describe("what is fetched first", () => {
  it("takes the nearest first, a few at a time, and goes on after a failure", async () => {
    const order: string[] = [];
    let running = 0;
    let most = 0;
    const q = new LoadQueue(2);
    const job = (name: string, far: number, fails = false) =>
      q.add(
        () => far,
        async () => {
          order.push(name);
          most = Math.max(most, ++running);
          await Promise.resolve();
          running--;
          if (fails) throw new Error("no such file");
        },
      );
    job("far", 9);
    job("near", 1, true);
    job("middle", 4);
    job("very far", 20);
    q.start();
    await new Promise((r) => setTimeout(r, 0));
    expect(order).toEqual(["near", "middle", "far", "very far"]);
    expect(most).toBe(2);
  });
});

describe("which labels are shown in full", () => {
  it("only those that cover more pixels than the small picture has, and never too many", () => {
    const across = new Map([["a", SMALL_PX * 3], ["b", SMALL_PX * 0.5], ["c", SMALL_PX * 1.5], ["d", SMALL_PX * 2]]);
    expect(wantFull(across, null, 2)).toEqual(["a", "d"]);
    expect(wantFull(across, null, 9)).toEqual(["a", "d", "c"]);
  });

  it("the one being read comes before all others, however small it still is", () => {
    const across = new Map([["a", SMALL_PX * 3], ["b", 10]]);
    expect(wantFull(across, "b", 1)).toEqual(["b"]);
  });

  it("a label at the bench's opening view is small, and one held close is not", () => {
    // 0.22 m round a 500 mL bottle, seen by a 46 degree lens on a 1440 pixel high screen.
    expect(pixelsAcross(0.22, 1.7, 46, 1440)).toBeLessThan(SMALL_PX);
    expect(pixelsAcross(0.22, 0.2, 46, 1440)).toBeGreaterThan(SMALL_PX);
  });
});

describe("web bottle models", () => {
  const records = (inventory as unknown as { chemicals: { chemical_id: string; asset_3d: { file: string; triangles: number }; label: { texture: string } }[] }).chemicals;
  it("each record has a light model with the triangles it should have, and a small label beside it", () => {
    const files = new Set(readdirSync("public/chemicals/models", { recursive: true }));
    for (const r of records) {
      const path = `public/chemicals/${r.asset_3d.file.replace(/\.glb$/, ".gltf.json")}`;
      const text = readFileSync(path, "utf8");
      expect(text.length, path).toBeLessThan(200_000);
      const g = JSON.parse(text);
      const tris = g.meshes.reduce((n: number, m: { primitives: { indices: number }[] }) => n + g.accessors[m.primitives[0].indices].count / 3, 0);
      expect(tris, path).toBe(r.asset_3d.triangles);
      expect(files.has(r.label.texture.replace("labels/", "").replace(".png", ".webp")), r.chemical_id).toBe(true);
    }
  });
});
