/**
 * EduLabs measuring instruments: burette, pipettes, measuring cylinders, volumetric flask,
 * thermometer and balance, with the accuracy of real school (Class B) equipment.
 *
 * Two kinds of error are kept apart, as in a real lab:
 *  - Calibration error: each piece of glassware is fixed within its published tolerance
 *    (drawn once per session from a seeded generator, so a session can be replayed).
 *  - Reading precision: scales are read to half a division (burette to 0.05 cm³,
 *    thermometer to 0.5 °C) and the balance shows 0.01 g.
 *
 * The engine always knows the true volume delivered; learners only ever see readings.
 * Mirrored in app/lib/engine/instruments.dart (same seeded generator, same results).
 */
import specJson from "../data/instruments.json";

export interface BuretteSpec {
  id: string;
  name: string;
  capacityCm3: number;
  divisionCm3: number;
  readToCm3: number;
  toleranceCm3: number;
  dropCm3: number;
  dropSpreadCm3: number;
  flowCm3PerS: number;
  fillStartMaxCm3: number;
  readTopFor: string[];
}
export interface PipetteSpec { id: string; name: string; capacityCm3: number; toleranceCm3: number; recordAs: string }
export interface CylinderSpec { id: string; name: string; capacityCm3: number; divisionCm3: number; toleranceCm3: number }
export interface FlaskSpec { id: string; name: string; capacityCm3: number; toleranceCm3: number }
export interface ThermometerSpec { id: string; name: string; minC: number; maxC: number; divisionC: number; readToC: number; toleranceC: number }
export interface BalanceSpec { id: string; name: string; capacityG: number; readabilityG: number }
export interface InstrumentSpecs {
  burette: BuretteSpec;
  pipettes: PipetteSpec[];
  cylinders: CylinderSpec[];
  volumetricFlask: FlaskSpec;
  thermometer: ThermometerSpec;
  balance: BalanceSpec;
  titration: { concordanceCm3: number; recordDecimals: number };
  heating: { hotplateW: Record<"off" | "low" | "medium" | "high", number>; bunsenW: number; bathMinC: number; bathMaxC: number };
}
export const instrumentSpecs = specJson as unknown as InstrumentSpecs;

/** Seeded generator (mulberry32): the same seed gives the same glassware on web and app. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Round to a step (e.g. 0.05) without binary-float tails. */
export function roundTo(x: number, step: number): number {
  const decimals = Math.max(0, Math.ceil(-Math.log10(step) - 1e-9) + 1);
  return Number((Math.round(x / step) * step).toFixed(decimals));
}

/** A fixed calibration error inside ±tolerance (kept within 90 % so every item passes its class). */
function calibrationError(rand: () => number, tolerance: number): number {
  return (rand() * 2 - 1) * tolerance * 0.9;
}

export interface ReadingCheck {
  ok: boolean;
  value?: number;
  message: string;
}

/**
 * 50 cm³ burette. `scale` is the true position of the meniscus on the scale (0 at the top).
 * Delivered volume = scale change × (1 + calibration error / capacity), so the whole
 * 50 cm³ delivers within ±tolerance.
 */
export class Burette {
  readonly spec: BuretteSpec;
  private readonly rand: () => number;
  /** True delivered cm³ per scale cm³ (this burette's calibration). */
  readonly calFactor: number;
  itemId: string | null = null;
  /** True scale position of the bottom of the meniscus, cm³. */
  scale = 0;

  constructor(spec: BuretteSpec, rand: () => number) {
    this.spec = spec;
    this.rand = rand;
    this.calFactor = 1 + calibrationError(rand, spec.toleranceCm3) / spec.capacityCm3;
  }

  /**
   * Fill (via a funnel, then let a little run out to clear the jet): the meniscus ends a little below 0.00.
   * The same solution is topped up. Another one replaces what was left, which goes to waste: that volume
   * (true cm³) is returned, for the caller to record.
   */
  fill(itemId: string): number {
    const toWaste = this.itemId === itemId ? 0 : this.remainingCm3;
    this.itemId = itemId;
    this.scale = this.rand() * this.spec.fillStartMaxCm3;
    return toWaste;
  }

  get remainingCm3(): number {
    return this.itemId ? Math.max(0, (this.spec.capacityCm3 - this.scale) * this.calFactor) : 0;
  }

  /** Dark solutions are read at the top of the meniscus. */
  readsTop(): boolean {
    return !!this.itemId && this.spec.readTopFor.includes(this.itemId);
  }

  /** Scale value at the reading point (bottom of meniscus, or top for dark solutions). */
  exactReading(): number {
    // The top of the meniscus sits about 0.04 cm³ higher up the tube (smaller number): display value.
    return Math.max(0, this.scale - (this.readsTop() ? 0.04 : 0));
  }

  /** The reading a careful learner records: nearest 0.05 cm³, 2 decimal places. */
  correctReading(): number {
    return roundTo(this.exactReading(), this.spec.readToCm3);
  }

  /** Deliver one drop; returns the true volume delivered (0 when empty). */
  drop(): number {
    if (!this.itemId) return 0;
    const d = this.spec.dropCm3 + (this.rand() * 2 - 1) * this.spec.dropSpreadCm3;
    return this.deliverTrue(d);
  }

  /** Tap fully open for `seconds`; returns the true volume delivered. */
  run(seconds: number): number {
    if (!this.itemId) return 0;
    return this.deliverTrue(this.spec.flowCm3PerS * seconds);
  }

  /**
   * Put back a volume that left the scale but could not be delivered (the receiving
   * vessel was full, or the safety gate blocked the transfer). This is the conservation
   * half of the overflow fix: a refused transfer must never lose liquid.
   */
  refund(trueCm3: number): number {
    if (!this.itemId || !(trueCm3 > 0)) return 0;
    const before = this.scale;
    this.scale = Math.max(0, this.scale - trueCm3 / this.calFactor);
    return (before - this.scale) * this.calFactor;
  }

  /** Empty the burette back to the store state (used by a full experiment reset). */
  empty() {
    this.itemId = null;
    this.scale = 0;
  }

  private deliverTrue(trueCm3: number): number {
    const v = Math.min(trueCm3, this.remainingCm3);
    this.scale += v / this.calFactor;
    return v;
  }

  /**
   * Check a reading a learner typed. It must have 2 decimal places, end in 0 or 5
   * (half a 0.1 division) and be within 0.05 cm³ of the meniscus.
   */
  checkReading(text: string): ReadingCheck {
    const t = text.trim();
    if (!/^\d{1,2}\.\d{2}$/.test(t)) {
      return { ok: false, message: "Write the reading to 2 decimal places, e.g. 0.00 or 23.45 (WAEC asks for 2 d.p.)." };
    }
    const value = Number(t);
    const last = t.charAt(t.length - 1);
    if (last !== "0" && last !== "5") {
      return { ok: false, message: "A burette reads to the nearest 0.05 cm³, so the last digit is 0 or 5." };
    }
    if (Math.abs(value - this.exactReading()) > this.spec.readToCm3 + 1e-9) {
      const where = this.readsTop() ? "top" : "bottom";
      return { ok: false, message: `Look again: read the ${where} of the meniscus at eye level. The scale numbers increase downwards.` };
    }
    return { ok: true, value, message: "Reading recorded." };
  }
}

/** Volumetric (one-mark) pipette: always delivers the same true volume, within its class. */
export class Pipette {
  readonly spec: PipetteSpec;
  readonly trueVolumeCm3: number;
  constructor(spec: PipetteSpec, rand: () => number) {
    this.spec = spec;
    this.trueVolumeCm3 = spec.capacityCm3 + calibrationError(rand, spec.toleranceCm3);
  }
}

/** Measuring cylinder: calibration error scales with the volume; filling to a mark adds ±¼ division. */
export class MeasuringCylinder {
  readonly spec: CylinderSpec;
  private readonly rand: () => number;
  readonly calErrorAtFull: number;
  constructor(spec: CylinderSpec, rand: () => number) {
    this.spec = spec;
    this.rand = rand;
    this.calErrorAtFull = calibrationError(rand, spec.toleranceCm3);
  }

  /** Smallest volume worth measuring: one division. */
  validTarget(target: number): string | null {
    if (!(target > 0)) return "Enter a volume greater than 0.";
    if (target > this.spec.capacityCm3) return `Too much for a ${this.spec.capacityCm3} cm³ cylinder: choose a bigger one.`;
    if (target < this.spec.divisionCm3) return `Below one division (${this.spec.divisionCm3} cm³): use a smaller cylinder or a pipette.`;
    return null;
  }

  /** Measure up to the mark for `target`; returns the true volume and the recorded reading. */
  measure(target: number): { trueCm3: number; recorded: number } {
    const scale = roundTo(target, this.spec.divisionCm3 / 2);
    const fillingError = (this.rand() * 2 - 1) * this.spec.divisionCm3 / 4;
    const trueCm3 = (scale + fillingError) * (1 + this.calErrorAtFull / this.spec.capacityCm3);
    return { trueCm3: Math.max(0, trueCm3), recorded: scale };
  }
}

/** Liquid-in-glass thermometer: fixed offset within ±1 °C, read to 0.5 °C, limited to its range. */
export class Thermometer {
  readonly spec: ThermometerSpec;
  readonly offsetC: number;
  constructor(spec: ThermometerSpec, rand: () => number) {
    this.spec = spec;
    this.offsetC = calibrationError(rand, spec.toleranceC);
  }
  /** Reading to 0.5 °C, or null when off the scale. */
  reading(trueC: number): number | null {
    const shown = trueC + this.offsetC;
    if (shown < this.spec.minC || shown > this.spec.maxC) return null;
    return roundTo(shown, this.spec.readToC);
  }
}

/** Top-pan balance: shows 0.01 g; can be tared. */
export class Balance {
  readonly spec: BalanceSpec;
  private tareG = 0;
  constructor(spec: BalanceSpec) {
    this.spec = spec;
  }
  tare(currentG: number) {
    this.tareG = currentG;
  }
  /** Display reading, or null when overloaded. */
  reading(loadG: number): number | null {
    if (loadG > this.spec.capacityG) return null;
    return roundTo(loadG - this.tareG, this.spec.readabilityG);
  }
}

/** One set of bench instruments for a session (seeded, so it can be replayed). */
export class InstrumentSet {
  readonly seed: number;
  readonly burette: Burette;
  readonly pipettes: Pipette[];
  readonly cylinders: MeasuringCylinder[];
  readonly flaskTrueCm3: number;
  readonly thermometer: Thermometer;
  readonly balance: Balance;

  /** How many times this glassware's chance has been drawn on, so that a saved session goes on with the same luck. */
  get draws(): number {
    return this.drawn;
  }
  private drawn = 0;
  private readonly draw: () => number;
  /** Go on from a later draw. It never goes back: chance that has been used is used. */
  drawnTo(n: number) {
    while (this.drawn < n) this.draw();
  }

  constructor(seed: number, specs: InstrumentSpecs = instrumentSpecs) {
    this.seed = seed;
    const next = seededRandom(seed);
    const rand = (this.draw = () => (this.drawn++, next()));
    // Order matters: the same seed must give the same glassware in the app.
    this.burette = new Burette(specs.burette, rand);
    this.pipettes = specs.pipettes.map((p) => new Pipette(p, rand));
    this.cylinders = specs.cylinders.map((c) => new MeasuringCylinder(c, rand));
    this.flaskTrueCm3 = specs.volumetricFlask.capacityCm3 + calibrationError(rand, specs.volumetricFlask.toleranceCm3);
    this.thermometer = new Thermometer(specs.thermometer, rand);
    this.balance = new Balance(specs.balance);
  }
}

// ------------------------------------------------------------------ titration results table

export interface TitrationRow {
  initial: number;
  final: number;
  rough: boolean;
}

/** Titre (final − initial) to 2 decimal places. */
export function titreOf(row: TitrationRow): number {
  return roundTo(row.final - row.initial, 0.01);
}

export interface TitrationSummary {
  titres: number[];
  /** Indexes (into rows) of the concordant accurate titres used for the average. */
  concordant: number[];
  average: number | null;
  message: string;
}

/**
 * Concordant titres: the largest set of accurate (non-rough) titres that all lie within
 * `tolerance` of each other (ties: the tightest set, then the latest). Average of that set, 2 d.p.
 */
export function summariseTitration(rows: TitrationRow[], tolerance = instrumentSpecs.titration.concordanceCm3): TitrationSummary {
  const titres = rows.map(titreOf);
  const accurate = rows.map((r, i) => ({ i, t: titres[i] })).filter((x) => !rows[x.i].rough);
  let best: number[] = [];
  let bestSpread = Infinity;
  for (const a of accurate) {
    const group = accurate.filter((b) => b.t >= a.t - 1e-9 && b.t <= a.t + tolerance + 1e-9);
    const spread = Math.max(...group.map((g) => g.t)) - Math.min(...group.map((g) => g.t));
    const later = group.length && best.length && Math.max(...group.map((g) => g.i)) > Math.max(...best);
    if (group.length > best.length || (group.length === best.length && (spread < bestSpread - 1e-9 || (Math.abs(spread - bestSpread) < 1e-9 && later)))) {
      best = group.map((g) => g.i);
      bestSpread = spread;
    }
  }
  if (best.length < 2) {
    return {
      titres,
      concordant: [],
      average: null,
      message: accurate.length < 2
        ? "Do at least two accurate titrations after the rough one."
        : `No two accurate titres agree within ${tolerance.toFixed(2)} cm³ yet: repeat the titration.`,
    };
  }
  const average = roundTo(best.reduce((s, i) => s + titres[i], 0) / best.length, 0.01);
  return {
    titres,
    concordant: best,
    average,
    message: `Average of the concordant titres (${best.map((i) => titres[i].toFixed(2)).join(", ")}) = ${average.toFixed(2)} cm³.`,
  };
}
