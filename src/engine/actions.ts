// Stage B5: each entry of the action log as a structured record, one shape for every kind of action: what was
// done, with which equipment and substance, how much, under what conditions, when, and what came of it. The
// log itself (recorder.ts) stays as it is, because the practicals and the marking read it. These records are for
// review, replay and, later, assessment from actions. They judge nothing.

import type { LabEvent } from "./recorder";

export interface Quantity {
  value: number;
  unit: "cm³" | "g" | "°C" | "drop" | "s" | "min";
}
export interface ActionRecord {
  /** Its place in the session, from 1. */
  n: number;
  /** Seconds since the session began, and the simulation tick it came after. */
  t: number;
  tick: number;
  type: LabEvent["type"];
  /** Vessels and tools: where from, where to, or what was used. */
  equipment: { from?: string; to?: string; used?: string };
  substance?: string;
  quantity?: Quantity;
  conditions: { stage?: string; roomC?: number; roomKPa?: number; vesselC?: number; ppe?: string[]; volumesMl?: Record<string, number> };
  outcome: { result: "done" | "refused" | "recorded"; reason?: string; spiltMl?: number };
  /** Everything else that was logged with it. */
  more: Record<string, unknown>;
}

const text = (x: unknown) => (typeof x === "string" && x ? x : undefined);
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
/** An object without the parts that are not known. */
const known = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** Fields that hold how much, in the order they are looked for. The first that is there is the quantity. */
const AMOUNTS: [string, Quantity["unit"]][] = [
  ["deliveredMl", "cm³"], ["volumeMl", "cm³"], ["ml", "cm³"], ["disposedMl", "cm³"], ["trueCm3", "cm³"], ["recorded", "cm³"], ["nominal", "cm³"], ["spilledMl", "cm³"],
  ["addedG", "g"], ["massG", "g"], ["drops", "drop"], ["titre", "cm³"], ["value", "cm³"], ["c", "°C"], ["s", "s"], ["minutes", "min"],
];
const CONTEXT = ["stage", "ppe", "safetySlips", "activeVessel", "volumes", "roomC", "roomKPa", "vesselC"];
/** Looking, choosing, moving about and being told of a risk: nothing was done to the chemistry. */
const LOOKING = /^(select|walk-to|enter-room|inspect|read-|vessel$|workstation|readout|safety-info|instruments|practical|analyser-open|hazard$)/;
const REFUSED = /^(warning|ppe-missing|flame-rule|burette-misread|burette-parallax)$/;

export function actionRecord(e: LabEvent, n: number): ActionRecord {
  const d = e.detail;
  const used = new Set(CONTEXT);
  const take = <T>(key: string, as: (x: unknown) => T | undefined): T | undefined => {
    const v = as(d[key]);
    if (v !== undefined) used.add(key);
    return v;
  };
  const first = (...keys: string[]) => keys.reduce<string | undefined>((v, k) => v ?? take(k, text), undefined);

  let quantity: Quantity | undefined;
  for (const [key, unit] of AMOUNTS) {
    const value = take(key, num);
    if (value === undefined) continue;
    quantity = { value, unit };
    break;
  }
  const accepted = d.accepted;
  used.add("accepted");
  const refused = accepted === false || d.blocked === true || (accepted !== true && REFUSED.test(e.type));
  const into = first("into", "to");
  const from = first("from");
  const vessel = first("vessel");
  const to = into ?? (from ? undefined : vessel ?? (accepted !== undefined || /^(pour|test|seal|indicator)$/.test(e.type) ? text(d.activeVessel) : undefined));
  return known({
    n,
    t: e.t,
    tick: e.tick,
    type: e.type,
    equipment: known({ from: from ?? (into ? vessel : undefined), to, used: first("tool", "how", "kit", "unit", "meter", "what") }),
    substance: first("item"),
    quantity,
    conditions: known({
      stage: text(d.stage), roomC: num(d.roomC), roomKPa: num(d.roomKPa), vesselC: num(d.vesselC),
      ppe: d.ppe && typeof d.ppe === "object" ? Object.entries(d.ppe).filter(([, on]) => on).map(([k]) => k) : undefined,
      volumesMl: d.volumes as Record<string, number> | undefined,
    }),
    outcome: known({ result: refused ? ("refused" as const) : LOOKING.test(e.type) ? ("recorded" as const) : ("done" as const), reason: first("reason"), spiltMl: take("spiltMl", num) }),
    more: Object.fromEntries(Object.entries(d).filter(([k]) => !used.has(k))),
  });
}

export const actionRecords = (events: readonly LabEvent[]): ActionRecord[] => events.map((e, i) => actionRecord(e, i + 1));
