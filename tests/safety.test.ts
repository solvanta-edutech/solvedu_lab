import { describe, expect, it } from "vitest";
import itemsJson from "../src/data/items.json";
import { isFlammable, withInventory } from "../src/data/inventory";
import type { Item } from "../src/engine/types";
import webInventory from "../src/data/chemicals_batch1.json";
import appInventory from "../app/assets/chemicals/chemicals_batch1.json";

const items = withInventory(itemsJson as Item[]);
const item = (id: string) => items.find((i) => i.id === id)!;

describe("flame rule (P210) is driven by the GHS label", () => {
  it("only the phenolphthalein solution carries the flame pictogram in Batch 1", () => {
    expect(items.filter(isFlammable).map((i) => i.id)).toEqual(["phth"]);
  });
  it("hazard lines come from the inventory label", () => {
    expect(item("phth").hazard).toMatch(/^Danger: Highly flammable/);
    expect(item("hcl01").hazard).toBe("Warning: May be corrosive to metals.");
    expect(item("mo").hazard).toBeUndefined();
  });
});

describe("web and app share one inventory", () => {
  it("the Flutter app bundles the same chemicals_batch1.json", () => {
    expect(appInventory).toEqual(webInventory);
  });
});
