// Computers are shared: one learner must not carry on another's lab by accident.
import { beforeEach, describe, expect, it } from "vitest";
import dataJson from "../src/data/reactions.json";
import { resetRoom } from "../src/engine/room";
import { LabSession } from "../src/engine/session";
import type { ReactionData } from "../src/engine/types";
import { KEPT_DAYS, LabKeeper } from "../src/features/saved-lab";

class Box {
  readonly m = new Map<string, string>();
  room = Infinity;
  get length() { return this.m.size; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) {
    if (v.length > this.room) throw new Error("QuotaExceededError");
    this.m.set(k, v);
  }
  removeItem(k: string) { this.m.delete(k); }
}
let computer: Box;
let now = 1e12;
let luck = 0.1;
/** A tab, as it is each time its page loads. */
const page = (tab: Box) => new LabKeeper<{ mark: string }>(tab, computer, () => now, () => (luck = (luck * 7.13 + 0.377) % 1));
const lab = () => (resetRoom(), new LabSession(dataJson as unknown as ReactionData, 1).snapshot());
beforeEach(() => {
  computer = new Box();
});

describe("a lab with no name on it", () => {
  it("stays in its own tab: nothing of it is on the computer, and another tab knows nothing of it", () => {
    const tab = new Box();
    expect(page(tab).save(lab(), { mark: "a" })).toBe("kept");
    expect(computer.length).toBe(0);
    expect(page(new Box()).inTab()).toBeNull();
    expect(page(new Box()).any).toBe(false);
  });
  it("is offered after a reload, never opened unasked", () => {
    const tab = new Box();
    page(tab).save(lab(), { mark: "a" });
    expect(page(tab).asked()).toBeNull();
    const again = page(tab);
    expect(again.inTab()?.bench.mark).toBe("a");
    again.askToCarryOn(null);
    expect(page(tab).asked()?.bench.mark).toBe("a");
    expect(page(tab).asked(), "a second reload asks again").toBeNull();
  });
  it("is gone once the next learner says it is not theirs", () => {
    const tab = new Box();
    page(tab).save(lab(), { mark: "a" });
    page(tab).leave();
    expect(page(tab).inTab()).toBeNull();
    expect(tab.length).toBe(0);
  });
});

describe("a lab with a name on it", () => {
  const keep = (name: string, mark: string) => {
    const k = page(new Box());
    const who = k.keepFor(name)!;
    expect(k.save(lab(), { mark })).toBe("kept");
    return { k, who };
  };
  it("needs the name and the code, both", () => {
    const { who } = keep("Ama Mensah", "ama");
    const k = page(new Box());
    expect(k.any).toBe(true);
    expect(k.find(who)?.bench.mark).toBe("ama");
    expect(k.find({ name: "  ama   mensah ", code: ` ${who.code.toLowerCase()} ` })?.bench.mark).toBe("ama");
    expect(k.find({ name: "Ama Mensah", code: "AAAA" })).toBeNull();
    expect(k.find({ name: "Kofi", code: who.code })).toBeNull();
    expect(k.find({ name: "", code: "" })).toBeNull();
  });
  it("two learners of one name have a lab each", () => {
    const a = keep("Ama", "first");
    luck = 0.1; // the same chance again: the code would be the same
    const b = keep("Ama", "second");
    expect(a.who.code).not.toBe(b.who.code);
    expect([page(new Box()).find(a.who)?.bench.mark, page(new Box()).find(b.who)?.bench.mark]).toEqual(["first", "second"]);
  });
  it("the tab forgets its learner when the next one comes, and what the next one does goes elsewhere", () => {
    const tab = new Box();
    const ama = page(tab);
    const who = ama.keepFor("Ama")!;
    ama.save(lab(), { mark: "ama" });
    ama.leave();
    const next = page(tab);
    expect([next.learner, next.inTab(), next.asked()]).toEqual([null, null, null]);
    next.save(lab(), { mark: "next" });
    expect(next.find(who)?.bench.mark).toBe("ama");
  });
  it("carried on, it goes on being kept in the same place", () => {
    const { who } = keep("Ama", "before");
    const tab = new Box();
    page(tab).askToCarryOn(who);
    const k = page(tab);
    expect(k.asked()?.bench.mark).toBe("before");
    now += 1000;
    expect(k.save(lab(), { mark: "after" })).toBe("kept");
    now += 1000;
    expect(k.save(lab(), { mark: "after that" })).toBe("kept");
    expect(page(new Box()).find(who)?.bench.mark).toBe("after that");
    expect(computer.length).toBe(1);
  });
  it("open in two tabs, neither writes over what the other has done", () => {
    const { who } = keep("Ama", "start");
    const [t1, t2] = [new Box(), new Box()];
    page(t1).askToCarryOn(who);
    page(t2).askToCarryOn(who);
    const [a, b] = [page(t1), page(t2)];
    a.asked();
    b.asked();
    now += 1000;
    expect(a.save(lab(), { mark: "from a" })).toBe("kept");
    now += 1000;
    expect(b.save(lab(), { mark: "from b" })).toBe("open-elsewhere");
    expect(page(new Box()).find(who)?.bench.mark).toBe("from a");
  });
  it("is cleared away only when nobody has opened it for the days that learners are told", () => {
    const old = keep("Ama", "old").who;
    now += (KEPT_DAYS - 1) * 86_400_000;
    const newer = keep("Kofi", "newer").who;
    expect(page(new Box()).clearOld()).toBe(0);
    now += 1.5 * 86_400_000;
    computer.setItem("edulabs-hints", "off"); // not a lab
    expect(page(new Box()).clearOld()).toBe(1);
    expect([page(new Box()).find(old), page(new Box()).find(newer)?.bench.mark, computer.getItem("edulabs-hints")]).toEqual([null, "newer", "off"]);
  });
  it("says so when there is no room, or no name", () => {
    const k = page(new Box());
    expect(k.keepFor("   ")).toBeNull();
    k.keepFor("Ama");
    computer.room = 10;
    expect(k.save(lab(), { mark: "x" })).toBe("no-room");
  });
  it("one from another version of the model is not opened: it could go on differently", () => {
    const { k, who } = keep("Ama", "x");
    k.save({ ...lab(), model: "2026.12-s1" }, { mark: "old model" });
    expect(page(new Box()).find(who)).toBeNull();
  });
});
