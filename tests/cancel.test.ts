import * as THREE from "three";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { Gesture } from "../src/input/gestures";

/* The scene's own gestures, without a renderer: LabScene's methods on a bare object. The full scene
 * is covered in tests/browser. */
const anything: unknown = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : anything), apply: () => anything, set: () => true });
vi.stubGlobal("window", { devicePixelRatio: 1, addEventListener() {}, matchMedia: () => ({ matches: true }) });
vi.stubGlobal("document", { addEventListener() {}, createElement: () => ({ getContext: () => anything, style: {} }) });
afterAll(() => void vi.unstubAllGlobals());
const { LabScene } = await import("../src/scene/lab");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const bareScene = (): any => Object.assign(Object.create(LabScene.prototype), { renderer: { domElement: { style: {} } }, hoverFocus: null, tidyTweens: [], kitReturn: null });

describe("B1 cancel puts things back and does nothing else", () => {
  const pouring = () => {
    const s = bareScene();
    const poured: number[] = [];
    s.rig = { swirlFlask() {} };
    s.onVesselPour = (_from: string, _to: string, ml: number) => (poured.push(ml), ml);
    s.onVesselPourEnd = () => {};
    s.trySetDown = () => false;
    s.vesselDrag = {
      id: "beaker", obj: new THREE.Object3D(), homePos: new THREE.Vector3(), target: "flask",
      tilt: 1, pending: 0.4, since: 0.1, rate: 4, pouredInto: new Set(), releasing: 0, offBench: false,
    };
    return { s, poured, g: s.grabVessel("beaker") as Gesture };
  };

  it("losing the input in the middle of a pour moves no more liquid", () => {
    const { s, poured, g } = pouring();
    g.cancel!("blur");
    expect(poured).toEqual([]);
    expect(s.vesselDrag.releasing).toBeGreaterThan(0); // on its way home
    expect(s.vesselDrag.falling).toBeUndefined();
  });

  it("letting go hands over what had already run out", () => {
    const { poured, g } = pouring();
    g.release!({} as never);
    expect(poured).toEqual([0.4]);
  });

  it("a heater caught while it is being tidied goes to its tidy place, not mid-air", () => {
    const s = bareScene();
    Object.assign(s, { hotplate: new THREE.Group(), burner: new THREE.Group(), tripod: new THREE.Group(), canMoveKit: () => null, benchObstacles: () => [] });
    s.tween(s.hotplate, new THREE.Vector3(2, 0, 0));
    s.stepTidyTweens(0.2);
    expect(s.hotplate.position.y).toBeGreaterThan(0);
    const g = s.grabKit("hotplate") as Gesture;
    g.start!({} as never);
    s.stepTidyTweens(0.4); // the tidying no longer moves what is in the hand
    expect(s.hotplate.position.x).toBeLessThan(2);
    g.cancel!("blur");
    for (let i = 0; i < 40; i++) s.stepKitReturn(0.016);
    expect(s.hotplate.position.toArray()).toEqual([2, 0, 0]);
  });
});
