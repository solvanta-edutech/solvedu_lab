/**
 * Step 1: the one list of rules for moving material, whatever route it takes.
 *
 * `checkTransfer` is asked before anything moves. It reads and answers; it never notes, logs, counts a
 * slip, breaks glass or changes a vessel (main.ts does that with the answer). It decides no chemistry: the
 * engine does. What each route should do, and the source for every rule, is in docs/STEP1_RULE_MATRIX.md.
 *
 * Three answers are kept apart:
 *   refused, "impossible"     it could not happen in a real laboratory
 *   refused, "unsafe"         it could, and a teacher would stop it
 *   refused, "not-modelled"   the lab cannot work the result out, so nothing is done
 *   allowed                   perhaps with cautions, and with consequences that then happen
 */
import { isFlammable } from "../data/inventory";
import separation from "../data/separation.json";
import { layers } from "../engine/separation";
import { canAccept } from "../engine/transfer";
import type { Item, Vessel } from "../engine/types";
import type { VesselId, VesselType, VesselView } from "../engine/vessels";
import { missingPpe, ppeMessage, type PpeKey, type PpeState } from "../features/lab_policy";

export type Route =
  | "bottle" // R1 tipped by hand
  | "dose" // R2 a fixed dose, or a scoop
  | "fill-tool" // R3 a pipette or cylinder
  | "tool" // R4
  | "fill-burette" // R5
  | "burette" // R6
  | "volflask" // R7 a bottle or the wash bottle into the volumetric flask
  | "weigh" // R8
  | "boat" // R9
  | "glass" // R10 tipped into other glassware
  | "drain" // R11 the sink or the waste container
  | "panel-pour" // R12
  | "panel-separate" // R13 filter, decant, funnel, distil
  | "guided-acid" // R14
  | "guided-indicator"; // R15

/** What is about to move. A reagent comes from its bottle (`item`), a mixture from a vessel (`from`). */
export interface TransferAttempt {
  route: Route;
  item?: Item;
  from?: VesselId;
  to?: VesselId;
  /** A measured volume that has to fit as a whole, cm³. A stream is not one: it runs over. */
  doseMl?: number;
}

/** What the rules may look at. There is nothing here to change the lab with. */
export interface LabFacts {
  ppe: PpeState;
  burnerLit: boolean;
  roomC: number;
  vessel(id: VesselId): { name: string; type: VesselType; contents: VesselView; glassC: number };
}

export type RuleId = "stoppered" | "flame" | "sodium" | "ppe" | "overflow" | "thermal-shock" | "incompatible";

export interface Refused {
  ok: false;
  rule: RuleId;
  because: "impossible" | "unsafe" | "not-modelled";
  /** Plain English, for the learner. */
  message: string;
  missing?: PpeKey[];
  roomMl?: number;
}
export interface Caution {
  rule: RuleId;
  message: string;
  /** Two cautions with the same key say the same thing. */
  key: string;
}
export interface Breaks {
  what: VesselId;
  glassC: number;
  liquidC: number;
}
export interface Allowed {
  ok: true;
  cautions: Caution[];
  /** Glass that cracks when the liquid lands. Only on the routes where it already did. */
  breaks: Breaks | null;
}
export type Verdict = Allowed | Refused;

const refuse = (rule: RuleId, because: Refused["because"], message: string, more: Partial<Refused> = {}): Refused => ({ ok: false, rule, because, message, ...more });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One drop, cm³. Less than this of a solvent is not judged. */
const DROP_ML = 0.05;
/** Less than this many moles is only a trace (as in disposal.ts). */
const TRACE_MOL = 1e-6;

/* ---------- flammable liquids ---------- */

/** As it has always been said for a bottle. */
export const flameWarning = (item: Item) =>
  `${item.name} is highly flammable (GHS02). P210: keep away from heat, sparks and open flames. Turn the Bunsen burner off before you open it.`;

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

function flame(a: TransferAttempt, lab: LabFacts): Refused | Caution | null {
  if (!lab.burnerLit) return null;
  if (a.item && isFlammable(a.item)) return refuse("flame", "unsafe", flameWarning(a.item));
  if (!a.from) return null;
  const { name, contents } = lab.vessel(a.from);
  const f = besideFlame(contents);
  if (!f) return null;
  if (f.can === "ignite") return refuse("flame", "unsafe", `The ${name} holds ${f.what}, which can catch fire here. P210: keep away from heat, sparks and open flames. Turn the Bunsen burner off before you pour it.`);
  return { rule: "flame", key: `flame:${a.from}`, message: `The ${name} holds ${f.what}. There is no measurement to say it is safe beside a flame: turn the Bunsen burner off.` };
}

/* ---------- stoppers, sodium, protection, room ---------- */

function stoppered(a: TransferAttempt, lab: LabFacts): Refused | null {
  for (const [id, how] of [[a.from, "out of"], [a.to, "into"]] as const) {
    if (!id || !lab.vessel(id).contents.sealed) continue;
    return refuse("stoppered", "impossible", `The ${lab.vessel(id).name} is stoppered: nothing can go ${how} it until you take the stopper out.`);
  }
  return null;
}

/** Sodium only ever goes into plenty of water in an open beaker: confined, the hydrogen and heat can spit molten sodium out of the mouth. */
function sodium(a: TransferAttempt, lab: LabFacts): Refused | null {
  if (a.item?.id !== "na" || !a.to) return null;
  const { type, contents } = lab.vessel(a.to);
  if (type.neck === "narrow") return refuse("sodium", "unsafe", `Sodium goes into a beaker of water, never a ${type.name}: confined, the hydrogen and heat can make molten sodium spit out of the mouth.`);
  if (type.id === "volumetric250") return refuse("sodium", "unsafe", `Sodium goes into a beaker of water, never a ${type.name}: its neck confines the hydrogen and heat, which can make molten sodium spit out.`);
  if (contents.volumeMl < 50) return refuse("sodium", "unsafe", `Put at least 50 cm³ of water in the ${type.name} first: sodium needs plenty of water to float on and to take up the heat.`);
  return null;
}

/** A mixture in a vessel asks for goggles and a coat: whether it still needs gloves once diluted is not known here. */
function protection(a: TransferAttempt, lab: LabFacts): Refused | null {
  const missing = missingPpe(lab.ppe, a.from ? undefined : a.item);
  return missing.length ? refuse("ppe", "unsafe", ppeMessage(missing, a.from ? undefined : a.item), { missing }) : null;
}

function room(a: TransferAttempt, lab: LabFacts): Refused | null {
  if (a.doseMl === undefined || !a.to) return null;
  const { name, contents } = lab.vessel(a.to);
  const r = canAccept(contents as Vessel, a.doseMl, name);
  return r.ok ? null : refuse("overflow", "not-modelled", r.message, { roomMl: r.roomMl });
}

/* ---------- hot and cold glass ---------- */

/**
 * The sudden change of temperature the makers say the glass stands, °C. It is a rating and not the point at which
 * it breaks, so it only ever gives a caution. Borosilicate 3.3: DURAN technical information, p. 206. Soda glass:
 * Hecht-Assistent data sheet 42775039 (AR-Glas test tubes).
 */
export const RATED_JUMP_C: Record<VesselType["glass"], number> = { "borosilicate glass": 100, "soda glass": 30 };

/** Glass has cracked on these routes since v0.25. The limits (`shockLimitC`) have no source, so no other route uses them. */
const CAN_BREAK: ReadonlySet<Route> = new Set(["bottle", "dose", "glass", "panel-pour"]);
const POURS_LIQUID: ReadonlySet<Route> = new Set(["bottle", "dose", "tool", "burette", "volflask", "glass", "panel-pour", "guided-acid"]);

export function thermalShock(a: TransferAttempt, lab: LabFacts): { breaks: Breaks | null; caution: Caution | null } {
  if (!a.to || !POURS_LIQUID.has(a.route) || a.item?.kind === "solid") return { breaks: null, caution: null };
  const { name, type, glassC } = lab.vessel(a.to);
  const liquidC = a.from ? lab.vessel(a.from).contents.tempC : lab.roomC;
  const jump = Math.abs(glassC - liquidC);
  if (CAN_BREAK.has(a.route) && jump >= type.shockLimitC) return { breaks: { what: a.to, glassC, liquidC }, caution: null };
  const rated = RATED_JUMP_C[type.glass];
  if (jump < rated) return { breaks: null, caution: null };
  return {
    breaks: null,
    caution: { rule: "thermal-shock", key: `thermal-shock:${a.to}`, message: `The ${name} is at ${glassC.toFixed(0)} °C and the liquid at ${liquidC.toFixed(0)} °C. Makers rate this glass for a sudden change of about ${rated} °C, so it could crack. Let them come closer in temperature first.` },
  };
}

/* ---------- mixtures the reagent records warn about ---------- */

type Tag = "oxidiser" | "solvent" | "permanganate" | "hydrochloric acid" | "manganese(IV) oxide" | "concentrated hydrochloric acid" | "iodine" | "ammonia";

function tagsOf(species: Readonly<Record<string, number>>, item?: Item): Set<Tag> {
  const has = (s: string) => (species[s] ?? 0) > TRACE_MOL;
  const out = new Set<Tag>();
  if (has("HNO3(conc)")) out.add("oxidiser");
  if (has("MnO4-") || has("KMnO4(s)")) out.add("oxidiser").add("permanganate");
  if (Object.keys(LIQUIDS).some(has)) out.add("solvent");
  if (has("H+") && has("Cl-")) out.add("hydrochloric acid");
  if (has("MnO2(s)")) out.add("manganese(IV) oxide");
  if (item?.id === "hclc") out.add("concentrated hydrochloric acid");
  if (has("I2(aq)")) out.add("iodine");
  if (has("NH3(aq)")) out.add("ammonia");
  return out;
}

/** From the "incompatibilities" of the inventory records. Cautions only: what a school lab should stop is for the chemistry reviewer. */
export const MIXTURES: readonly { id: string; pair: readonly [Tag, Tag]; danger: string; records: readonly string[] }[] = [
  { id: "oxidiser-solvent", pair: ["oxidiser", "solvent"], danger: "a strong oxidiser with an organic solvent can catch fire", records: ["hno3c", "kmno4s", "acetone"] },
  { id: "permanganate-hcl", pair: ["permanganate", "hydrochloric acid"], danger: "permanganate with hydrochloric acid can give off chlorine, a toxic gas", records: ["kmno4"] },
  { id: "mno2-hcl", pair: ["manganese(IV) oxide", "concentrated hydrochloric acid"], danger: "manganese(IV) oxide with concentrated hydrochloric acid gives off chlorine, a toxic gas", records: ["mno2"] },
  { id: "iodine-ammonia", pair: ["iodine", "ammonia"], danger: "iodine with ammonia can form unstable compounds", records: ["iodine"] },
];

function mixtures(a: TransferAttempt, lab: LabFacts): Caution[] {
  if (!a.to) return [];
  const { name, contents } = lab.vessel(a.to);
  const there = tagsOf(contents.species);
  const coming = tagsOf(a.from ? lab.vessel(a.from).contents.species : (a.item?.dispense.adds ?? {}), a.item);
  return MIXTURES.filter(({ pair: [x, y] }) => (coming.has(x) && there.has(y)) || (coming.has(y) && there.has(x))).map((m) => ({
    rule: "incompatible" as const,
    key: `incompatible:${m.id}:${a.to}`,
    message: `Take care with the ${name}: ${m.danger}. EduLabs does not model this mixture, so no result is shown. In a real lab, ask your teacher first.`,
  }));
}

/* ---------- the list ---------- */

/** In the order they are asked. The first refusal is the answer. */
const RULES: readonly ((a: TransferAttempt, lab: LabFacts) => Refused | Caution | null)[] = [stoppered, flame, sodium, protection, room];

export function checkTransfer(a: TransferAttempt, lab: LabFacts): Verdict {
  const cautions: Caution[] = [];
  for (const rule of RULES) {
    const r = rule(a, lab);
    if (!r) continue;
    if ("ok" in r) return r;
    cautions.push(r);
  }
  const { breaks, caution } = thermalShock(a, lab);
  if (caution) cautions.push(caution);
  return { ok: true, cautions: [...cautions, ...mixtures(a, lab)], breaks };
}

/** "Stopped: …" is how the lab has always begun a refusal for safety. */
export const refusalNote = (r: Refused): string => (r.because === "unsafe" ? `Stopped: ${r.message}` : cap(r.message));
