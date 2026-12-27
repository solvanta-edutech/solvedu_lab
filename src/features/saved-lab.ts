// Stage 2: the lab as it was left, kept in this browser so that a learner can carry on.
//
// Classroom computers are shared, so a saved lab always has an owner:
//
//   - A lab nobody has put a name to is kept in its own tab only (sessionStorage). It outlives a reload, and goes when
//     the tab is closed. Whoever sits down next never meets it, unless the tab was left open; then they are asked.
//   - A learner who wants it kept on the computer gives a name, and is given a lab code. Both are needed to open it
//     again. Nobody is shown whose labs are here, and none is ever opened without being asked for.
//
// The code stops one learner from opening another's lab by accident, two with the same name included. It is not a
// password and protects nothing from somebody determined: what a browser keeps can be read by whoever uses it.
//
// What is saved is the session itself (engine/session.ts: the vessels, the clock, chance, the room, all the material, where
// things stand and how they are set), the notebook, and the readings. A lab saved by another version of the model is
// not carried on: it could go on differently.

import { MODEL_VERSION, type SessionSnapshot } from "../engine/session";

export interface Learner {
  name: string;
  code: string;
}
export interface SavedLab<Bench> {
  format: 2;
  /** When it was left: milliseconds, as Date.now(). */
  savedAt: number;
  owner: Learner | null;
  session: SessionSnapshot;
  bench: Bench;
}
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

const KEPT = "edulabs-lab:"; // + name + ":" + code, on the computer
const TAB_LAB = "edulabs-tab-lab";
const TAB_WHO = "edulabs-tab-learner";
const CARRY_ON = "edulabs-carry-on";
/** A lab that has not been opened for this long is cleared away, so that a shared computer does not fill up. Learners are told. */
export const KEPT_DAYS = 30;
const DAY_MS = 86_400_000;
/** No letters or digits that are easily taken for each other. */
const CODE_LETTERS = "ACDEFHJKMNPRTUVWXY347";
const CODE_LENGTH = 4;

/** What a saved lab does not bring back, to be said to whoever asks. */
export const NOT_SAVED = ["the steps that Undo could go back over", "where the camera was", "the calibration of the pH meter and the stopwatch", "a test that was under way"] as const;

export const tidyName = (name: string) => name.normalize("NFC").replace(/\s+/g, " ").trim().slice(0, 40);
const keyOf = (who: Learner) => `${KEPT}${encodeURIComponent(tidyName(who.name).toLocaleLowerCase())}:${who.code.trim().toUpperCase()}`;

export type Kept = "kept" | "no-room" | "open-elsewhere";

export class LabKeeper<Bench> {
  /** When the copy this page knows about was written: if the one there is another, another tab has it open. */
  private last: number | null = null;
  constructor(
    private readonly tab: Store,
    private readonly computer: Store,
    private readonly now: () => number,
    /** 0 to 1: chance for the code, which has nothing to do with the lab's own. */
    private readonly chance: () => number,
  ) {}

  /** Whose lab this tab has, if they have given a name. */
  get learner(): Learner | null {
    const w = read(this.tab, TAB_WHO) as Learner | null;
    return w && typeof w.name === "string" && typeof w.code === "string" ? w : null;
  }

  /** From now on this lab is this learner's, kept on the computer. The code is theirs to write down. Null if nothing can be kept here. */
  keepFor(name: string): Learner | null {
    const n = tidyName(name);
    if (!n) return null;
    for (let i = 0; i < 100; i++) {
      const code = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[Math.floor(this.chance() * CODE_LETTERS.length) % CODE_LETTERS.length]).join("");
      const who = { name: n, code };
      if (read(this.computer, keyOf(who))) continue; // another learner of that name has it
      if (!write(this.tab, TAB_WHO, who)) return null;
      this.last = null;
      return who;
    }
    return null;
  }

  save(session: SessionSnapshot, bench: Bench): Kept {
    const who = this.learner;
    const lab: SavedLab<Bench> = { format: 2, savedAt: this.now(), owner: who, session, bench };
    if (!who) return write(this.tab, TAB_LAB, lab) ? "kept" : "no-room";
    const there = read(this.computer, keyOf(who)) as SavedLab<Bench> | null;
    // Never write over what the same learner has done in another tab since.
    if (there && there.savedAt !== this.last) return "open-elsewhere";
    if (!write(this.computer, keyOf(who), lab)) return "no-room";
    this.last = lab.savedAt;
    remove(this.tab, TAB_LAB); // it has one home
    return "kept";
  }

  /** The lab this tab had before it was reloaded, for its learner to say whether it is theirs. */
  inTab(): SavedLab<Bench> | null {
    const who = this.learner;
    return who ? this.find(who) : good<Bench>(read(this.tab, TAB_LAB));
  }
  /** The lab kept under this name and this code. Neither is enough alone. */
  find(who: Learner): SavedLab<Bench> | null {
    return good<Bench>(read(this.computer, keyOf(who)));
  }

  /** The page is about to load again, to carry on with this lab, so that everything starts from it and nothing is mixed. */
  askToCarryOn(who: Learner | null) {
    if (who) write(this.tab, TAB_WHO, { name: tidyName(who.name), code: who.code.trim().toUpperCase() });
    write(this.tab, CARRY_ON, true);
  }
  /** What the page was loaded to carry on with, once: a reload after this asks again. */
  asked(): SavedLab<Bench> | null {
    const yes = read(this.tab, CARRY_ON) === true;
    remove(this.tab, CARRY_ON);
    const lab = yes ? this.inTab() : null;
    this.last = lab?.owner ? lab.savedAt : null;
    return lab;
  }

  /** Is any lab kept on this computer? Not whose. */
  get any(): boolean {
    try {
      for (let i = 0; i < this.computer.length; i++) if (this.computer.key(i)?.startsWith(KEPT)) return true;
    } catch {
      /* storage unavailable */
    }
    return false;
  }

  /** Another learner is here: this tab forgets the last one. What is kept on the computer under their name stays. */
  leave() {
    for (const k of [TAB_LAB, TAB_WHO, CARRY_ON]) remove(this.tab, k);
    this.last = null;
  }
  /** Clear away what has not been opened for `KEPT_DAYS`. Returns how many. */
  clearOld(): number {
    const old: string[] = [];
    try {
      for (let i = 0; i < this.computer.length; i++) {
        const k = this.computer.key(i);
        if (!k?.startsWith(KEPT)) continue;
        const at = (read(this.computer, k) as { savedAt?: number } | null)?.savedAt;
        if (!(typeof at === "number" && this.now() - at < KEPT_DAYS * DAY_MS)) old.push(k);
      }
    } catch {
      return 0;
    }
    old.forEach((k) => remove(this.computer, k));
    return old.length;
  }
}

/** Is there anything in it that a learner would miss? */
export const somethingDone = (s: Pick<SessionSnapshot, "materials">) => !!s.materials?.ledger.entries.some((e) => e.kind === "act" && e.cause !== "opening");

/* ---------- storage that may be missing, full, or hold something else ---------- */

function read(store: Store, key: string): unknown {
  try {
    return JSON.parse(store.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
function write(store: Store, key: string, value: unknown): boolean {
  try {
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
function remove(store: Store, key: string) {
  try {
    store.removeItem(key);
  } catch {
    /* there was none */
  }
}
/** A saved lab that this version can carry on. */
function good<B>(x: unknown): SavedLab<B> | null {
  const s = x as SavedLab<B> | null;
  return s && s.format === 2 && s.session?.format === 1 && s.session.model === MODEL_VERSION && s.session.materials && s.bench ? s : null;
}
