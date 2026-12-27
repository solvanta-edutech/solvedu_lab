// EduLabs Level-1 chemistry engine.
// Pure TypeScript, no rendering: the 3D scene only reads its results.
// Laws are written once as data (reactions.json) and applied to whatever is in the vessel.

import { indicatorsSeen, indicatorStrength } from "./indicators";
import { headspaceMix, headspaceMixAt, openGasStep, releaseToOpen } from "./headspace";
import type { EventMeta, Item, Observation, ParticleForm, Reaction, ReactionData, Readings, Species, Vessel } from "./types";
import { classifyPair } from "./rules";
import sepJson from "../data/separation.json";
import instJson from "../data/instruments.json";
import { boilingPointC, roomKPa, roomTempC, STANDARD_KPA } from "./room";
import { extentWaterAllows, freeWaterMl, organicsIn } from "./water";

const WATER_HEAT_CAPACITY = 4.18; // J / (g K)
const EPS = 1e-9;

/** Surface-area multiplier per particle form: relative areas for a school bench, not measured. */
const FORM_FACTORS: Record<ParticleForm, number> = { powder: 4, granules: 2, ribbon: 1, chips: 1 };

/** Stirring refreshes the liquid at the solid's surface: about twice the rate (teaching approximation). */
const STIR_FACTOR = 2;

export function createVessel(capacityMl = 250): Vessel {
  return {
    capacityMl,
    volumeMl: 0,
    tempC: roomTempC(),
    species: {},
    gasRate: {},
    lastGasAt: {},
    activeSince: {},
    lastActiveAt: {},
    progress: {},
    observations: [],
    indicatorDrops: {},
    unmodelled: [],
    stirred: false,
    forms: {},
    settled: {},
    sealed: false,
    headGas: {},
    openGas: {},
    unrinsed: {},
  };
}

/** One drop, cm³, as indicators are counted. A display value (instruments.json, burette `_basis.drop`). */
export const DROP_ML = 0.05;
const MAX_SENSIBLE_DROPS = 10;
const KW = 1e-14;

/** Stage 4 bench-consequence limits (burst pressure) — data from instruments.json `apparatus`. */
const apparatus = (instJson as unknown as {
  apparatus: { pressure: { burstAtm: number }; film: { residualCm3: number } };
}).apparatus;

/**
 * What clings to any glass emptied without rinsing, cm³.
 * PROVISIONAL SIMULATION ASSUMPTION: not measured, and not an apparatus specification. One value serves every
 * vessel, though a real film depends on the vessel, the liquid and the draining time, and is likely to be larger
 * in a beaker or flask. It equals DROP_ML only because it was first written as "one drop"; they are different
 * things. See docs/FILM_VOLUME_SOURCE.md before changing it.
 */
export const FILM_ML = apparatus.film.residualCm3;

/**
 * Append one typed event to the vessel's stream. `event` names what happened and the rule
 * behind it (Stage 6): consumers render `text`, and explain(event) says why in plain English.
 */
export function note(v: Vessel, t: number, text: string, kind: Observation["kind"], event: EventMeta) {
  v.observations.push({ t, text, kind, type: event.type, ruleId: event.ruleId, params: event.params });
}

const amount = (v: Vessel, s: Species) => v.species[s] ?? 0;

function isAqueous(s: Species) {
  return !s.endsWith("(s)") && !s.endsWith("(g)");
}

/** Add one dispense of an item to the vessel. Returns false if it was refused. */
export interface AddOptions {
  /** What the learner is told was added (e.g. "25.0 cm³ by pipette"); the true volume stays hidden. */
  shown?: string;
  /** Burette drops and runs: no "poured in" note and no repeated caution each time. */
  quiet?: boolean;
  /** Distilled water swirled round an emptied vessel to rinse it: the traces' note says so instead of warning. */
  rinse?: boolean;
}

/**
 * Add any volume of a liquid item, scaling its dispense amounts (amounts are per
 * dispense.volumeMl). Used by the pipette, measuring cylinder and burette.
 */
export function addVolume(v: Vessel, item: Item, volumeMl: number, data: ReactionData, t: number, opts: AddOptions = {}): boolean {
  const base = item.dispense.volumeMl;
  if (!(base > 0) || !(volumeMl > 0) || item.kind === "solid") return false;
  const f = volumeMl / base;
  const adds: Record<string, number> = {};
  for (const [s, n] of Object.entries(item.dispense.adds)) adds[s] = n * f;
  return addItem(v, { ...item, dispense: { ...item.dispense, volumeMl, adds } }, data, t, opts);
}

export function addItem(v: Vessel, item: Item, data: ReactionData, t: number, opts: AddOptions = {}): boolean {
  const addVol = item.dispense.volumeMl;
  v.centrifuged = false; // adding anything stirs up a packed pellet
  v.settled = {}; // …and lifts settled sediment back into suspension
  if (v.volumeMl + addVol + (addVol > 0 ? filmMl(v) : 0) > v.capacityMl) {
    note(v, t, `The flask would overflow (capacity ${v.capacityMl} mL). Nothing was added.`, "warning", {
      type: "overflow",
      ruleId: "law.capacity",
      params: { capacityMl: v.capacityMl },
    });
    return false;
  }
  // The film left in an unrinsed vessel joins the first liquid to go in. A solid by itself does not take it up.
  if (addVol > 0) flushUnrinsed(v, t, roomTempC(), !!opts.rinse);

  // Mix temperatures (added liquid is at room temperature).
  if (addVol > 0) {
    const total = v.volumeMl + addVol;
    v.tempC = v.volumeMl > 0 ? (v.tempC * v.volumeMl + roomTempC() * addVol) / total : roomTempC();
    v.volumeMl = total;
  }

  const before = Object.keys(v.species).filter((s) => amount(v, s) > EPS);
  for (const [s, n] of Object.entries(item.dispense.adds)) {
    v.species[s] = amount(v, s) + n;
    // A solid reagent brings its particle form along for the surface-area factor.
    if (item.form && n > 0 && s.endsWith("(s)")) {
      const forms = (v.forms ??= {});
      const byForm = (forms[s] ??= {});
      byForm[item.form] = (byForm[item.form] ?? 0) + n;
    }
  }
  if (item.indicator) {
    const prevDrops = v.indicatorDrops[item.indicator] ?? 0;
    const after = prevDrops + Math.max(1, Math.round(addVol / DROP_ML));
    v.indicatorDrops[item.indicator] = after;
    if (prevDrops <= MAX_SENSIBLE_DROPS && after > MAX_SENSIBLE_DROPS) {
      note(v, t, `That is ${after} drops of indicator. 2–3 drops are enough: extra indicator can shift the end point and wastes reagent.`, "warning", {
        type: "indicator",
        ruleId: "law.indicator-drops",
        params: { drops: after },
      });
    }
  }

  const verb = item.kind === "solid" ? "added" : item.kind === "indicator" ? "added" : "poured in";
  const unmodelled = item.modelled === false;
  const newUnmodelled = unmodelled && !(v.unmodelled ?? []).includes(item.name);
  if (unmodelled) {
    v.unmodelled ??= [];
    if (!v.unmodelled.includes(item.name)) v.unmodelled.push(item.name);
  }
  if (opts.quiet) {
    if (newUnmodelled) {
      note(v, t, `EduLabs does not model ${item.name} yet: no reactions or pH are shown while it is in the flask.`, "warning", {
        type: "unsupported",
        ruleId: "model.unmodelled",
        params: { item: item.id },
      });
    } else if (!unmodelled) {
      warnIfUnsupported(v, item, before, data, t);
    }
    return true;
  }
  const amountText = opts.shown
    ? ` (${opts.shown})`
    : item.kind === "indicator" ? ` (${Math.max(1, Math.round(addVol / DROP_ML))} drops)` : addVol ? ` (${addVol} mL)` : "";
  note(v, t, `${item.name} ${verb}${amountText}.`, "info", {
    type: item.kind === "indicator" ? "indicator" : "added",
    ruleId: item.kind === "indicator" ? "action.indicator" : "action.add",
    params: { item: item.id, volumeMl: addVol },
  });
  if (item.kind === "solid" && v.volumeMl === 0)
    note(v, t, "The solid sits in an empty beaker. Add a liquid to see any reaction.", "info", {
      type: "observation",
      ruleId: "law.solid-alone",
    });

  if (item.caution) note(v, t, `⚠ ${item.caution}`, "warning", { type: "hazard", ruleId: "item.caution", params: { item: item.id } });
  if (unmodelled) {
    note(
      v,
      t,
      `EduLabs does not model ${item.name} yet: no reactions or pH are shown while it is in the beaker. Its label, hazards and handling are real.`,
      "warning",
      { type: "unsupported", ruleId: "model.unmodelled", params: { item: item.id } },
    );
  } else {
    warnIfUnsupported(v, item, before, data, t);
  }
  return true;
}

/** If the new substance meets something we have no rule for, say so instead of inventing a result. */
function warnIfUnsupported(v: Vessel, item: Item, before: Species[], data: ReactionData, t: number) {
  const reactive = (s: Species) => !data.spectators.includes(s) && !s.endsWith("(g)");
  // A solid that simply dissolves (single-reactant reaction) is judged by what it dissolves into.
  const expand = (s: Species): Species[] => {
    const r = data.reactions.find((x) => Object.keys(x.reactants).length === 1 && s in x.reactants && x.mode === "instant");
    return r ? Object.keys(r.products) : [s];
  };
  const added = Object.keys(item.dispense.adds).flatMap(expand).filter(reactive);
  const existing = before.flatMap(expand).filter(reactive);
  for (const a of added) {
    for (const b of existing) {
      if (a === b) continue;
      const verdict = classifyPair(a, b, data);
      if (verdict.kind === "no_reaction") {
        note(v, t, `No reaction: ${verdict.reason}`, "info", {
          type: "no_reaction",
          ruleId: verdict.ruleId,
          params: { a, b },
        });
      } else if (verdict.kind === "predicts") {
        note(v, t, `${verdict.reason} EduLabs has no modelled experiment for this combination yet, so no result is shown.`, "warning", {
          type: "predicted",
          ruleId: verdict.ruleId,
          params: { a, b },
        });
      } else if (verdict.kind === "not_simulated") {
        note(v, t, `EduLabs has no modelled data for ${a} with ${b} yet, so no result is shown.`, "warning", {
          type: "not_simulated",
          ruleId: "not-simulated",
          params: { a, b },
        });
      }
      // "covered" stays silent: the reaction itself speaks on the next tick.
    }
  }
}

/* ---------- Stage 4: consequences — contamination carry-over and stoppered pressure ---------- */

/** What this vessel will keep when it is emptied, cm³: its own figure if one has been established, or the provisional one. */
export const residualMl = (v: Pick<Vessel, "residualMl">): number => v.residualMl ?? FILM_ML;
/** The liquid clinging to unrinsed glass, cm³. */
export const filmMl = (v: Pick<Vessel, "film">): number => v.film?.ml ?? 0;

/**
 * A vessel is about to be emptied without rinsing: a film (FILM_ML, an assumption) of what it holds stays on the glass, or
 * all of it if there is no more. It is taken out of the contents, so what leaves is the rest, and nothing is
 * counted twice. `stays(s)` is how much of a solid lies at the bottom: that is no part of the film. The film
 * joins the next contents (see flushUnrinsed), so an unrinsed flask contaminates what you put in it afterwards.
 */
export function leaveFilm(v: Vessel, stays: (s: Species) => number = () => 0) {
  if (!(v.volumeMl > 0)) return;
  const ml = Math.min(residualMl(v), v.volumeMl);
  const f = ml / v.volumeMl;
  for (const [s, n] of Object.entries(v.species)) {
    const m = Math.max(0, n - stays(s)) * f;
    if (!(m > 0)) continue;
    v.species[s] = n - m;
    v.unrinsed[s] = (v.unrinsed[s] ?? 0) + m;
    const by = v.forms?.[s];
    if (by) for (const form of Object.keys(by) as (keyof typeof by)[]) by[form] = by[form]! * (1 - m / n);
  }
  const film = (v.film ??= { ml: 0, drops: {} });
  film.ml += ml;
  for (const [id, n] of Object.entries(v.indicatorDrops)) {
    if (!(n > 0)) continue;
    v.indicatorDrops[id] = n * (1 - f);
    film.drops[id] = (film.drops[id] ?? 0) + n * f;
  }
  v.volumeMl = ml === v.volumeMl ? 0 : v.volumeMl - ml;
}

/**
 * The film on unrinsed glass joins the liquid that is going in: its substances, its own liquid and its indicator.
 * It brings no heat: empty glass takes the temperature of what goes in (`tempC`). What colour a trace of
 * indicator gives is worked out from its amount, like any other (indicators.ts).
 */
export function flushUnrinsed(v: Vessel, t: number, tempC: number, rinse = false) {
  const r = v.unrinsed;
  if (v.film) {
    if (!(v.volumeMl > 0)) v.tempC = tempC;
    v.volumeMl += v.film.ml;
    for (const [id, n] of Object.entries(v.film.drops)) v.indicatorDrops[id] = (v.indicatorDrops[id] ?? 0) + n;
    delete v.film;
  }
  if (!r || Object.keys(r).length === 0) return;
  for (const [s, n] of Object.entries(r)) if (n > 0) v.species[s] = amount(v, s) + n;
  v.unrinsed = {};
  if (rinse) {
    note(v, t, "Rinsing: the traces of the last contents are now in this water. Swirl and empty it out; a second rinse leaves the glass clean.", "info", {
      type: "rinse",
      ruleId: "law.contamination",
    });
    return;
  }
  note(
    v,
    t,
    "This vessel was not rinsed after its last use: traces of the previous contents are still in it, so the result may be contaminated.",
    "warning",
    { type: "contamination", ruleId: "law.contamination" },
  );
}

/**
 * Absolute pressure inside a stoppered vessel (atm): the air already in the headspace
 * (1 atm) plus the moles of gas trapped by the stopper (ideal gas law, headspace =
 * capacity − liquid volume). Undefined while the vessel is open — steam pressure from
 * boiling is not modelled, only dissolved gases that give off gas.
 */
export function pressureAtm(v: Vessel): number | undefined {
  if (!v.sealed) return undefined;
  const n = Object.values(v.headGas).reduce((a, b) => a + b, 0);
  const headMl = Math.max(v.capacityMl - v.volumeMl, 1); // never divide by a full vessel
  const pPa = (n * GAS_R * (v.tempC + 273.15)) / (headMl * 1e-6);
  return roomKPa() / STANDARD_KPA + pPa / ATM_PA; // the room air sealed in, plus the trapped gas
}

/** Stopper the vessel: gases given off can no longer escape. */
export function seal(v: Vessel, t: number) {
  if (v.sealed) return;
  v.sealed = true;
  note(
    v,
    t,
    "The vessel is stoppered: gas can no longer escape, so pressure will build up if anything gives off gas.",
    "info",
    { type: "sealed", ruleId: "action.seal" },
  );
}

/** Remove the stopper: the trapped gas escapes into the room. */
export function unseal(v: Vessel, t: number) {
  if (!v.sealed) return;
  v.sealed = false;
  releaseToOpen(v);
  note(v, t, "The stopper is out: the trapped gas escapes into the room.", "info", {
    type: "sealed",
    ruleId: "action.unseal",
  });
}

/** End-of-tick step for a stoppered vessel: trap the gas given off this tick, then
 *  check the pressure. The stopper always fails first — a safe, loud pop instead of bursting glass. */
function pressureStep(v: Vessel, dt: number, t: number) {
  for (const [s, rate] of Object.entries(v.gasRate)) {
    const n = rate * dt;
    if (n > 0) v.headGas[s] = (v.headGas[s] ?? 0) + n;
  }
  const p = pressureAtm(v)!;
  if (p > apparatus.pressure.burstAtm) {
    v.sealed = false;
    releaseToOpen(v);
    note(
      v,
      t,
      `The stopper pops out: the pressure reached ${p.toFixed(1)} atm — far too much for a stoppered vessel. Never seal a vessel that is giving off gas or being heated.`,
      "warning",
      { type: "pressure", ruleId: "apparatus.pressure", params: { atm: Math.round(p * 100) / 100 } },
    );
  }
}

function aqueousConcProduct(v: Vessel, r: Reaction) {
  const litres = Math.max(v.volumeMl / 1000, EPS);
  let p = 1;
  for (const s of Object.keys(r.reactants)) if (isAqueous(s)) p *= amount(v, s) / litres;
  return p;
}

const GAS_R = 8.314; // J/(mol K)
const ATM_PA = 101325; // Pa in one atmosphere
const LATENT_J_PER_G = 2260; // water, at 100 °C

/** Arrhenius factor from 25 °C: exp(−Ea/R · (1/T − 1/298.15)). */
export function arrhenius(Ea_kJ: number | undefined, tempC: number): number {
  if (!Ea_kJ) return 1;
  return Math.exp(((-Ea_kJ * 1000) / GAS_R) * (1 / (tempC + 273.15) - 1 / 298.15));
}

/**
 * Combined surface-area factor of a reaction's solid reactants: the amount-weighted mean
 * of their recorded particle forms (4 powder / 2 granules / 1 ribbon or chips). A solid
 * with no recorded form — formed in the vessel, or not yet tracked — counts as 1 lump.
 */
export function formFactor(v: Vessel, r: Reaction): number {
  let f = 1;
  for (const s of Object.keys(r.reactants)) {
    if (!s.endsWith("(s)")) continue;
    const byForm = v.forms?.[s];
    if (!byForm) continue;
    let moles = 0;
    let area = 0;
    for (const [form, n] of Object.entries(byForm)) {
      if (!(n > 0)) continue;
      moles += n;
      area += n * (FORM_FACTORS[form as ParticleForm] ?? 1);
    }
    if (moles > EPS) f *= area / moles;
  }
  return f;
}

/** Rate constant for a surface-mode reaction at the vessel's temperature (with any autocatalysis). */
export function rateConstant(v: Vessel, r: Reaction): number {
  let k = (r.rateK ?? 0.001) * arrhenius(r.Ea_kJ, v.tempC);
  k *= formFactor(v, r);
  if (v.stirred) k *= STIR_FACTOR;
  if (r.autocat) {
    const litres = Math.max(v.volumeMl / 1000, EPS);
    k *= 1 + amount(v, r.autocat.species) / litres / r.autocat.halfConc;
  }
  return k;
}

/**
 * Heating and cooling: power in (hot plate, Bunsen), a water bath, and loss to the room.
 * Water approximation (1 mL = 1 g, 4.18 J/g K). At 100 °C extra heat boils water away
 * (2260 J/g), so solutions get more concentrated, as on a real bench.
 */
export function heatStep(v: Vessel, dt: number, t: number) {
  if (!(v.volumeMl > 0)) return;
  const heatCap = v.volumeMl * WATER_HEAT_CAPACITY;
  if (v.heatW) v.tempC += (v.heatW * dt) / heatCap;
  if (v.bathC !== undefined && v.bathC !== null) {
    // A conical flask or beaker in a stirred bath: time constant grows with the volume.
    const tau = 40 + v.volumeMl * 1.2;
    v.tempC += (v.bathC - v.tempC) * (1 - Math.exp(-dt / tau));
  } else {
    // Newton cooling back towards room temperature (a water bath sets the temperature instead).
    v.tempC += (roomTempC() - v.tempC) * (1 - Math.exp(-dt / 180));
  }
  const BOIL_C = boilingPointC(); // 100 °C at sea level, lower where the air pressure is lower
  if (v.tempC > BOIL_C) {
    const excessJ = (v.tempC - BOIL_C) * heatCap;
    v.volumeMl = Math.max(0, v.volumeMl - excessJ / LATENT_J_PER_G);
    boilOffOrganics(v);
    v.tempC = BOIL_C;
  }
  const boiling = v.tempC >= BOIL_C - 0.05 && !!v.heatW;
  if (boiling && v.boilingSince === undefined) {
    v.boilingSince = t;
    note(v, t, "The liquid is boiling: steam rises and water is boiling away, so the solution is getting more concentrated.", "info", {
      type: "observation",
      ruleId: "law.boiling",
    });
  } else if (!boiling) {
    v.boilingSince = undefined;
  }
}

/**
 * The model boils water away first. Once there is none, what boils away is the organic liquid itself, so
 * its amount has to fall with the volume: otherwise the vessel would hold more liquid than it has room in.
 */
function boilOffOrganics(v: Vessel) {
  const liquids = sepJson.liquids as Record<string, { molarMass: number; density: number }>;
  const present = Object.keys(v.species).filter((s) => s in liquids && v.species[s] > 0);
  const ml = present.reduce((sum, s) => sum + (v.species[s] * liquids[s].molarMass) / liquids[s].density, 0);
  if (ml > v.volumeMl) for (const s of present) v.species[s] *= v.volumeMl / ml;
}

/** Pieces and crystals that are already at the bottom (never "suspended"). */
const STATIC_SETTLED = new Set<string>(sepJson.settledSolids);

/**
 * Settling time constant τ (s) for a suspended solid: the still-suspended fraction shrinks
 * exponentially (≈63% of what is still suspended settles per τ). Data, not code: per-species
 * values and the default live in separation.json `settle`.
 */
export function settleTau(s: Species): number {
  const tau = (sepJson.settle.tauS as Record<string, number>)[s];
  return typeof tau === "number" ? tau : sepJson.settle.defaultTauS;
}

/**
 * Suspended solids sink to the bottom over time (exponential, τ per species from
 * separation.json). Stirring lifts the sediment back into suspension, and adding anything
 * clears it (addItem). A solid counts as fully settled once 99% has sunk — the observation
 * fires then, so the label, pouring and decanting all see one clean suspended/settled split.
 * Level-1 simplifications: τ does not depend on particle size, vessel depth or flocculation.
 */
function settleStep(v: Vessel, data: ReactionData, dt: number, t: number) {
  if (v.stirred) {
    for (const s of Object.keys(v.settled)) delete v.settled[s];
    return;
  }
  for (const s of Object.keys(v.species)) {
    if (!s.endsWith("(s)") || STATIC_SETTLED.has(s)) continue;
    const total = amount(v, s);
    if (!(total > EPS)) {
      delete v.settled[s];
      continue;
    }
    const done = Math.min(v.settled[s] ?? 0, total);
    const suspended = total - done;
    if (!(suspended > EPS)) {
      v.settled[s] = done;
      continue;
    }
    const next = done + suspended * (1 - Math.exp(-dt / settleTau(s)));
    if (total - next <= total * 0.01) {
      v.settled[s] = total; // 99% sunk: treat as fully settled
      if (total - done > total * 0.01) {
        const p = data.precipitates?.find((x) => x.species === s);
        note(
          v,
          t,
          p ? `The ${p.label} precipitate settles to the bottom of the flask.` : "The solid settles to the bottom of the flask.",
          "observation",
          { type: "settling", ruleId: "law.settling", params: { species: s, tauS: settleTau(s) } },
        );
      }
    } else {
      v.settled[s] = next;
    }
  }
}

/** Advance the vessel by dt seconds. */
export function step(v: Vessel, data: ReactionData, dt: number, t: number) {
  v.gasRate = {};
  const hasLiquid = v.volumeMl > 0;

  // What is used has to be there: each reactant below, and the water that they all react in.
  const waterMl = hasLiquid ? freeWaterMl(v) : 0;
  for (const r of data.reactions) {
    let maxExtent = extentWaterAllows(v, r, waterMl);
    for (const [s, c] of Object.entries(r.reactants)) maxExtent = Math.min(maxExtent, amount(v, s) / c);
    if (!(maxExtent > EPS)) continue;

    let extent = maxExtent;
    if (r.mode === "surface") extent = Math.min(maxExtent, rateConstant(v, r) * aqueousConcProduct(v, r) * dt);
    // Slow reactions can move less than EPS per step and still matter over a minute, so only skip nothing.
    if (!(extent > 0)) continue;

    // Track cumulative progress: how far this reaction has run since the vessel was created.
    // maxExtent above already caps each tick at the limiting reagent, so progress never makes
    // an amount negative and freezes once a reactant is exhausted.
    v.progress[r.id] = (v.progress[r.id] ?? 0) + extent;

    for (const [s, c] of Object.entries(r.reactants)) {
      v.species[s] = Math.max(0, amount(v, s) - c * extent);
      if (v.species[s] <= EPS) delete v.forms?.[s]; // solid used up: forget its particle form
    }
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
      for (const o of r.observations)
        note(v, t, o, "observation", {
          type: "reaction",
          ruleId: r.id,
          params: { equation: r.equation, name: r.name },
        });
    }
    v.lastActiveAt[r.id] = t;
  }

  if (hasLiquid) {
    settleStep(v, data, dt, t);
    equilibrateCarbonate(v, data, dt, t);
  } else v.eqPH = undefined;

  if (hasLiquid) heatStep(v, dt, t);
  else v.tempC += (roomTempC() - v.tempC) * (1 - Math.exp(-dt / 180));

  // Stage 4: a stoppered vessel traps the gas given off this tick and may pop its stopper.
  if (v.sealed) pressureStep(v, dt, t);
  else openGasStep(v, dt); // open: the gas lies above the liquid and slowly mixes away
}

/**
 * Advance the vessel by whole fixed ticks at once and return the new session time.
 * This is the "fast-forward": it is exactly equivalent to calling step() in a loop
 * (same tick order, same floats), so a scripted scenario can be replayed instantly.
 * "instant" reactions complete within a tick; "surface" reactions run at real speed.
 * The engine itself stays deterministic: no RNG, no clock — t is passed in.
 */
export function fastForward(v: Vessel, data: ReactionData, seconds: number, t: number, tickDt = 0.05): number {
  const ticks = Math.max(0, Math.round(seconds / tickDt));
  for (let i = 0; i < ticks; i++) {
    t += tickDt;
    step(v, data, tickDt, t);
  }
  return t;
}

/**
 * Weak acid/base step for dissolved carbonate. Solves the proton balance for [H+]
 * with Kw and carbonic acid Ka1/Ka2, then shares carbonate between CO3^2-, HCO3- and
 * H2CO3 (dissolved CO2). Strong acid or alkali left over is kept as a net H+ or OH-
 * amount, so other reactions (e.g. Mg + H+) still see the free acid.
 * Dissolved CO2 above its saturation concentration escapes as gas (effervescence).
 * Level 1 simplifications: activities = concentrations; heat of protonation ignored.
 */
function equilibrateCarbonate(v: Vessel, data: ReactionData, dt: number, t: number) {
  const c = data.carbonate;
  if (!c) return;
  const [sCO3, sHCO3, sH2CO3] = c.species;
  const CT = amount(v, sCO3) + amount(v, sHCO3) + amount(v, sH2CO3);
  if (CT <= EPS) {
    v.eqPH = undefined;
    return;
  }
  const V = v.volumeMl / 1000;
  const Ka1 = 10 ** -c.pKa1, Ka2 = 10 ** -c.pKa2;
  // Protons held by the system relative to CO3^2- and water.
  const P = amount(v, "H+") - amount(v, "OH-") + amount(v, sHCO3) + 2 * amount(v, sH2CO3);
  const ct = CT / V;
  const f = (h: number) => {
    const D = h * h + h * Ka1 + Ka1 * Ka2;
    return h - KW / h + ct * ((h * Ka1 + 2 * h * h) / D) - P / V;
  };
  let lo = -15, hi = 1.5; // log10 [H+]
  for (let i = 0; i < 90; i++) {
    const mid = (lo + hi) / 2;
    if (f(10 ** mid) > 0) hi = mid;
    else lo = mid;
  }
  const h = 10 ** ((lo + hi) / 2);
  const D = h * h + h * Ka1 + Ka1 * Ka2;
  v.species[sH2CO3] = CT * ((h * h) / D);
  v.species[sHCO3] = CT * ((h * Ka1) / D);
  v.species[sCO3] = CT * ((Ka1 * Ka2) / D);
  const strong = (h - KW / h) * V;
  v.species["H+"] = Math.max(0, strong);
  v.species["OH-"] = Math.max(0, -strong);
  v.eqPH = -Math.log10(h);

  // Effervescence: dissolved CO2 above saturation leaves as gas.
  const excess = amount(v, sH2CO3) / V - c.co2SaturationM;
  if (excess > 0) {
    const escaped = excess * V * (1 - Math.exp(-dt / 1.5));
    if (escaped > EPS) {
      v.species[sH2CO3] -= escaped;
      v.gasRate["CO2(g)"] = (v.gasRate["CO2(g)"] ?? 0) + escaped / Math.max(dt, EPS);
      v.lastGasAt["CO2(g)"] = t;
      const last = v.lastActiveAt["co2-escape"];
      if (last === undefined || t - last > 3) {
        note(v, t, "Effervescence: bubbles of a colourless gas (carbon dioxide) are given off.", "observation", {
          type: "observation",
          ruleId: "law.carbonate-equilibrium",
        });
      }
      v.lastActiveAt["co2-escape"] = t;
    }
  }
}

/** pH of the liquid; NaN when empty or when it holds a substance the engine does not model. */
export function pH(v: Vessel): number {
  const litres = v.volumeMl / 1000;
  if (litres <= 0) return NaN;
  if (v.unmodelled?.length) return NaN;
  if (v.eqPH !== undefined) return v.eqPH;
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

  for (const c of data.colours ?? []) {
    const m = litres > 0 ? amount(v, c.species) / litres : 0;
    if (m <= c.minM) continue;
    if (c.with && !(amount(v, c.with) > EPS)) continue;
    const w = Math.min(1, m / c.fullM);
    color = mix(color, c.color, 0.35 + 0.65 * w);
    alpha = Math.max(alpha, 0.45 + 0.35 * w);
    label = c.dilute && m < c.dilute.belowM ? c.dilute.label : c.label;
  }
  const seen = indicatorsSeen(v);
  for (const id of Object.keys(v.indicatorDrops)) {
    const ranges = data.indicators[id];
    const strength = indicatorStrength(v, id);
    if (!ranges?.length || Number.isNaN(p) || !(strength > 0)) continue;
    let idx = ranges.findIndex((r) => p <= r.maxPH);
    if (idx === -1) idx = ranges.length - 1;
    const sel = ranges[idx];
    const prev = idx > 0 ? ranges[idx - 1] : null;
    const next = idx + 1 < ranges.length ? ranges[idx + 1] : null;
    // The liquid colour fades across each range boundary over ±0.5 pH unit (a real
    // indicator changes over about ±1 pH around its pKa — teaching approximation), so
    // the display never snaps from one colour to the next. The LABEL still flips
    // exactly at the boundary, as before.
    let tint = sel.color;
    let a = sel.alpha;
    if (prev && p < prev.maxPH + 0.5) {
      const w = p - prev.maxPH + 0.5;
      tint = mix(prev.color, sel.color, w);
      a = prev.alpha + (sel.alpha - prev.alpha) * w;
    } else if (next && p > sel.maxPH - 0.5) {
      const w = p - sel.maxPH + 0.5;
      tint = mix(sel.color, next.color, w);
      a = sel.alpha + (next.alpha - sel.alpha) * w;
    }
    if (a > 0) {
      const maxA = Math.max(...ranges.map((r) => r.alpha));
      color = mix(color, tint, ((0.85 * a) / Math.max(maxA, 1e-9)) * strength);
      alpha = Math.max(alpha, strength < 1 ? 0.35 + (a - 0.35) * strength : a);
    }
    if (sel.alpha > 0 && seen.includes(id)) label = sel.label;
  }
  // Precipitates: the largest one sets the cloudiness colour and label. Only what is
  // still SUSPENDED clouds the liquid; once it has sunk to the bottom the label says so.
  let precipitate = 0;
  let main: { color: string; label: string; n: number } | null = null;
  let cloudy: { color: string; label: string; n: number } | null = null;
  for (const p of data.precipitates ?? []) {
    const n = amount(v, p.species);
    precipitate += n;
    if (n > 1e-5 && (!main || n > main.n)) main = { color: p.color, label: p.label, n };
    const susp = n - Math.min(v.settled[p.species] ?? 0, n);
    if (susp > 1e-5 && (!cloudy || susp > cloudy.n)) cloudy = { color: p.color, label: p.label, n: susp };
  }
  if (cloudy) {
    color = mix(color, cloudy.color, 0.5);
    alpha = Math.max(alpha, 0.8);
    label = `${label}, cloudy ${cloudy.label} precipitate`;
  } else if (main) {
    label = `${label}, settled ${main.label} precipitate`;
  }

  const bubbleRate = Object.values(v.gasRate).reduce((a, b) => a + b, 0);
  return {
    volumeMl: v.volumeMl,
    tempC: v.tempC,
    boiling: v.boilingSince !== undefined,
    pH: p,
    liquidColor: color,
    liquidAlpha: alpha,
    colourLabel: label,
    bubbleRate,
    solids: { mg: amount(v, "Mg(s)"), caco3: amount(v, "CaCO3(s)"), cu: amount(v, "Cu(s)"), precipitate, na: amount(v, "Na(s)") },
    precipitateColor: main?.color ?? "#8ec5f0",
    hasLiquid: v.volumeMl > 0,
    pressureAtm: pressureAtm(v),
  };
}

/** Classic school gas tests at the mouth of the beaker. */
/** Hydrogen pops when it makes up at least this fraction of the air at the mouth (its lower flammability limit, 4 % by volume). */
export const H2_POP_FRACTION = 0.04;
/** A flame goes out below about 15 % oxygen; a glowing splint needs well over half oxygen to relight. */
const FLAME_OUT_O2 = 0.15;
const RELIGHT_O2 = 0.5;
const BRIGHTER_O2 = 0.35;

export type SplintState = "lit" | "glowing" | "out";
export interface SplintResult {
  /** "unknown": the vessel holds a liquid whose vapour burns, and neither vapour nor fire is modelled. */
  outcome: "pop" | "out" | "brighter" | "relight" | "none" | "unknown";
  text: string;
  /** The splint after the test. */
  splint: SplintState;
}

const cannotSay = (v: Vessel) =>
  `EduLabs cannot say what happens. This holds ${organicsIn(v).map((s) => (sepJson.liquids as Record<string, { name: string }>)[s].name).join(" and ")}, whose vapour can burn, and vapour and fire are not simulated yet. In a real lab, keep every flame away from it.`;

/**
 * Hold a lighted or glowing splint in the mouth of a vessel. The result comes from what is
 * actually above the liquid (headspace.ts): hydrogen at or above 4 % pops and is used up, too
 * little oxygen puts a flame or an ember out, and oxygen-rich gas makes a flame brighter or relights
 * a glowing splint. A stoppered vessel has to be opened first, which the UI asks for.
 */
export function splintTest(v: Vessel, splint: "lit" | "glowing", t: number, depth = 0): SplintResult {
  const mix = headspaceMixAt(v, depth); // depth: 0 at the mouth, 1 lowered down to the liquid
  const h2 = mix.gases["H2(g)"] ?? 0;
  const pct = (f: number) => `${Math.round(f * 100)} %`;
  let r: SplintResult;
  if (splint === "lit") {
    if (h2 >= H2_POP_FRACTION) {
      v.openGas["H2(g)"] = 0;
      delete v.openGas["H2(g)"];
      r = { outcome: "pop", splint: "lit", text: `Lighted splint: a squeaky pop. Hydrogen is present (about ${pct(h2)} of the gas at the mouth): 2H₂ + O₂ → 2H₂O.` };
    } else if (mix.o2 < FLAME_OUT_O2) {
      const what = (mix.gases["CO2(g)"] ?? 0) > 0.3 ? " Carbon dioxide does not let things burn: confirm it with limewater." : "";
      r = { outcome: "out", splint: "out", text: `Lighted splint: the flame goes out. The gas here does not support burning (oxygen only about ${pct(mix.o2)}).${what}` };
    } else if (organicsIn(v).length) {
      r = { outcome: "unknown", splint: "lit", text: `Lighted splint: ${cannotSay(v)}` };
    } else if (mix.o2 >= BRIGHTER_O2) {
      r = { outcome: "brighter", splint: "lit", text: `Lighted splint: it burns more brightly. The gas is rich in oxygen (about ${pct(mix.o2)}).` };
    } else {
      r = { outcome: "none", splint: "lit", text: "Lighted splint: no change, it keeps burning as it does in air. No hydrogen here, and nothing that puts a flame out." };
    }
  } else {
    if (mix.o2 >= RELIGHT_O2) {
      r = { outcome: "relight", splint: "lit", text: `Glowing splint: it bursts back into flame. Oxygen is present (about ${pct(mix.o2)} of the gas).` };
    } else if (mix.o2 < FLAME_OUT_O2) {
      r = { outcome: "out", splint: "out", text: `Glowing splint: the glow dies. The gas here does not support burning (oxygen only about ${pct(mix.o2)}).` };
    } else {
      r = { outcome: "none", splint: "glowing", text: "Glowing splint: it keeps glowing but does not relight. There is not enough oxygen: ordinary air is only 21 %." };
    }
  }
  note(v, t, r.text, "test", {
    type: "measured",
    ruleId: `test.splint-${splint}`,
    params: { depth: Math.round(depth * 100) / 100, h2: Math.round(h2 * 1000) / 1000, o2: Math.round(mix.o2 * 1000) / 1000, co2: Math.round((mix.gases["CO2(g)"] ?? 0) * 1000) / 1000 },
  });
  return r;
}

export function gasTest(v: Vessel, test: "splint" | "limewater", t: number): string {
  const mix = headspaceMix(v);
  const recent = (g: string) => (v.lastGasAt[g] !== undefined && t - v.lastGasAt[g] < 5) || (mix.gases[g] ?? 0) >= (g === "H2(g)" ? H2_POP_FRACTION : 0.05);
  let result: string;
  if (test === "splint") {
    if (recent("H2(g)")) result = "Burning splint: squeaky pop. Hydrogen gas is present.";
    else if (recent("CO2(g)")) result = "Burning splint: the flame goes out. The gas does not support burning (try limewater).";
    else if (organicsIn(v).length) result = `Burning splint: ${cannotSay(v)}`;
    else result = "Burning splint: no change. No gas is being given off.";
  } else {
    if (recent("CO2(g)")) result = "Limewater turns milky. Carbon dioxide is present.";
    else result = "Limewater stays clear. No carbon dioxide detected.";
  }
  note(v, t, result, "test", { type: "measured", ruleId: `test.${test}` });
  return result;
}
