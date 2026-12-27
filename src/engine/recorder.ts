// Records every learner action with a timestamp.
// This event log is the foundation of test mode: it is the evidence a teacher marks.

import { actionRecords } from "./actions";
import type { TickEvents } from "./events";

export interface LabEvent {
  t: number; // seconds since session start
  /** The simulation tick it came after (session.ts). */
  tick: number;
  type:
    | "select" | "pour" | "test" | "reset" | "warning" | "undo" | "ppe" | "ppe-missing" | "hazard"
    | "safety-info" | "practical" | "practical-complete" | "burner" | "flame-rule" | "read-label" | "fetch-stock"
    | "instruments" | "pipette" | "cylinder" | "burette-fill" | "burette-run" | "burette-drop" | "burette-misread" | "burette-parallax" | "titre"
    | "return-stock" | "take-apparatus" | "return-apparatus" | "walk-to" | "enter-room" | "inspect-stock" | "inspect-apparatus" | "vessel" | "read-burette-eye-level" | "place-vessel" | "hotplate" | "bath-set" | "meter" | "separate" | "seal" | "pick-up-tool" | "pipette-fill" | "cylinder-fill" | "transfer"
    | "indicator"
    | "titration-mode" | "titration-read" | "titration-inspect" | "titration-clamp" | "titration-stopcock"
    | "titration-rinse-burette" | "titration-bubbles" | "titration-fill" | "titration-filler" | "titration-rinse-pipette"
    | "titration-pipette" | "titration-indicator" | "titration-swirl" | "titration-endpoint" | "titration-first-pink"
    | "titration-overshoot" | "titration-past-endpoint" | "titration-bubble-loss" | "titration-trial"
    | "titration-calculation" | "titration-issue" | "titration-complete" | "titration-reset"
    | "tare" | "weigh" | "transfer-solid" | "volflask-add" | "volflask-topup" | "volflask-mix" | "volflask-reset" | "burette-initial" | "test-start" | "test-result" | "analyser-open" | "analyser-run" | "readout" | "dispose" | "label" | "glass-broken" | "glass-dropped" | "glass-picked-up" | "cleanup" | "room" | "aircon" | "move-apparatus" | "workstation" | "tidy"
  | "open-bottle"
  | "close-bottle"
  | "tap-open"
  | "tap-close";
  detail: Record<string, unknown>;
}

export class Recorder {
  readonly startedAt = new Date();
  readonly events: LabEvent[] = [];
  /** Extra session data (notebook, PPE, green tally, practical) added to the export. */
  extra: () => Record<string, unknown> = () => ({});
  /** Stage 6: the ticked chemistry event streams (one per vessel), for replay and review. */
  chemLog: () => Record<string, TickEvents[]> = () => ({});
  /**
   * Context attached to *every* action event: stage, PPE, active vessel, current volumes,
   * safety count. Call sites can override any field in `detail`.
   */
  context: () => Record<string, unknown> = () => ({});
  /** The simulation clock's tick now. */
  tick: () => number = () => 0;

  log(t: number, type: LabEvent["type"], detail: Record<string, unknown> = {}) {
    this.events.push({ t: Math.round(t * 100) / 100, tick: this.tick(), type, detail: { ...this.context(), ...detail } });
  }

  toJSON() {
    return {
      app: "EduLabs Chemistry Bench",
      version: "0.5.0",
      startedAt: this.startedAt.toISOString(),
      ...this.extra(),
      events: this.events,
      actions: actionRecords(this.events),
      eventLog: this.chemLog(),
    };
  }

  download(filename = "edulabs-session.json") {
    const blob = new Blob([JSON.stringify(this.toJSON(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }
}
