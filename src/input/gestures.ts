/**
 * Stage B1: who owns a press.
 *
 * Every mouse, touch, pen and trackpad press on the 3D lab goes through one GestureController. It
 * keeps three things apart:
 *
 *   physical input      PointerSample: which pointer, where, which button (no DOM event leaks out)
 *   intention           claim → start → drag → release, or tap, or hold, or cancel
 *   object behaviour    the Gesture the scene hands back from `claim`: what a bottle, a vessel, a
 *                       heater or the burette tap does with those intentions
 *
 * The rule: whatever is under the first press owns the whole gesture. Until that pointer lets go,
 * is cancelled or is lost, nothing else can take the gesture over: a second finger cannot move,
 * drop or alter what the first one holds, and the camera cannot turn. Only a gesture the camera
 * owns takes more fingers in (that is a pinch).
 *
 * `cancel` is not `release`. A release means the learner let go here, so a bottle pours and a glass
 * held past the bench edge falls. A cancel means the input was lost (a phone call, a switched
 * window, a cancelled touch), so the object goes safely back and nothing happens to it.
 *
 * The controller knows nothing about chemistry or Three.js, and is tested on its own.
 */

export interface Point {
  x: number;
  y: number;
}

/** One pointer at one moment, in client pixels. */
export interface PointerSample extends Point {
  id: number;
  kind: "mouse" | "touch" | "pen";
  /** 0 is the main button, a finger or a pen tip. */
  button: number;
  /** Movement since this pointer's last event (all there is while the mouse is captured). */
  dx: number;
  dy: number;
  /** Every point the hand passed through since the last event (browsers merge several into one). */
  path: Point[];
}

/**
 * camera    turns and zooms the view
 * object    moves something the learner picked up
 * operate   works a part that stays where it is (a tap, a bottle pouring into a held cylinder)
 * look      turns the head while walking
 */
export type GestureOwner = "camera" | "object" | "operate" | "look";

/** cancelled: the browser took the pointer. blur: the window lost focus. lost: its release never arrived.
 *  abort: the lab ended it (the learner stood up from the bench). */
export type CancelReason = "cancelled" | "blur" | "lost" | "abort";

/** What the thing under the press does with it. Leave out what does not apply. */
export interface Gesture {
  owner: GestureOwner;
  /** Every move of the owning pointer, from the first pixel (turning the head). */
  track?(p: PointerSample): void;
  /** The pointer has moved far enough to be a drag. Return false to refuse: the press then does nothing more. */
  start?(p: PointerSample): boolean | void;
  /** Each move once started, the starting one included. */
  drag?(p: PointerSample): void;
  /** The wheel turned while started (positive is towards the learner). True if it was used. */
  wheel?(deltaY: number): boolean;
  /** Let go after a drag. */
  release?(p: PointerSample): void;
  /** Pressed and let go without moving away. */
  tap?(p: PointerSample): void;
  /** Pressed and kept still for a moment, then let go. Always ends, however the press ends. */
  hold?: { begin(): void; end(): void };
  /** The input was lost after a drag had started: put things back, with no other effect. */
  cancel?(reason: CancelReason): void;
}

/** A press becomes a drag past this many pixels. */
export const DRAG_PX = 8;
/** A press kept down this long on a tap or a bottle is a hold. */
export const HOLD_MS = 220;

interface Active {
  gesture: Gesture;
  /** The pointer that owns it; for the camera, every finger in the pinch. */
  pointers: Set<number>;
  first: PointerSample;
  phase: "pressed" | "started" | "holding" | "refused";
  /** More than one finger was involved, so letting go is not a tap. */
  shared: boolean;
  timer: ReturnType<typeof setTimeout> | 0;
}

export class GestureController {
  private active: Active | null = null;

  /** `claim` says what is under a press; null leaves that press unowned (nothing happens). */
  constructor(private claim: (p: PointerSample) => Gesture | null) {}

  get owner(): GestureOwner | null {
    return this.active?.gesture.owner ?? null;
  }

  /** The learner's hand is on something: no other input may act on the lab until it lets go. */
  get handsBusy(): boolean {
    const a = this.active;
    return !!a && a.phase !== "refused" && (a.gesture.owner === "object" || a.gesture.owner === "operate");
  }

  /** The owner is a finger (and not a mouse or a pen). */
  get byTouch(): boolean {
    return this.active?.first.kind === "touch";
  }

  owns(id: number): boolean {
    return !!this.active?.pointers.has(id);
  }

  down(p: PointerSample) {
    if (this.owns(p.id)) this.cancel("lost"); // pressed twice without a release: the first was lost
    if (this.active) {
      if (this.active.gesture.owner === "camera" && p.kind === "touch") {
        this.active.pointers.add(p.id);
        this.active.shared = true;
      }
      return;
    }
    const gesture = this.claim(p);
    if (!gesture) return;
    const next: Active = { gesture, pointers: new Set([p.id]), first: p, phase: "pressed", shared: false, timer: 0 };
    this.active = next;
    if (gesture.hold) {
      next.timer = setTimeout(() => {
        if (this.active !== next || next.phase !== "pressed") return;
        next.phase = "holding";
        gesture.hold!.begin();
      }, HOLD_MS);
    }
  }

  move(p: PointerSample) {
    const a = this.active;
    if (!a || !a.pointers.has(p.id)) return;
    const g = a.gesture;
    g.track?.(p);
    // `track` may have ended the gesture (e.g. it changed the view mode).
    if (this.active !== a || a.phase === "refused" || a.phase === "holding") return;
    if (a.phase === "pressed") {
      if (Math.hypot(p.x - a.first.x, p.y - a.first.y) < DRAG_PX) return;
      // A tap that is held may wander: it stays a hold.
      if (g.hold && !g.start) {
        a.shared = true; // moved away before the hold began: no longer a tap
        return;
      }
      a.phase = "started";
      if (g.start?.(p) === false) {
        a.phase = "refused";
        return;
      }
    }
    if (this.active === a) g.drag?.(p);
  }

  up(p: PointerSample) {
    const a = this.active;
    if (!a || !a.pointers.has(p.id)) return;
    a.pointers.delete(p.id);
    if (a.pointers.size) return; // the rest of a pinch
    this.finish();
    if (a.phase === "holding") a.gesture.hold!.end();
    else if (a.phase === "started") a.gesture.release?.(p);
    else if (a.phase === "pressed" && !a.shared) a.gesture.tap?.(p);
  }

  /** The browser took this pointer away. */
  pointerLost(id: number, reason: CancelReason = "cancelled") {
    const a = this.active;
    if (!a || !a.pointers.has(id)) return;
    if (a.gesture.owner === "camera" && a.pointers.size > 1) {
      a.pointers.delete(id);
      return;
    }
    this.cancel(reason);
  }

  /** End the gesture without a release, whoever owns it. */
  cancel(reason: CancelReason) {
    const a = this.active;
    if (!a) return;
    this.finish();
    if (a.phase === "holding") a.gesture.hold!.end();
    else if (a.phase === "started") a.gesture.cancel?.(reason);
  }

  /** True if the held object used the wheel. */
  wheel(deltaY: number): boolean {
    const a = this.active;
    return a?.phase === "started" && !!a.gesture.wheel?.(deltaY);
  }

  private finish() {
    if (this.active?.timer) clearTimeout(this.active.timer);
    this.active = null;
  }
}

/* ------------------------------------------------------------------ the browser side */

export interface PointerHooks {
  /** A press on the lab is about to reach the camera controls: may they have it? */
  cameraMay(allowed: boolean): void;
  /** The mouse moved over the lab with nothing owned. */
  hover(p: PointerSample): void;
  /** The mouse left the lab. */
  leave(): void;
  /** The window or the page was lost: anything kept in the hand between presses goes back too. */
  lost?(): void;
  /** The wheel turned and no gesture used it. True if the lab did: the view then does not zoom. */
  wheel?(deltaY: number): boolean;
}

const sample = (e: PointerEvent): PointerSample => {
  const merged = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
  const path = (merged.length ? merged : [e]).map((c) => ({ x: c.clientX, y: c.clientY }));
  return {
    id: e.pointerId,
    kind: e.pointerType === "touch" || e.pointerType === "pen" ? e.pointerType : "mouse",
    // Ctrl + click is the right click of a one-button mouse.
    button: e.button === 0 && e.ctrlKey ? 2 : e.button,
    x: e.clientX,
    y: e.clientY,
    dx: e.movementX,
    dy: e.movementY,
    path,
  };
};

/**
 * Connect the lab's canvas to a controller. Listeners run in the capture phase on the window, so
 * ownership is settled before the camera controls (or anything else on the canvas) see the event.
 */
export function listenForGestures(canvas: HTMLCanvasElement, gestures: GestureController, hooks: PointerHooks) {
  const capture = { capture: true };
  /** Pointers the camera controls are following for themselves. */
  const cameraIds = new Set<number>();
  /** End the gesture. The camera controls are told too, or they would go on waiting for the release. */
  const cancelAll = (reason: CancelReason) => {
    gestures.cancel(reason);
    const ids = [...cameraIds];
    cameraIds.clear();
    for (const id of ids) canvas.dispatchEvent(new PointerEvent("pointercancel", { pointerId: id, bubbles: true }));
    hooks.cameraMay(true);
  };

  window.addEventListener("pointerdown", (e) => {
    // The first finger on an empty screen, wherever it lands: one we still think is held was lost.
    if (e.isPrimary && e.pointerType === "touch" && gestures.byTouch) cancelAll("lost");
    if (e.target !== canvas) return;
    gestures.down(sample(e));
    if (gestures.owner === "camera" && !gestures.owns(e.pointerId)) {
      // A mouse pressed while a finger turns the view: it is not part of the gesture, so the camera
      // controls must not hear it (they would drop the finger), and the finger keeps the view.
      e.stopPropagation();
      return;
    }
    const camera = gestures.owner === "camera";
    hooks.cameraMay(camera);
    if (camera) cameraIds.add(e.pointerId);
    else if (gestures.handsBusy && gestures.owns(e.pointerId)) {
      // Keep hearing this pointer when it slides over a button or off the window.
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer has already gone */
      }
    }
  }, capture);

  window.addEventListener("pointermove", (e) => {
    if (gestures.owns(e.pointerId)) {
      // A mouse that moves with no button down: its release happened where we could not hear it.
      if (e.pointerType === "mouse" && e.buttons === 0) cancelAll("lost");
      // With another button still down, the browser reports letting go of the main one as a move.
      else if (e.pointerType === "mouse" && e.button === 0 && !(e.buttons & 1) && gestures.handsBusy) return gestures.up(sample(e));
      else return gestures.move(sample(e));
    }
    if (!gestures.owner && e.target === canvas) hooks.hover(sample(e));
  }, capture);

  window.addEventListener("pointerup", (e) => {
    cameraIds.delete(e.pointerId);
    gestures.up(sample(e));
    if (!gestures.owner) hooks.cameraMay(true);
  }, capture);

  window.addEventListener("pointercancel", (e) => {
    cameraIds.delete(e.pointerId);
    gestures.pointerLost(e.pointerId);
    if (!gestures.owner) hooks.cameraMay(true);
  }, capture);

  canvas.addEventListener("lostpointercapture", (e) => {
    // After a normal release the gesture is already over and this does nothing.
    if (gestures.handsBusy) gestures.pointerLost(e.pointerId, "lost");
    if (!gestures.owner) hooks.cameraMay(true);
  });

  canvas.addEventListener("wheel", (e) => {
    if (gestures.wheel(e.deltaY)) return e.preventDefault();
    if (!hooks.wheel?.(e.deltaY)) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // the camera controls listen on the same canvas
  }, { passive: false, capture: true });

  // With something in one hand, a second finger cannot press the lab's buttons either.
  window.addEventListener("click", (e) => {
    if (!gestures.handsBusy) return;
    e.stopImmediatePropagation();
    e.preventDefault();
  }, capture);

  // A long press on a phone is a hold, not a request for the browser's menu.
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointerleave", () => hooks.leave());
  const lost = () => {
    cancelAll("blur");
    hooks.lost?.();
  };
  window.addEventListener("blur", lost);
  document.addEventListener("visibilitychange", () => document.hidden && lost());
}
