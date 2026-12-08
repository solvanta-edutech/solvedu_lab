import { describe, expect, it } from "vitest";
import itemsJson from "../src/data/items.json";
import { isFlammable, withInventory } from "../src/data/inventory";
import type { Item } from "../src/engine/types";
import webInventory from "../src/data/chemicals_inventory.json";
import appInventory from "../app/assets/chemicals/chemicals_inventory.json";

const items = withInventory(itemsJson as Item[]);
const item = (id: string) => items.find((i) => i.id === id)!;

describe("flame rule (P210) is driven by the GHS label", () => {
  it("the rule covers flammable liquids (phenolphthalein, universal indicator), not magnesium ribbon", () => {
    expect(items.filter(isFlammable).map((i) => i.id).sort()).toEqual(["phth", "univ"]);
    expect(item("mg").hazard).toMatch(/^Danger: Flammable solid/);
    expect(isFlammable(item("mg"))).toBe(false);
  });
  it("hazard lines come from the inventory label", () => {
    expect(item("phth").hazard).toMatch(/^Danger: Highly flammable/);
    expect(item("hcl01").hazard).toBe("Warning: May be corrosive to metals.");
    expect(item("mo").hazard).toBeUndefined();
    expect(item("naoh").hazard).toBe("Danger: May be corrosive to metals. Causes severe skin burns and eye damage.");
    expect(item("hcl").hazard).toBe("Warning: May be corrosive to metals.");
    expect(item("cuso4").hazard).toBe("Warning: Very toxic to aquatic life with long lasting effects.");
    expect(item("caco3").hazard).toBeUndefined();
  });
});

describe("web and app share one inventory", () => {
  it("the Flutter app bundles the same chemicals_inventory.json", () => {
    expect(appInventory).toEqual(webInventory);
  });
});
