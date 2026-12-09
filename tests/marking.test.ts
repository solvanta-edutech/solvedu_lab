import { describe, expect, it } from "vitest";
import { gradeFor, markTitration, type MarkInput } from "../src/features/marking";

const base: MarkInput = {
  rows: [
    { initial: 0.5, final: 26.0, rough: true },
    { initial: 0.1, final: 25.15, rough: false },
    { initial: 0.25, final: 25.25, rough: false },
    { initial: 0.0, final: 25.1, rough: false },
  ],
  expected: 25.0,
  stated: 25.05,
  ppe: { goggles: true, coat: true, gloves: true },
  safetySlips: 0,
  stepsDone: 7,
  stepsTotal: 7,
  minutesUsed: 20,
  limitMin: 30,
};

describe("test-mode marking (titration)", () => {
  it("gives full marks for a careful, accurate titration", () => {
    const m = markTitration(base);
    expect(m.total).toBe(30);
    expect(m.grade).toBe("A1");
    expect(m.learnerAverage).toBeCloseTo(25.05, 2); // all three accurate titres are within 0.10 cm³
  });

  it("marks accuracy against the supervisor's titre", () => {
    const off = markTitration({ ...base, expected: 25.4 });
    const acc = off.lines.find((l) => l.label === "Accuracy")!;
    expect(acc.got).toBe(4); // 0.37 cm³ out: within 0.5
  });

  it("marks concordance on the closest pair of accurate titres", () => {
    const rows = [
      { initial: 0, final: 26, rough: true },
      { initial: 0, final: 25.0, rough: false },
      { initial: 0, final: 25.25, rough: false },
    ];
    const c = markTitration({ ...base, rows, stated: null }).lines.find((l) => l.label === "Concordance")!;
    expect(c.got).toBe(2); // 0.25 apart
  });

  it("does not reward averaging the rough titre in", () => {
    const wrong = markTitration({ ...base, stated: 25.28 }).lines.find((l) => l.label === "Average titre")!;
    expect(wrong.got).toBe(0);
    const right = markTitration(base).lines.find((l) => l.label === "Average titre")!;
    expect(right.got).toBe(4);
  });

  it("takes marks off for missing PPE and safety slips", () => {
    const m = markTitration({ ...base, ppe: { goggles: true, coat: false, gloves: false }, safetySlips: 2 });
    expect(m.lines.find((l) => l.label === "Safety")!.got).toBe(0);
  });

  it("an empty attempt scores almost nothing", () => {
    const m = markTitration({ ...base, rows: [], stated: null, stepsDone: 1, ppe: { goggles: false, coat: false, gloves: false } });
    expect(m.total).toBeLessThanOrEqual(3);
    expect(m.grade).toBe("F9");
  });

  it("grade bands", () => {
    expect(gradeFor(85)).toBe("A1");
    expect(gradeFor(72)).toBe("B2");
    expect(gradeFor(50)).toBe("C6");
    expect(gradeFor(39)).toBe("F9");
  });
});
