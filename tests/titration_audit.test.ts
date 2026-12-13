import { describe, expect, it } from "vitest";
import itemsJson from "../src/data/items.json";
import { withInventory } from "../src/data/inventory";
import type { Item } from "../src/engine/types";
import { Burette, instrumentSpecs, seededRandom } from "../src/engine/instruments";
import { createVessel } from "../src/engine/chemistry";
import { canAccept } from "../src/engine/transfer";
import { canHandle, missingPpe, requiredPpe, parallaxMessage } from "../src/features/lab_policy";
import { Recorder } from "../src/engine/recorder";

const items = withInventory(itemsJson as Item[]);
const item = (id: string) => items.find((i) => i.id === id)!;

describe("Stage 1: liquid conservation at the burette", () => {
  it("a full flask is refused before the tap is opened", () => {
    const b = new Burette(instrumentSpecs.burette, seededRandom(7));
    b.fill("naoh01");
    const flask = createVessel(250);
    flask.volumeMl = 249.9;
    const check = canAccept(flask, 0.6, "conical flask");

    expect(check.ok).toBe(false);
    expect(check.roomMl).toBeCloseTo(0.1, 6);
    expect(check.message).toMatch(/overflow/i);

    // The safe caller does not run the tap when the check fails.
    const scaleBefore = b.scale;
    if (check.ok) b.run(1);
    expect(b.scale).toBe(scaleBefore);
    expect(flask.volumeMl).toBe(249.9);
  });

  it("refunds a volume that was taken but refused", () => {
    const b = new Burette(instrumentSpecs.burette, seededRandom(7));
    b.fill("naoh01");
    const before = b.scale;
    const delivered = b.run(1);
    expect(delivered).toBeGreaterThan(0);
    expect(b.scale).toBeGreaterThan(before);

    const back = b.refund(delivered);
    expect(back).toBeCloseTo(delivered, 10);
    expect(b.scale).toBeCloseTo(before, 10);
  });

  it("accepts a transfer that fits", () => {
    const flask = createVessel(250);
    flask.volumeMl = 25;
    const check = canAccept(flask, 25, "conical flask");
    expect(check.ok).toBe(true);
    expect(check.roomMl).toBe(225);
  });

  it("empties the burette for a full reset", () => {
    const b = new Burette(instrumentSpecs.burette, seededRandom(7));
    b.fill("naoh01");
    b.run(2);
    b.empty();
    expect(b.itemId).toBeNull();
    expect(b.scale).toBe(0);
    expect(b.remainingCm3).toBe(0);
  });
});

describe("Stage 1: PPE is enforced before handling", () => {
  const hcl = item("hcl01");
  const water = item("water");

  it("reads hazards from the chemical inventory", () => {
    expect(hcl.hazard).toBeTruthy();
    expect(water.hazard).toBeFalsy();
  });

  it("requires all three pieces for a hazardous reagent", () => {
    expect(missingPpe({ goggles: false, coat: false, gloves: false }, hcl)).toEqual(["goggles", "coat", "gloves"]);
    expect(requiredPpe(hcl)).toEqual(["goggles", "coat", "gloves"]);
    expect(canHandle({ goggles: false, coat: true, gloves: true }, hcl).ok).toBe(false);
    expect(canHandle({ goggles: true, coat: true, gloves: true }, hcl).ok).toBe(true);
  });

  it("names exactly what is missing", () => {
    const check = canHandle({ goggles: true, coat: true, gloves: false }, hcl);
    expect(check.ok).toBe(false);
    expect(check.missing).toEqual(["gloves"]);
    expect(check.message).toMatch(/chemical-resistant gloves/);
    expect(check.message).toMatch(/hydrochloric/i);
  });

  it("still expects goggles and a coat for non-hazardous bench chemicals", () => {
    expect(missingPpe({ goggles: true, coat: true, gloves: false }, water)).toEqual([]);
    expect(canHandle({ goggles: false, coat: true, gloves: true }, water).ok).toBe(false);
  });

  it("can force full PPE for the guided experiment", () => {
    expect(requiredPpe(water, { full: true })).toEqual(["goggles", "coat", "gloves"]);
    expect(canHandle({ goggles: true, coat: true, gloves: false }, water, { full: true }).ok).toBe(false);
  });
});

describe("Stage 1: action events carry lab context", () => {
  it("merges context into every event and lets the call site override it", () => {
    const r = new Recorder();
    r.context = () => ({ stage: "F_titrate", activeVessel: "flask", volumes: { flask: 25 } });
    r.log(1.234, "pour", { item: "hcl01", accepted: false, stage: "D_pipette" });

    expect(r.events).toHaveLength(1);
    expect(r.events[0].t).toBe(1.23);
    expect(r.events[0].detail).toMatchObject({
      stage: "D_pipette",
      activeVessel: "flask",
      volumes: { flask: 25 },
      item: "hcl01",
      accepted: false,
    });
    expect(r.toJSON().version).toBe("0.5.0");
  });
});

describe("Stage 3: eye-level reading gate (parallax)", () => {
  it("blocks a reading taken away from eye level and allows one at the meniscus", () => {
    expect(parallaxMessage(false)).toMatch(/parallax/i);
    expect(parallaxMessage(false)).toMatch(/eye level/i);
    expect(parallaxMessage(true)).toBeNull();
  });
});
