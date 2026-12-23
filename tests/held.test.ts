import { describe, expect, it } from "vitest";
import { dispenseOf, Hand, hasCap, heldReason, heldTap, keepHoldingDefault, ScrollTilt, tapPicksUp, type Holdable, type TiltSource } from "../src/interaction/held";
import { benchOwnsKey, keyIntent, type KeyContext } from "../src/input/keys";

const glass = (blocked: () => string | null = () => null) => {
  const log: string[] = [];
  const thing: Holdable = {
    name: "Beaker",
    setDown: () => {
      const why = blocked();
      log.push(why ? "blocked" : "down");
      return why;
    },
    putBack: () => void log.push("back"),
    level: () => void log.push("level"),
  };
  return { thing, log };
};

describe("B2 one thing in the hand", () => {
  it("holds one thing at a time", () => {
    const h = new Hand();
    const a = glass();
    expect(h.take(a.thing)).toBe(true);
    expect(h.take(glass().thing)).toBe(false);
    expect(h.thing).toBe(a.thing);
  });

  it("setting down where there is no room keeps it in the hand, with the reason", () => {
    let why: string | null = "No room here.";
    const h = new Hand();
    h.take(glass(() => why).thing);
    expect(h.setDown()).toBe("No room here.");
    expect(h.thing).not.toBeNull();
    why = null;
    expect(h.setDown()).toBeNull();
    expect(h.thing).toBeNull();
  });

  it("putting back is not setting down, and happens once", () => {
    const h = new Hand();
    const { thing, log } = glass();
    h.take(thing);
    h.beginTilt("key");
    expect(h.putBack()).toBe(true);
    expect(h.putBack()).toBe(false);
    h.endTilt("key"); // the key comes up afterwards
    expect(log).toEqual(["back"]);
  });

  it("comes level only when the last thing tipping it lets go", () => {
    const h = new Hand();
    const { thing, log } = glass();
    h.take(thing);
    h.beginTilt("press");
    h.beginTilt("wheel");
    h.endTilt("wheel");
    expect(log).toEqual([]);
    h.endTilt("press");
    h.endTilt("press");
    expect(log).toEqual(["level"]);
  });

  it("nothing can be tipped with an empty hand", () => {
    const h = new Hand();
    h.beginTilt("slider");
    expect(h.isTilting).toBe(false);
  });

  it("any run of inputs leaves nothing half-held", () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
    const by: TiltSource[] = ["press", "slider", "key", "wheel"];
    for (let run = 0; run < 400; run++) {
      const h = new Hand();
      let room = true;
      let held = false;
      let open = 0; // taken and not yet ended
      let tipped = false; // tipped, and not brought level since
      const make = (): Holdable => ({
        name: "x",
        setDown: () => (room ? (open--, (held = tipped = false), null) : "No room."),
        putBack: () => void (open--, (held = tipped = false)),
        level: () => {
          expect(held).toBe(true);
          expect(h.isTilting).toBe(false);
          tipped = false;
        },
      });
      for (let i = 0; i < 60; i++) {
        const k = rnd(7);
        if (k === 0 && h.take(make())) (open++, (held = true));
        else if (k === 1) h.setDown();
        else if (k === 2) h.putBack();
        else if (k <= 4) {
          h.beginTilt(by[rnd(4)]);
          if (h.isTilting) tipped = true;
        } else if (k === 5) h.endTilt(by[rnd(4)]);
        else room = !room;
        expect(open).toBe(h.thing ? 1 : 0);
        expect(h.isTilting).toBe(tipped); // tipped exactly while something is tipping it
      }
    }
  });
});

describe("B2 what a tap means", () => {
  const full = { name: "beaker", empty: false };
  it("follows the approved table", () => {
    expect(heldTap("bench", full).act).toBe("set-down");
    expect(heldTap("self", full).act).toBe("set-down");
    expect(heldTap("heater", full).act).toBe("stand-on");
    expect(heldTap("vessel", full).act).toBe("hold-over");
    expect(heldTap("drain", full).act).toBe("hold-over");
    expect(heldTap("other", full)).toEqual({ act: "refuse", why: "Set the beaker down first: tap a clear spot on the bench." });
  });
  it("does not hold an empty glass over another", () => {
    expect(heldTap("vessel", { name: "beaker", empty: true }).act).toBe("refuse");
    expect(heldTap("bench", { name: "beaker", empty: true }).act).toBe("set-down");
  });
  it("picks glassware up only with empty hands, and only when the setting is on", () => {
    expect(tapPicksUp({ keepHolding: true, handsEmpty: true })).toBe(true);
    expect(tapPicksUp({ keepHolding: true, handsEmpty: false })).toBe(false); // a reagent: the tap adds it
    expect(tapPicksUp({ keepHolding: false, handsEmpty: true })).toBe(false);
  });
  it("is on until the learner turns it off", () => {
    expect(keepHoldingDefault(null)).toBe(true);
    expect(keepHoldingDefault("on")).toBe(true);
    expect(keepHoldingDefault("off")).toBe(false);
  });
  it("gives placing reasons without the words for a drag", () => {
    expect(heldReason("No room here: something is in the way. Let go and it goes back")).toBe("No room here: something is in the way.");
    expect(heldReason("Too close to the edge of the bench: let go and it goes back")).toBe("Too close to the edge of the bench.");
  });
});

describe("B2 by mouse and touchpad", () => {
  it("knows how each container is used", () => {
    expect(dispenseOf("liquid", "Narrow-mouth round reagent bottle")).toBe("pour");
    expect(dispenseOf("liquid", "Wash bottle with delivery tube")).toBe("squeeze");
    expect(dispenseOf("liquid", "Dropper bottle with glass pipette and rubber teat")).toBe("drop");
    expect(dispenseOf("indicator")).toBe("drop");
    expect(dispenseOf("solid", "Wide-mouth jar")).toBe("scoop");
    expect((["pour", "scoop", "squeeze", "drop"] as const).map(hasCap)).toEqual([true, true, false, false]);
  });
  it("the first scroll tips whichever way it goes, and the other way levels", () => {
    for (const way of [1, -1]) {
      const s = new ScrollTilt();
      let t = 0.5;
      for (let i = 0; i < 5; i++) t = s.turn(t, 0.5, way * 100);
      expect(t).toBeCloseTo(0.5 + 5 * 60 * 0.0007);
      // Scrolled well past level: it stays level, and does not start to pour again.
      for (let i = 0; i < 20; i++) t = s.turn(t, 0.5, -way * 100);
      expect(t).toBe(0.5);
      // The same way as before tips it again; at another mouth either way may be the first.
      expect(s.turn(t, 0.5, way * 100)).toBeGreaterThan(0.5);
      s.reset();
      expect(s.turn(t, 0.5, -way * 100)).toBeGreaterThan(0.5);
    }
  });
  it("many small touchpad scrolls tip as far as one of the same total", () => {
    const a = new ScrollTilt();
    const b = new ScrollTilt();
    let t = 0;
    for (let i = 0; i < 20; i++) t = a.turn(t, 0, 2);
    expect(t).toBeCloseTo(b.turn(0, 0, 40));
  });
});

describe("B2 the handling keys", () => {
  const key = (k: string, o = {}) => keyIntent({ key: k, ctrlKey: false, metaKey: false, altKey: false, ...o });
  const at = (o: Partial<KeyContext> = {}): KeyContext => ({ mode: "bench", handsBusy: false, target: null, handled: false, ...o });
  const inside = (tag: string) => ({ closest: (sel: string) => sel.split(", ").includes(tag) || null }) as unknown as EventTarget;
  it("are named once", () => {
    expect([" ", "ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", "PageUp", "PageDown"].map((k) => key(k))).toEqual(["hold", "left", "right", "nearer", "further", "tilt-more", "tilt-less"]);
    expect(key("ArrowLeft", { altKey: true })).toBeNull(); // the browser's Back
    expect(key("PageUp", { ctrlKey: true })).toBeNull(); // the browser's tabs
  });
  it("work at the bench only: walking keeps its arrows", () => {
    for (const k of ["hold", "left", "tilt-more"] as const) {
      expect(benchOwnsKey(k, at())).toBe(true);
      expect(benchOwnsKey(k, at({ mode: "walk" }))).toBe(false);
      expect(benchOwnsKey(k, at({ target: inside("input") }))).toBe(false);
    }
  });
  it("Space is left to a button in focus", () => {
    expect(benchOwnsKey("hold", at({ target: inside("button") }))).toBe(false);
    expect(benchOwnsKey("left", at({ target: inside("button") }))).toBe(true);
  });
  it("nothing is added, undone or walked away from with a glass in the hand", () => {
    for (const k of ["add", "undo", "stand-up"] as const) expect(benchOwnsKey(k, at({ holding: true }))).toBe(false);
    for (const k of ["hold", "left", "dismiss", "turn-left", "inspect"] as const) expect(benchOwnsKey(k, at({ holding: true }))).toBe(true);
  });
});
