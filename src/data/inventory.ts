// EduLabs chemical inventory: links bench items to their verified records
// (label, GHS hazards, PPE, first aid, 3D model) from the inventory JSON.

import inventoryJson from "./chemicals_inventory.json";
import type { Item } from "../engine/types";

export interface Statement {
  code: string;
  text: string;
}

export interface ChemicalRecord {
  chemical_id: string;
  chemical_name: string;
  formula: string;
  cas_number: string;
  ec_number: string;
  molecular_weight: number;
  concentration: string;
  appearance: string;
  physical_state: string;
  category: string;
  simulation: { engine_item_id: string; modelled?: boolean };
  batch: string;
  container: { container_type: string; material: string; capacity_ml: number; asset_id: string; dimensions_mm?: { body_diameter: number; height_with_cap: number; cap_diameter?: number } };
  label: {
    texture: string;
    ghs_pictograms: string[];
    signal_word: string;
    hazard_statements: Statement[];
    precautionary_statements: Statement[];
    classification_basis: string;
    storage_information: string;
  };
  safety: {
    ppe: string[];
    incompatibilities: string[];
    first_aid: Record<"skin" | "eyes" | "inhalation" | "ingestion", string>;
    disposal: string;
  };
  educational_usage: { expected_observations: string[]; common_mistakes: string[] };
  asset_3d: { file: string };
  properties: Record<string, string | { value: string; basis: string }>;
  sources: { key: string; url: string }[];
}

/** How far a property value can be trusted, read from its value and basis text. */
export type PropStatus = "sourced" | "estimate" | "unverified" | "general";

export interface PropertyRow {
  name: string;
  value: string;
  basis?: string;
  status: PropStatus;
}

const PROP_NAMES: Record<string, string> = {
  density_g_per_ml: "Density (g/cm³)",
  density_g_per_cm3: "Density (g/cm³)",
  pH: "pH",
  flash_point_c: "Flash point (°C)",
  transition_range: "Colour range",
  melting_boiling_point: "Melting / boiling point",
  melting_point_c: "Melting point (°C)",
  boiling_point_c: "Boiling point (°C)",
  decomposition_c: "Decomposition (°C)",
  molar_mass_g_per_mol: "Molar mass (g/mol)",
  appearance: "Appearance",
  ignition: "Ignition",
  flammability: "Flammability",
  solubility: "Solubility",
  odour: "Odour",
};

const prettyKey = (k: string) => PROP_NAMES[k] ?? k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/**
 * Trust status of a property. Unverified wins over estimate. A value with a basis that
 * is neither is backed by a named source; a plain descriptive note with no basis is "general".
 */
export function propStatus(text: string, hasBasis = true): PropStatus {
  const t = text.toLowerCase();
  if (/unverified|not verified|not re-verified|not stated|not separately verified/.test(t)) return "unverified";
  if (/estimate|calculated|interpolated|expected|not measured|not a direct measurement/.test(t)) return "estimate";
  return hasBasis ? "sourced" : "general";
}

/** Physical properties of a record as display rows, each with its trust status. */
export function propertyRows(r: ChemicalRecord): PropertyRow[] {
  return Object.entries(r.properties ?? {}).map(([k, v]) =>
    typeof v === "string"
      ? { name: prettyKey(k), value: v, status: propStatus(v, false) }
      : { name: prettyKey(k), value: v.value, basis: v.basis, status: propStatus(`${v.value} ${v.basis}`) },
  );
}

/** Host name of a source URL, used as its link text. */
export function sourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

const records = (inventoryJson as unknown as { chemicals: ChemicalRecord[] }).chemicals;
const byId = new Map(records.map((r) => [r.chemical_id, r]));

/** Asset URLs are relative so the build works from any folder or artifact URL. */
export const assetUrl = (path: string) => `./chemicals/${path}`;

export function recordFor(item: Item | undefined): ChemicalRecord | undefined {
  return item?.chemId ? byId.get(item.chemId) : undefined;
}

/** Hazard line shown on the bench and used by the PPE check, taken from the GHS label. */
function hazardLine(r: ChemicalRecord): string | undefined {
  const h = r.label.hazard_statements;
  if (!h.length) return undefined;
  const text = h.map((s) => s.text).join(" ");
  // Some labels (e.g. aquatic-only hazards) carry a pictogram but no signal word.
  return r.label.signal_word && r.label.signal_word !== "None" ? `${r.label.signal_word}: ${text}` : text;
}

export function withInventory(items: Item[]): Item[] {
  return items.map((i) => {
    const r = recordFor(i);
    return r ? { ...i, hazard: hazardLine(r) } : i;
  });
}

/**
 * True for a flammable liquid: the GHS label carries the flame pictogram (GHS02) and the
 * contents are liquid, so vapour can reach a flame (P210). Flammable solids such as
 * magnesium ribbon are excluded: burning a short piece held in tongs is a standard practical.
 */
export function isFlammable(item: Item | undefined): boolean {
  const r = recordFor(item);
  return !!r && r.label.ghs_pictograms.includes("GHS02") && r.physical_state === "Liquid";
}

/**
 * Mass of one solid portion, in grams, from the amount the engine adds and the molar mass
 * on the inventory record (null when either is missing). Shown on the balance, 0.01 g.
 */
export function portionMassG(item: Item): number | null {
  if (item.kind !== "solid") return null;
  const r = recordFor(item);
  const amounts = Object.values(item.dispense.adds);
  if (!r || !(r.molecular_weight > 0) || amounts.length !== 1) return null;
  return amounts[0] * r.molecular_weight;
}
