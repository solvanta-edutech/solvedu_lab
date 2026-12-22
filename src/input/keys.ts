/**
 * Stage B1: what a key press means in the lab.
 *
 * One table from keys to intentions, with one rule for when the learner is typing. What an
 * intention does is decided by whoever handles it (the scene, or the bench controller).
 * Walking keys are read by the walker, because they are held down rather than pressed.
 */
export type KeyIntent =
  | "use" // E: the main action on what is in focus
  | "inspect" // F: look closely
  | "stand-up" // Q: leave the bench and walk
  | "inventory" // I
  | "turn-left" // [
  | "turn-right" // ]
  | "add" // Enter: pour the selected reagent
  | "dismiss" // Escape
  | "undo"; // Ctrl/Cmd + Z (not Shift: that is redo elsewhere)

const KEYS: Record<string, KeyIntent> = { e: "use", f: "inspect", q: "stand-up", i: "inventory", "[": "turn-left", "]": "turn-right", enter: "add", escape: "dismiss" };

export interface KeyPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

const within = (target: EventTarget | null, selector: string) => !!(target as HTMLElement | null)?.closest?.(selector);

/** The keys belong to a form control in focus (letters in a box, choices in a list). */
export const isTyping = (target: EventTarget | null): boolean => within(target, "input, textarea, select");

/** The learner is writing text, which has an undo of its own. A tick box or a list has none. */
export const isWriting = (target: EventTarget | null): boolean =>
  within(target, "textarea, input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button])");

/** Enter already works the control in focus (a button, a link, a fold-out heading). */
export const isPressable = (target: EventTarget | null): boolean => within(target, "button, summary, a[href]");

/** What the lab is doing when a key is pressed. */
export interface KeyContext {
  mode: "bench" | "walk";
  /** The hand is on something: a held glass, an open tap. */
  handsBusy: boolean;
  target: EventTarget | null;
  /** Something in front of the bench (a card, the drawer) has already used this key press. */
  handled: boolean;
}

/**
 * Whether a key press belongs to the bench. Whatever is in front of the learner comes first: the hand,
 * a form control, a card; then walking, where nothing may be poured. The bench gets what is left.
 */
export function benchOwnsKey(intent: KeyIntent, at: KeyContext): boolean {
  if (at.handsBusy) return false;
  if (intent === "undo" ? isWriting(at.target) : isTyping(at.target)) return false;
  if (intent === "add") return at.mode === "bench" && !isPressable(at.target);
  if (intent === "dismiss") return !at.handled;
  return true;
}

export function keyIntent(e: KeyPress): KeyIntent | null {
  const key = e.key.toLowerCase();
  // Some keyboards need AltGr (seen as Ctrl + Alt) to type a bracket.
  if (key === "[" || key === "]") return KEYS[key];
  if (e.altKey) return null;
  // With Ctrl or Cmd held, only the lab's two shortcuts count: the rest belong to the browser.
  if (e.ctrlKey || e.metaKey) return e.key === "z" ? "undo" : key === "i" ? "inventory" : null;
  return KEYS[key] ?? null;
}
