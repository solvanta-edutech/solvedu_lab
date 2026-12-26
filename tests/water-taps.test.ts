import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { actionRecord } from "../src/engine/actions";
import type { LabEvent } from "../src/engine/recorder";
import { REMIND_AFTER_S, WaterAdvice } from "../src/features/water";
import { colliders, ISLANDS, PLAYER_R } from "../src/scene/layout";
import { blocked } from "../src/scene/collide";
import { restRatio } from "../src/scene/stage";
import { tapSpecs, waterAt, WaterTaps } from "../src/scene/taps";
import { buildWorkstations, localToWorld } from "../src/scene/workstations";

const necks = [
  ...ISLANDS.map((i) => {
    const s = i.cx >= 0 ? 1 : -1;
    return { x: i.cx + s * 0.76, z: i.cz, along: new THREE.Vector3(s, 0, 0), reach: 0.34 };
  }),
  { x: -7.9, z: 1.3, along: new THREE.Vector3(1, 0, 0), reach: 0.3 },
];
const wall = buildWorkstations().find((d) => d.kind === "wall")!.layout.sink;
const specs = tapSpecs(necks, wall);
const frames = (t: WaterTaps, s: number) => {
  for (let i = 0; i < s * 60; i++) t.update(1 / 60);
};

describe("the taps", () => {
  it("there are six, and each island's water falls into its own sink", () => {
    expect(specs.map((s) => s.id)).toEqual(["wall", "island-1", "island-2", "island-3", "island-4", "washup"]);
    for (const ws of buildWorkstations().filter((d) => d.island)) {
      const sink = localToWorld(ws, ws.layout.sink);
      const land = specs[ws.island!].land;
      expect(Math.hypot(land.x - sink.x, land.z - sink.z)).toBeLessThan(0.01);
    }
  });
  it("what counts as the tap leaves the middle of the bowl alone", () => {
    for (const s of specs) {
      const drain = s.land.clone().add(new THREE.Vector3(s.drain.x, 0.02, s.drain.y));
      for (const b of s.hits) expect(b.containsPoint(drain)).toBe(false);
    }
  });
  it("can each be walked up to", () => {
    const t = new WaterTaps(specs);
    for (const id of t.ids) expect(t.stands(id).some((p) => !blocked(p.x, p.z, PLAYER_R, colliders())), id).toBe(true);
  });
  it("open and close one at a time, turning their levers", () => {
    const t = new WaterTaps(specs);
    expect(t.toggle("island-2")).toBe(true);
    frames(t, 1);
    expect(t.ids.filter((id) => t.isOpen(id))).toEqual(["island-2"]);
    expect(t.toggle("wall")).toBe(true);
    expect(t.toggle("island-2")).toBe(false);
    expect(t.ids.filter((id) => t.isOpen(id))).toEqual(["wall"]);
  });
  it("a closed tap has nothing to draw, and nothing is left once the water has gone", () => {
    const t = new WaterTaps(specs);
    const cam = new THREE.PerspectiveCamera(50, 1.5, 0.02, 80);
    cam.position.set(5.1, 1.6, 0);
    cam.lookAt(5.1, 0.9, -1.2);
    cam.updateMatrixWorld();
    const drawn = () => t.group.children.filter((o) => o.visible && ((o as THREE.Mesh).material as THREE.Material)?.name === "tap-water").length;
    expect([drawn(), t.flowing(cam)]).toEqual([0, false]);
    t.toggle("island-2");
    frames(t, 1);
    expect([drawn(), t.flowing(cam)]).toEqual([1, true]);
    // Behind the learner's back it runs on, and asks for nothing.
    cam.lookAt(5.1, 1.6, 5);
    cam.updateMatrixWorld();
    expect(t.flowing(cam)).toBe(false);
    t.toggle("island-2");
    frames(t, 3);
    expect(drawn()).toBe(0);
  });
  it("opened and closed at once, no water appears", () => {
    const t = new WaterTaps(specs);
    t.toggle("wall");
    t.update(1 / 60);
    t.toggle("wall");
    frames(t, 0.1);
    expect(t.group.children.some((o) => o.visible && ((o as THREE.Mesh).material as THREE.Material)?.name === "tap-water")).toBe(false);
  });
});

describe("the water", () => {
  const fall = 0.456;
  it("falls from the spout, then runs", () => {
    expect(waterAt(true, 0, fall)).toMatchObject({ top: fall, end: fall, hit: 0, wet: 0 });
    expect(waterAt(true, 0.25, fall).end).toBeGreaterThan(0);
    expect(waterAt(true, 0.25, fall).end).toBeLessThan(fall);
    expect(waterAt(true, 5, fall)).toMatchObject({ top: fall, end: 0, hit: 1, wet: 1, flow: 1 });
  });
  it("falls away from the spout when closed, lets go of one drip, and is gone", () => {
    expect(waterAt(false, 0, fall).top).toBeCloseTo(fall);
    expect(waterAt(false, 0.7, fall).top).toBe(0);
    expect(waterAt(false, 1.1, fall).drip).toBeGreaterThan(fall - 0.01);
    expect(waterAt(false, 1.6, fall).drip).toBe(-1);
    expect(waterAt(false, 2.3, fall)).toMatchObject({ shown: false, wet: 0 });
  });
});

describe("advice at the sink", () => {
  it("reminds once for each opening, after a minute", () => {
    const w = new WaterAdvice();
    w.turned("wall", true, 10);
    expect(w.forgotten(10 + REMIND_AFTER_S - 1)).toEqual([]);
    expect(w.forgotten(10 + REMIND_AFTER_S)).toEqual(["wall"]);
    expect(w.forgotten(500)).toEqual([]);
    w.turned("wall", false, 500);
    expect(w.forgotten(900)).toEqual([]);
    w.turned("wall", true, 900);
    expect(w.forgotten(961)).toEqual(["wall"]);
  });
  it("asks for water after emptying down a dry sink, and is content when it runs", () => {
    const w = new WaterAdvice();
    expect(w.emptied("wall")).toMatch(/turn on the tap/i);
    expect(w.turned("island-1", true, 0)).toBeNull(); // another sink does not flush this one
    expect(w.turned("wall", true, 0)).toMatch(/^Good/);
    expect(w.emptied("wall")).toMatch(/^Good/);
    w.turned("wall", false, 5);
    expect(w.turned("wall", true, 6)).toBeNull();
  });
  it("is recorded as something done, with no amount and no substance", () => {
    const e: LabEvent = { t: 1, tick: 10, type: "tap-open", detail: { what: "water tap", at: "wall", activeVessel: "beaker" } };
    const r = actionRecord(e, 1);
    expect(r).toMatchObject({ type: "tap-open", equipment: { used: "water tap" }, outcome: { result: "done" }, more: { at: "wall" } });
    expect([r.quantity, r.substance, r.equipment.to]).toEqual([undefined, undefined, undefined]);
  });
});

it("a picture with running water is as sharp as when moving, or sharper if there is time", () => {
  const q = { ratio: 1, shadows: true, good: 0 };
  expect(restRatio(q, 16, 2, 40)).toBeGreaterThan(1);
  expect(restRatio(q, 80, 2, 40)).toBe(1);
});
