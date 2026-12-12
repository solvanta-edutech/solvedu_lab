// Records every learner action with a timestamp.
// This event log is the foundation of test mode: it is the evidence a teacher marks.

export interface LabEvent {
  t: number; // seconds since session start
  type:
    | "select" | "pour" | "test" | "reset" | "warning" | "undo" | "ppe" | "ppe-missing"
    | "safety-info" | "practical" | "practical-complete" | "burner" | "flame-rule" | "read-label" | "fetch-stock"
    | "instruments" | "pipette" | "cylinder" | "burette-fill" | "burette-run" | "burette-drop" | "burette-misread" | "titre"
    | "return-stock" | "take-apparatus" | "return-apparatus" | "walk-to" | "enter-room" | "inspect-stock" | "inspect-apparatus" | "vessel" | "read-burette-eye-level" | "place-vessel" | "hotplate" | "bath-set" | "meter" | "separate" | "seal" | "pick-up-tool" | "pipette-fill" | "cylinder-fill";
  detail: Record<string, unknown>;
}

export class Recorder {
  readonly startedAt = new Date();
  readonly events: LabEvent[] = [];
  /** Extra session data (notebook, PPE, green tally, practical) added to the export. */
  extra: () => Record<string, unknown> = () => ({});

  log(t: number, type: LabEvent["type"], detail: Record<string, unknown> = {}) {
    this.events.push({ t: Math.round(t * 100) / 100, type, detail });
  }

  toJSON() {
    return {
      app: "EduLabs Chemistry Bench",
      version: "0.3.0",
      startedAt: this.startedAt.toISOString(),
      ...this.extra(),
      events: this.events,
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
