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
  /** Where the bottle sits: lower or upper shelf tier, on the bench, or in the stockroom (fetched when picked). */
  shelf?: "lower" | "upper" | "bench" | "stock";
  /**
   * False when the engine has no verified model of this substance yet (e.g. a weak acid or a redox
   * reagent before its reactions are added). Its label and handling still work; the pH reading is
   * withheld rather than shown wrongly.
   */
  modelled?: boolean;
  /** Safety note shown as a warning each time it is added (e.g. teacher-only concentrated acids). */
  caution?: string;
}

/** Colour a dissolved species gives the liquid, scaled by its concentration. */
export interface SpeciesColour {
  species: Species;
  color: string;
  label: string;
  /** Below this concentration (mol/dm³) the colour is not noticeable. */
  minM: number;
  /** At or above this concentration the colour is at full strength. */
  fullM: number;
  /** Label used for dilute solutions (below dilute.belowM), e.g. "pale pink". */
  dilute?: { belowM: number; label: string };
  /** Only applies when this species is also present (e.g. iodine with starch gives blue-black). */
  with?: Species;
}

/** A solid formed in the liquid: its colour tints the mixture and is drawn as particles. */
export interface PrecipitateColour {
  species: Species;
  color: string;
  label: string;
}

export interface Reaction {
  id: string;
  name: string;
  equation: string;
  reactants: Record<Species, number>; // stoichiometric coefficients
  products: Record<Species, number>;
  mode: "instant" | "surface"; // surface = rate-limited (solid surface or slow reaction)
  rateK?: number; // mol/s per (mol/L) of aqueous reactants, for surface mode, at 25 °C
  /** Activation energy (kJ/mol): surface-mode rates follow the Arrhenius equation from 25 °C. */
  Ea_kJ?: number;
  /** Autocatalysis: rate × (1 + [species]/halfConc), e.g. Mn²⁺ speeding up the permanganate–oxalate reaction. */
  autocat?: { species: Species; halfConc: number };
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
  /** Coloured species, applied in order (later entries tint over earlier ones). */
  colours?: SpeciesColour[];
  /** Precipitates the engine can form, with their colours. */
  precipitates?: PrecipitateColour[];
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
  /**
   * Cumulative reaction extent (mol of reaction) per reaction id: how far each reaction has
   * progressed since the vessel was created. Monotonically non-decreasing; a reaction stops
   * gaining progress when its limiting reagent is exhausted. "instant" reactions record their
   * full extent in the tick they run (that tick is their fast-forward).
   */
  progress: Record<string, number>;
  observations: Observation[];
  /** Indicator drops added, per indicator id (one drop = 0.05 mL). */
  indicatorDrops: Record<string, number>;
  /** pH from the equilibrium solver when a weak acid/base system is present. */
  eqPH?: number;
  /** Names of substances in the vessel that the engine does not model (pH is withheld). */
  unmodelled: string[];
  /** Heating: power delivered into the liquid (W), e.g. a hot plate or Bunsen on a tripod. */
  heatW?: number;
  /** Water bath set temperature (°C) when the vessel stands in one; null/undefined = not in a bath. */
  bathC?: number | null;
  /** Time boiling started (for the observation), or undefined. */
  boilingSince?: number;
  /** True after centrifuging: the precipitate is packed at the bottom (until stirred or poured). */
  centrifuged?: boolean;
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
  /** Colour of the main precipitate (for drawing the particles). */
  precipitateColor: string;
  hasLiquid: boolean;
  /** True while the liquid is at its boiling point with heat going in. */
  boiling: boolean;
}
