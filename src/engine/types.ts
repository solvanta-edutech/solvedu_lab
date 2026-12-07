// Shared types for the EduLabs chemistry engine.
// Everything about the science lives in JSON data; this file only describes its shape.

export type Species = string; // e.g. "H+", "Mg(s)", "CO2(g)"

export interface Item {
  id: string;
  name: string;
  formula: string;
  label: string;
  kind: "liquid" | "solid" | "indicator";
  indicator?: string;
  dispense: { volumeMl: number; adds: Record<Species, number> }; // moles added per dispense
  color: string;
  hazard?: string;
  /** EduLabs inventory record (CHEM-NNNN) this bottle comes from, if any. */
  chemId?: string;
  /** Where the bottle sits: lower or upper shelf tier, or on the bench. */
  shelf?: "lower" | "upper" | "bench";
}

export interface Reaction {
  id: string;
  name: string;
  equation: string;
  reactants: Record<Species, number>; // stoichiometric coefficients
  products: Record<Species, number>;
  mode: "instant" | "surface"; // surface = rate-limited (solid surface or slow reaction)
  rateK?: number; // mol/s per (mol/L) of aqueous reactants, for surface mode
  deltaH_kJ: number; // per mole of reaction extent
  observations: string[];
  level: number;
  verifiedBy: string;
}

export interface IndicatorRange {
  maxPH: number;
  color: string;
  alpha: number;
  label: string;
}

/** Dissolved carbonate equilibrium (CO3^2- / HCO3- / H2CO3). */
export interface CarbonateData {
  pKa1: number;
  pKa2: number;
  co2SaturationM: number;
  species: Species[];
}

export interface ReactionData {
  carbonate?: CarbonateData;
  reactions: Reaction[];
  spectators: Species[];
  noReaction: [Species, Species][];
  indicators: Record<string, IndicatorRange[]>;
}

export interface Observation {
  t: number; // seconds since session start
  text: string;
  kind: "observation" | "warning" | "info" | "test";
}

export interface Vessel {
  capacityMl: number;
  volumeMl: number;
  tempC: number;
  species: Record<Species, number>; // moles
  indicators: string[];
  gasRate: Record<Species, number>; // mol/s produced in the last step
  lastGasAt: Record<Species, number>; // time a gas was last produced
  activeSince: Record<string, number>; // reaction id -> time it last started (for observation messages)
  lastActiveAt: Record<string, number>;
  observations: Observation[];
  /** Indicator drops added, per indicator id (one drop = 0.05 mL). */
  indicatorDrops: Record<string, number>;
  /** pH from the equilibrium solver when a weak acid/base system is present. */
  eqPH?: number;
}

export interface Readings {
  volumeMl: number;
  tempC: number;
  pH: number;
  liquidColor: string;
  liquidAlpha: number;
  colourLabel: string;
  bubbleRate: number; // total gas mol/s
  solids: { mg: number; caco3: number; cu: number; precipitate: number };
  hasLiquid: boolean;
}
