import { describe, expect, it } from "vitest";
import { aboutHtml, analyser, ANALYSERS, runRandom } from "../src/features/analysers";
import { STATIONS } from "../src/scene/layout";

describe("Phase 3 instrument room", () => {
  it("has the 15 instruments from the plan, one station each", () => {
    const ids = ["clinchem", "haem", "bloodgas", "massspec", "hplc", "centrifuge", "incubator", "autoclave", "cellcounter", "platereader", "pcr", "liquidhandler", "flowcyto", "cryostat", "microscope"];
    expect(ANALYSERS.map((a) => a.id).sort()).toEqual([...ids].sort());
    expect(STATIONS.map((s) => s.id).sort()).toEqual([...ids].sort());
  });

  it("every instrument explains itself, its safety, and runs every sample without NaN", () => {
    for (const a of ANALYSERS) {
      expect(a.does.length, a.id).toBeGreaterThan(40);
      expect(a.how.length, a.id).toBeGreaterThanOrEqual(3);
      expect(a.safety.length, a.id).toBeGreaterThanOrEqual(3);
      expect(aboutHtml(a)).toContain("Teaching simulation");
      for (const s of a.samples) {
        const html = a.run(s.id, runRandom(42));
        expect(html, `${a.id}/${s.id}`).not.toMatch(/NaN|undefined|Infinity/);
        expect(html.length).toBeGreaterThan(50);
      }
    }
  });

  it("runs are repeatable from the seed", () => {
    const a = analyser("haem")!;
    expect(a.run("iron", runRandom(7))).toBe(a.run("iron", runRandom(7)));
  });

  it("flags results outside the reference range", () => {
    const html = analyser("clinchem")!.run("diabetes", runRandom(1));
    expect(html).toMatch(/class="flag"/); // high fasting glucose
    const normal = analyser("clinchem")!.run("healthy", runRandom(1));
    expect(normal).not.toMatch(/class="flag"/);
  });

  it("uses real formulas: centrifuge RCF and PCR doubling", () => {
    expect(analyser("centrifuge")!.run("normal", runRandom(3))).toMatch(/≈ 1006 × g/); // 1.118e-5 × 10 × 3000²
    const pcr = analyser("pcr")!.run("series", runRandom(3));
    const cts = [...pcr.matchAll(/Ct (\d+)/g)].map((m) => Number(m[1]));
    expect(cts.length).toBe(3);
    // 100-fold less DNA crosses the threshold about 6–7 cycles later
    expect(cts[1] - cts[0]).toBeGreaterThanOrEqual(6);
    expect(cts[1] - cts[0]).toBeLessThanOrEqual(8);
  });
});
