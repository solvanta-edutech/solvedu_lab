/**
 * What is dangerous here, and why? It never refuses anything: whether a thing can happen is transfer-rules.ts, and
 * what comes of it is the engine's. These functions read and answer. Saying it, logging it and counting a safety
 * slip are done once, in main.ts, with the help of hazard-watch.ts.
 *
 * Nothing here has been approved by a chemist. Each hazard names what it rests on.
 */
import itemsJson from "../data/items.json";
import { isFlammable } from "../data/inventory";
import separation from "../data/separation.json";
import { layers } from "../engine/separation";
import type { Item, Vessel } from "../engine/types";
import type { VesselId, VesselType, VesselView } from "../engine/vessels";
import { freeWaterMl } from "../engine/water";
import { missingPpe, PPE_LABELS, type PpeKey } from "../features/lab_policy";
import type { LabFacts, Route, TransferAttempt } from "./transfer-rules";

export type HazardKind = "ppe" | "flame" | "sodium" | "acid" | "thermal-shock" | "incompatible";

export interface Hazard {
  kind: HazardKind;
  /** Two hazards with the same key say the same thing. */
  key: string;
  /** The danger it is part of. However many keys and tries belong to it, a danger is one slip from its start to its end. */
  danger: string;
  where?: VesselId;
  missing?: PpeKey[];
  /** Plain English, for the learner. */
  message: string;
  /** Counts as a safety slip. Set only for what the lab already counted as one, and for the same danger the other way round. */
  slip: boolean;
  /** What the learner will see of its consequences. */
  shows: "simulated" | "partly" | "not-modelled";
  basis: string;
}

/** One drop, cm³. Less than this of a solvent is not judged. A cut-off for judging, not the film on the glass (FILM_ML). */
const DROP_ML = 0.05;
/** Less than this many moles is only a trace (as in disposal.ts). */
const TRACE_MOL = 1e-6;
const INTO_GLASS: ReadonlySet<Route> = new Set(["bottle", "dose", "tool", "burette", "volflask", "boat", "glass", "panel-pour", "panel-separate", "guided-acid", "guided-indicator"]);
const has = (v: VesselView, s: string) => (v.species[s] ?? 0) > TRACE_MOL;

/* ---------- flammable liquids ---------- */

/** As it has always been said for a bottle. */
export const flameWarning = (item: Item) =>
  `${item.name} is highly flammable (GHS02). P210: keep away from heat, sparks and open flames. Turn the Bunsen burner off before you open it.`;
const NO_FIRE = "EduLabs does not simulate fire yet, so you will see nothing burn. In a real lab it could catch fire.";

/**
 * Closed-cup flash points of propanone in water, [volume %, °C], as measured by Janès and Chaineaux
 * (INERIS, 2013, aidic.it/cet/13/31/158.pdf). Nothing was measured below 5 %.
 */
const PROPANONE_FLASH: readonly (readonly [percent: number, flashC: number])[] = [[5, 29.5], [10, 16], [20, 3], [30, -5], [40, -9.5], [50, -12.5], [60, -15], [80, -19.5], [90, -21], [100, -23.5]];

/** Between two measurements, a straight line; below the first, unknown. */
export function propanoneFlashC(percent: number): number | null {
  if (!(percent >= PROPANONE_FLASH[0][0])) return null;
  for (let i = 1; i < PROPANONE_FLASH.length; i++) {
    const [p0, f0] = PROPANONE_FLASH[i - 1];
    const [p1, f1] = PROPANONE_FLASH[i];
    if (percent <= p1) return f0 + ((f1 - f0) * (percent - p0)) / (p1 - p0);
  }
  return PROPANONE_FLASH[PROPANONE_FLASH.length - 1][1];
}

const LIQUIDS = separation.liquids as Record<string, { name: string; density: number; molarMass: number }>;
const PROPANONE = "CH3COCH3(l)";

/** How a mixture stands beside a flame: it can catch fire, it might (no figure says so), or neither. */
export function besideFlame(v: VesselView): { can: "ignite" | "maybe"; what: string } | null {
  const mlOf = (s: string) => ((v.species[s] ?? 0) * LIQUIDS[s].molarMass) / LIQUIDS[s].density;
  const present = Object.keys(LIQUIDS).filter((s) => mlOf(s) >= DROP_ML);
  if (!present.length) return null;
  const names = (ss: string[]) => ss.map((s) => LIQUIDS[s].name).join(" and ");
  // Undissolved, it is the liquid on the label.
  const apart = layers(v as Vessel).find((l) => !l.aqueous && l.volumeMl >= DROP_ML);
  if (apart) return { can: "ignite", what: names(present.filter((s) => s in apart.species)) };
  if (present.includes(PROPANONE)) {
    const flash = propanoneFlashC((100 * mlOf(PROPANONE)) / v.volumeMl);
    if (flash !== null && v.tempC >= flash) return { can: "ignite", what: `${names([PROPANONE])} in water` };
  }
  return { can: "maybe", what: `${names(present)} in water` };
}

function flameAt(id: VesselId, lab: LabFacts): Hazard | null {
  const { name, contents } = lab.vessel(id);
  if (contents.sealed) return null;
  const f = besideFlame(contents);
  if (!f) return null;
  const sure = f.can === "ignite";
  return {
    kind: "flame",
    key: `flame${sure ? "" : "-unsure"}:${id}`,
    danger: sure ? "flame" : `flame-unsure:${id}`,
    where: id,
    message: sure
      ? `The ${name} holds ${f.what}, open while the Bunsen burner is lit. P210: keep away from heat, sparks and open flames. Turn the burner off. ${NO_FIRE}`
      : `The ${name} holds ${f.what}. There is no measurement to say it is safe beside a flame: turn the Bunsen burner off.`,
    slip: sure,
    shows: "not-modelled",
    basis: "P210 on the label; for propanone in water, flash points of Janès and Chaineaux (2013)",
  };
}

/** Dangers of what stands on the bench, with nobody doing anything: a solvent open while the burner is lit. */
export function standingHazards(ids: readonly VesselId[], lab: LabFacts): Hazard[] {
  return lab.burnerLit ? ids.map((id) => flameAt(id, lab)).filter((h): h is Hazard => !!h) : [];
}

function flame(a: TransferAttempt, lab: LabFacts): Hazard[] {
  if (!lab.burnerLit) return [];
  const out: Hazard[] = [];
  if (a.item && isFlammable(a.item))
    out.push({ kind: "flame", key: `flame:item:${a.item.id}`, danger: "flame", message: `${flameWarning(a.item)} ${NO_FIRE}`, slip: true, shows: "not-modelled", basis: "GHS02 and P210 on the label" });
  // What is there already counts as much as what is moving.
  return [...out, ...standingHazards([a.from, a.to].filter((id): id is VesselId => !!id), lab)];
}

/* ---------- sodium ---------- */

const NA = "Na(s)";
const isOrganic = (item: Item) => Object.keys(item.dispense.adds).some((s) => s in LIQUIDS);
/** Water arrives: from a bottle that is not a solvent, or in a mixture that holds some. */
const bringsWater = (a: TransferAttempt, lab: LabFacts) => (a.from ? freeWaterMl(lab.vessel(a.from).contents) > 0 : !!a.item && a.item.kind !== "solid" && !isOrganic(a.item));
/** cm³ of water that the lab has always asked for. No source for the figure was found: it is for the chemistry reviewer. */
const PLENTY_ML = 50;
const NO_SPITTING = "You will see the reaction, its heat and the hydrogen. EduLabs does not simulate spitting metal or fire.";

/** Sodium in water, whichever of the two arrives. */
function sodium(a: TransferAttempt, lab: LabFacts): Hazard[] {
  if (!a.to || !INTO_GLASS.has(a.route)) return [];
  const { name, type, contents } = lab.vessel(a.to);
  const arrives = a.item?.id === "na";
  if (!arrives && !(has(contents, NA) && bringsWater(a, lab))) return [];
  const water = freeWaterMl(contents);
  const h = (message: string, slip: boolean, shows: Hazard["shows"]): Hazard[] => [{ kind: "sodium", key: `sodium:${a.to}:${slip}`, danger: `sodium:${a.to}`, where: a.to, message, slip, shows, basis: "Handling notes and P223 of the sodium record" }];
  if (arrives && !(water > 0))
    return contents.volumeMl > 0
      ? h(`There is no water in the ${name}, so the reaction of sodium with water cannot happen. EduLabs does not model sodium in this liquid: it goes in, and no result is shown.`, false, "not-modelled")
      : h(`The ${name} is dry, so nothing happens yet. Sodium reacts violently with water: keep water away from it (P223).`, false, "simulated");
  if (type.neck === "narrow" || type.id === "volumetric250")
    return h(`Danger: sodium and water in a ${type.name}. Its neck confines the hydrogen and the heat, which can make molten sodium spit out. Use a beaker with plenty of water. ${NO_SPITTING}`, true, "partly");
  if (water < PLENTY_ML)
    return h(
      arrives
        ? `Danger: there is little water in the ${name}. Sodium needs plenty (at least ${PLENTY_ML} cm³) to float on and to take up the heat. ${NO_SPITTING}`
        : `Danger: water is going onto sodium in the ${name}. Put the water in first, at least ${PLENTY_ML} cm³, and then the sodium. ${NO_SPITTING}`,
      true,
      "partly",
    );
  return [];
}

/* ---------- protective equipment ---------- */

/** A mixture in a vessel asks for goggles and a coat: whether it still needs gloves once diluted is not known here. */
function protection(a: TransferAttempt, lab: LabFacts): Hazard[] {
  const item = a.from ? undefined : a.item;
  const missing = missingPpe(lab.ppe, item);
  if (!missing.length) return [];
  const what = missing.map((k) => PPE_LABELS[k]).join(", ");
  return [{
    kind: "ppe",
    key: `ppe:${missing.join("+")}`,
    danger: "ppe",
    missing,
    message: `You are handling ${item?.name ?? "chemicals"} without ${what}. A splash could reach your eyes or skin: put ${missing.length > 1 || missing[0] !== "coat" ? "them" : "it"} on. Injuries are not simulated.`,
    slip: true,
    shows: "not-modelled",
    basis: "Protective equipment and hazard label of the reagent record; RSC Interactive Lab Primer",
  }];
}

/* ---------- water into concentrated acid ---------- */

const bottleM = (id: string, s: string) => {
  const d = (itemsJson as unknown as Item[]).find((i) => i.id === id)!.dispense;
  return d.adds[s] / d.volumeMl;
};
/** [species, mol/cm³ in the bottle, name] of the two concentrated acids in the stockroom. */
const CONCENTRATED = [["H+", bottleM("hclc", "H+"), "concentrated hydrochloric acid"], ["HNO3(conc)", bottleM("hno3c", "HNO3(conc)"), "concentrated nitric acid"]] as const;
/** Still as it came out of its bottle, near enough. Diluted, it is not judged: no limit is recorded. */
const undiluted = (v: VesselView) => (v.volumeMl > DROP_ML ? CONCENTRATED.find(([s, m]) => (v.species[s] ?? 0) / v.volumeMl > 0.9 * m) : undefined);

function acid(a: TransferAttempt, lab: LabFacts): Hazard[] {
  if (!a.to || !INTO_GLASS.has(a.route) || !bringsWater(a, lab)) return [];
  const { name, contents } = lab.vessel(a.to);
  const strong = undiluted(contents);
  if (!strong || (a.from ? undiluted(lab.vessel(a.from).contents) : CONCENTRATED.some(([s, m]) => (a.item!.dispense.adds[s] ?? 0) / a.item!.dispense.volumeMl > 0.9 * m))) return [];
  return [{
    kind: "acid",
    key: `acid:${a.to}`,
    danger: `acid:${a.to}`,
    where: a.to,
    message: `The ${name} holds ${strong[2]}. Always add acid to water, never water to acid: the heat can make it boil and spit. EduLabs does not simulate the heat of diluting an acid.`,
    slip: false,
    shows: "not-modelled",
    basis: "Handling notes of the two acids' records",
  }];
}

/* ---------- hot and cold glass ---------- */

/**
 * The sudden change of temperature the makers say the glass stands, °C. It is a rating, and not the point at which it
 * breaks. No figure for that has been found, so in this lab a change of temperature breaks nothing. Borosilicate 3.3:
 * DURAN technical information, p. 206. Soda glass: Hecht-Assistent data sheet 42775039 (AR-Glas test tubes).
 */
export const RATED_JUMP_C: Record<VesselType["glass"], number> = { "borosilicate glass": 100, "soda glass": 30 };
const POURS_LIQUID: ReadonlySet<Route> = new Set(["bottle", "dose", "tool", "burette", "volflask", "glass", "panel-pour", "guided-acid"]);

function thermalShock(a: TransferAttempt, lab: LabFacts): Hazard[] {
  if (!a.to || !POURS_LIQUID.has(a.route) || a.item?.kind === "solid") return [];
  const { name, type, glassC } = lab.vessel(a.to);
  const liquidC = a.from ? lab.vessel(a.from).contents.tempC : lab.roomC;
  const rated = RATED_JUMP_C[type.glass];
  if (Math.abs(glassC - liquidC) < rated) return [];
  return [{
    kind: "thermal-shock",
    key: `thermal-shock:${a.to}`,
    danger: `thermal-shock:${a.to}`,
    where: a.to,
    message: `The ${name} is at ${glassC.toFixed(0)} °C and the liquid at ${liquidC.toFixed(0)} °C. Makers rate this glass for a sudden change of about ${rated} °C, so it could crack. Let them come closer in temperature first. EduLabs does not simulate cracking: there is no good figure for when it happens.`,
    slip: false,
    shows: "not-modelled",
    basis: type.glass === "soda glass" ? "Hecht-Assistent data sheet 42775039" : "DURAN technical information, p. 206",
  }];
}

/* ---------- mixtures the reagent records warn about ---------- */

type Tag = "oxidiser" | "solvent" | "permanganate" | "hydrochloric acid" | "manganese(IV) oxide" | "concentrated hydrochloric acid" | "iodine" | "ammonia";

function tagsOf(species: Readonly<Record<string, number>>, item?: Item): Set<Tag> {
  const holds = (s: string) => (species[s] ?? 0) > TRACE_MOL;
  const out = new Set<Tag>();
  if (holds("HNO3(conc)")) out.add("oxidiser");
  if (holds("MnO4-") || holds("KMnO4(s)")) out.add("oxidiser").add("permanganate");
  if (Object.keys(LIQUIDS).some(holds)) out.add("solvent");
  if (holds("H+") && holds("Cl-")) out.add("hydrochloric acid");
  if (holds("MnO2(s)")) out.add("manganese(IV) oxide");
  if (item?.id === "hclc") out.add("concentrated hydrochloric acid");
  if (holds("I2(aq)")) out.add("iodine");
  if (holds("NH3(aq)")) out.add("ammonia");
  return out;
}

/** From the "incompatibilities" of the inventory records. What a school lab should do about them is for the chemistry reviewer. */
export const MIXTURES: readonly { id: string; pair: readonly [Tag, Tag]; danger: string; records: readonly string[] }[] = [
  { id: "oxidiser-solvent", pair: ["oxidiser", "solvent"], danger: "a strong oxidiser with an organic solvent can catch fire", records: ["hno3c", "kmno4s", "acetone"] },
  { id: "permanganate-hcl", pair: ["permanganate", "hydrochloric acid"], danger: "permanganate with hydrochloric acid can give off chlorine, a toxic gas", records: ["kmno4"] },
  { id: "mno2-hcl", pair: ["manganese(IV) oxide", "concentrated hydrochloric acid"], danger: "manganese(IV) oxide with concentrated hydrochloric acid gives off chlorine, a toxic gas", records: ["mno2"] },
  { id: "iodine-ammonia", pair: ["iodine", "ammonia"], danger: "iodine with ammonia can form unstable compounds", records: ["iodine"] },
];

const mixed = (m: (typeof MIXTURES)[number], one: Set<Tag>, other: Set<Tag>) => (one.has(m.pair[0]) && other.has(m.pair[1])) || (one.has(m.pair[1]) && other.has(m.pair[0]));

function mixtures(a: TransferAttempt, lab: LabFacts): Hazard[] {
  if (!a.to || !INTO_GLASS.has(a.route)) return [];
  const { name, contents } = lab.vessel(a.to);
  const there = tagsOf(contents.species);
  const coming = tagsOf(a.from ? lab.vessel(a.from).contents.species : (a.item?.dispense.adds ?? {}), a.item);
  return MIXTURES.filter((m) => mixed(m, coming, there)).map((m) => ({
    kind: "incompatible" as const,
    key: `incompatible:${m.id}:${a.to}`,
    danger: `incompatible:${m.id}:${a.to}`,
    where: a.to,
    message: `Take care with the ${name}: ${m.danger}. EduLabs does not model this mixture, so no result is shown. In a real lab, ask your teacher first.`,
    slip: false,
    shows: "not-modelled" as const,
    basis: `Incompatibilities in the inventory records: ${m.records.join(", ")}`,
  }));
}

/* ---------- the list ---------- */

/** The worst first: the first one is what the learner is shown on screen, and all of them are noted. */
const HAZARDS: readonly ((a: TransferAttempt, lab: LabFacts) => Hazard[])[] = [sodium, flame, protection, acid, mixtures, thermalShock];

/** Everything dangerous about an action that may go ahead. */
export const hazardsOf = (a: TransferAttempt, lab: LabFacts): Hazard[] => HAZARDS.flatMap((of) => of(a, lab));

/** Is it still so, with the action over? If not, the danger has ended, and it would be a new one another time. */
export function stillThere(h: Hazard, lab: LabFacts): boolean {
  if (h.kind === "ppe") return h.missing!.some((k) => !lab.ppe[k]);
  if (!h.where) return false; // a bottle, closed again
  const { contents, type, glassC } = lab.vessel(h.where);
  if (h.kind === "flame") return standingHazards([h.where], lab).some((x) => x.key === h.key);
  if (h.kind === "sodium") return has(contents, NA);
  if (h.kind === "acid") return !!undiluted(contents);
  if (h.kind === "thermal-shock") return Math.abs(glassC - lab.roomC) >= RATED_JUMP_C[type.glass];
  const tags = tagsOf(contents.species);
  return MIXTURES.some((m) => h.key === `incompatible:${m.id}:${h.where}` && mixed(m, tags, tags));
}

/** The learner has taken the cause away: dressed, or turned the burner off. */
export const putRight = (h: Hazard, lab: LabFacts): boolean => (h.kind === "ppe" && !stillThere(h, lab)) || (h.kind === "flame" && !lab.burnerLit);
