/**
 * EduLabs Sandbox — dissolved atmospheric gases.
 *
 * Water that has stood in contact with air is not pure H₂O: it holds dissolved oxygen and
 * nitrogen, which is why a beaker of cold water grows bubbles on its inside wall long before
 * it boils, and why fish can breathe. The engine's reaction data does not model that (no
 * reaction produces or consumes O₂(g) or N₂(g)), so this module seeds it from Henry's law —
 * the species list then shows O₂(g) and N₂(g) in plain water, as a real readout would, with
 * numbers that come from published constants rather than from a guess.
 *
 * No DOM here: this is plain arithmetic over a `Vessel`, unit-testable in Node.
 *
 * ── Model ───────────────────────────────────────────────────────────────────────────────
 * Henry's law in its solubility form, c = H^cp(T) · p, with the van 't Hoff temperature
 * dependence H(T) = H°·exp(B·(1/T − 1/298.15)).
 *
 * The partial pressure of each gas is its dry-air mole fraction times the *dry* part of the
 * room air, p_dry = p_total − p_H₂O(T). Air over water is always saturated with water
 * vapour, so taking p_total straight would over-state the dissolved gases — by 3 % at 25 °C
 * and by a factor of two at 80 °C. It is also the main reason hot water degasses: at 100 °C
 * the water vapour has displaced all the air, so p_dry is zero and no gas stays in solution.
 *
 * ── Limits, stated honestly ─────────────────────────────────────────────────────────────
 * • Fresh water only: no salinity correction (sea water holds ~20 % less).
 * • A single van 't Hoff coefficient is fitted near 298 K. It tracks published solubility
 *   tables to about ±5 % up to ~40 °C and gets progressively too steep above that (at 80 °C
 *   it gives ≈2.1 mg/L O₂ where tables give ≈2.9), because the enthalpy of solution is not
 *   really constant. Direction and order of magnitude stay right, which is what the teaching
 *   point needs; the readout is not offered as an analytical dissolved-oxygen figure.
 * • Equilibrium only: there is no rate of uptake. Water is seeded already air-saturated,
 *   which is true of tap or bench water and not of freshly boiled water.
 */
import type { Species, Vessel } from "./types";
import { AMBIENT } from "./types";

/**
 * Dry-air composition, mole fraction.
 * Source: NASA Earth Fact Sheet / NOAA "U.S. Standard Atmosphere" composition of dry air —
 * N₂ 78.084 %, O₂ 20.946 %, Ar 0.934 %, CO₂ ~0.042 %. Only O₂ and N₂ are modelled here;
 * argon is inert and invisible to the readout, and CO₂ already has its own carbonate
 * equilibrium in the engine (reactions.json `carbonate`), so seeding it here would double-count.
 */
export const AIR_COMPOSITION: Readonly<Record<Species, number>> = {
  "O2(g)": 0.2095,
  "N2(g)": 0.7808,
};

interface HenryGas {
  /** H^cp at 298.15 K, in mol/(L·kPa). */
  H298: number;
  /** van 't Hoff coefficient d(ln k_H)/d(1/T), in K. Positive ⇒ solubility falls as T rises. */
  B: number;
  /** g/mol, for the mg/L figures quoted in tests and on screen. */
  molarMassG: number;
}

/**
 * Henry's-law solubility constants for air gases in water.
 *
 * Source: NIST Chemistry WebBook, SRD 69, "Henry's Law data", data compiled by Rolf Sander
 * (the same compilation published as R. Sander, "Compilation of Henry's law constants (version
 * 4.0) for water as solvent", Atmos. Chem. Phys. 15, 4399–4981, 2015).
 *   O₂ (CAS 7782-44-7): k°H = 1.3×10⁻³ mol/(kg·bar), d(ln k_H)/d(1/T) = 1500 K
 *   N₂ (CAS 7727-37-9): k°H = 6.5×10⁻⁴ mol/(kg·bar), d(ln k_H)/d(1/T) = 1300 K
 * Converted to mol/(L·kPa) by 1 bar = 100 kPa and 1 kg water ≈ 1.0 L (0.997 kg/L at 25 °C;
 * the 0.3 % difference is far inside the spread of the published constants themselves).
 */
const HENRY: Readonly<Record<Species, HenryGas>> = {
  "O2(g)": { H298: 1.3e-5, B: 1500, molarMassG: 31.998 },
  "N2(g)": { H298: 6.5e-6, B: 1300, molarMassG: 28.0134 },
};

/** Molar masses of the modelled gases, g/mol — exported so callers can show mg/L. */
export const AIR_MOLAR_MASS: Readonly<Record<Species, number>> = {
  "O2(g)": HENRY["O2(g)"].molarMassG,
  "N2(g)": HENRY["N2(g)"].molarMassG,
};

/**
 * Saturation vapour pressure of water, kPa.
 * Source: Buck, A. L., "New equations for computing vapor pressure and enhancement factor",
 * J. Appl. Meteorol. 20, 1527–1532 (1981), as revised in Buck Research CR-1A manual (1996).
 * Within 0.1 % of reference tables from 0 to 100 °C (3.17 kPa at 25 °C, 47.4 kPa at 80 °C).
 */
export function waterVapourKPa(tempC: number): number {
  return 0.61121 * Math.exp((18.678 - tempC / 234.5) * (tempC / (257.14 + tempC)));
}

/** Henry constant for one gas at a temperature, mol/(L·kPa). */
function henryAt(gas: Species, tempC: number): number {
  const h = HENRY[gas];
  const T = tempC + 273.15;
  // van 't Hoff. T is clamped away from absolute zero so a nonsense input cannot produce Infinity.
  return h.H298 * Math.exp(h.B * (1 / Math.max(T, 1) - 1 / 298.15));
}

/**
 * Henry's-law solubility of air gases in water at a given temperature.
 *
 * Returns **moles** dissolved in `volumeMl` of water that has equilibrated with room air at
 * `AMBIENT.kPa`. Divide by the volume in litres for mol/L.
 *
 * Checked at 25 °C and 101 kPa (`AMBIENT`) against the accepted figures for air-saturated
 * fresh water:
 *   O₂  2.664×10⁻⁴ mol/L = 8.53 mg/L   (accepted ≈2.6×10⁻⁴ mol/L, 8.3 mg/L → +2.7 %)
 *   N₂  4.965×10⁻⁴ mol/L = 13.91 mg/L  (accepted ≈5.0×10⁻⁴ mol/L, 14 mg/L  → −0.7 %)
 */
export function dissolvedAir(volumeMl: number, tempC: number): { "O2(g)": number; "N2(g)": number } {
  const litres = Math.max(volumeMl, 0) / 1000;
  // Above 100 °C the vapour has pushed all the air out: p_dry clamps to zero, not negative.
  const pDry = Math.max(AMBIENT.kPa - waterVapourKPa(tempC), 0);
  const of = (gas: Species) => henryAt(gas, tempC) * AIR_COMPOSITION[gas] * pDry * litres;
  return { "O2(g)": of("O2(g)"), "N2(g)": of("N2(g)") };
}

/**
 * Seed a vessel's water with dissolved atmospheric gases (call when water is first added).
 *
 * `addedMl` is the volume that just went in, so pouring 20 mL twice seeds the same amount as
 * pouring 40 mL once. It adds to `v.species` only: it touches no indicator, no temperature and
 * no H⁺/OH⁻, so the pH reading is unchanged — dissolved O₂ and N₂ are neutral, and CO₂, the
 * air gas that *does* acidify water, is left to the engine's own carbonate equilibrium.
 *
 * Deliberately silent (no `note`): water goes into vessels constantly, and an observation each
 * time would bury the events the learner is meant to read.
 */
export function seedDissolvedAir(v: Vessel, addedMl: number, tempC: number = AMBIENT.tempC): void {
  if (!(addedMl > 0)) return;
  const air = dissolvedAir(addedMl, tempC);
  for (const gas of Object.keys(air) as (keyof typeof air)[]) {
    const n = air[gas];
    if (n > 0) v.species[gas] = (v.species[gas] ?? 0) + n;
  }
}

/**
 * How much of a dissolved gas is driven off as the water warms, in mol.
 *
 * Warming lowers both H^cp (van 't Hoff) and the dry-air partial pressure (more water vapour),
 * so the equilibrium amount falls and the surplus leaves as the bubbles that appear on the
 * inside of a beaker well before it boils. Cooling returns zeros: re-dissolving from the air is
 * slow and surface-limited, and this module models equilibrium, not a rate — inventing an
 * uptake would be worse than saying nothing.
 *
 * Pure: it reports, it does not change the vessel. The caller decides whether to subtract the
 * amount from `v.species`, turn it into a gas rate, or just draw bubbles. The result is capped
 * at what the vessel actually holds, so it can never degas gas that was never seeded.
 */
export function degassedOnWarming(v: Vessel, fromC: number, toC: number): Record<string, number> {
  const out: Record<string, number> = { "O2(g)": 0, "N2(g)": 0 };
  if (!(toC > fromC) || !(v.volumeMl > 0)) return out;
  const before = dissolvedAir(v.volumeMl, fromC);
  const after = dissolvedAir(v.volumeMl, toC);
  for (const gas of Object.keys(out) as (keyof typeof before)[]) {
    const drop = before[gas] - after[gas];
    out[gas] = Math.max(0, Math.min(drop, v.species[gas] ?? 0));
  }
  return out;
}
