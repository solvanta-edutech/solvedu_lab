/**
 * What each piece of safety gear is doing: hanging, on its way to the learner, worn, on its way back,
 * or being pointed out. Numbers only, no Three.js, so it is tested alone. Whether a piece is worn is
 * decided by main.ts; this only follows.
 */
import type { PPEKey } from "../features/safety";

export const GEAR: PPEKey[] = ["coat", "goggles", "gloves"];
export const GEAR_NAME: Record<PPEKey, string> = { coat: "Lab coat", goggles: "Safety goggles", gloves: "Gloves" };

/** What a tap on a piece does, in words: "Put on lab coat". */
export const gearVerb = (k: PPEKey, worn: boolean) => `${worn ? "Take off" : "Put on"} ${{ coat: "lab coat", goggles: "goggles", gloves: "gloves" }[k]}`;

/** Said when a piece goes on or off. */
export function gearSaid(k: PPEKey, worn: Record<PPEKey, boolean>): string {
  const plural = k !== "coat";
  if (!worn[k]) return `${GEAR_NAME[k]} ${plural ? "are" : "is"} off and back in ${plural ? "their" : "its"} place.`;
  const left = GEAR.filter((g) => !worn[g]).map((g) => ({ coat: "lab coat", goggles: "goggles", gloves: "gloves" })[g]);
  return left.length ? `${GEAR_NAME[k]} on. Still to put on: ${left.join(" and ")}.` : "Coat, goggles and gloves on. You are ready to start.";
}

/** Seconds for a piece to travel between its place and the learner. */
export const FLIGHT = 0.5;

interface Piece {
  worn: boolean;
  /** 0 in its place, 1 with the learner. */
  at: number;
  /** Seconds left of being pointed out, and how long it has been. */
  hint: number;
  t: number;
  bob: boolean;
}

export class GearMotion {
  private readonly p = Object.fromEntries(GEAR.map((k) => [k, { worn: false, at: 0, hint: 0, t: 0, bob: false }])) as Record<PPEKey, Piece>;

  worn(k: PPEKey) {
    return this.p[k].worn;
  }

  /** Follow the learner's state. `calm`: no movement (the learner asked for less). */
  set(k: PPEKey, worn: boolean, calm: boolean) {
    const p = this.p[k];
    if (p.worn === worn) return;
    p.worn = worn;
    if (calm) p.at = worn ? 1 : 0;
    // The first thing put on shows that the learner has found the place.
    if (worn) for (const g of GEAR) if (!this.p[g].bob || g === k) this.p[g].hint = 0;
  }

  /** Point these out for a while, unless they are worn. `bob`: they also move a little. */
  hint(keys: PPEKey[], seconds: number, bob: boolean) {
    for (const k of keys) if (!this.p[k].worn) Object.assign(this.p[k], { hint: seconds, t: 0, bob });
  }

  step(dt: number) {
    dt = Math.max(0, dt); // the first frame of a page can be timed before the page's own clock
    for (const p of Object.values(this.p)) {
      const to = p.worn ? 1 : 0;
      p.at = to > p.at ? Math.min(to, p.at + dt / FLIGHT) : Math.max(to, p.at - dt / FLIGHT);
      if (p.hint > 0) {
        p.hint = Math.max(0, p.hint - dt);
        p.t += dt;
      }
    }
  }

  /** Where a piece is and how it is lit now. All zeros when it is at rest in its place. */
  look(k: PPEKey, calm: boolean): { away: number; glow: number; lift: number } {
    const p = this.p[k];
    const away = p.at * p.at * (3 - 2 * p.at);
    if (p.hint <= 0 || p.at > 0) return { away, glow: 0, lift: 0 };
    if (calm) return { away, glow: 0.7, lift: 0 };
    const fade = Math.min(1, p.hint / 0.5, p.t / 0.3);
    const wave = (1 - Math.cos(p.t * Math.PI * 1.4)) / 2; // about 0.7 times a second
    return { away, glow: fade * (0.25 + 0.65 * wave), lift: p.bob ? fade * wave : 0 };
  }
}
