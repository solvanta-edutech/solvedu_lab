// Shared types for the EduLabs chemistry engine.
// Everything about the science lives in JSON data; this file only describes its shape.

export type Species = string; // e.g. "H+", "Mg(s)", "CO2(g)"

/** Particle form of a solid reagent: the finer the form, the larger the surface area. */
export type ParticleForm = "powder" | "granules" | "ribbon" | "chips";

export interface Item {
  id: string;
  name: string;
  formula: string;
  label: string;
  kind: "liquid" | "solid" | "indicator";
  /** Particle form of a solid reagent (powder > granules > ribbon/chips): a finer form
   *  gives a surface reaction more area to run on. Liquids and indicators have none. */
  form?: ParticleForm;
  indicator?: string;
  dispense: { volumeMl: number; adds: Record<Species, number> }; // moles added per dispense
  color: string;
  hazard?: string;
  /** EduLabs inventory record (CHEM-NNNN) this bottle comes from, if any. */
  chemId?: string;
  /** Where the bottle sits: lower or upper shelf tier, on the bench, or in the stockroom (fetched when picked). */
  shelf?: "lower" | "upper" | "bench" | "stock";
  /**
   * False when the engine has no model of this substance yet (e.g. a weak acid or a redox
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

/**
 * Stage 6: the closed set of event types the engine can emit. `kind` stays the styling
 * channel (observation/warning/info/test); `type` says what happened, so the scene, the
 * panel and the Flutter app can react without parsing English text.
 */
export type EventType =
  | "added" // a reagent or measured volume went in
  | "poured" // liquid transferred into another vessel
  | "filtered"
  | "decanted"
  | "centrifuged"
  | "separated"
  | "distilled"
  | "reaction" // a modelled experiment from reactions.json fired
  | "observation" // a modelled phenomenon (boiling, fizzing, …)
  | "measured" // a gas/branch test result
  | "no_reaction" // a general rule concluded that nothing happens
  | "predicted" // a rule predicts a reaction, but no modelled experiment exists
  | "not_simulated" // nothing covers this pair: never invent a result
  | "unsupported" // a substance outside the engine's modelled set
  | "indicator"
  | "hazard" // a reagent-specific safety warning (label/caution)
  | "sealed"
  | "pressure"
  | "contamination"
  | "rinse" // distilled water swirled round an emptied vessel takes its traces
  | "disposed" // contents emptied down the sink or into the waste container
  | "splash"
  | "overflow"
  | "hot"
  | "shock"
  | "settling"
  | "system";

/** Structured event parameters: JSON scalar values only (replay-friendly, Dart-friendly). */
export type EventParams = Record<string, string | number | boolean>;

/** What every engine note must carry from Stage 6 on: its semantic type and the rule behind it. */
export interface EventMeta {
  type: EventType;
  ruleId: string;
  params?: EventParams;
}

export interface Observation {
  t: number; // seconds since session start
  text: string;
  kind: "observation" | "warning" | "info" | "test";
  /** Stage 6: semantic event type (optional so pre-Stage-6 saved sessions still load). */
  type?: EventType;
  /** Stage 6: the reaction id, rules.json id, apparatus key or engine law that produced it. */
  ruleId?: string;
  /** Stage 6: structured parameters (species, threshold, amount …) for replay and inspection. */
  params?: EventParams;
}

export interface Vessel {
  capacityMl: number;
  volumeMl: number;
  tempC: number;
  species: Record<Species, number>; // moles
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
  /** True while a magnetic stirrer is running: surface reactions roughly double (teaching approximation). */
  stirred?: boolean;
  /**
   * Moles of each solid species per particle form, e.g. `{ "Mg(s)": { powder: 0.01 } }`.
   * Recorded when a reagent with a `form` is added and forgotten once the solid is used
   * up, so the amount-weighted surface factor stays right when two forms of one solid
   * are mixed in the same vessel.
   */
  forms?: Record<Species, Partial<Record<ParticleForm, number>>>;
  observations: Observation[];
  /** Drops of each indicator in the liquid (one drop = 0.05 mL): the only record that it is there. Its colour is worked out (indicators.ts). */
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
  /**
   * Moles of each suspended solid that has sunk to the bottom, e.g. `{ "Cu(OH)2(s)": 0.003 }`.
   * Grows exponentially while the vessel is unstirred (τ per species from separation.json),
   * is cleared when anything is added or the stirrer runs, and stays behind when you pour.
   * Chunky pieces listed in separation.json `settledSolids` are always at the bottom and
   * are never tracked here.
   */
  settled: Record<Species, number>;
  /**
   * True while the vessel is stoppered (Stage 4): gases given off can no longer escape,
   * so they collect in the headspace and the pressure rises until the stopper pops out
   * (apparatus.limit in instruments.json). A beaker cannot be stoppered — that check
   * lives in the UI, which knows the vessel type.
   */
  sealed: boolean;
  /** Moles of each gas trapped in the headspace of a stoppered vessel; cleared when it is unsealed. */
  headGas: Record<Species, number>;
  /** Moles of each gas given off that is still in the space above the liquid of an open vessel (see headspace.ts). */
  openGas: Record<Species, number>;
  /** A narrow mouth (test tube, conical flask) keeps gas in far longer than a wide one (beaker). Default wide. */
  neck?: "narrow" | "wide";
  /**
   * The film left clinging to the glass when the vessel was emptied without rinsing: moles of
   * each substance in the last drop. It is taken out of what was poured (docs/FILM_CORRECTION.md),
   * and joins the contents the next time liquid goes in — contamination you can see in the readings.
   */
  unrinsed: Record<Species, number>;
  /** What it keeps when it is emptied, cm³, if that is established for its kind (residual.ts). */
  residualMl?: number;
  /** The liquid of that film, cm³, and the drops of indicator in it. Absent on dry glass. */
  film?: { ml: number; drops: Record<string, number> };
}

export interface Readings {
  volumeMl: number;
  tempC: number;
  pH: number;
  liquidColor: string;
  liquidAlpha: number;
  colourLabel: string;
  bubbleRate: number; // total gas mol/s
  solids: { mg: number; caco3: number; cu: number; precipitate: number; na?: number };
  /** Colour of the main precipitate (for drawing the particles). */
  precipitateColor: string;
  hasLiquid: boolean;
  /** True while the liquid is at its boiling point with heat going in. */
  boiling: boolean;
  /** Absolute pressure inside a stoppered vessel (atm, 1.0 = the air already in the
   *  headspace); undefined while the vessel is open to the air. */
  pressureAtm?: number;
}
