/**
 * What stays on the glass of a vessel that is emptied without rinsing, and how well it is known.
 *
 * It belongs to the kind of vessel (`VesselType.residual`), because it depends on the shape. None has been established
 * yet, so every vessel uses the lab's provisional figure. A school's measurement is an entry in data/residual-volumes.json:
 * the engine takes that much out of what leaves, and the ledger follows whatever the engine did. Neither has to change.
 *
 * A session keeps the figures it began with, in its own vessel types, so a new measurement never alters a saved lab.
 */
import instJson from "../data/instruments.json";

export interface ResidualVolume {
  cm3: number;
  /** "assumption": chosen. "measured": weighed, by the source named. "published": in the source named, for this kind of vessel. */
  basis: "assumption" | "measured" | "published";
  source: string;
  readings?: number;
  spreadCm3?: number;
  drainedS?: number;
  liquid?: string;
  tempC?: number;
}

const film = (instJson as unknown as { apparatus: { film: { residualCm3: number; status: string; _basis: string } } }).apparatus.film;

/** For every vessel with no figure of its own. */
export const PROVISIONAL_RESIDUAL: ResidualVolume = Object.freeze({ cm3: film.residualCm3, basis: "assumption", source: film._basis });

/** Everything wrong with a figure for a vessel of this capacity, or an empty list. */
export function residualProblems(r: ResidualVolume, capacityMl: number): string[] {
  if (!r || typeof r !== "object") return ["it is not a residual volume"];
  const out: string[] = [];
  const number = (n: unknown) => typeof n === "number" && Number.isFinite(n);
  if (!number(r.cm3) || r.cm3 < 0 || r.cm3 > capacityMl / 20) out.push("what stays on its glass must be from 0 to a twentieth of its capacity");
  if (!["assumption", "measured", "published"].includes(r.basis)) out.push("what stays on its glass must say if it is an assumption, measured or published");
  if (typeof r.source !== "string" || !r.source.trim()) out.push("what stays on its glass must name its source");
  if (r.basis === "measured" && !(number(r.readings) && r.readings! >= 3 && number(r.spreadCm3) && r.spreadCm3! >= 0)) out.push("a measurement of what stays on its glass needs at least 3 readings and their spread");
  return out;
}
