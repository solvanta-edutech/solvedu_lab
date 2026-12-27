// How things are set, apart from any material: which clothing is on, how a heater is set, what stands on which heater.
// One owner (the session), so that undo, replay and a saved lab all have the same settings. The names are the lab's own,
// and nothing here knows what they mean, so another subject can keep its switches and dials here too.

export type Setting = string | number | boolean;
export type Settings = Readonly<Record<string, Setting>>;

export class Controls {
  private now: Record<string, Setting>;
  /** Told of each change (the journal). */
  wrote: (name: string, value: Setting) => void = () => {};
  constructor(from: Settings = {}) {
    this.now = { ...from };
  }
  get<T extends Setting>(name: string, otherwise: T): T {
    return (this.now[name] ?? otherwise) as T;
  }
  set(name: string, value: Setting) {
    if (this.now[name] === value) return;
    if (typeof value === "number" && !Number.isFinite(value)) throw new RangeError(`"${name}" cannot be set to ${value}.`);
    this.now[name] = value;
    this.wrote(name, value);
  }
  /** All of them, as a copy. */
  state(): Record<string, Setting> {
    return { ...this.now };
  }
  /** All at once: undo, or a saved lab. */
  load(s: Settings) {
    this.now = { ...s };
  }
}
