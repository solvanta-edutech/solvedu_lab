/** The drawing short-cuts: shader patches still fit this three.js, joined parts keep their place, rooms seen from where. */
import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { leanLights } from "../src/scene/shading";
import { fuseStill, RoomSight, splitByPlace, TAP_ONLY } from "../src/scene/still";

describe("shader patches", () => {
  it("find every line they change", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    leanLights();
    expect(warn).not.toHaveBeenCalled();
    const c = THREE.ShaderChunk;
    // The lines leanReflections() needs, which runs with a renderer only.
    for (const [chunk, line] of [
      ["envmap_physical_pars_fragment", "vec3 getIBLIrradiance( const in vec3 normal ) {"],
      ["envmap_physical_pars_fragment", "vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );"],
      ["envmap_physical_pars_fragment", "vec3 reflectVec = reflect( - viewDir, normal );"],
      ["envmap_physical_pars_fragment", "vec4 envMapColor = textureCubeUV( envMap, envMapRotation * worldNormal, 1.0 );"],
      ["envmap_physical_pars_fragment", "vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );"],
      ["normal_pars_vertex", "varying vec3 vNormal;"],
      ["normal_vertex", "vNormal = normalize( transformedNormal );"],
      ["lights_fragment_maps", "iblIrradiance += getIBLIrradiance( geometryNormal );"],
      ["lights_fragment_maps", "radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );"],
    ] as const)
      expect(c[chunk]).toContain(line);
    for (const s of [c.lights_fragment_begin, c.shadowmap_pars_fragment]) expect(s.split("{").length).toBe(s.split("}").length);
  });
});

describe("joining still parts", () => {
  const box = (x: number, color: string, extra: THREE.MeshStandardMaterialParameters = {}) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color, ...extra }));
    m.position.x = x;
    return m;
  };

  it("draws them once, in place and in their colours, and leaves the parts for tapping", () => {
    const g = new THREE.Group();
    g.position.y = 3;
    const parts = [box(0, "#ff0000"), box(4, "#0000ff"), box(8, "#ffffff", { transparent: true })];
    g.add(...parts);
    fuseStill(g, parts);
    const still = g.children.filter((o) => o.name === "still") as THREE.Mesh[];
    expect(still).toHaveLength(1);
    still[0].geometry.computeBoundingBox();
    expect(still[0].geometry.boundingBox!.min.toArray()).toEqual([-0.5, -0.5, -0.5]);
    expect(still[0].geometry.boundingBox!.max.toArray()).toEqual([4.5, 0.5, 0.5]);
    expect([0, 24].map((i) => still[0].geometry.attributes.color.getX(i))).toEqual([1, 0]);
    expect(parts[2].layers.mask).toBe(1); // see-through: left as it was
    const ray = new THREE.Raycaster(new THREE.Vector3(4, 3, 9), new THREE.Vector3(0, 0, -1));
    ray.layers.enable(TAP_ONLY);
    g.updateMatrixWorld(true);
    expect(ray.intersectObject(g, true)[0].object).toBe(parts[1]);
  });

  it("splits many of the same thing by place without losing one", () => {
    const all = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 6);
    for (let i = 0; i < 6; i++) all.setMatrixAt(i, new THREE.Matrix4().setPosition(i * 3, 0, 0));
    const parts = splitByPlace(all, 6);
    expect(parts).toHaveLength(3);
    expect(parts.reduce((n, p) => n + p.count, 0)).toBe(6);
  });
});

describe("rooms in view", () => {
  const seen = (x: number, z: number, yaw: number) => {
    const c = new THREE.PerspectiveCamera(62, 16 / 9, 0.02, 80);
    c.position.set(x, 1.6, z);
    c.rotation.y = yaw;
    c.updateMatrixWorld();
    return [...new RoomSight().seen(c)].sort().join();
  };
  it("are the one you are in and those whose opening you face", () => {
    expect(seen(0, -4, 0)).toBe("lab"); // the wall bench
    expect(seen(-5, 0, Math.PI / 2)).toBe("lab,stockroom"); // facing the stockroom door
    expect(seen(-12, 0, Math.PI / 2)).toBe("stockroom"); // in it, back to the door
    expect(seen(0, 0, Math.PI)).toContain("instruments"); // the glass partition
    expect(seen(-8, 0, 0)).toContain("lab"); // on the threshold
    expect(seen(0, 40, 0).split(",")).toHaveLength(4); // outside: all of them
  });
});
