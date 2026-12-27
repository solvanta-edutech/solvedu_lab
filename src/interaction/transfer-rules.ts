/**
 * May this material move at all? One list, whatever route it takes.
 *
 * `checkTransfer` is asked before anything moves. It reads and answers; it never notes, logs, counts a slip or
 * changes a vessel. It refuses only what could not happen in a real laboratory. That something is dangerous is no
 * reason to refuse it: what is dangerous is a separate question (hazards.ts), and what follows is the engine's.
 */
import type { Item } from "../engine/types";
import type { VesselId, VesselType, VesselView } from "../engine/vessels";
import type { PpeState } from "../features/lab_policy";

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
  | "tool-drain" // R16 a pipette or cylinder, emptied into either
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
  /** A measured volume, cm³. A stream has none: how much will come is not known. */
  doseMl?: number;
}

/** What the rules may look at. There is nothing here to change the lab with. */
export interface LabFacts {
  ppe: PpeState;
  burnerLit: boolean;
  roomC: number;
  vessel(id: VesselId): { name: string; type: VesselType; contents: VesselView; glassC: number };
}

export interface Refused {
  ok: false;
  rule: "stoppered";
  /** "not-modelled" is kept for an action that could not be shown without corrupting the lab. There is none now. */
  because: "impossible" | "not-modelled";
  /** Plain English, for the learner. */
  message: string;
}
/** It may go ahead. `spillsMl`: of a measured dose, what the vessel has no room for, and so runs over the brim. */
export interface Allowed {
  ok: true;
  spillsMl: number;
}
export type Permission = Allowed | Refused;

/** Nothing passes a closed stopper. */
function stoppered(a: TransferAttempt, lab: LabFacts): Refused | null {
  for (const [id, how] of [[a.from, "out of"], [a.to, "into"]] as const) {
    if (!id || !lab.vessel(id).contents.sealed) continue;
    return { ok: false, rule: "stoppered", because: "impossible", message: `The ${lab.vessel(id).name} is stoppered: nothing can go ${how} it until you take the stopper out.` };
  }
  return null;
}

/** How much of a measured volume goes in, cm³. What does not fit runs over. A volume that fits is left exactly as it is. */
export function fitting(v: Pick<VesselView, "capacityMl" | "volumeMl" | "film">, ml: number): number {
  const film = v.film?.ml ?? 0; // the film on unrinsed glass takes up room too
  if (v.volumeMl + ml + film <= v.capacityMl) return ml; // as the engine asks it
  return Math.max(0, v.capacityMl - v.volumeMl - film - 1e-6);
}

export function checkTransfer(a: TransferAttempt, lab: LabFacts): Permission {
  const no = stoppered(a, lab);
  if (no) return no;
  return { ok: true, spillsMl: a.doseMl === undefined || !a.to ? 0 : a.doseMl - fitting(lab.vessel(a.to).contents, a.doseMl) };
}
