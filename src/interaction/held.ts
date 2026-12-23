/**
 * Stage B2: what is in the learner's hand between presses.
 *
 * B1 settles who owns one press. "Keep holding" lets a glass stay in the hand after the press that
 * lifted it is over, so nobody has to press the screen while carrying. That is recorded here and
 * nowhere else: one thing at a time, and three ways out, which never mix:
 *
 *   setDown    the learner chose a place; if there is none it stays in the hand, with the reason
 *   putBack    the input was lost, or the learner changed their mind: back to where it came from
 *   tilting    only while a finger, a key or the slider is down. The last one to let go brings the
 *              glass level, so nothing ever pours unattended
 *
 * No Three.js and no chemistry: the scene supplies the thing being held, and this is tested alone.
 */

/** What the scene lets the hand do with the thing it holds. */
export interface Holdable {
  readonly name: string;
  /** Stand it here. Returns null when done, or why it cannot be (it is then still in the hand). */
  setDown(): string | null;
  /** Back to where it was picked up, with no other effect. */
  putBack(): void;
  /** Bring it upright: the pour is over. */
  level(): void;
}

/** What can be tipping the glass: a press on it, the slider, a key, or the scroll wheel. */
export type TiltSource = "press" | "slider" | "key" | "wheel";

export class Hand {
  private held: Holdable | null = null;
  private tilting = new Set<TiltSource>();

  constructor(private onChange: () => void = () => {}) {}

  get thing(): Holdable | null {
    return this.held;
  }

  get isTilting(): boolean {
    return this.tilting.size > 0;
  }

  /** False if something is held already: that must go down first. */
  take(thing: Holdable): boolean {
    if (this.held) return false;
    this.held = thing;
    this.tilting.clear();
    this.onChange();
    return true;
  }

  beginTilt(by: TiltSource) {
    if (this.held) this.tilting.add(by);
  }

  endTilt(by: TiltSource) {
    if (this.tilting.delete(by) && !this.tilting.size) this.held?.level();
  }

  /** Null when it has been set down (or nothing was held); otherwise why not. */
  setDown(): string | null {
    const h = this.held;
    if (!h) return null;
    const why = h.setDown();
    if (why) return why;
    this.letGo();
    return null;
  }

  /** True if something was put back. */
  putBack(): boolean {
    const h = this.held;
    if (!h) return false;
    this.letGo(); // first: nothing that putting it back sets off may find it still in the hand
    h.putBack();
    return true;
  }

  /** The scene ended it by itself (the glass broke). */
  dropped() {
    if (this.held) this.letGo();
  }

  private letGo() {
    this.held = null;
    this.tilting.clear();
    this.onChange();
  }
}

/** What a tap landed on while something is held. */
export type TapOn = "self" | "vessel" | "drain" | "heater" | "bench" | "other";
export type HeldAct = "set-down" | "hold-over" | "stand-on" | "refuse";

/** What a tap does while a glass is in the hand. Anything not listed is left alone, so no equipment is worked by accident. */
export function heldTap(on: TapOn, o: { name: string; empty: boolean }): { act: HeldAct; why?: string } {
  switch (on) {
    case "self":
    case "bench":
      return { act: "set-down" };
    case "heater":
      return { act: "stand-on" };
    case "vessel":
    case "drain":
      return o.empty ? { act: "refuse", why: `The ${o.name} is empty: there is nothing to pour.` } : { act: "hold-over" };
    default:
      return { act: "refuse", why: `Set the ${o.name} down first: tap a clear spot on the bench.` };
  }
}

/** A tap on glassware picks it up only when keep-holding is on and the hands are empty. */
export const tapPicksUp = (o: { keepHolding: boolean; handsEmpty: boolean }): boolean => o.keepHolding && o.handsEmpty;

/** A placing reason, without the words that only fit a drag ("let go and it goes back"). */
export const heldReason = (why: string): string => {
  const s = why.replace(/[:.]\s*let go and it goes back\.?$/i, "").trim();
  return /[.!?]$/.test(s) ? s : `${s}.`;
};

/** On unless the learner turned it off. */
export const keepHoldingDefault = (saved: string | null): boolean => saved !== "off";

/* ---------- by mouse or touchpad: what is held follows the pointer, and there are no buttons ---------- */

/** How a reagent leaves its container. */
export type Dispense = "pour" | "squeeze" | "drop" | "scoop";

/** From the kind of reagent and the container it comes in. */
export function dispenseOf(kind: string, container = ""): Dispense {
  if (kind === "solid") return "scoop";
  if (kind === "indicator" || /drop/i.test(container)) return "drop";
  return /wash bottle/i.test(container) ? "squeeze" : "pour";
}

/** Only a bottle that is poured, or a jar that is scooped from, has a cap to take off. */
export const hasCap = (d: Dispense): boolean => d === "pour" || d === "scoop";

/**
 * Tilting by scrolling. A mouse wheel and a touchpad disagree about which way is "up", so the first
 * scroll from upright always tips, whichever way it goes, and scrolling back the other way levels.
 * That way stays the tipping way until the glass is moved to another mouth, so scrolling back can never
 * pour, however far it goes and even if the glass has come level by itself.
 */
export class ScrollTilt {
  private sign = 0;
  /** The new tilt (radians), never below `rest`. */
  turn(tilt: number, rest: number, deltaY: number, max = 1.75): number {
    if (!deltaY) return tilt;
    this.sign ||= Math.sign(deltaY);
    // A touchpad sends many small scrolls and a wheel a few large ones: no single one tips far.
    const step = Math.min(60, Math.abs(deltaY)) * 0.0007 * (Math.sign(deltaY) === this.sign ? 1 : -1);
    return Math.min(max, Math.max(rest, tilt + step));
  }
  reset() {
    this.sign = 0;
  }
}
