import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DRAG_PX, GestureController, HOLD_MS, listenForGestures, type Gesture, type PointerSample } from "../src/input/gestures";
import { benchOwnsKey, isPressable, keyIntent, type KeyContext } from "../src/input/keys";

const at = (id: number, x = 0, y = 0, kind: PointerSample["kind"] = "touch"): PointerSample => ({ id, kind, button: 0, x, y, dx: 0, dy: 0, path: [{ x, y }] });

/** A gesture that writes down what happened to it. */
function recorder(owner: Gesture["owner"], extra: Partial<Gesture> = {}) {
  const log: string[] = [];
  const g: Gesture = {
    owner,
    start: () => void log.push("start"),
    drag: (p) => void log.push(`drag ${p.id}:${p.x}`),
    release: (p) => void log.push(`release ${p.id}`),
    tap: () => void log.push("tap"),
    cancel: (why) => void log.push(`cancel ${why}`),
    ...extra,
  };
  return { g, log };
}
const FAR = DRAG_PX + 20;

describe("B1 gesture ownership", () => {
  it("a press that stays put is a tap; one that moves away is a drag, never both", () => {
    const { g, log } = recorder("object");
    const c = new GestureController(() => g);
    c.down(at(1));
    c.move(at(1, DRAG_PX - 1));
    c.up(at(1, DRAG_PX - 1));
    expect(log).toEqual(["tap"]);
    log.length = 0;
    c.down(at(1));
    c.move(at(1, FAR));
    c.move(at(1, 0)); // back where it began: still a drag
    c.up(at(1, 0));
    expect(log).toEqual(["start", `drag 1:${FAR}`, "drag 1:0", "release 1"]);
  });

  it("a second finger cannot move, drop or replace what the first one holds", () => {
    const { g, log } = recorder("object");
    const claim = vi.fn(() => g);
    const c = new GestureController(claim);
    c.down(at(1));
    c.move(at(1, FAR));
    log.length = 0;
    c.down(at(2, 300));
    c.move(at(2, 500));
    c.up(at(2, 500));
    c.pointerLost(2);
    expect(log).toEqual([]);
    expect(claim).toHaveBeenCalledTimes(1); // what is under the second finger was not even asked
    expect(c.owner).toBe("object");
    c.move(at(1, 60));
    c.up(at(1, 60));
    expect(log).toEqual(["drag 1:60", "release 1"]);
    expect(c.owner).toBeNull();
  });

  it("only the camera takes more fingers in, and a pinch is not a tap", () => {
    const { g, log } = recorder("camera");
    const c = new GestureController(() => g);
    c.down(at(1));
    c.down(at(2, 100));
    expect(c.owns(2)).toBe(true);
    c.up(at(1));
    expect(c.owner).toBe("camera");
    c.up(at(2, 100));
    expect(c.owner).toBeNull();
    expect(log).toEqual([]);
  });

  it("losing the input cancels and never releases", () => {
    for (const lose of [(c: GestureController) => c.pointerLost(1), (c: GestureController) => c.cancel("blur")]) {
      const { g, log } = recorder("object");
      const c = new GestureController(() => g);
      c.down(at(1));
      c.move(at(1, FAR));
      lose(c);
      c.move(at(1, 90));
      c.up(at(1, 90));
      expect(log.filter((l) => l.startsWith("release"))).toEqual([]);
      expect(log.filter((l) => l.startsWith("cancel"))).toHaveLength(1);
      expect(log[log.length - 1]).toMatch(/^cancel/); // nothing moves it afterwards
      expect(c.handsBusy).toBe(false);
    }
  });

  it("a press lost before it moved leaves nothing to put back", () => {
    const { g, log } = recorder("object");
    const c = new GestureController(() => g);
    c.down(at(1));
    c.cancel("blur");
    c.up(at(1));
    expect(log).toEqual([]);
  });

  it("a pointer pressed again without a release was lost in between", () => {
    const { g, log } = recorder("object");
    const c = new GestureController(() => g);
    c.down(at(1));
    c.move(at(1, FAR));
    c.down(at(1));
    expect(log).toContain("cancel lost");
    expect(c.owns(1)).toBe(true);
  });

  it("a refused pick-up does nothing more, and frees the hands", () => {
    const { g, log } = recorder("object", { start: () => false });
    const c = new GestureController(() => g);
    c.down(at(1));
    expect(c.handsBusy).toBe(true);
    c.move(at(1, FAR));
    c.move(at(1, FAR * 2));
    expect(c.handsBusy).toBe(false);
    expect(c.owner).toBe("object"); // still not the camera's to take
    c.up(at(1, FAR * 2));
    expect(log).toEqual([]);
  });

  it("the wheel goes to a held object only once it is in the hand", () => {
    const wheel = vi.fn(() => true);
    const c = new GestureController(() => recorder("object", { wheel }).g);
    expect(c.wheel(10)).toBe(false);
    c.down(at(1));
    expect(c.wheel(10)).toBe(false);
    c.move(at(1, FAR));
    expect(c.wheel(10)).toBe(true);
    expect(wheel).toHaveBeenCalledTimes(1);
  });

  it("a gesture may end itself from inside its own callback", () => {
    const { g, log } = recorder("look");
    const c: GestureController = new GestureController(() => ({ ...g, track: () => c.cancel("abort") }));
    c.down(at(1));
    c.move(at(1, FAR));
    expect(log).toEqual([]);
    expect(c.owner).toBeNull();
  });

  it("an unowned press is ignored", () => {
    const c = new GestureController(() => null);
    c.down(at(1));
    c.move(at(1, FAR));
    c.up(at(1));
    expect(c.owner).toBeNull();
  });
});

describe("B1 press and hold", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const tapOf = () => {
    const log: string[] = [];
    const g: Gesture = { owner: "operate", tap: () => void log.push("tap"), hold: { begin: () => void log.push("open"), end: () => void log.push("close") } };
    return { log, c: new GestureController(() => g) };
  };

  it("a quick press is one tap; a long one opens and always closes", () => {
    const { log, c } = tapOf();
    c.down(at(1));
    vi.advanceTimersByTime(HOLD_MS - 20);
    c.up(at(1));
    vi.advanceTimersByTime(1000);
    expect(log).toEqual(["tap"]);
    log.length = 0;
    c.down(at(1));
    vi.advanceTimersByTime(HOLD_MS + 5);
    c.move(at(1, 200)); // the finger slides off the tap: it stays open until let go
    c.up(at(1, 200));
    expect(log).toEqual(["open", "close"]);
  });

  it("a lost touch or window closes the tap", () => {
    for (const lose of [(c: GestureController) => c.pointerLost(1), (c: GestureController) => c.cancel("blur")]) {
      const { log, c } = tapOf();
      c.down(at(1));
      vi.advanceTimersByTime(HOLD_MS + 5);
      lose(c);
      expect(log).toEqual(["open", "close"]);
    }
  });

  it("another finger does not close the tap", () => {
    const { log, c } = tapOf();
    c.down(at(1));
    vi.advanceTimersByTime(HOLD_MS + 5);
    c.down(at(2, 100));
    c.up(at(2, 100));
    expect(log).toEqual(["open"]);
  });
});

/* The browser side, on stand-ins for the window and the canvas (the real ones are covered in tests/browser). */
describe("B1 browser events", () => {
  type Listener = (e: never) => void;
  class FakeTarget {
    private on = new Map<string, Listener[]>();
    captured = new Set<number>();
    hidden = false;
    addEventListener(type: string, l: Listener) {
      this.on.set(type, [...(this.on.get(type) ?? []), l]);
    }
    fire(type: string, e: object = {}) {
      for (const l of this.on.get(type) ?? []) l(e as never);
    }
    setPointerCapture(id: number) {
      this.captured.add(id);
    }
    sent: { type: string; init: { pointerId: number } }[] = [];
    dispatchEvent(e: { type: string; init: { pointerId: number } }) {
      this.sent.push(e);
      return true;
    }
  }
  const setup = (g: Gesture) => {
    const win = new FakeTarget();
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", new FakeTarget());
    const canvas = new FakeTarget();
    const c = new GestureController(() => g);
    const camera: boolean[] = [];
    const hover = vi.fn();
    listenForGestures(canvas as unknown as HTMLCanvasElement, c, { cameraMay: (a) => void camera.push(a), hover, leave: () => {} });
    const ev = (type: string, o: object = {}) => win.fire(type, { target: canvas, pointerId: 1, pointerType: "mouse", button: 0, buttons: 1, clientX: 0, clientY: 0, movementX: 0, movementY: 0, isPrimary: true, ...o });
    return { win, canvas, c, camera, hover, ev };
  };
  afterEach(() => void vi.unstubAllGlobals());

  it("the camera is told about a press before it can act on it", () => {
    const obj = setup(recorder("object").g);
    obj.ev("pointerdown");
    expect(obj.camera).toEqual([false]);
    obj.ev("pointerup");
    expect(obj.camera).toEqual([false, true]);
    const cam = setup(recorder("camera").g);
    cam.ev("pointerdown");
    expect(cam.camera).toEqual([true]);
  });

  it("presses on buttons over the lab are not the lab's", () => {
    const { ev, c } = setup(recorder("object").g);
    ev("pointerdown", { target: {} });
    expect(c.owner).toBeNull();
  });

  it("a mouse that comes back with no button down has let go somewhere else", () => {
    const { g, log } = recorder("object");
    const { ev, c, hover } = setup(g);
    ev("pointerdown");
    ev("pointermove", { clientX: FAR });
    ev("pointermove", { clientX: 200, buttons: 0 });
    expect(log).toContain("cancel lost");
    expect(c.owner).toBeNull();
    expect(hover).toHaveBeenCalledTimes(1);
  });

  it("a finger whose release never arrived does not lock the lab or its buttons", () => {
    for (const target of [undefined, {}]) {
      // the next finger lands on the lab, or on a button over it
      const { g, log } = recorder("object");
      const { ev, c } = setup(g);
      ev("pointerdown", { pointerType: "touch" });
      ev("pointermove", { pointerType: "touch", clientX: FAR });
      ev("pointerdown", { pointerType: "touch", pointerId: 7, ...(target ? { target } : {}) });
      expect(log).toContain("cancel lost");
      expect(c.owns(7)).toBe(!target);
      expect(c.handsBusy).toBe(!target);
    }
  });

  it("the camera controls are told when a press they follow is lost", () => {
    const { ev, win, canvas } = setup(recorder("camera").g);
    vi.stubGlobal("PointerEvent", class { constructor(public type: string, public init: { pointerId: number }) {} });
    ev("pointerdown", { pointerId: 5 });
    win.fire("blur");
    expect(canvas.sent.map((e) => `${e.type} ${e.init.pointerId}`)).toEqual(["pointercancel 5"]);
    win.fire("blur");
    expect(canvas.sent).toHaveLength(1);
  });

  it("the window losing focus puts things back", () => {
    const { g, log } = recorder("object");
    const { ev, win } = setup(g);
    ev("pointerdown");
    ev("pointermove", { clientX: FAR });
    win.fire("blur");
    expect(log[log.length - 1]).toBe("cancel blur");
  });

  it("a mouse pressed while a finger turns the view is kept from the camera, which stays with the finger", () => {
    const { ev, c, camera } = setup(recorder("camera").g);
    const stopPropagation = vi.fn();
    ev("pointerdown", { pointerType: "touch", stopPropagation });
    expect(stopPropagation).not.toHaveBeenCalled();
    ev("pointerdown", { pointerId: 9, stopPropagation });
    expect(stopPropagation).toHaveBeenCalledTimes(1);
    expect(camera).toEqual([true]); // never switched off under the finger
    expect(c.owns(1)).toBe(true);
  });

  it("letting go of the main button is a release, even with another button down", () => {
    const { g, log } = recorder("object");
    const { ev, c } = setup(g);
    ev("pointerdown");
    ev("pointermove", { clientX: FAR, button: -1 });
    ev("pointermove", { clientX: FAR, button: 2, buttons: 3 }); // the right button goes down as well
    expect(c.owner).toBe("object");
    ev("pointermove", { clientX: FAR, button: 0, buttons: 2 }); // the main one comes up
    expect(log[log.length - 1]).toBe("release 1");
    ev("pointerup", { button: 2, buttons: 0 });
    expect(log.filter((l) => l.startsWith("release"))).toHaveLength(1);
  });

  it("a second finger cannot press a button while the hand is busy", () => {
    const { ev, win } = setup(recorder("object").g);
    const click = () => {
      const e = { stopImmediatePropagation: vi.fn(), preventDefault: vi.fn() };
      win.fire("click", e);
      return e.stopImmediatePropagation.mock.calls.length > 0;
    };
    expect(click()).toBe(false);
    ev("pointerdown");
    expect(click()).toBe(true);
    ev("pointerup");
    expect(click()).toBe(false);
  });
});

describe("B1 keys", () => {
  const press = (key: string, mod: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) => keyIntent({ key, ctrlKey: false, metaKey: false, altKey: false, ...mod });
  it("every key keeps its meaning, whatever the case", () => {
    expect(["e", "F", "q", "I", "[", "]", "Enter", "Escape"].map((k) => press(k))).toEqual(["use", "inspect", "stand-up", "inventory", "turn-left", "turn-right", "add", "dismiss"]);
    expect(press("w")).toBeNull(); // walking keys belong to the walker
  });
  it("Enter is left to a control that answers to it", () => {
    const inside = (...tags: string[]) => ({ closest: (sel: string) => tags.some((t) => sel.split(", ").includes(t)) || null }) as unknown as EventTarget;
    expect(isPressable(inside("summary"))).toBe(true);
    expect(isPressable(inside("button"))).toBe(true);
    expect(isPressable(inside("canvas"))).toBe(false);
    expect(isPressable(null)).toBe(false);
  });
  describe("which keys reach the bench", () => {
    const inside = (tag: string) => ({ closest: (sel: string) => sel.split(", ").includes(tag) || null }) as unknown as EventTarget;
    const at = (o: Partial<KeyContext> = {}): KeyContext => ({ mode: "bench", handsBusy: false, target: null, handled: false, ...o });
    it("Enter pours at the bench and never while walking", () => {
      expect(benchOwnsKey("add", at())).toBe(true);
      expect(benchOwnsKey("add", at({ mode: "walk" }))).toBe(false);
      expect(benchOwnsKey("add", at({ target: inside("summary") }))).toBe(false);
    });
    it("Escape that closed a card goes no further; otherwise it puts the reagent down, walking or not", () => {
      expect(benchOwnsKey("dismiss", at({ handled: true }))).toBe(false);
      expect(benchOwnsKey("dismiss", at())).toBe(true);
      expect(benchOwnsKey("dismiss", at({ mode: "walk" }))).toBe(true);
    });
    it("the other keys keep their rules", () => {
      for (const k of ["inventory", "inspect", "turn-left", "turn-right", "undo"] as const) {
        expect(benchOwnsKey(k, at())).toBe(true);
        expect(benchOwnsKey(k, at({ mode: "walk", handled: true }))).toBe(true);
        expect(benchOwnsKey(k, at({ handsBusy: true }))).toBe(false);
        expect(benchOwnsKey(k, at({ target: inside("textarea") }))).toBe(false);
      }
      expect(benchOwnsKey("undo", at({ target: inside("select") }))).toBe(true); // a list has no undo of its own
      expect(benchOwnsKey("add", at({ target: inside("select") }))).toBe(false);
    });
  });
  it("leaves the browser its own shortcuts", () => {
    expect(press("z", { ctrlKey: true })).toBe("undo");
    expect(press("z", { metaKey: true })).toBe("undo");
    expect(press("z")).toBeNull();
    expect(press("i", { ctrlKey: true })).toBe("inventory");
    expect(press("f", { ctrlKey: true })).toBeNull();
    expect(press("e", { altKey: true })).toBeNull();
    expect(press("[", { ctrlKey: true, altKey: true })).toBe("turn-left"); // AltGr keyboards
  });
});
