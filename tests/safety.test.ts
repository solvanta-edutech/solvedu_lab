import { describe, expect, it } from "vitest";
import itemsJson from "../src/data/items.json";
import { isFlammable, propertyRows, recordFor, withInventory } from "../src/data/inventory";
import type { Item } from "../src/engine/types";
import webInventory from "../src/data/chemicals_inventory.json";
import appInventory from "../app/assets/chemicals/chemicals_inventory.json";

const items = withInventory(itemsJson as Item[]);
const item = (id: string) => items.find((i) => i.id === id)!;

describe("flame rule (P210) is driven by the GHS label", () => {
  it("the rule covers flammable liquids (phenolphthalein, universal indicator), not magnesium ribbon", () => {
    expect(items.filter(isFlammable).map((i) => i.id).sort()).toEqual(["acetone", "etac", "hexane", "kerosene", "phth", "univ"]);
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

describe("property values carry how far they can be trusted", () => {
  const status = (id: string, name: string) =>
    propertyRows(recordFor(item(id))!).find((p) => p.name === name)?.status;

  it("marks the checked, estimated and unchecked values from the Batch 1b web check", () => {
    expect(status("naoh", "Density (g/cm³)")).toBe("sourced");
    expect(status("naoh", "pH")).toBe("sourced");
    expect(status("cuso4", "Density (g/cm³)")).toBe("estimate");
    expect(status("cuso4", "pH")).toBe("unverified");
    expect(status("univ", "Flash point (°C)")).toBe("sourced");
  });

  it("every linked record lists its properties and at least one source link", () => {
    for (const i of items) {
      const r = recordFor(i)!;
      expect(propertyRows(r).length, r.chemical_id).toBeGreaterThan(0);
      expect(r.sources.length, r.chemical_id).toBeGreaterThan(0);
      for (const s of r.sources) expect(s.url, r.chemical_id).toMatch(/^https?:\/\//);
    }
  });
});
