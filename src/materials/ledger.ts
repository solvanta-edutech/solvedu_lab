// Stage 2: the material ledger. What there is, how much, where, in what state, and everything that happened to it.
//
// It knows nothing of chemistry, or of any other subject. A subject tells it what its materials are made of (a
// Domain), and whoever already keeps the contents of a place goes on keeping them (a Holder): the chemistry
// engine keeps what is in a beaker, and the ledger reads it there. The ledger itself keeps only what nobody else
// does, such as what went down the sink, was spilt, or is on a filter paper. So no amount has two owners, and
// `audit` compares what was written down with what is really there.
//
// Two things can happen. A move takes an amount from one place to another. A change turns materials in one place into
// others, and must leave every part (atom, charge, joule, whatever the subject conserves) as it was.

export type MaterialId = string;
/** "kind:which", as "vessel:beaker" or "drain:sink". */
export type PlaceId = string;
export type Amounts = Record<MaterialId, number>;

export interface Material {
  readonly id: MaterialId;
  /** What its amounts are counted in. A material always has the same unit. */
  readonly unit: string;
  /** "solid", "dissolved", "gas", "vapour", "charge in a battery": a word of the subject's own. */
  readonly state: string;
  /**
   * What one unit is made of, in parts that no change may create or destroy. Null if nobody has said: it is then
   * conserved as itself, and nothing can be made from it.
   */
  readonly parts: Readonly<Record<string, number>> | null;
  /**
   * Set if what it is made of is not recorded, with the reason. Its amount is still followed from place to place, but no
   * check can say that its parts were conserved, and an audit names it.
   */
  readonly byName?: string;
  /** Why its amounts can come out a little below nothing: they are worked out from something else that is rounded. */
  readonly inferred?: string;
}

/** A subject: chemistry, biology, physics. It says what a material is, or null if the material is not its own. */
export interface Domain {
  readonly id: string;
  material(id: MaterialId): Material | null;
}

export interface PlaceKind {
  readonly kind: string;
  /** In plain words, for whoever reads the ledger. */
  readonly what: string;
  /**
   * Why it may give more than it was given: a bottle that is always full, the air of the room. Its balance below
   * zero is what it has given (see `sources`). Without this, a place can only give what it has. A function is asked
   * about each place: "hcl" for "stock:hcl".
   */
  readonly open?: string | ((which: string) => string);
}

/** Whoever keeps the contents of places of one or more kinds. Only read, never told. */
export interface Holder {
  places(): Iterable<PlaceId>;
  holds(place: PlaceId): Amounts;
}

export interface Move {
  readonly what: MaterialId;
  readonly amount: number;
  readonly from: PlaceId;
  readonly to: PlaceId;
  /** This side is kept by a Holder, which has seen to it already: "from", "to" or "both". */
  readonly held?: "from" | "to" | "both";
}
export interface Change {
  readonly at: PlaceId;
  /** The law, reaction or process that did it. */
  readonly by: string;
  readonly takes: Amounts;
  readonly makes: Amounts;
  /** The part of it that no Holder keeps, and the ledger must: more (or less) of each material here. */
  readonly own?: Amounts;
}
export interface Draft {
  readonly cause: string;
  /** "act": somebody did it. "time": it went on by itself. */
  readonly kind: "act" | "time";
  readonly moves?: readonly Move[];
  readonly changes?: readonly Change[];
}
export interface Entry {
  readonly n: number;
  readonly cause: string;
  readonly kind: "act" | "time";
  /** The ticks it began and last went on at: one pour is one entry, however many drops it has. */
  readonly tick: number;
  last: number;
  moves: Move[];
  changes: Change[];
}
export interface LedgerState {
  next: number;
  own: Record<PlaceId, Amounts>;
  entries: Entry[];
  /** Those that can still be added to, by number. */
  running: number[];
}
export interface Audit {
  /** Each part, summed over every place: nothing, if nothing was created or destroyed. */
  readonly net: Readonly<Record<string, number>>;
  /** Materials present that are followed by name only: for these the audit says that none was lost, not that their atoms were conserved. */
  readonly byName: readonly MaterialId[];
  /** Parts whose sum is further from nothing than rounding explains. */
  readonly off: readonly string[];
  readonly ok: boolean;
}

export interface Source {
  readonly place: PlaceId;
  readonly because: string;
  readonly given: Readonly<Amounts>;
}

export class LedgerError extends Error {}

/** Smaller than this is rounding. */
export const ROUNDING = 1e-12;
/** The part a material of unknown make-up is counted as. */
export const itself = (name: string) => `‹${name}›`;

const kindOf = (p: PlaceId) => p.slice(0, p.indexOf(":"));
const put = (m: Amounts, k: string, n: number) => void (m[k] = (m[k] ?? 0) + n);

export class Ledger {
  private readonly kinds = new Map<string, PlaceKind>();
  private readonly materials = new Map<MaterialId, Material>();
  private own = new Map<PlaceId, Amounts>();
  private log: Entry[] = [];
  private next = 1;
  /** Entries that can still be added to, by what they are about. Closed by `mark`. */
  private running = new Map<string, Entry>();

  constructor(
    private readonly domains: readonly Domain[],
    kinds: readonly PlaceKind[],
    private readonly holders: readonly Holder[] = [],
    private readonly now: () => number = () => 0,
  ) {
    for (const k of kinds) this.kinds.set(k.kind, k);
  }

  material(id: MaterialId): Material {
    let m = this.materials.get(id);
    if (m) return m;
    for (const d of this.domains) if ((m = d.material(id) ?? undefined)) break;
    if (!m) throw new LedgerError(`No subject here knows a material "${id}".`);
    this.materials.set(id, m);
    return m;
  }

  /** What an amount of a material is made of. */
  private partsOf(id: MaterialId): Readonly<Record<string, number>> {
    return this.material(id).parts ?? { [itself(id)]: 1 };
  }

  /** The parts of some materials together. */
  parts(of: Amounts, into: Record<string, number> = {}, times = 1): Record<string, number> {
    for (const id in of) {
      const n = of[id] * times;
      if (!n) continue;
      const p = this.partsOf(id);
      for (const k in p) put(into, k, p[k] * n);
    }
    return into;
  }

  /* ---------- writing ---------- */

  /** Write down what happened. It is all accepted, or a LedgerError says why not and nothing has changed. */
  post(d: Draft): void {
    const moves = (d.moves ?? []).filter((m) => m.amount !== 0);
    const changes = (d.changes ?? []).filter((c) => Object.values(c.takes).some(Boolean) || Object.values(c.makes).some(Boolean) || Object.values(c.own ?? {}).some(Boolean));
    if (!moves.length && !changes.length) return;
    const delta = new Map<PlaceId, Amounts>();
    const add = (p: PlaceId, id: MaterialId, n: number) => {
      let a = delta.get(p);
      if (!a) delta.set(p, (a = {}));
      put(a, id, n);
    };
    for (const m of moves) {
      if (!(m.amount > 0) || !Number.isFinite(m.amount)) throw new LedgerError(`${d.cause}: ${m.amount} of ${m.what} is not an amount that can move.`);
      if (m.from === m.to) throw new LedgerError(`${d.cause}: ${m.what} cannot move from ${m.from} to itself.`);
      this.material(m.what);
      for (const p of [m.from, m.to]) if (!this.kinds.has(kindOf(p))) throw new LedgerError(`${d.cause}: "${p}" is not a place that material can be.`);
      if (m.held !== "from" && m.held !== "both") add(m.from, m.what, -m.amount);
      if (m.held !== "to" && m.held !== "both") add(m.to, m.what, m.amount);
    }
    for (const c of changes) {
      if (!this.kinds.has(kindOf(c.at))) throw new LedgerError(`${d.cause}: "${c.at}" is not a place that material can be.`);
      const off = this.unbalanced(c.takes, c.makes);
      if (off.length) throw new LedgerError(`${d.cause}: "${c.by}" does not conserve ${off.join(", ")}.`);
      for (const id in c.own) add(c.at, id, c.own[id]);
    }
    for (const [p, a] of delta) {
      if (this.kinds.get(kindOf(p))!.open) continue;
      const has = this.own.get(p);
      for (const id in a) if (a[id] < 0 && !this.material(id).inferred && (has?.[id] ?? 0) + a[id] < -ROUNDING * Math.max(1, Math.abs(has?.[id] ?? 0)) && !this.isHeld(p)) throw new LedgerError(`${d.cause}: ${p} has not that much ${id}.`);
    }
    for (const [p, a] of delta) this.apply(p, a, 1);
    this.write(d, moves, changes);
  }

  /** Parts that a change would create or destroy. */
  unbalanced(takes: Amounts, makes: Amounts): string[] {
    const net = this.parts(makes, this.parts(takes, {}, -1));
    let size = 0;
    for (const a of [takes, makes]) for (const id in a) size = Math.max(size, Math.abs(a[id]));
    return Object.keys(net).filter((k) => Math.abs(net[k]) > Math.max(ROUNDING, size * 1e-9));
  }

  private isHeld(p: PlaceId): boolean {
    for (const h of this.holders) for (const x of h.places()) if (x === p) return true;
    return false;
  }

  private apply(p: PlaceId, a: Amounts, times: number) {
    let has = this.own.get(p);
    if (!has) this.own.set(p, (has = {}));
    for (const id in a) {
      put(has, id, a[id] * times);
      if (Math.abs(has[id]) < 1e-18) delete has[id];
    }
    if (!Object.keys(has).length) this.own.delete(p);
  }

  private write(d: Draft, moves: readonly Move[], changes: readonly Change[]) {
    const key = keyOf({ ...d, moves, changes });
    const tick = this.now();
    let e = this.running.get(key);
    if (!e) {
      e = { n: this.next++, cause: d.cause, kind: d.kind, tick, last: tick, moves: [], changes: [] };
      this.log.push(e);
      this.running.set(key, e);
    }
    e.last = tick;
    for (const m of moves) {
      const i = e.moves.findIndex((x) => x.what === m.what && x.from === m.from && x.to === m.to && x.held === m.held);
      if (i < 0) e.moves.push({ ...m });
      else e.moves[i] = { ...m, amount: e.moves[i].amount + m.amount };
    }
    for (const c of changes) {
      const i = e.changes.findIndex((x) => x.at === c.at && x.by === c.by);
      if (i < 0) e.changes.push({ ...c, takes: { ...c.takes }, makes: { ...c.makes }, ...(c.own ? { own: { ...c.own } } : {}) });
      else {
        const x = e.changes[i];
        for (const id in c.takes) put(x.takes, id, c.takes[id]);
        for (const id in c.makes) put(x.makes, id, c.makes[id]);
        if (c.own) {
          const own = x.own ?? ((x as { own?: Amounts }).own = {});
          for (const id in c.own) put(own, id, c.own[id]);
        }
      }
    }
  }

  /* ---------- reading ---------- */

  /** What the ledger itself keeps at a place. */
  kept(p: PlaceId): Readonly<Amounts> {
    return this.own.get(p) ?? {};
  }
  /** Everything at a place, whoever keeps it. */
  at(p: PlaceId): Amounts {
    const out = { ...this.kept(p) };
    for (const h of this.holders) for (const x of h.places()) if (x === p) for (const [id, n] of Object.entries(h.holds(p))) put(out, id, n);
    for (const id in out) if (Math.abs(out[id]) < 1e-15) delete out[id];
    return out;
  }
  places(kind?: string): PlaceId[] {
    const all = new Set<PlaceId>(this.own.keys());
    for (const h of this.holders) for (const p of h.places()) all.add(p);
    return [...all].filter((p) => !kind || kindOf(p) === kind);
  }
  get entries(): readonly Entry[] {
    return this.log;
  }

  /** Is everything still somewhere? Every place is read afresh, from whoever keeps it. */
  audit(tolerance = 1e-9): Audit {
    const net: Record<string, number> = {};
    const size: Record<string, number> = {};
    const byName = new Set<MaterialId>();
    const count = (a: Amounts) => {
      for (const id in a) {
        if (a[id] && this.material(id).byName) byName.add(id);
        const p = this.partsOf(id);
        for (const k in p) {
          put(net, k, p[k] * a[id]);
          put(size, k, Math.abs(p[k] * a[id]));
        }
      }
    };
    for (const a of this.own.values()) count(a);
    for (const h of this.holders) for (const p of h.places()) count(h.holds(p));
    const off = Object.keys(net).filter((k) => !(Math.abs(net[k]) <= tolerance * Math.max(1e-3, size[k])));
    return { net, off, ok: !off.length, byName: [...byName].sort() };
  }

  /**
   * Where everything in the lab came from. Nothing is ever new: whatever is here was given by one of these, and each says
   * why it could give it. The amounts are what it has given, less what it has taken back.
   */
  sources(): Source[] {
    return [...this.own].flatMap(([place, a]) => {
      const { open } = this.kinds.get(kindOf(place))!;
      const given = Object.fromEntries(Object.entries(a).filter(([, n]) => n < 0).map(([id, n]) => [id, -n]));
      if (!open || !Object.keys(given).length) return [];
      return [{ place, because: typeof open === "string" ? open : open(place.slice(place.indexOf(":") + 1)), given }];
    });
  }

  /* ---------- going back, saving ---------- */

  /** A point that can be gone back to: nothing written from now on is added to an entry from before. */
  mark(): number {
    this.running.clear();
    return this.next;
  }

  /**
   * Undo what was written since a mark, except the entries that `keep` says still stand. Only the ledger's own
   * amounts go back: each Holder puts its own places back.
   */
  takeBack(mark: number, keep: (e: Entry) => boolean = () => false) {
    const still: Entry[] = [];
    for (let i = this.log.length - 1; i >= 0; i--) {
      const e = this.log[i];
      if (e.n < mark || keep(e)) {
        still.push(e);
        continue;
      }
      for (const m of e.moves) {
        if (m.held !== "from" && m.held !== "both") this.apply(m.from, { [m.what]: m.amount }, 1);
        if (m.held !== "to" && m.held !== "both") this.apply(m.to, { [m.what]: m.amount }, -1);
      }
      for (const c of e.changes) if (c.own) this.apply(c.at, c.own, -1);
    }
    this.log = still.reverse();
    this.running.clear();
  }

  state(): LedgerState {
    return structuredClone({ next: this.next, own: Object.fromEntries([...this.own].sort(([a], [b]) => (a < b ? -1 : 1))), entries: this.log, running: [...this.running.values()].map((e) => e.n) });
  }
  load(s: LedgerState) {
    const c = structuredClone(s);
    for (const [p, a] of Object.entries(c.own)) {
      if (!this.kinds.has(kindOf(p))) throw new LedgerError(`"${p}" is not a place that material can be.`);
      for (const [id, n] of Object.entries(a)) {
        this.material(id);
        if (!Number.isFinite(n)) throw new LedgerError(`${p} cannot hold ${n} of ${id}.`);
      }
    }
    this.next = c.next;
    this.own = new Map(Object.entries(c.own));
    this.log = c.entries;
    const open = new Set(c.running);
    this.running = new Map(this.log.filter((e) => open.has(e.n)).map((e) => [keyOf(e), e]));
  }
}

/** What makes two postings the same thing going on. An entry's places never change once it is begun. */
const keyOf = (e: Pick<Entry, "kind" | "cause"> & { moves: readonly Move[]; changes: readonly Change[] }) => `${e.kind}|${e.cause}|${[...placesOf(e)].sort().join(" ")}`;

/** The places an entry is about. */
export const placesOf = (e: { moves: readonly Move[]; changes: readonly Change[] }): Set<PlaceId> => new Set([...e.moves.flatMap((m) => [m.from, m.to]), ...e.changes.map((c) => c.at)]);
