// EduLabs Level-1 chemistry engine.
// Pure TypeScript, no rendering: the 3D scene only reads its results.
// Laws are written once as data (reactions.json) and applied to whatever is in the vessel.

import type { Item, Observation, Reaction, ReactionData, Readings, Species, Vessel } from "./types";

const ROOM_TEMP_C = 25;
const WATER_HEAT_CAPACITY = 4.18; // J / (g K)
const EPS = 1e-9;

export function createVessel(capacityMl = 250): Vessel {
  return {
    capacityMl,
    volumeMl: 0,
    tempC: ROOM_TEMP_C,
    species: {},
    indicators: [],
    gasRate: {},
    lastGasAt: {},
    activeSince: {},
    lastActiveAt: {},
    observations: [],
  };
}

function note(v: Vessel, t: number, text: string, kind: Observation["kind"] = "observation") {
  v.observations.push({ t, text, kind });
}

const amount = (v: Vessel, s: Species) => v.species[s] ?? 0;

function isAqueous(s: Species) {
  return !s.endsWith("(s)") && !s.endsWith("(g)");
}

/** Add one dispense of an item to the vessel. Returns false if it was refused. */
export function addItem(v: Vessel, item: Item, data: ReactionData, t: number): boolean {
  const addVol = item.dispense.volumeMl;
  if (v.volumeMl + addVol > v.capacityMl) {
    note(v, t, `The beaker would overflow (capacity ${v.capacityMl} mL). Nothing was added.`, "warning");
    return false;
  }

  // Mix temperatures (added liquid is at room temperature).
  if (addVol > 0) {
    const total = v.volumeMl + addVol;
    v.tempC = v.volumeMl > 0 ? (v.tempC * v.volumeMl + ROOM_TEMP_C * addVol) / total : ROOM_TEMP_C;
    v.volumeMl = total;
  }

  const before = Object.keys(v.species).filter((s) => amount(v, s) > EPS);
  for (const [s, n] of Object.entries(item.dispense.adds)) v.species[s] = amount(v, s) + n;
  if (item.indicator && !v.indicators.includes(item.indicator)) v.indicators.push(item.indicator);

  const verb = item.kind === "solid" ? "added" : "poured in";
  note(v, t, `${item.name} ${verb}${addVol ? ` (${addVol} mL)` : ""}.`, "info");
  if (item.kind === "solid" && v.volumeMl === 0) note(v, t, "The solid sits in an empty beaker. Add a liquid to see any reaction.", "info");

  warnIfUnsupported(v, item, before, data, t);
  return true;
}

/** If the new substance meets something we have no rule for, say so instead of inventing a result. */
function warnIfUnsupported(v: Vessel, item: Item, before: Species[], data: ReactionData, t: number) {
  const reactive = (s: Species) => !data.spectators.includes(s) && !s.endsWith("(g)");
  const added = Object.keys(item.dispense.adds).filter(reactive);
  const existing = before.filter(reactive);
  for (const a of added) {
    for (const b of existing) {
      if (a === b) continue;
      const covered =
        data.reactions.some((r) => a in r.reactants && b in r.reactants) ||
        data.noReaction.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
      if (!covered) {
        note(v, t, `EduLabs has no verified data for ${a} with ${b} yet, so no result is shown.`, "warning");
      }
    }
  }
}

function aqueousConcProduct(v: Vessel, r: Reaction) {
  const litres = Math.max(v.volumeMl / 1000, EPS);
  let p = 1;
  for (const s of Object.keys(r.reactants)) if (isAqueous(s)) p *= amount(v, s) / litres;
  return p;
}

/** Advance the vessel by dt seconds. */
export function step(v: Vessel, data: ReactionData, dt: number, t: number) {
  v.gasRate = {};
  const hasLiquid = v.volumeMl > 0;

  for (const r of data.reactions) {
    // Reactions need a liquid to happen in.
    if (!hasLiquid) continue;
    let maxExtent = Infinity;
    for (const [s, c] of Object.entries(r.reactants)) maxExtent = Math.min(maxExtent, amount(v, s) / c);
    if (!(maxExtent > EPS)) continue;

    let extent = maxExtent;
    if (r.mode === "surface") extent = Math.min(maxExtent, (r.rateK ?? 0.001) * aqueousConcProduct(v, r) * dt);
    if (extent <= EPS) continue;

    for (const [s, c] of Object.entries(r.reactants)) v.species[s] = Math.max(0, amount(v, s) - c * extent);
    for (const [s, c] of Object.entries(r.products)) {
      if (s.endsWith("(g)")) {
        v.gasRate[s] = (v.gasRate[s] ?? 0) + (c * extent) / Math.max(dt, EPS);
        v.lastGasAt[s] = t;
      } else {
        v.species[s] = amount(v, s) + c * extent;
      }
    }

    // Heat released warms the liquid (water approximation: 1 mL = 1 g).
    const joules = -r.deltaH_kJ * 1000 * extent;
    if (v.volumeMl > 0) v.tempC += joules / (v.volumeMl * WATER_HEAT_CAPACITY);

    // Describe the reaction when it starts, or restarts after a pause.
    const last = v.lastActiveAt[r.id];
    if (last === undefined || t - last > 3) {
      v.activeSince[r.id] = t;
      for (const o of r.observations) note(v, t, o);
    }
    v.lastActiveAt[r.id] = t;
  }

  // Newton cooling back towards room temperature.
  v.tempC += (ROOM_TEMP_C - v.tempC) * (1 - Math.exp(-dt / 180));
}

export function pH(v: Vessel): number {
  const litres = v.volumeMl / 1000;
  if (litres <= 0) return NaN;
  const h = amount(v, "H+") / litres;
  const oh = amount(v, "OH-") / litres;
  if (h > 1e-7) return Math.max(0, -Math.log10(h));
  if (oh > 1e-7) return Math.min(14, 14 + Math.log10(oh));
  return 7;
}

function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex([r, g, b]: number[]) {
  return "#" + [r, g, b].map((x) => Math.round(x).toString(16).padStart(2, "0")).join("");
}
function mix(a: string, b: string, w: number) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex(A.map((x, i) => x + (B[i] - x) * w));
}

export function readings(v: Vessel, data: ReactionData): Readings {
  const litres = v.volumeMl / 1000;
  const p = pH(v);
  let color = "#dff1ff";
  let alpha = 0.35;
  let label = "colourless";

  const cu = litres > 0 ? amount(v, "Cu2+") / litres : 0;
  if (cu > 0.002) {
    const w = Math.min(1, cu / 0.25);
    color = mix(color, "#1f6fd6", 0.35 + 0.65 * w);
    alpha = 0.45 + 0.35 * w;
    label = "blue";
  }
  for (const id of v.indicators) {
    const range = data.indicators[id]?.find((r) => p <= r.maxPH);
    if (range && range.alpha > 0) {
      color = mix(color, range.color, 0.85);
      alpha = Math.max(alpha, range.alpha);
      label = range.label;
    }
  }
  const precipitate = amount(v, "Cu(OH)2(s)");
  if (precipitate > 1e-5) {
    color = mix(color, "#8ec5f0", 0.5);
    alpha = Math.max(alpha, 0.8);
    label = `${label}, cloudy pale blue precipitate`;
  }

  const bubbleRate = Object.values(v.gasRate).reduce((a, b) => a + b, 0);
  return {
    volumeMl: v.volumeMl,
    tempC: v.tempC,
    pH: p,
    liquidColor: color,
    liquidAlpha: alpha,
    colourLabel: label,
    bubbleRate,
    solids: { mg: amount(v, "Mg(s)"), caco3: amount(v, "CaCO3(s)"), cu: amount(v, "Cu(s)"), precipitate },
    hasLiquid: v.volumeMl > 0,
  };
}

/** Classic school gas tests at the mouth of the beaker. */
export function gasTest(v: Vessel, test: "splint" | "limewater", t: number): string {
  const recent = (g: string) => v.lastGasAt[g] !== undefined && t - v.lastGasAt[g] < 5;
  let result: string;
  if (test === "splint") {
    if (recent("H2(g)")) result = "Burning splint: squeaky pop. Hydrogen gas is present.";
    else if (recent("CO2(g)")) result = "Burning splint: the flame goes out. The gas does not support burning (try limewater).";
    else result = "Burning splint: no change. No gas is being given off.";
  } else {
    if (recent("CO2(g)")) result = "Limewater turns milky. Carbon dioxide is present.";
    else result = "Limewater stays clear. No carbon dioxide detected.";
  }
  note(v, t, result, "test");
  return result;
}
