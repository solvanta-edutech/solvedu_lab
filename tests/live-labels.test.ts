import { describe, expect, it } from "vitest";
import itemsJson from "../src/data/items.json";
import dataJson from "../src/data/reactions.json";
import { addItem, addVolume, createVessel, pH, seal, step } from "../src/engine/chemistry";
import type { Item, ReactionData, Vessel } from "../src/engine/types";
import { activeEquations, balanceCheck, equationText } from "../src/live/equation";
import { contentsMassG, labelBlock, molarMass, speciesLines, summaryLine } from "../src/live/labels";
import { NO_LABELS, type LabelToggles, type Piece, type PieceDef } from "../src/live/types";

const items = itemsJson as Item[];
const data = dataJson as unknown as ReactionData;
const item = (id: string) => items.find((i) => i.id === id)!;

/** A 250 cm³ beaker and a 100 cm³ conical flask, as the catalogue defines them. */
const BEAKER: PieceDef = { id: "beaker-250", name: "Beaker 250 cm³", kind: "vessel", category: "vessel", w: 70, h: 80, capacityMl: 250 };
const FLASK: PieceDef = { id: "flask-100", name: "Conical flask 100 cm³", kind: "vessel", category: "vessel", w: 64, h: 78, capacityMl: 100, sealable: true };

function piece(def: PieceDef, v: Vessel, on: Partial<LabelToggles> = {}): Piece {
  return { uid: "p1", defId: def.id, pos: { x: 0, y: 0 }, rotation: 0, z: 0, vessel: v, labels: { ...NO_LABELS, ...on } };
}

/** Run the engine at its usual 0.05 s tick, as the sandbox does. */
function run(v: Vessel, seconds: number, start = 0) {
  let t = start;
  for (let i = 0; i < Math.round(seconds * 20); i++) {
    t += 0.05;
    step(v, data, 0.05, t);
  }
  return t;
}

describe("sandbox species readout", () => {
  it("lists what is in the beaker, biggest amount first, and drops what the solver left behind", () => {
    const v = createVessel(BEAKER.capacityMl);
    addVolume(v, item("hcl"), 20, data, 0); // 1.0 M: H+ 0.02, Cl- 0.02
    addVolume(v, item("naoh01"), 50, data, 0); // 0.1 M: Na+ 0.005, OH- 0.005
    run(v, 1);

    const lines = speciesLines(v, data);
    expect(lines.map((l) => l.label)).toEqual(["Cl⁻", "H⁺", "Na⁺"]);
    expect(lines.map((l) => Number(l.moles.toFixed(4)))).toEqual([0.02, 0.015, 0.005]);
    // The neutralisation used the hydroxide up: the key is still in v.species, the line is not.
    expect("OH-" in v.species).toBe(true);
    expect(lines.some((l) => l.species === "OH-")).toBe(false);
    for (const l of lines) expect(l.moles).toBeGreaterThan(1e-12);
    // Sorted descending, with no ties out of order.
    expect([...lines].sort((a, b) => b.moles - a.moles)).toEqual(lines);
  });

  it("gives every dissolved species a concentration from the engine's own volume", () => {
    const v = createVessel(BEAKER.capacityMl);
    addVolume(v, item("hcl"), 20, data, 0);
    run(v, 1);
    const cl = speciesLines(v, data).find((l) => l.species === "Cl-")!;
    expect(cl.concMolL).toBeCloseTo(0.02 / (v.volumeMl / 1000), 6);
    expect(cl.concMolL).toBeCloseTo(1, 6); // 20 cm³ of 1.0 M acid
  });

  it("counts gas trapped by a stopper as part of the contents", () => {
    const v = createVessel(FLASK.capacityMl);
    addVolume(v, item("hcl"), 30, data, 0);
    addItem(v, item("mg"), data, 0);
    seal(v, 0);
    run(v, 3);
    const h2 = speciesLines(v, data).find((l) => l.species === "H2(g)");
    expect(h2).toBeDefined();
    expect(h2!.moles).toBeGreaterThan(0);
    expect(h2!.concMolL).toBeUndefined(); // a gas is not dissolved
  });
});

describe("molar mass from the formula", () => {
  it("parses the formulas the data actually uses", () => {
    expect(molarMass("H2O")!.toFixed(2)).toBe("18.02");
    expect(molarMass("NaOH")!.toFixed(2)).toBe("40.00");
    expect(molarMass("CuSO4")!.toFixed(1)).toBe("159.6");
    expect(molarMass("Cu(OH)2(s)")!.toFixed(2)).toBe("97.56"); // brackets and a state tag
    expect(molarMass("SO4^2-")!.toFixed(2)).toBe("96.06"); // a charge in caret form
    expect(molarMass("Mg2+")!.toFixed(3)).toBe("24.305"); // a bare charge digit, not a subscript
    expect(molarMass("NH4+")!.toFixed(3)).toBe("18.039"); // the 4 here IS a subscript
    expect(molarMass("H2C2O4·2H2O(s)")!.toFixed(2)).toBe("126.06"); // hydrate, from standard atomic weights
    expect(molarMass("(NH4)2Fe(SO4)2·6H2O(s)")!.toFixed(1)).toBe("392.1"); // nested brackets
  });

  it("returns undefined rather than guessing", () => {
    for (const nonsense of ["", "  ", "Xx9", "not a formula", "DNPH(aq)", "starch(aq)", "kerosene(l)", "Cu(OH2", "H2O^"]) {
      expect(molarMass(nonsense)).toBeUndefined();
    }
  });

  it("weighs the contents as the engine sees them", () => {
    const v = createVessel(BEAKER.capacityMl);
    addVolume(v, item("naoh"), 50, data, 0); // 50 cm³ of 1.0 M NaOH: Na+ 0.05, OH- 0.05
    // 50 g of water plus 0.05 mol of sodium (1.15 g) and 0.05 mol of hydroxide (0.85 g).
    expect(contentsMassG(v)).toBeCloseTo(50 + 0.05 * 22.99 + 0.05 * 17.007, 3);
    expect(contentsMassG(createVessel(250))).toBe(0);
  });
});

describe("the pinned label block", () => {
  it("shows only the lines whose toggles are on", () => {
    const v = createVessel(BEAKER.capacityMl);
    addVolume(v, item("naoh01"), 48, data, 0);
    run(v, 1);

    expect(labelBlock(piece(BEAKER, v), BEAKER, data).lines).toEqual([]);
    expect(labelBlock(piece(BEAKER, v, { volume: true }), BEAKER, data).lines).toEqual(["48.0 cm³"]);
    expect(labelBlock(piece(BEAKER, v, { temperature: true }), BEAKER, data).lines).toEqual(["25.0 °C"]);
    expect(labelBlock(piece(BEAKER, v, { pH: true }), BEAKER, data).lines[0]).toBe("pH 13.00");
    expect(labelBlock(piece(BEAKER, v, { weight: true }), BEAKER, data).lines[0]).toBe("48.2 g"); // 48 g of water plus 0.19 g of dissolved NaOH
  });

  it("adds concentrations only to dissolved species, and only when the toggle is on", () => {
    const v = createVessel(BEAKER.capacityMl);
    addVolume(v, item("cuso4"), 20, data, 0); // Cu2+ 0.01, SO4^2- 0.01
    addVolume(v, item("naoh"), 20, data, 0); // Na+ 0.02, OH- 0.02
    run(v, 1); // Cu2+ + 2OH- -> Cu(OH)2(s)

    const amountOnly = labelBlock(piece(BEAKER, v, { amount: true }), BEAKER, data).lines;
    expect(amountOnly.some((l) => l.includes("mol/L"))).toBe(false);
    expect(amountOnly.some((l) => l.startsWith("Cu(OH)₂(s) · amount:"))).toBe(true);

    const withConc = labelBlock(piece(BEAKER, v, { amount: true, concentration: true }), BEAKER, data).lines;
    const lineFor = (head: string) => withConc.find((l) => l.startsWith(head))!;
    expect(lineFor("Na⁺")).toContain("conc:");
    expect(lineFor("Na⁺")).toContain("mol/L");
    expect(lineFor("SO₄²⁻")).toContain("mol/L");
    // The precipitate is a solid: an amount, never a concentration.
    expect(lineFor("Cu(OH)₂(s)")).not.toContain("mol/L");
    expect(withConc.filter((l) => l.includes("mol/L")).length).toBe(2);
  });

  it("marks the species it is only carrying", () => {
    const v = createVessel(BEAKER.capacityMl);
    addVolume(v, item("hcl"), 20, data, 0);
    const lines = labelBlock(piece(BEAKER, v, { amount: true }), BEAKER, data).lines;
    expect(lines.some((l) => l.startsWith("Spectators, taking no part here:") && l.includes("Cl⁻"))).toBe(true);
  });

  it("withholds the pH when the vessel holds something the engine does not model", () => {
    const v = createVessel(BEAKER.capacityMl);
    addVolume(v, item("water"), 50, data, 0);
    addVolume(v, item("acetone"), 5, data, 0); // modelled: false
    run(v, 1);

    expect(v.unmodelled.length).toBeGreaterThan(0);
    expect(Number.isNaN(pH(v))).toBe(true);
    const lines = labelBlock(piece(BEAKER, v, { pH: true }), BEAKER, data).lines;
    expect(lines.some((l) => l.startsWith("pH withheld:"))).toBe(true);
    expect(lines.some((l) => /^pH \d/.test(l))).toBe(false);
    expect(summaryLine(v, data)).toContain("pH withheld");
  });

  it("shows the pressure in a stoppered vessel that is giving off gas", () => {
    const v = createVessel(FLASK.capacityMl);
    addVolume(v, item("hcl"), 30, data, 0);
    addItem(v, item("mg"), data, 0);
    seal(v, 0);
    run(v, 3);

    expect(v.sealed).toBe(true); // below the 1.5 atm at which the stopper pops
    const p = piece(FLASK, v, { volume: true });
    const line = labelBlock(p, FLASK, data).lines.find((l) => l.includes("atm"))!;
    expect(line).toMatch(/^\d+\.\d{2} atm \(stoppered\)$/);
    expect(Number(line.split(" ")[0])).toBeGreaterThan(1);
    // An open beaker has no pressure line: the gas has gone into the room.
    const open = createVessel(BEAKER.capacityMl);
    addVolume(open, item("hcl"), 30, data, 0);
    addItem(open, item("mg"), data, 0);
    run(open, 3);
    expect(labelBlock(piece(BEAKER, open, { volume: true }), BEAKER, data).lines.some((l) => l.includes("atm"))).toBe(false);
  });

  it("says nothing for a piece that is not a vessel, and says so for broken glass", () => {
    const bottle: PieceDef = { id: "btl-hcl", name: "Hydrochloric acid", kind: "bottle", category: "liquid", w: 40, h: 60, itemId: "hcl" };
    const bare: Piece = { uid: "b1", defId: bottle.id, pos: { x: 0, y: 0 }, rotation: 0, z: 0, labels: { ...NO_LABELS, amount: true } };
    expect(labelBlock(bare, bottle, data)).toEqual({ lines: [], equations: [] });

    const v = createVessel(BEAKER.capacityMl);
    addVolume(v, item("hcl"), 10, data, 0);
    expect(labelBlock({ ...piece(BEAKER, v, { amount: true }), broken: true }, BEAKER, data).lines).toEqual(["Broken: it holds nothing."]);
  });

  it("summarises a vessel in one line", () => {
    const v = createVessel(BEAKER.capacityMl);
    expect(summaryLine(v, data)).toBe("empty");
    addVolume(v, item("naoh01"), 48, data, 0);
    run(v, 1);
    expect(summaryLine(v, data)).toBe("48.0 cm³ · 25.0 °C · pH 13.00");
  });
});

describe("equations drawn from the reaction data", () => {
  it("writes the balanced equation, with the solvent water the engine does not track", () => {
    const r = (id: string) => data.reactions.find((x) => x.id === id)!;
    expect(equationText(r("rxn-neutralisation"))).toBe("H⁺ + OH⁻ → H₂O");
    expect(equationText(r("rxn-acid-metal-mg"))).toBe("Mg + 2H⁺ → Mg²⁺ + H₂↑");
    expect(equationText(r("rxn-precip-cu-oh"))).toBe("Cu²⁺ + 2OH⁻ → Cu(OH)₂↓");
    expect(equationText(r("rxn-acid-carbonate"))).toBe("CaCO₃ + 2H⁺ → Ca²⁺ + CO₂↑ + H₂O");
    expect(equationText(r("rxn-dissolve-na2co3"))).toBe("Na₂CO₃ → 2Na⁺ + CO₃²⁻");
  });

  it("lists the equations for what has reacted in this vessel, most advanced first", () => {
    const v = createVessel(BEAKER.capacityMl);
    addVolume(v, item("hcl"), 20, data, 0);
    addVolume(v, item("naoh01"), 20, data, 0);
    addItem(v, item("mg"), data, 0);
    run(v, 3);

    const eqs = activeEquations(v, data);
    expect(eqs).toContain("Mg + 2H⁺ → Mg²⁺ + H₂↑");
    expect(eqs).toContain("H⁺ + OH⁻ → H₂O");
    // The instant neutralisation ran to completion in one tick; the surface reaction on the
    // ribbon is still creeping, so neutralisation is the more advanced of the two.
    expect(eqs[0]).toBe("H⁺ + OH⁻ → H₂O");
    expect(labelBlock(piece(BEAKER, v, { equation: true }), BEAKER, data).equations).toEqual(eqs);
    expect(activeEquations(createVessel(250), data)).toEqual([]);
  });

  it("audits every reaction in reactions.json by element and by charge", () => {
    // Reactions whose species are abbreviations, not formulas, cannot be audited at all.
    // They are pinned by id so a NEW unauditable or unbalanced reaction still fails this test.
    const unauditable = ["rxn-brady-carbonyl"];
    for (const r of data.reactions) {
      const result = balanceCheck(r);
      if (unauditable.includes(r.id)) {
        expect({ id: r.id, balanced: result.balanced }).toEqual({ id: r.id, balanced: false });
        expect(result.problems.join(" | ")).toContain("the formula cannot be read");
      } else {
        expect({ id: r.id, ...result }).toEqual({ id: r.id, balanced: true, problems: [] });
      }
    }
  });

  it("catches an equation that does not balance", () => {
    const base = data.reactions.find((x) => x.id === "rxn-precip-cu-oh")!;
    const wrongCharge = balanceCheck({ ...base, reactants: { "Cu2+": 1, "OH-": 1 } });
    expect(wrongCharge.balanced).toBe(false);
    expect(wrongCharge.problems.join(" | ")).toContain("charge: +1 on the left, 0 on the right");

    const wrongElements = balanceCheck({ ...base, products: { "Cu(OH)2(s)": 2 } });
    expect(wrongElements.balanced).toBe(false);
    expect(wrongElements.problems.some((p) => p.startsWith("Cu:"))).toBe(true);
  });
});
