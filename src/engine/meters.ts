/**
 * EduLabs meters: pH meter, conductivity meter, colorimeter and stopwatch.
 * Pure functions on a Vessel plus the engine's readings; mirrored in app/lib/engine/meters.dart.
 *
 * Sources and display choices are in src/data/instruments.json ("meters").
 */
import { indicatorsSeen } from "./indicators";
import specJson from "../data/instruments.json";
import { readings } from "./chemistry";
import { roundTo, seededRandom } from "./instruments";
import type { ReactionData, Vessel } from "./types";

interface MeterSpecs {
  phMeter: { resolution: number; accuracyCalibrated: number; buffers: number[]; uncalibratedOffsetMax: number; uncalibratedSlopeErrorMax: number };
  conductivity: { sigFigs: number; accuracyPct: number; tempCoeffPerK: number; lambda: Record<string, number> };
  colorimeter: {
    pathCm: number;
    decimals: number;
    maxA: number;
    filters: { nm: number; name: string }[];
    epsilon: Record<string, Record<string, number>>;
    turbidity: { species: string; perMolPerL: number };
    unzeroedOffset: number;
  };
  stopwatch: { resolution: number };
}
export const meterSpecs = (specJson as unknown as { meters: MeterSpecs }).meters;

const litresOf = (v: Vessel) => Math.max(v.volumeMl / 1000, 1e-12);

/** Ions are species ending in a charge (H+, SO4^2-, Fe3+ …); (aq)/(s)/(l)/(g) species are neutral. */
export function isIon(s: string): boolean {
  return /[+-]$/.test(s);
}

// ------------------------------------------------------------------ pH meter

export interface PhReading {
  /** Displayed value (0.01 pH), or null for "---" (empty, unmodelled, or probe out of liquid). */
  value: number | null;
  calibrated: boolean;
}

/**
 * pH meter with a glass electrode. Before calibration it reads with an offset and slope
 * error (seeded, so a session replays the same); after a two-point calibration with the
 * pH 4 and 7 buffers it is within ±0.02 pH.
 */
export class PhMeter {
  readonly offset: number;
  readonly slope: number;
  private readonly residual: number;
  calibrated = false;

  constructor(seed: number) {
    const r = seededRandom(seed ^ 0x9e3779b9);
    const s = meterSpecs.phMeter;
    this.offset = (r() * 2 - 1) * s.uncalibratedOffsetMax;
    this.slope = 1 + (r() * 2 - 1) * s.uncalibratedSlopeErrorMax;
    this.residual = (r() * 2 - 1) * s.accuracyCalibrated * 0.9;
  }

  calibrate() {
    this.calibrated = true;
  }

  /** Reading for a true pH (NaN when there is nothing to read). */
  read(truePH: number): PhReading {
    if (!Number.isFinite(truePH)) return { value: null, calibrated: this.calibrated };
    // Electrode errors pivot about pH 7 (the isopotential point), as on a real meter.
    const shown = this.calibrated ? truePH + this.residual : 7 + (truePH - 7) * this.slope + this.offset;
    return { value: roundTo(Math.max(0, Math.min(14, shown)), meterSpecs.phMeter.resolution), calibrated: this.calibrated };
  }
}

// ------------------------------------------------------------------ conductivity meter

export interface ConductivityReading {
  /** µS/cm, rounded to the meter's 3 significant figures; null when the probe is not in liquid. */
  uScm: number | null;
  /** Ions present that have no conductivity value (so they are not counted). */
  missing: string[];
}

/** Round to n significant figures. */
export function sigFig(x: number, n: number): number {
  if (x === 0) return 0;
  const p = Math.floor(Math.log10(Math.abs(x))) - n + 1;
  return roundTo(x, Math.pow(10, p));
}

/**
 * κ = Σ λᵢ cᵢ (Kohlrausch), λ in S cm² mol⁻¹, c in mol/L → κ in S/cm = Σ λc / 1000,
 * so µS/cm = Σ λc × 1000. Corrected by +2 % per K above 25 °C.
 */
export function conductivity(v: Vessel): ConductivityReading {
  if (!(v.volumeMl > 0)) return { uScm: null, missing: [] };
  const spec = meterSpecs.conductivity;
  const L = litresOf(v);
  let k = 0;
  const missing: string[] = [];
  for (const [s, n] of Object.entries(v.species)) {
    if (!isIon(s) || !(n > 1e-12)) continue;
    const lambda = spec.lambda[s];
    if (lambda === undefined) {
      missing.push(s);
      continue;
    }
    k += lambda * (n / L) * 1000;
  }
  // Pure water: about 0.055 µS/cm from its own ions (H+ and OH- at 1e-7 M).
  k += (spec.lambda["H+"] + spec.lambda["OH-"]) * 1e-7 * 1000;
  k *= 1 + spec.tempCoeffPerK * (v.tempC - 25);
  return { uScm: sigFig(k, spec.sigFigs), missing };
}

// ------------------------------------------------------------------ colorimeter

export interface ColorimeterReading {
  /** Absorbance (3 d.p.) or null for "---". */
  A: number | null;
  /** % transmittance, 1 d.p., or null. */
  T: number | null;
  /** Why the meter shows "---", if it does. */
  reason?: string;
}

/** True absorbance of the vessel's liquid at a filter wavelength, or null when a coloured species has no ε. */
export function absorbance(v: Vessel, data: ReactionData, nm: number): { A: number | null; reason?: string } {
  if (!(v.volumeMl > 0)) return { A: null, reason: "No sample" };
  const spec = meterSpecs.colorimeter;
  const L = litresOf(v);
  let A = 0;
  // Coloured species the engine draws: if one is present without a sourced ε, do not guess.
  for (const c of data.colours ?? []) {
    const n = v.species[c.species] ?? 0;
    if (!(n / L >= c.minM)) continue;
    const eps = spec.epsilon[c.species]?.[String(nm)];
    if (eps === undefined) {
      return { A: null, reason: `No ε data for ${c.label} (${c.species}) at ${nm} nm` };
    }
    A += eps * spec.pathCm * (n / L);
  }
  // Cloudiness from fine sulphur (thiosulphate + acid), all wavelengths
  const turb = v.species[spec.turbidity.species] ?? 0;
  A += spec.turbidity.perMolPerL * (turb / L) * spec.pathCm;
  // Indicators are coloured too, but have no sourced ε yet: say so rather than read 0.
  if (indicatorsSeen(v).length && !/colourless/i.test(readings(v, data).colourLabel)) {
    return { A: null, reason: "Indicator colour: no ε data" };
  }
  return { A };
}

/** Colorimeter: zero it on a blank (distilled water) first, or readings carry a small offset. */
export class Colorimeter {
  zeroed = false;
  nm = 525;

  read(v: Vessel, data: ReactionData): ColorimeterReading {
    const spec = meterSpecs.colorimeter;
    const a = absorbance(v, data, this.nm);
    if (a.A === null) return { A: null, T: null, reason: a.reason };
    const shown = Math.min(spec.maxA, a.A + (this.zeroed ? 0 : spec.unzeroedOffset));
    const A = roundTo(shown, Math.pow(10, -spec.decimals));
    return { A, T: roundTo(100 * Math.pow(10, -A), 0.1) };
  }
}

// ------------------------------------------------------------------ stopwatch

/** Stopwatch on lab time (seconds), with laps. */
export class Stopwatch {
  private startedAt: number | null = null;
  private accumulated = 0;
  laps: number[] = [];

  get running() {
    return this.startedAt !== null;
  }

  start(t: number) {
    if (this.startedAt === null) this.startedAt = t;
  }

  stop(t: number) {
    if (this.startedAt !== null) {
      this.accumulated += t - this.startedAt;
      this.startedAt = null;
    }
  }

  lap(t: number) {
    this.laps.push(this.elapsed(t));
  }

  reset() {
    this.startedAt = null;
    this.accumulated = 0;
    this.laps = [];
  }

  /** Elapsed seconds, to the stopwatch's 0.01 s. */
  elapsed(t: number): number {
    const e = this.accumulated + (this.startedAt === null ? 0 : t - this.startedAt);
    return roundTo(e, meterSpecs.stopwatch.resolution);
  }
}

/** m:ss.cc */
export function formatStopwatch(s: number): string {
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m}:${rest.toFixed(2).padStart(5, "0")}`;
}
