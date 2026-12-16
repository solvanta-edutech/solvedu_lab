import { describe, expect, it } from "vitest";
import { createVessel } from "../src/engine/chemistry";
import { judgeDisposal, tipOutSolids } from "../src/engine/disposal";
import type { Vessel } from "../src/engine/types";

function solution(ml: number, species: Record<string, number>): Vessel {
  const v = createVessel(250);
  v.volumeMl = ml;
  v.species = { ...species };
  return v;
}

describe("where a vessel's contents may go", () => {
  it("copper sulfate never goes down the sink", () => {
    const v = solution(20, { "Cu2+": 0.01, "SO4^2-": 0.01 });
    const sink = judgeDisposal(v, "sink");
    expect(sink.ok).toBe(false);
    expect(sink.reasons).toContain("sink-metal");
    expect(sink.text).toContain("copper");
    expect(judgeDisposal(v, "waste").ok).toBe(true);
  });

  it("permanganate is a manganese oxidiser: waste only", () => {
    const v = solution(10, { "K+": 0.0002, "MnO4-": 0.0002 });
    expect(judgeDisposal(v, "sink").reasons).toContain("sink-metal");
  });

  it("carbonate and CO2 are not mistaken for cobalt", () => {
    const v = solution(20, { "Na+": 0.002, "CO3^2-": 0.001 });
    expect(judgeDisposal(v, "sink").ok).toBe(true);
  });

  it("solids block the drain", () => {
    const v = solution(20, { "Ca2+": 0.001, "Cl-": 0.002, "CaCO3(s)": 0.003 });
    const r = judgeDisposal(v, "sink");
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["sink-solid"]);
  });

  it("1 M acid is neutralised first; dilute acid may go down with water", () => {
    expect(judgeDisposal(solution(20, { "H+": 0.02, "Cl-": 0.02 }), "sink").reasons).toEqual(["sink-concentrated"]);
    const dilute = judgeDisposal(solution(20, { "H+": 0.002, "Cl-": 0.002 }), "sink");
    expect(dilute.ok).toBe(true);
    expect(dilute.reasons).toEqual(["sink-dilute"]);
  });

  it("harmless contents in the waste container get a gentle note, still ok", () => {
    const r = judgeDisposal(solution(20, { "Na+": 0.002, "Cl-": 0.002 }), "waste");
    expect(r.ok).toBe(true);
    expect(r.reasons).toEqual(["waste-unneeded"]);
  });

  it("traces below a micromole don't decide anything", () => {
    expect(judgeDisposal(solution(20, { "Cu2+": 1e-8 }), "sink").ok).toBe(true);
  });

  it("tipping out removes the solids only", () => {
    const v = solution(0, { "Cu(OH)2(s)": 0.01, "Na+": 0.001 });
    expect(tipOutSolids(v)).toBe(true);
    expect(v.species["Cu(OH)2(s)"]).toBeUndefined();
    expect(v.species["Na+"]).toBe(0.001);
    expect(tipOutSolids(v)).toBe(false);
  });
});
