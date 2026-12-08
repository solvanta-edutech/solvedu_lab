import { describe, expect, it } from "vitest";
import { FLASK_H, flaskLevel } from "../src/scene/titration-rig";

describe("conical flask liquid level", () => {
  it("rises with volume, faster as the flask narrows", () => {
    const h = [0, 25, 50, 100, 150, 200, 250].map(flaskLevel);
    for (let i = 1; i < h.length; i++) expect(h[i]).toBeGreaterThan(h[i - 1]);
    // Same 50 cm³ raises the level more near the neck than at the base (conical shape)
    expect(h[6] - h[5]).toBeGreaterThan(h[2] - h[1]);
  });

  it("holds 250 cm³ below the neck, as a 250 cm³ flask should", () => {
    expect(flaskLevel(250)).toBeLessThan(0.1);
    expect(flaskLevel(1000)).toBeLessThanOrEqual(FLASK_H);
  });
});
