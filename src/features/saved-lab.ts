// Stage 2: the lab as it was left, kept in this browser so that a learner can carry on after closing the page.
//
// What is saved is the session itself (engine/session.ts: the vessels, the clock, chance, the room and all the material), and
// how the bench stands. A lab saved by another version of the model is not carried on: it could go on differently.

import { MODEL_VERSION, type SessionSnapshot } from "../engine/session";

export interface SavedLab<Bench> {
  format: 1;
  /** When it was left: milliseconds, as Date.now(). */
  savedAt: number;
  session: SessionSnapshot;
  bench: Bench;
}
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const KEY = "edulabs-lab";
const CARRY_ON = "edulabs-carry-on";

/** What a saved lab does not bring back, to be said to whoever asks. */
export const NOT_SAVED = ["the steps that Undo could go back over", "where the camera was", "the calibration of the pH meter and the stopwatch", "a test that was under way"] as const;

export function keep<B>(store: Store, session: SessionSnapshot, bench: B, savedAt: number): boolean {
  try {
    store.setItem(KEY, JSON.stringify({ format: 1, savedAt, session, bench } satisfies SavedLab<B>));
    return true;
  } catch {
    return false; // no storage, or no room in it
  }
}

/** The saved lab, or why there is none to carry on: it was never saved, or not by this version. */
export function kept<B>(store: Store): SavedLab<B> | null {
  try {
    const s = JSON.parse(store.getItem(KEY) ?? "null") as SavedLab<B> | null;
    return s && s.format === 1 && s.session?.format === 1 && s.session.model === MODEL_VERSION && s.session.materials && s.bench ? s : null;
  } catch {
    return null;
  }
}
export function forget(store: Store) {
  try {
    store.removeItem(KEY);
  } catch {
    /* there was none */
  }
}

/** Is there anything in it that a learner would miss? */
export const somethingDone = (s: Pick<SessionSnapshot, "materials">) => !!s.materials?.ledger.entries.some((e) => e.kind === "act" && e.cause !== "opening");

/** The page is loaded again to carry on, so that everything starts from the saved lab and nothing is mixed. */
export function askToCarryOn(once: Store) {
  once.setItem(CARRY_ON, "yes");
}
export function wasAsked(once: Store): boolean {
  try {
    const yes = once.getItem(CARRY_ON) === "yes";
    once.removeItem(CARRY_ON);
    return yes;
  } catch {
    return false;
  }
}
