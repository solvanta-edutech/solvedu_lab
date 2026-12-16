/**
 * The gas above the liquid in an open vessel.
 *
 * A gas given off by a reaction rises out of the liquid into the space above it, and because it
 * arrives at room pressure it pushes the air ahead of it out of the mouth. That is why a test tube
 * of magnesium and acid soon holds enough hydrogen to pop, and a beaker of marble chips and acid
 * fills with carbon dioxide that you can "pour" (it is half again as dense as air).
 *
 * Two things change the amount:
 *  - production: what the reactions give off this tick (the engine's `gasRate`);
 *  - mixing: draughts and diffusion swap it for room air at the mouth. That is quick for a wide
 *    beaker and slow for a narrow tube. A gas denser than air lies in the vessel longer, and a
 *    light one escapes upwards sooner.
 * The space can never hold more gas than fills it at room pressure. Any excess is pushed out of
 * the mouth, which is why the fraction of gas above the liquid tops out at 100 %.
 *
 * A stoppered vessel keeps its own count of the extra gas forced in above room pressure
 * (`headGas`, which sets the pressure). When the stopper comes out, or pops out, that gas
 * joins this one and the excess rushes out.
 */
import type { Species, Vessel } from "./types";
import { roomKPa } from "./room";

const R = 8.314; // J/(mol K)
/** Mole fraction of oxygen in dry air. */
export const AIR_O2 = 0.2095;
/** Below this many moles a gas has mixed away. */
const TRACE = 1e-9;

/**
 * How long (s) a gas lingers above the liquid before mixing with room air takes most of it,
 * for this vessel's mouth. These are teaching values that give the right order: a gas holds for
 * many seconds in a test tube and only a few in a beaker; CO₂ lingers and H₂ escapes upwards.
 */
export function lingerS(v: Vessel, gas: Species): number {
  const base = v.neck === "narrow" ? (v.capacityMl <= 50 ? 30 : 18) : 8;
  const buoyancy = gas === "CO2(g)" ? 2.5 : gas === "H2(g)" ? 0.35 : gas === "NH3(g)" ? 0.6 : 1;
  return base * buoyancy;
}

/** Volume of the space above the liquid, cm³. */
export function headspaceMl(v: Vessel): number {
  return Math.max(v.capacityMl - v.volumeMl, 0.5);
}

/** Moles of gas that fill the space above the liquid at room pressure. */
export function fullMol(v: Vessel): number {
  return (roomKPa() * 1000 * headspaceMl(v) * 1e-6) / (R * (v.tempC + 273.15)); // the room's air pressure
}

/** If more gas is above the liquid than the space holds at room pressure, the excess goes out of the mouth. */
function capToFull(v: Vessel) {
  const total = Object.values(v.openGas).reduce((a, b) => a + b, 0);
  const max = fullMol(v);
  if (total > max) for (const s of Object.keys(v.openGas)) v.openGas[s] *= max / total;
}

/** One tick for an open vessel: gas given off arrives, room air mixes some away, excess is pushed out. */
export function openGasStep(v: Vessel, dt: number) {
  for (const [s, rate] of Object.entries(v.gasRate)) {
    const n = rate * dt;
    if (n > 0) v.openGas[s] = (v.openGas[s] ?? 0) + n;
  }
  for (const s of Object.keys(v.openGas)) {
    v.openGas[s] *= Math.exp(-dt / lingerS(v, s));
    if (!(v.openGas[s] > TRACE)) delete v.openGas[s];
  }
  capToFull(v);
}

/** The stopper is out (taken out, or blown out): the trapped gas joins the rest and the excess escapes. */
export function releaseToOpen(v: Vessel) {
  for (const [s, n] of Object.entries(v.headGas)) if (n > 0) v.openGas[s] = (v.openGas[s] ?? 0) + n;
  v.headGas = {};
  capToFull(v);
}

/**
 * What the space above the liquid is made of, as mole fractions: each gas given off, the
 * room air left between them, and the oxygen that air and any oxygen given off add up to.
 */
export function headspaceMix(v: Vessel): { gases: Record<Species, number>; air: number; o2: number } {
  const full = fullMol(v);
  const gases: Record<Species, number> = {};
  let sum = 0;
  for (const [s, n] of Object.entries(v.openGas)) {
    const f = Math.min(1, n / full);
    if (f > 1e-4) gases[s] = f;
    sum += f;
  }
  const air = Math.max(0, 1 - sum);
  return { gases, air, o2: air * AIR_O2 + (gases["O2(g)"] ?? 0) };
}

/**
 * The mix at a depth into the space above the liquid: 0 at the mouth, 1 just above the liquid.
 * A dense gas such as carbon dioxide settles towards the liquid in still air, so lower down
 * there is more of it than the average. (That is why a lighted splint lowered into a beaker of
 * marble chips and acid goes out, though it burns on at the rim.) A light gas such as hydrogen
 * rises, and is a little richer at the mouth.
 */
export function headspaceMixAt(v: Vessel, depth: number) {
  const mix = headspaceMix(v);
  const d = Math.min(1, Math.max(0, depth));
  const gases: Record<Species, number> = {};
  for (const [s, f] of Object.entries(mix.gases)) {
    const k = s === "CO2(g)" ? 0.4 + 2.6 * d : s === "H2(g)" ? 1.25 - 0.5 * d : 1;
    gases[s] = Math.min(1, f * k);
  }
  const sum = Object.values(gases).reduce((a, b) => a + b, 0);
  if (sum > 1) for (const s of Object.keys(gases)) gases[s] /= sum;
  const air = Math.max(0, 1 - Math.min(1, sum));
  return { gases, air, o2: air * AIR_O2 + (gases["O2(g)"] ?? 0) };
}
