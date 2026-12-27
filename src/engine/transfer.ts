// Liquid-conservation guard for every measured transfer.
//
// The UI must ask this *before* it starts an animation or moves the burette scale.
// A refused transfer is allowed to change nothing; no liquid may disappear.

import type { Vessel } from "./types";

export interface TransferCheck {
  /** True when the vessel can take the whole volume without overflowing. */
  ok: boolean;
  /** Space left in the vessel, cm³. */
  roomMl: number;
  /** Plain-English reason when `ok` is false. */
  message: string;
}

export function roomIn(v: Vessel): number {
  return Math.max(0, v.capacityMl - v.volumeMl - (v.film?.ml ?? 0));
}

export function canAccept(v: Vessel, trueCm3: number, label = "vessel"): TransferCheck {
  const roomMl = roomIn(v);
  if (!(trueCm3 > 0)) {
    return { ok: false, roomMl, message: "There is no volume to transfer." };
  }
  if (trueCm3 > roomMl + 1e-9) {
    return {
      ok: false,
      roomMl,
      message: `The ${label} has only ${roomMl.toFixed(1)} cm³ of space left; ${trueCm3.toFixed(2)} cm³ would overflow. Nothing was added.`,
    };
  }
  return { ok: true, roomMl, message: "" };
}
