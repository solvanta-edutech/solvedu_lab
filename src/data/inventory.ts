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
  batch: string;
  container: { container_type: string; material: string; capacity_ml: number; asset_id: string };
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
  return `${r.label.signal_word}: ${h.map((s) => s.text).join(" ")}`;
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
