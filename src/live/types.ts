/**
 * EduLabs Sandbox — the free-canvas workspace.
 *
 * Instead of the fixed 3D bench, the learner drags apparatus and reagent bottles from a
 * searchable catalogue onto an open canvas, arranges them, then pours, tips, scoops and
 * heats by direct manipulation. Every vessel on the canvas is a real `Vessel` from
 * `src/engine/chemistry.ts`, so the chemistry, rates, consequences and honest
 * "not simulated" verdicts are exactly the same as on the bench.
 *
 * This file is the contract shared by the sandbox modules. Nothing here touches the DOM.
 */
import type { Item, ReactionData, Species, Vessel } from "../engine/types";

export interface Vec {
  x: number;
  y: number;
}

/** Catalogue sections, in the order the rail shows them. */
export type CategoryId = "vessel" | "assistant" | "solid" | "liquid" | "gas";

export interface Category {
  id: CategoryId;
  name: string;
  /** One-line hint shown under the heading. */
  hint: string;
}

/** What a piece *is*, which decides how it behaves when dragged onto something else. */
export type PieceKind =
  | "vessel" // beaker, conical flask, test tube, measuring cylinder: holds a Vessel
  | "bottle" // reagent bottle: pours or scoops its item
  | "tool" // tweezers, spatula, dropper, stirring rod, stopper
  | "heater" // Bunsen burner, hot plate, water bath
  | "support"; // stand, clamp, gauze, tile

/** A catalogue entry. Sizes are canvas pixels at 100 % zoom. */
export interface PieceDef {
  id: string;
  name: string;
  kind: PieceKind;
  category: CategoryId;
  w: number;
  h: number;
  /** Vessels: how much it holds, and whether a stopper fits. */
  capacityMl?: number;
  sealable?: boolean;
  /** Bottles: the reagent in `items.json` this bottle dispenses. */
  itemId?: string;
  /** Heaters: watts delivered into a vessel standing on them (hot plate / burner). */
  watts?: number;
  /** Extra words the search should match (formula, synonyms). */
  keywords?: string[];
  /** Shown in the catalogue tile under the name. */
  subtitle?: string;
}

/** Which live readouts are pinned beside a piece (the video's Temperature / Volume / … toggles). */
export interface LabelToggles {
  temperature: boolean;
  volume: boolean;
  amount: boolean;
  concentration: boolean;
  weight: boolean;
  equation: boolean;
  pH: boolean;
}

export const NO_LABELS: LabelToggles = {
  temperature: false,
  volume: false,
  amount: false,
  concentration: false,
  weight: false,
  equation: false,
  pH: false,
};

/** A piece placed on the canvas. */
export interface Piece {
  uid: string;
  defId: string;
  pos: Vec;
  /** Radians, clockwise; bottles tilt about their neck when pouring. */
  rotation: number;
  /** Paint order, low to high. */
  z: number;
  /** Vessels only: the live chemistry. */
  vessel?: Vessel;
  /** Vessels only: a stopper is in. */
  stoppered?: boolean;
  /** Vessels only: the glass has broken, so it holds nothing. */
  broken?: boolean;
  /** Heaters only: on/off and setting. */
  heatOn?: boolean;
  /** Tools only: what the tool is carrying (e.g. sodium on the tweezers). */
  carrying?: { itemId: string; massG: number } | null;
  labels: LabelToggles;
  label1?: string;
  label2?: string;
}

/** Room conditions, shown bottom-left and used by the engine (25 °C, 101 kPa). */
export interface Ambient {
  tempC: number;
  kPa: number;
}

export const AMBIENT: Ambient = { tempC: 25, kPa: 101 };

/** Everything a module needs to render or reason about one piece. */
export interface PieceView {
  piece: Piece;
  def: PieceDef;
}

/** What the sandbox hands to the chemistry: resolved reagents and reaction data. */
export interface SandboxData {
  items: Item[];
  data: ReactionData;
}

/** A pour or transfer the canvas asks the host to carry out. */
export interface TransferRequest {
  fromUid: string;
  toUid: string;
  /** Liquid pours give a volume; a scoop or tip gives a mass. */
  volumeMl?: number;
  massG?: number;
}

/** One line of the live species readout. */
export interface SpeciesLine {
  species: Species;
  /** Rendered label, e.g. "H2O(l)" shown as H₂O(l). */
  label: string;
  moles: number;
  /** Ions and dissolved species also get a concentration in mol/L. */
  concMolL?: number;
}

/** Scientific notation the way the readout shows it: 3.320×10⁻⁴. */
export function sci(x: number, dp = 3): string {
  if (!Number.isFinite(x)) return "—";
  if (x === 0) return "0";
  const exp = Math.floor(Math.log10(Math.abs(x)));
  const mant = x / 10 ** exp;
  const sup = String(exp)
    .replace(/-/g, "⁻")
    .replace(/[0-9]/g, (d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(d)]);
  return `${mant.toFixed(dp)}×10${sup}`;
}

/**
 * "H2O(l)" → "H₂O(l)", "SO4^2-" → "SO₄²⁻", "Cu2+" → "Cu²⁺", "MnO4-" → "MnO₄⁻".
 *
 * Our data writes a charge three ways, so the digit before the sign is ambiguous:
 *   "Cl-", "MnO4-", "Na+"   one charge; any digits are atom counts
 *   "Cu2+", "Fe3+"          a multiple charge on a single-element ion, written inline
 *   "SO4^2-", "S2O3^2-"     a multiple charge on a polyatomic ion, marked with ^
 * So digits count as the charge only after a ^, or when the body is one element symbol.
 */
export function pretty(species: string): string {
  const SUB = "₀₁₂₃₄₅₆₇₈₉";
  const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹";
  const digits = (s: string, table: string) => s.replace(/[0-9]/g, (c) => table[Number(c)]);
  const m = /^(.*?)(\^?)(\d*)([+-])$/.exec(species);
  let body = species;
  let tail = "";
  if (m) {
    const [, head, caret, num, sign] = m;
    const monoatomic = /^[A-Z][a-z]?$/.test(head);
    const chargeDigits = caret || monoatomic ? num : "";
    body = head + (chargeDigits ? "" : num);
    tail = digits(chargeDigits, SUP) + (sign === "+" ? "⁺" : "⁻");
  }
  // Atom counts: a digit straight after an element letter or a closing bracket.
  return body.replace(/(?<=[A-Za-z)\]])\d+/g, (d) => digits(d, SUB)) + tail;
}

export type { Item, ReactionData, Species, Vessel };
