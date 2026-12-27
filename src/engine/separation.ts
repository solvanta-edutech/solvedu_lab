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
import instJson from "../data/instruments.json";
import { filmMl, flushUnrinsed, leaveFilm, note } from "./chemistry";
import type { ParticleForm, Vessel } from "./types";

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

/** Stage 4 bench-consequence limits: how fast you may pour, how hot glass gets before
 *  you must not handle it. Data from instruments.json `apparatus`, not code. */
const apparatus = (instJson as unknown as {
  apparatus: {
    pour: { narrowUpToMl: number; splashAboveMlS: { narrow: number; wide: number }; splashLossPct: number };
    hot: { touchC: number; shockFromC: number; shockToC: number };
  };
}).apparatus;

/** A test tube or small cylinder: narrow mouths splash far more easily than beakers. */
const isNarrow = (v: Vessel) => v.capacityMl <= apparatus.pour.narrowUpToMl;

/** Handling a vessel above the hot-to-touch temperature is a safety slip: say so (Stage 4). */
function warnHot(v: Vessel, t: number) {
  if (v.tempC >= apparatus.hot.touchC)
    note(v, t, `The vessel is at ${v.tempC.toFixed(0)} °C — too hot to handle: use tongs or a heatproof mat.`, "warning", {
      type: "hot",
      ruleId: "apparatus.hot.touch",
      params: { tempC: Math.round(v.tempC) },
    });
}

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
    // Particle forms travel with the solid they describe (Stage 4: a pour used to lose them).
    const by = from.forms?.[s];
    if (by && m > 0) {
      const ff = m / n;
      for (const [form, moles] of Object.entries(by) as [ParticleForm, number][]) {
        const moved = moles * ff;
        by[form] = moles - moved;
        if (by[form] <= 1e-15) delete by[form];
        const toBy = ((to.forms ??= {})[s] ??= {});
        toBy[form] = (toBy[form] ?? 0) + moved;
      }
      if (Object.keys(by).length === 0 && from.forms) delete from.forms[s];
    }
  }
  // Indicators go with the liquid
  for (const [id, drops] of Object.entries(from.indicatorDrops)) {
    const m = drops * f;
    from.indicatorDrops[id] = drops - m;
    to.indicatorDrops[id] = (to.indicatorDrops[id] ?? 0) + m;
    if (from.indicators.includes(id) && !to.indicators.includes(id)) to.indicators.push(id); // a trace from a film is not seen
  }
  const before = to.volumeMl;
  to.volumeMl += volumeMl;
  from.volumeMl = Math.max(0, from.volumeMl - volumeMl);
  to.tempC = to.volumeMl > 0 ? (to.tempC * before + from.tempC * volumeMl) / to.volumeMl : from.tempC;
  if (from.unmodelled.length) for (const u of from.unmodelled) if (!to.unmodelled.includes(u)) to.unmodelled.push(u);
}

/** A splash or overflow runs onto the bench and is lost for good: scale everything by (1 − f).
 *  Settled sediment is left alone — the clamp in settleStep/readings keeps it honest. */
function loseFraction(v: Vessel, f: number) {
  const keep = 1 - f;
  for (const s of Object.keys(v.species)) v.species[s] = Math.max(0, (v.species[s] ?? 0) * keep);
  for (const id of Object.keys(v.indicatorDrops)) v.indicatorDrops[id] *= keep;
  for (const s of Object.keys(v.forms ?? {})) {
    const by = v.forms![s];
    for (const form of Object.keys(by) as ParticleForm[]) {
      by[form] = (by[form] ?? 0) * keep;
      if (by[form] <= 1e-15) delete by[form];
    }
    if (Object.keys(by).length === 0) delete v.forms![s];
  }
  v.volumeMl *= keep;
}

/**
 * Pour `ml` of the (well-mixed) liquid from one vessel into another. Suspended precipitates
 * go with it (particle forms included); settled solids stay. Returns the volume that landed
 * in the receiver.
 *
 * Stage 4 consequences: pouring faster than the receiver takes splashes (a quarter of the
 * pour runs onto the bench), asking for more than the room overflows onto the bench, a hot
 * source or a cold receiver is a hazard worth saying, and an unrinsed receiver adds its film.
 * A source that is emptied keeps a film, taken out of what is poured; `clings` is false for a
 * pipette, which is calibrated for what it delivers. `rateMlS` is the pour rate in cm³/s (the UI's careful/steady/
 * quick choice); without it no splash is judged — tests and scripts pour carefully.
 */
export function transfer(from: Vessel, to: Vessel, ml: number, t: number, rateMlS?: number, clings = true): number {
  let avail = from.volumeMl;
  const room = Math.max(0, to.capacityMl - to.volumeMl - filmMl(to));
  let requested = Math.max(0, Math.min(ml, avail));
  if (!(requested > 0)) return 0;
  warnHot(from, t);
  if (from.tempC >= apparatus.hot.shockFromC && to.tempC <= apparatus.hot.shockToC && isNarrow(to)) {
    note(
      from,
      t,
      `Hot liquid into a cold narrow vessel: the glass can crack from the sudden change. Warm the receiver with a little warm water first.`,
      "warning",
      { type: "shock", ruleId: "apparatus.hot.shock", params: { fromC: Math.round(from.tempC), toC: Math.round(to.tempC) } },
    );
  }

  let into = 0;
  let spill = 0;
  let splash = 0;
  const share = () => {
    into = Math.min(requested, room);
    spill = requested - into; // the receiver was full: it runs down the outside
    splash = 0;
    if (!(into > 0 && rateMlS !== undefined && rateMlS > (isNarrow(to) ? apparatus.pour.splashAboveMlS.narrow : apparatus.pour.splashAboveMlS.wide))) return;
    splash = into * apparatus.pour.splashLossPct;
    // What runs over is lost too: only what is left after both can splash.
    splash = Math.min(splash, avail - requested);
  }
  share();
  if (clings && into + splash + spill >= avail - 1e-9) {
    leaveFilm(from, (s) => (isSettled(s) ? Infinity : (from.settled[s] ?? 0))); // the vessel ends empty: a drop stays on the glass
    avail = from.volumeMl;
    requested = Math.min(ml, avail);
    if (!(requested > 0)) return 0; // there was only a film's worth
    share();
  }
  const bench = splash + spill; // lost to the bench, not received by anyone
  flushUnrinsed(to, t, from.tempC); // the film in an unrinsed receiver joins what you pour in

  if (bench > 0) loseFraction(from, bench / avail);
  if (into > 0) moveFraction(from, to, into >= avail - bench - 1e-9 ? 1 : into / (avail - bench), (s) => !isSettled(s), into, (s) => from.settled[s] ?? 0);
  if (splash > 0)
    note(from, t, `Poured too quickly: ${splash.toFixed(1)} cm³ splashed out and was lost.`, "warning", {
      type: "splash",
      ruleId: "apparatus.pour.splash",
      params: { lostMl: Math.round(splash * 100) / 100 },
    });
  if (spill > 0)
    note(from, t, `The receiving vessel was full: ${spill.toFixed(1)} cm³ ran onto the bench and was lost.`, "warning", {
      type: "overflow",
      ruleId: "apparatus.pour.overflow",
      params: { lostMl: Math.round(spill * 100) / 100 },
    });
  if (into > 0)
    note(to, t, `${into.toFixed(1)} cm³ poured in.`, "info", {
      type: "poured",
      ruleId: "action.pour",
      params: { volumeMl: Math.round(into * 100) / 100 },
    });
  return into;
}

export interface Residue {
  species: Record<string, number>;
}

/**
 * Filter a vessel into a receiver: every solid stays on the paper (the residue), the
 * filtrate runs through. The wet paper keeps about 1 cm³. The source vessel ends empty: filtrate
 * that the receiver has no room for runs over its brim onto the bench, and is noted as lost.
 */
export function filter(from: Vessel, into: Vessel, t: number): Residue {
  warnHot(from, t);
  leaveFilm(from, (s) => (isSettled(s) ? Infinity : (from.settled[s] ?? 0))); // the flask ends empty: a drop stays on the glass
  flushUnrinsed(into, t, from.tempC);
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
  const over = Math.max(0, liquid - sepData.filterPaperRetainsMl) - through;
  // What is left soaks the paper and goes to waste with it
  for (const s of Object.keys(from.species)) from.species[s] = 0;
  from.forms = {}; // the solids left with the paper: no particle forms remain in the flask
  from.volumeMl = 0;
  from.indicators = [];
  from.indicatorDrops = {};
  from.centrifuged = false;
  from.settled = {}; // nothing left in the vessel to settle
  const solids = Object.keys(residue.species);
  if (over > 0)
    note(from, t, `The receiving vessel was too small for the filtrate: ${over.toFixed(1)} cm³ ran over the brim onto the bench and was lost.`, "warning", {
      type: "overflow",
      ruleId: "apparatus.pour.overflow",
      params: { lostMl: Math.round(over * 100) / 100 },
    });
  note(into, t, `Filtrate collected (${through.toFixed(1)} cm³).${solids.length ? "" : " The filter paper is clean: there was no solid to remove."}`, "info", {
    type: "filtered",
    ruleId: "action.filter",
    params: { volumeMl: Math.round(through * 100) / 100, solids: solids.length },
  });
  return residue;
}

/** Spin the vessel: suspended precipitate packs into a pellet at the bottom. */
export function centrifuge(v: Vessel, t: number) {
  warnHot(v, t);
  v.centrifuged = true;
  for (const [s, n] of Object.entries(v.species)) {
    if (isSolid(s) && !isSettled(s) && n > 1e-9) v.settled[s] = n; // everything packs down
  }
  const hasPpt = Object.entries(v.species).some(([s, n]) => isSolid(s) && !isSettled(s) && n > 1e-9);
  note(v, t, hasPpt ? "Centrifuged: the precipitate has packed into a firm pellet at the bottom; the liquid above is clear." : "Centrifuged: nothing settled out (there was no precipitate).", "info", {
    type: "centrifuged",
    ruleId: "action.centrifuge",
    params: { pellet: hasPpt },
  });
}

/**
 * Pour the clear liquid off a centrifuged (or settled) vessel, leaving the solid behind
 * with a little liquid. Without centrifuging, suspended precipitate pours over too.
 */
export function decant(from: Vessel, into: Vessel, t: number): number {
  const liquid = from.volumeMl;
  const v = Math.max(0, Math.min(liquid - sepData.decantLeavesMl, into.capacityMl - into.volumeMl - filmMl(into)));
  if (!(v > 0)) return 0;
  warnHot(from, t);
  flushUnrinsed(into, t, from.tempC);
  const keepSolids = !!from.centrifuged;
  // Naturally settled sediment stays behind too, even without centrifuging.
  const settledBehind = Object.entries(from.species).some(
    ([s, n]) => isSolid(s) && !isSettled(s) && n > 1e-9 && (from.settled[s] ?? 0) > 1e-9,
  );
  moveFraction(from, into, v / liquid, (s) => !isSolid(s) || (!keepSolids && !isSettled(s)), v, (s) => from.settled[s] ?? 0);
  note(into, t, keepSolids || settledBehind ? `Clear liquid decanted (${v.toFixed(1)} cm³); the solid stays behind.` : `${v.toFixed(1)} cm³ poured off, but the precipitate was still suspended and went with it: centrifuge first.`, "info", {
    type: "decanted",
    ruleId: "action.decant",
    params: { volumeMl: Math.round(v * 100) / 100, clear: keepSolids || settledBehind },
  });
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

/** Run the lower layer out of the separating funnel into a receiver. Returns that layer, or null if nothing was run off. */
export function drainLowerLayer(from: Vessel, into: Vessel, t: number): Layer | null {
  const ls = layers(from);
  if (ls.length < 2) {
    note(from, t, "Only one layer: the liquids mix, so a separating funnel cannot separate them.", "warning", {
      type: "separated",
      ruleId: "action.separate",
      params: { layers: 1 },
    });
    return null;
  }
  const low = ls[0];
  const room = into.capacityMl - into.volumeMl - filmMl(into);
  if (low.volumeMl > room + 1e-9) {
    note(from, t, `The lower layer is ${low.volumeMl.toFixed(1)} cm³ and the receiving vessel has room for ${room.toFixed(1)} cm³. The tap stays closed: use a larger or an emptier vessel.`, "warning", {
      type: "overflow",
      ruleId: "law.capacity",
      params: { capacityMl: into.capacityMl },
    });
    return null;
  }
  flushUnrinsed(into, t, from.tempC);
  for (const [s, n] of Object.entries(low.species)) {
    from.species[s] = Math.max(0, (from.species[s] ?? 0) - n);
    into.species[s] = (into.species[s] ?? 0) + n;
  }
  if (low.aqueous) {
    for (const [id, drops] of Object.entries(from.indicatorDrops)) {
      into.indicatorDrops[id] = (into.indicatorDrops[id] ?? 0) + drops;
      if (from.indicators.includes(id) && !into.indicators.includes(id)) into.indicators.push(id);
    }
    from.indicatorDrops = {};
    from.indicators = [];
  }
  const before = into.volumeMl;
  into.volumeMl += low.volumeMl;
  into.tempC = into.volumeMl > 0 ? (into.tempC * before + from.tempC * low.volumeMl) / into.volumeMl : from.tempC;
  from.volumeMl = Math.max(0, from.volumeMl - low.volumeMl);
  note(into, t, `Lower ${low.name} run off (${low.volumeMl.toFixed(1)} cm³, density ${low.density.toFixed(2)} g/cm³). Close the tap as the boundary reaches it.`, "info", {
    type: "separated",
    ruleId: "action.separate",
    params: { volumeMl: Math.round(low.volumeMl * 100) / 100, density: Math.round(low.density * 100) / 100 },
  });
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
  flushUnrinsed(into, t, into.tempC);
  const order = Object.entries(sepData.liquids)
    .filter(([s, d]) => (from.species[s] ?? 0) > 0 && d.bp <= headC)
    .sort((a, b) => a[1].bp - b[1].bp);
  for (const [s, d] of order) {
    const ml = Math.min(organicVolume(from, s), from.volumeMl); // never more than there is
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
    {
      type: "distilled",
      ruleId: "action.distill",
      params: { collectedMl: Math.round(collected * 100) / 100, headC },
    },
  );
  return { collectedMl: collected, fractions };
}
