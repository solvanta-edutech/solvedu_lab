/**
 * Separation techniques on engine vessels: pouring a portion (into a test tube), filtration,
 * centrifuging and decanting, the separating funnel (immiscible layers) and distillation.
 * Pure functions; mirrored in app/lib/engine/separation.dart. Data: src/data/separation.json.
 *
 * Model: a vessel holds water (its volume minus any organic liquids) with dissolved species,
 * organic liquids (amounts in mol, volume from density), suspended precipitates and settled
 * solids (pieces and crystals that stay behind when you pour).
 */
import sepJson from "../data/separation.json";
import { note } from "./chemistry";
import type { Vessel } from "./types";

interface LiquidData {
  name: string;
  density: number;
  bp: number;
  molarMass: number;
  miscible?: boolean;
  waterSolubility_g_per_100g?: number;
}
interface SepData {
  water: { density: number; bp: number };
  liquids: Record<string, LiquidData>;
  settledSolids: string[];
  filterPaperRetainsMl: number;
  decantLeavesMl: number;
  distilLeavesMl: number;
  testTubeMl: number;
}
export const sepData = sepJson as unknown as SepData;

const isSolid = (s: string) => s.endsWith("(s)");
const isSettled = (s: string) => sepData.settledSolids.includes(s);
const isOrganic = (s: string) => s in sepData.liquids;

/** Volume (mL) of an organic liquid species present in the vessel. */
export function organicVolume(v: Vessel, s: string): number {
  const d = sepData.liquids[s];
  return d ? ((v.species[s] ?? 0) * d.molarMass) / d.density : 0;
}

/** Volume of water (and everything dissolved in it): total minus organic liquids. */
export function waterVolume(v: Vessel): number {
  let org = 0;
  for (const s of Object.keys(v.species)) if (isOrganic(s)) org += organicVolume(v, s);
  return Math.max(0, v.volumeMl - org);
}

function moveFraction(from: Vessel, to: Vessel, f: number, pick: (s: string) => boolean, volumeMl: number, settledOf: (s: string) => number = () => 0) {
  for (const [s, n] of Object.entries(from.species)) {
    if (!pick(s) || !(n > 0)) continue;
    // Sediment stays behind: only the suspended part of a settled solid pours over.
    const m = Math.max(0, n - settledOf(s)) * f;
    from.species[s] = n - m;
    to.species[s] = (to.species[s] ?? 0) + m;
  }
  // Indicators go with the liquid
  for (const [id, drops] of Object.entries(from.indicatorDrops)) {
    const m = drops * f;
    from.indicatorDrops[id] = drops - m;
    to.indicatorDrops[id] = (to.indicatorDrops[id] ?? 0) + m;
    if (!to.indicators.includes(id)) to.indicators.push(id);
  }
  const before = to.volumeMl;
  to.volumeMl += volumeMl;
  from.volumeMl = Math.max(0, from.volumeMl - volumeMl);
  to.tempC = to.volumeMl > 0 ? (to.tempC * before + from.tempC * volumeMl) / to.volumeMl : from.tempC;
  if (from.unmodelled.length) for (const u of from.unmodelled) if (!to.unmodelled.includes(u)) to.unmodelled.push(u);
}

/**
 * Pour `ml` of the (well-mixed) liquid from one vessel into another. Suspended precipitates
 * go with it; settled solids stay. Returns the volume actually poured (limited by what is
 * there and the space in the receiver).
 */
export function transfer(from: Vessel, to: Vessel, ml: number, t: number): number {
  const avail = from.volumeMl;
  const room = to.capacityMl - to.volumeMl;
  const v = Math.max(0, Math.min(ml, avail, room));
  if (!(v > 0)) return 0;
  const f = v / avail;
  moveFraction(from, to, f, (s) => !isSettled(s), v, (s) => from.settled[s] ?? 0);
  note(to, t, `${v.toFixed(1)} cm³ poured in.`, "info");
  return v;
}

export interface Residue {
  species: Record<string, number>;
}

/**
 * Filter a vessel into a receiver: every solid stays on the paper (the residue), the
 * filtrate runs through. The wet paper keeps about 1 cm³. The source vessel ends empty.
 */
export function filter(from: Vessel, into: Vessel, t: number): Residue {
  const residue: Residue = { species: {} };
  for (const [s, n] of Object.entries(from.species)) {
    if (isSolid(s) && n > 0) {
      residue.species[s] = n;
      from.species[s] = 0;
    }
  }
  const liquid = from.volumeMl;
  const through = Math.max(0, Math.min(liquid - sepData.filterPaperRetainsMl, into.capacityMl - into.volumeMl));
  if (liquid > 0 && through > 0) moveFraction(from, into, through / liquid, (s) => !isSolid(s), through);
  // What is left soaks the paper and goes to waste with it
  for (const s of Object.keys(from.species)) from.species[s] = 0;
  from.volumeMl = 0;
  from.indicators = [];
  from.indicatorDrops = {};
  from.centrifuged = false;
  from.settled = {}; // nothing left in the vessel to settle
  const solids = Object.keys(residue.species);
  note(into, t, `Filtrate collected (${through.toFixed(1)} cm³).${solids.length ? "" : " The filter paper is clean: there was no solid to remove."}`, "info");
  return residue;
}

/** Spin the vessel: suspended precipitate packs into a pellet at the bottom. */
export function centrifuge(v: Vessel, t: number) {
  v.centrifuged = true;
  for (const [s, n] of Object.entries(v.species)) {
    if (isSolid(s) && !isSettled(s) && n > 1e-9) v.settled[s] = n; // everything packs down
  }
  const hasPpt = Object.entries(v.species).some(([s, n]) => isSolid(s) && !isSettled(s) && n > 1e-9);
  note(v, t, hasPpt ? "Centrifuged: the precipitate has packed into a firm pellet at the bottom; the liquid above is clear." : "Centrifuged: nothing settled out (there was no precipitate).", "info");
}

/**
 * Pour the clear liquid off a centrifuged (or settled) vessel, leaving the solid behind
 * with a little liquid. Without centrifuging, suspended precipitate pours over too.
 */
export function decant(from: Vessel, into: Vessel, t: number): number {
  const liquid = from.volumeMl;
  const v = Math.max(0, Math.min(liquid - sepData.decantLeavesMl, into.capacityMl - into.volumeMl));
  if (!(v > 0)) return 0;
  const keepSolids = !!from.centrifuged;
  // Naturally settled sediment stays behind too, even without centrifuging.
  const settledBehind = Object.entries(from.species).some(
    ([s, n]) => isSolid(s) && !isSettled(s) && n > 1e-9 && (from.settled[s] ?? 0) > 1e-9,
  );
  moveFraction(from, into, v / liquid, (s) => !isSolid(s) || (!keepSolids && !isSettled(s)), v, (s) => from.settled[s] ?? 0);
  note(into, t, keepSolids || settledBehind ? `Clear liquid decanted (${v.toFixed(1)} cm³); the solid stays behind.` : `${v.toFixed(1)} cm³ poured off, but the precipitate was still suspended and went with it: centrifuge first.`, "info");
  return v;
}

export interface Layer {
  name: string;
  volumeMl: number;
  density: number;
  /** Species (and mol) in this layer. */
  species: Record<string, number>;
  aqueous: boolean;
}

/**
 * Layers in a separating funnel, lowest (densest) first. Water with everything dissolved
 * is one layer; immiscible organic liquids form another (mixed together). Ethyl ethanoate
 * dissolves in the water up to 8.7 g per 100 g before a layer forms; propanone mixes in.
 */
export function layers(v: Vessel): Layer[] {
  const water = waterVolume(v);
  const aq: Layer = { name: "aqueous (water) layer", volumeMl: water, density: sepData.water.density, species: {}, aqueous: true };
  const org: Layer = { name: "organic layer", volumeMl: 0, density: 0, species: {}, aqueous: false };
  let orgMass = 0;
  let waterG = water * sepData.water.density;
  for (const [s, n] of Object.entries(v.species)) {
    if (!(n > 0)) continue;
    const d = sepData.liquids[s];
    if (!d) {
      if (!isSettled(s)) aq.species[s] = n; // dissolved or suspended in the water
      continue;
    }
    const mass = n * d.molarMass;
    let dissolvedG = d.miscible ? mass : Math.min(mass, ((d.waterSolubility_g_per_100g ?? 0) / 100) * waterG);
    if (water <= 0) dissolvedG = 0;
    const dissolved = dissolvedG / d.molarMass;
    if (dissolved > 0) {
      aq.species[s] = dissolved;
      aq.volumeMl += dissolvedG / d.density;
      waterG += dissolvedG;
    }
    const rest = n - dissolved;
    if (rest > 1e-12) {
      org.species[s] = rest;
      org.volumeMl += (rest * d.molarMass) / d.density;
      orgMass += rest * d.molarMass;
    }
  }
  aq.density = aq.volumeMl > 0 ? waterG / aq.volumeMl : sepData.water.density;
  const out: Layer[] = [];
  if (aq.volumeMl > 0.01) out.push(aq);
  if (org.volumeMl > 0.01) {
    org.density = orgMass / org.volumeMl;
    out.push(org);
  }
  return out.sort((a, b) => b.density - a.density);
}

/** Run the lower layer out of the separating funnel into a receiver. Returns that layer. */
export function drainLowerLayer(from: Vessel, into: Vessel, t: number): Layer | null {
  const ls = layers(from);
  if (ls.length < 2) {
    note(from, t, "Only one layer: the liquids mix, so a separating funnel cannot separate them.", "warning");
    return null;
  }
  const low = ls[0];
  for (const [s, n] of Object.entries(low.species)) {
    from.species[s] = Math.max(0, (from.species[s] ?? 0) - n);
    into.species[s] = (into.species[s] ?? 0) + n;
  }
  if (low.aqueous) {
    for (const [id, drops] of Object.entries(from.indicatorDrops)) {
      into.indicatorDrops[id] = (into.indicatorDrops[id] ?? 0) + drops;
      if (!into.indicators.includes(id)) into.indicators.push(id);
    }
    from.indicatorDrops = {};
    from.indicators = [];
  }
  const before = into.volumeMl;
  into.volumeMl += low.volumeMl;
  into.tempC = into.volumeMl > 0 ? (into.tempC * before + from.tempC * low.volumeMl) / into.volumeMl : from.tempC;
  from.volumeMl = Math.max(0, from.volumeMl - low.volumeMl);
  note(into, t, `Lower ${low.name} run off (${low.volumeMl.toFixed(1)} cm³, density ${low.density.toFixed(2)} g/cm³). Close the tap as the boundary reaches it.`, "info");
  return low;
}

/**
 * Distil until the thermometer at the still head reaches `headC`: every liquid that boils
 * at or below it is collected (lowest boiling first), dissolved salts and solids stay in
 * the flask. At 100 °C water distils too, leaving 2 cm³ so the flask never boils dry.
 * Ideal behaviour: azeotropes and partial co-distillation are not modelled.
 */
export function distil(from: Vessel, into: Vessel, headC: number, t: number): { collectedMl: number; fractions: string[] } {
  const fractions: string[] = [];
  let collected = 0;
  const order = Object.entries(sepData.liquids)
    .filter(([s, d]) => (from.species[s] ?? 0) > 0 && d.bp <= headC)
    .sort((a, b) => a[1].bp - b[1].bp);
  for (const [s, d] of order) {
    const ml = organicVolume(from, s);
    const room = into.capacityMl - into.volumeMl;
    const f = Math.min(1, room / Math.max(ml, 1e-9));
    const n = (from.species[s] ?? 0) * f;
    from.species[s] = (from.species[s] ?? 0) - n;
    into.species[s] = (into.species[s] ?? 0) + n;
    from.volumeMl -= ml * f;
    into.volumeMl += ml * f;
    collected += ml * f;
    fractions.push(`${d.name} (bp ${d.bp} °C)`);
  }
  if (headC >= sepData.water.bp) {
    const water = waterVolume(from);
    const ml = Math.max(0, Math.min(water - sepData.distilLeavesMl, into.capacityMl - into.volumeMl));
    if (ml > 0) {
      from.volumeMl -= ml;
      into.volumeMl += ml;
      collected += ml;
      fractions.push("water (bp 100 °C)");
    }
  }
  into.tempC = Math.max(into.tempC, 25);
  note(
    into,
    t,
    fractions.length
      ? `Distillate collected: ${collected.toFixed(1)} cm³ of ${fractions.join(", then ")}. Salts and other non-volatile substances stay in the flask.`
      : `Nothing distilled below ${headC} °C.`,
    "info",
  );
  return { collectedMl: collected, fractions };
}
