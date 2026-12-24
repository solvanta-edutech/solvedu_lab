/**
 * Glass, plastic and the liquids in them, drawn cheaply: no transmission pass, only transparency
 * that knows which way a surface faces, and reflections of the lab.
 *
 *  - Glass is nearly clear where you look straight through it and closes to a grey-green line at its
 *    edges, rim and base, where a real wall is seen end-on.
 *  - A liquid keeps exactly the hue it is given; only its strength and lightness change with depth.
 *  - Every material here is a MeshStandardMaterial, so `.color` and `.opacity` can be set as usual.
 *
 * A vessel is drawn from the back forwards: far wall, liquid, near wall, print. `pane` says where a
 * part comes in that order, and `backToFront` draws whole vessels furthest first, so a bottle behind
 * a beaker stays behind it from every side.
 */
import * as THREE from "three";

/* ---------- drawing order ---------- */

export const FAR_WALL = 0;
export const LIQUID = 1;
/** In or on the liquid: bubbles, trails. */
export const IN_LIQUID = 2;
export const NEAR_WALL = 3;
/** Printed or stuck on the outside. */
export const PRINT = 4;

/** `o` is part of the vessel `root` (upright on its own y axis, centred `mid` up it). */
export function pane<T extends THREE.Object3D>(o: T, root: THREE.Object3D, layer: number, mid = 0): T {
  o.userData.pane = { root, layer, mid };
  return o;
}

type Item = { id: number; object: THREE.Object3D; geometry: THREE.BufferGeometry; groupOrder: number; renderOrder: number; frame?: number; far?: number };

/**
 * Sorts see-through things for `renderer.setTransparentSort`. Things on a bench stand side by side, so
 * how far each is from the eye across the floor puts them in the right order whatever the camera's
 * height; the parts of one vessel then follow in their own order.
 */
export function backToFront(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
  const at = new THREE.Vector3();
  const far = (i: Item) => {
    const frame = renderer.info.render.frame;
    if (i.frame === frame && i.far !== undefined) return i.far;
    const p = i.object.userData.pane as { root: THREE.Object3D; mid: number } | undefined;
    if (p) at.set(0, p.mid, 0).applyMatrix4(p.root.matrixWorld);
    else {
      if (!i.geometry.boundingSphere) i.geometry.computeBoundingSphere();
      at.copy(i.geometry.boundingSphere!.center).applyMatrix4(i.object.matrixWorld);
    }
    const e = camera.matrixWorld.elements;
    i.frame = frame;
    return (i.far = (at.x - e[12]) ** 2 + (at.z - e[14]) ** 2);
  };
  return (x: unknown, y: unknown) => {
    const a = x as Item;
    const b = y as Item;
    if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
    if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
    const d = far(b) - far(a);
    if (d) return d;
    return (a.object.userData.pane?.layer ?? 0) - (b.object.userData.pane?.layer ?? 0) || a.id - b.id;
  };
}

/* ---------- materials ---------- */

/** Adds reflections at full strength over a see-through body: a highlight on clear glass is not itself clear. */
const OVER = /* glsl */ `
  vec3 shine = totalSpecular * uShine;
  float gloss = min(1.0, max(shine.r, max(shine.g, shine.b)));
  float all = 1.0 - (1.0 - body) * (1.0 - gloss);
  outgoingLight = (tint * body + shine) / max(all, 0.001);
  diffuseColor.a = all;
`;

function patch(m: THREE.MeshStandardMaterial, key: string, uniforms: Record<string, { value: unknown }>, vertex: [string, string], fragment: [string, string]) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\n${vertex[0]}`).replace("#include <begin_vertex>", `#include <begin_vertex>\n${vertex[1]}`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\n${fragment[0]}`).replace("#include <opaque_fragment>", `${fragment[1]}\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => key;
  m.needsUpdate = true;
  return m;
}

export interface GlassLook {
  /** Colour seen end-on, at edges, rim and base. */
  edgeColor?: string;
  /** How strongly the edges close up (0 to 1). */
  edge?: number;
  /** Strength of reflections; frosted things have little. */
  shine?: number;
}

/** Turn a MeshStandardMaterial into glass. Its opacity is how much it hides where it is seen square on. */
export function asGlass(m: THREE.MeshStandardMaterial, look: GlassLook = {}) {
  m.transparent = true;
  m.depthWrite = false;
  return patch(
    m,
    "edulabs-glass",
    { uEdgeColor: { value: new THREE.Color(look.edgeColor ?? "#83948e") }, uEdge: { value: look.edge ?? 0.85 }, uShine: { value: look.shine ?? 2.1 } },
    ["attribute float thick;\nvarying float vThick;", "vThick = thick;"],
    [
      "uniform vec3 uEdgeColor;\nuniform float uEdge;\nuniform float uShine;\nvarying float vThick;",
      /* glsl */ `
  float turned = 1.0 - saturate(abs(dot(normal, geometryViewDir)));
  float path = min(1.0, turned * turned * (0.25 + 0.75 * turned) + 0.42 * vThick);
  totalSpecular *= 1.0 - 0.55 * path; // an edge is a line, dark against a pale wall and pale against the bench
  float body = mix(diffuseColor.a, 1.0, path * uEdge);
  vec3 tint = mix(diffuseColor.rgb, uEdgeColor, path);
  ${OVER}`,
    ],
  );
}

/** Borosilicate glass. */
export function glassMaterial(side: THREE.Side = THREE.FrontSide, opacity = 0.05) {
  return asGlass(new THREE.MeshStandardMaterial({ color: "#dbe8e6", opacity, roughness: 0.045, side }));
}

/** Clear acrylic: like glass, with a cooler, brighter cut edge. */
export function acrylicMaterial(opacity = 0.1) {
  return asGlass(new THREE.MeshStandardMaterial({ color: "#dfeef8", opacity, roughness: 0.09, side: THREE.DoubleSide }), { edgeColor: "#c3dbe8", edge: 0.4, shine: 1.1 });
}

/**
 * Turn a MeshStandardMaterial into a clear solution. The colour it is given is what is seen, at that
 * hue exactly: depth and edges make it stronger and darker, the surface a little lighter. Colourless
 * liquids are thinned, so water looks like water and not like milk; cloudy ones (opacity near 1) are not.
 */
export function asLiquid(m: THREE.MeshStandardMaterial, shine = 1.35) {
  m.transparent = true;
  m.depthWrite = false;
  m.roughness = 0.06;
  return patch(
    m,
    "edulabs-liquid",
    { uShine: { value: shine } },
    [
      "attribute vec3 body;\nvarying vec3 vBody;\nvarying float vUp;",
      /* glsl */ `
  // body: rise in world metres (a meniscus, a rounded floor), depth 0 to 1, and 1 at the top of the meniscus.
  float tall = length(modelMatrix[1].xyz);
  transformed.y += (position.y <= 0.0 ? min(body.x, tall) : body.x) / tall;
  vBody = body;
  vUp = objectNormal.y;`,
    ],
    [
      "uniform float uShine;\nvarying vec3 vBody;\nvarying float vUp;",
      /* glsl */ `
  float turned = 1.0 - saturate(abs(dot(normal, geometryViewDir)));
  bool top = vUp > 0.55;
  #if NUM_CLIPPING_PLANES > 0
    // Held and tipped: the liquid is cut off at its level, and what shows inside the cut is its surface.
    top = top || !gl_FrontFacing;
  #endif
  vec3 c = diffuseColor.rgb;
  float hi = max(c.r, max(c.g, c.b));
  float lo = min(c.r, min(c.g, c.b));
  float strong = smoothstep(0.24, 0.42, (hi - lo) / max(hi, 0.001));
  float cloudy = smoothstep(0.6, 0.85, diffuseColor.a);
  float deep = top ? 0.0 : clamp(0.15 + 0.5 * vBody.y + 0.45 * turned * turned, 0.0, 1.0);
  // Stronger colour, same hue: move away from the brightest channel, never past zero.
  float k = min(1.0 + 0.35 * deep, hi / max(hi - lo, 0.001));
  vec3 tint = (hi - (hi - c) * k) * (1.0 - 0.3 * deep * max(strong, 0.6 * cloudy));
  if (top) tint = mix(tint * 1.1, vec3(max(hi, 0.8)), 0.015);
  float lip = smoothstep(0.0, 0.9, vBody.z);
  tint = mix(tint, vec3(max(hi, 0.8)), 0.4 * lip * (1.0 - lip) * 2.0);
  tint *= 1.0 - 0.3 * lip * lip;
  float a0 = diffuseColor.a;
  // Looking down through the surface sees more liquid than looking across it.
  float body = 1.0 - pow(1.0 - min(a0, 0.985), top ? 1.0 + 0.6 * (1.0 - turned) : 1.0 + 0.7 * deep);
  body *= mix(0.55 + 0.45 * cloudy, 1.0, strong);
  body = min(1.0, body + 0.25 * lip * (1.0 - body));
  if (top) totalSpecular *= 0.3 + 0.4 * turned; // the lamps, without washing out the colour
  ${OVER}`,
    ],
  );
}

export function liquidMaterial(color = "#dff1ff", opacity = 0.35) {
  return asLiquid(new THREE.MeshStandardMaterial({ color, opacity }));
}

/** A moulded screw cap: fine upright ribs round its side, as light only (they fade out before they shimmer). */
function asRibbedCap(m: THREE.MeshStandardMaterial) {
  m.roughness = 0.38;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vCap;\nvarying vec3 vAround;").replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nvCap = vec3(position.xz, abs(objectNormal.y));\nvAround = normalize(normalMatrix * vec3(-position.z, 0.0, position.x) + vec3(1e-6));",
    );
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vCap;\nvarying vec3 vAround;").replace(
      "#include <normal_fragment_maps>",
      /* glsl */ `#include <normal_fragment_maps>
  vec2 rim = normalize(vCap.xy + vec2(1e-6));
  float turn = atan(rim.y, rim.x) * 56.0;
  float fine = 1.0 - smoothstep(0.7, 1.9, length(vec2(dFdx(rim.x) + dFdx(rim.y), dFdy(rim.x) + dFdy(rim.y))) * 56.0);
  normal = normalize(normal + normalize(vAround) * sin(turn) * 0.38 * fine * (1.0 - smoothstep(0.2, 0.5, vCap.z)));`,
    );
  };
  m.customProgramCacheKey = () => "edulabs-cap";
  m.needsUpdate = true;
}

/* ---------- shapes ---------- */

/** A corner of a turned profile: radius, height, how far back it is rounded, and how thick the glass is there. */
export type Corner = [r: number, y: number, round?: number, thick?: number];

/** The profile as points, with its corners rounded. */
function rounded(corners: Corner[], steps: number): { r: number; y: number; t: number }[] {
  const out: { r: number; y: number; t: number }[] = [];
  corners.forEach(([r, y, round = 0, t = 0], i) => {
    const a = corners[i - 1];
    const b = corners[i + 1];
    if (!round || !a || !b) return out.push({ r, y, t });
    const la = Math.hypot(a[0] - r, a[1] - y);
    const lb = Math.hypot(b[0] - r, b[1] - y);
    const ka = Math.min(round, la * 0.49) / la;
    const kb = Math.min(round, lb * 0.49) / lb;
    for (let s = 0; s <= steps; s++) {
      const u = s / steps;
      const p = (1 - u) ** 2;
      const q = 2 * u * (1 - u);
      const w = u * u;
      out.push({ r: p * (r + (a[0] - r) * ka) + q * r + w * (r + (b[0] - r) * kb), y: p * (y + (a[1] - y) * ka) + q * y + w * (y + (b[1] - y) * kb), t });
    }
  });
  return out;
}

/** Glass turned on a lathe. `spout` pulls the lip out towards −x, the side a vessel pours from. */
export function turned(corners: Corner[], seg: number, spout?: { from: number; out: number; wide: number }, steps = 3): THREE.BufferGeometry {
  const p = rounded(corners, steps);
  const g = new THREE.LatheGeometry(p.map((c) => new THREE.Vector2(c.r, c.y)), seg);
  const pos = g.attributes.position;
  g.setAttribute("thick", new THREE.BufferAttribute(Float32Array.from({ length: pos.count }, (_, i) => p[i % p.length].t), 1));
  g.deleteAttribute("uv");
  if (spout) {
    const top = Math.max(...p.map((c) => c.y));
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (y < spout.from || x > 0) continue;
      const k = ((y - spout.from) / (top - spout.from)) ** 2 * Math.exp(-((Math.atan2(z, -x) / spout.wide) ** 2));
      pos.setXYZ(i, x - spout.out * k, y - spout.out * 0.3 * k, z);
    }
    const seam = g.attributes.normal.clone();
    g.computeVertexNormals();
    // The seam (at +z, away from the spout) keeps the lathe's own normals, which match on both sides.
    for (const s of [0, seg]) for (let j = 0; j < p.length; j++) g.attributes.normal.setXYZ(s * p.length + j, seam.getX(s * p.length + j), seam.getY(s * p.length + j), seam.getZ(s * p.length + j));
  }
  return g;
}

const near = new Map<number, THREE.MeshStandardMaterial>();
const farWall = new Map<number, THREE.MeshStandardMaterial>();
const shared = (m: typeof near, side: THREE.Side, o: number) => m.get(o) ?? m.set(o, glassMaterial(side, o)).get(o)!;

/** The two walls you look through, far and near, as separate meshes with the liquid drawn between them. */
export function glassWalls(geo: THREE.BufferGeometry, root: THREE.Object3D, mid = 0, opacity = 0.05): [THREE.Mesh, THREE.Mesh] {
  return [
    pane(new THREE.Mesh(geo, shared(farWall, THREE.BackSide, opacity)), root, FAR_WALL, mid),
    pane(new THREE.Mesh(geo, shared(near, THREE.FrontSide, opacity)), root, NEAR_WALL, mid),
  ];
}

export interface LiquidShape {
  /** Radius at a height. */
  r: (y: number) => number;
  y0: number;
  y1: number;
  /** How far it climbs the glass, in true metres, and how far in from the glass that starts, in the shape's own units. */
  climb?: number;
  edge?: number;
  /** Rounding of its floor, in the shape's own units and in true metres. */
  floor?: number;
  floorM?: number;
  rows?: number;
  seg?: number;
  /** No surface: something else draws it. */
  open?: boolean;
}

/** A body of liquid: rounded floor, sides, the curve where it climbs the glass, and a flat surface at y1. */
export function liquidGeometry(s: LiquidShape): THREE.BufferGeometry {
  const { r, y0, y1, climb = 0, rows = 1, seg = 40 } = s;
  const edge = s.edge ?? 0;
  type P = { r: number; y: number; nr: number; ny: number; rise: number; depth: number; lip: number };
  const strips: P[][] = [];
  const tall = Math.max(1e-6, y1 - y0);
  const depth = (y: number) => 1 - (y - y0) / tall;
  const side: P[] = [{ r: 0, y: y0, nr: 0, ny: -1, rise: 0, depth: 1, lip: 0 }];
  const R0 = r(y0);
  const fr = Math.min(s.floor ?? 0, R0);
  if (fr > 0) {
    for (let i = 0; i <= 5; i++) {
      const a = (i / 5) * (Math.PI / 2);
      side.push({ r: R0 - fr + fr * Math.sin(a), y: y0, nr: Math.sin(a), ny: -Math.cos(a), rise: (s.floorM ?? 0) * (1 - Math.cos(a)), depth: 1, lip: 0 });
    }
  } else side.push({ r: R0, y: y0, nr: 0.7, ny: -0.7, rise: 0, depth: 1, lip: 0 });
  for (let i = 1; i <= rows; i++) {
    const y = y0 + (tall * i) / rows;
    const e = tall / rows / 2;
    const slope = (r(Math.min(y1, y + e)) - r(Math.max(y0, y - e))) / (Math.min(y1, y + e) - Math.max(y0, y - e));
    const n = Math.hypot(1, slope);
    side.push({ r: r(y), y, nr: 1 / n, ny: -slope / n, rise: 0, depth: depth(y), lip: 0 });
  }
  const last = side[side.length - 1];
  if (climb > 0) side.push({ ...last, rise: climb, lip: 1 });
  strips.push(side);
  if (!s.open) {
    const R = last.r;
    const surface: P[] = [];
    if (climb > 0) for (const [k, up] of [[0, 1], [0.35, 0.45], [1, 0.12], [2, 0]]) surface.push({ r: Math.max(0, R - edge * k), y: y1, nr: -[0.7, 0.45, 0.12, 0][surface.length], ny: 1, rise: climb * up, depth: 0, lip: up });
    else surface.push({ r: R, y: y1, nr: 0, ny: 1, rise: 0, depth: 0, lip: 0 });
    surface.push({ r: 0, y: y1, nr: 0, ny: 1, rise: 0, depth: 0, lip: 0 });
    strips.push(surface);
  }
  const pos: number[] = [];
  const nor: number[] = [];
  const body: number[] = [];
  const idx: number[] = [];
  for (const st of strips) {
    const base = pos.length / 3;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const sn = Math.sin(a);
      const cs = Math.cos(a);
      for (const p of st) {
        const n = Math.hypot(p.nr, p.ny);
        pos.push(p.r * sn, p.y, p.r * cs);
        nor.push((p.nr / n) * sn, p.ny / n, (p.nr / n) * cs);
        body.push(p.rise, p.depth, p.lip);
      }
    }
    const w = st.length;
    for (let i = 0; i < seg; i++)
      for (let j = 0; j < w - 1; j++) {
        const a = base + i * w + j;
        if (st[j].r > 0) idx.push(a, a + w, a + 1);
        if (st[j + 1].r > 0) idx.push(a + w, a + w + 1, a + 1);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("body", new THREE.Float32BufferAttribute(body, 3));
  g.setIndex(idx);
  return g;
}

/* ---------- print on the glass ---------- */

/** White ink fired on the glass: a strip of its wall from y0 to y1 and round from angle a0 to a1 (0 faces +z). */
export function printed(
  r: (y: number) => number, y0: number, y1: number, a0: number, a1: number, px: [number, number],
  draw: (g: CanvasRenderingContext2D, yOf: (y: number) => number) => void, rows = 1,
): THREE.Mesh {
  const c = document.createElement("canvas");
  [c.width, c.height] = px;
  const x = c.getContext("2d")!;
  // A hair of dark round the ink keeps the scale readable against a white wall as well.
  x.shadowColor = "rgba(20,34,44,0.75)";
  x.shadowBlur = px[1] / 256;
  x.fillStyle = x.strokeStyle = "#fbfcfb";
  draw(x, (y) => ((y1 - y) / (y1 - y0)) * px[1]);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const p = Array.from({ length: rows + 1 }, (_, i) => y0 + ((y1 - y0) * i) / rows).map((y) => new THREE.Vector2(r(y), y));
  const g = new THREE.LatheGeometry(p, 16, a0, a1 - a0);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
}

/* ---------- where a vessel stands: its contact shadow and the light it gathers ---------- */

let groundTexture: THREE.CanvasTexture | undefined;
/** Dark where the base touches and in a soft shade away from the lamp, with the bright streak glass throws into it. */
function ground() {
  if (groundTexture) return groundTexture;
  const N = 256;
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d")!;
  const img = g.createImageData(N, N);
  // The base has radius 1 here and the picture spans 3.2; the lamp is to the front right, so shade falls back left.
  const L = [-0.47, -0.88];
  const step = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) / N - 0.5) * 3.2;
      const z = ((j + 0.5) / N - 0.5) * 3.2;
      const d = Math.hypot(x, z);
      const along = x * L[0] + z * L[1];
      const across = x * L[1] - z * L[0];
      const s = Math.hypot(x - L[0] * 0.3, z - L[1] * 0.3);
      const contact = Math.exp(-(((d - 0.97) / 0.075) ** 2)) * 0.6;
      const shade = (1 - step(0.6, 1.28, s)) * 0.34;
      // The streak: two edges that close to a point, as light through a round vessel does.
      const w = Math.max(0.02, 0.5 * (1.32 - along));
      const streak = step(0.25, 0.8, along) * (1 - step(1.02, 1.3, along)) * (Math.exp(-(((Math.abs(across) - w * 0.62) / 0.06) ** 2)) * 0.7 + (Math.abs(across) < w * 0.62 ? 0.3 : 0));
      const dark = Math.max(contact, shade) * (1 - step(1.35, 1.58, d));
      const a = Math.max(dark, streak * 0.55);
      const v = a > 0 ? (streak * 0.55) / Math.max(streak * 0.55 + dark, 0.001) : 0;
      const o = (j * N + i) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = 255 * v;
      img.data[o + 3] = 255 * a;
    }
  g.putImageData(img, 0, 0);
  groundTexture = new THREE.CanvasTexture(c);
  groundTexture.colorSpace = THREE.SRGBColorSpace;
  return groundTexture;
}

const FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const plane = new THREE.PlaneGeometry(1, 1);

export type GroundMark = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

/** The mark a vessel of base radius `r` (its own units) leaves on what it stands on. Glass casts no shadow of its own. */
export function groundMark(owner: THREE.Object3D, r: number, y = 0.002): GroundMark {
  const m: GroundMark = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: ground(), transparent: true, depthWrite: false }));
  m.scale.set(r * 3.2, r * 3.2, 1);
  m.quaternion.copy(FLAT);
  m.position.y = y;
  m.userData.y = y;
  m.renderOrder = -1; // under everything see-through, and not counted in the vessel's size
  owner.add(m);
  return m;
}

const inv = new THREE.Quaternion();
/**
 * Keep the mark flat on the surface while its vessel is lifted (`up`: how far, in the owner's parent's
 * units) or tipped, fading as it goes up. `through` colours the light that comes through the liquid.
 */
export function settle(m: GroundMark, up: number, reach: number, through?: THREE.Color) {
  const o = m.parent!;
  inv.copy(o.quaternion).invert();
  m.quaternion.copy(inv).multiply(FLAT);
  m.position.set(0, m.userData.y - up / o.scale.y, 0).applyQuaternion(inv);
  const k = Math.max(0, 1 - Math.abs(up) / reach);
  m.material.opacity = k * k;
  m.visible = k > 0.02;
  if (through) m.material.color.set("#ffffff").lerp(through, 0.6);
}

/* ---------- reagent bottles ---------- */

/** Smooth normals for a model that has none, but a crisp edge where two faces meet at more than about 40°. */
function crease(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.attributes.position;
  const idx = g.index ? Array.from(g.index.array) : Array.from({ length: pos.count }, (_, i) => i);
  const place = new Map<string, number>();
  const spot = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 2e5)},${Math.round(pos.getY(i) * 2e5)},${Math.round(pos.getZ(i) * 2e5)}`;
    if (!place.has(k)) place.set(k, place.size);
    spot[i] = place.get(k)!;
  }
  const faces = idx.length / 3;
  const area = new Float32Array(faces * 3); // face normal × area
  const at: number[][] = Array.from({ length: place.size }, () => []);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let f = 0; f < faces; f++) {
    a.fromBufferAttribute(pos, idx[f * 3]);
    b.fromBufferAttribute(pos, idx[f * 3 + 1]).sub(a);
    c.fromBufferAttribute(pos, idx[f * 3 + 2]).sub(a);
    b.cross(c).toArray(area, f * 3);
    if (b.lengthSq() > 0) for (let k = 0; k < 3; k++) at[spot[idx[f * 3 + k]]].push(f);
  }
  const uv = g.attributes.uv;
  const made = new Map<string, number>();
  const P: number[] = [];
  const N: number[] = [];
  const U: number[] = [];
  const I: number[] = [];
  for (let f = 0; f < faces; f++) {
    const [x, y, z] = [area[f * 3], area[f * 3 + 1], area[f * 3 + 2]];
    const l = Math.hypot(x, y, z);
    if (!l) continue;
    for (let k = 0; k < 3; k++) {
      const v = idx[f * 3 + k];
      a.set(0, 0, 0);
      for (const q of at[spot[v]]) {
        const [u, w, t] = [area[q * 3], area[q * 3 + 1], area[q * 3 + 2]];
        if (u * x + w * y + t * z > 0.76 * l * Math.hypot(u, w, t)) a.add(b.set(u, w, t));
      }
      a.normalize();
      const key = `${v},${Math.round(a.x * 50)},${Math.round(a.y * 50)},${Math.round(a.z * 50)}`;
      let n = made.get(key);
      if (n === undefined) {
        made.set(key, (n = P.length / 3));
        P.push(pos.getX(v), pos.getY(v), pos.getZ(v));
        N.push(a.x, a.y, a.z);
        if (uv) U.push(uv.getX(v), uv.getY(v));
      }
      I.push(n);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  if (uv) out.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
  out.setIndex(I);
  return out;
}

/**
 * Give a reagent bottle model its real materials: clear and amber glass drawn as two walls with the
 * liquid between, translucent HDPE and LDPE, ribbed caps. `root` is what is moved about the lab.
 */
export function dressBottle(model: THREE.Object3D, root: THREE.Object3D) {
  const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  model.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as (typeof meshes)[number]);
  });
  const seen = new Set<THREE.Material>(); // parts of a model can share a material
  for (const o of meshes) {
    const m = o.material;
    if (!m || Array.isArray(m)) continue;
    // The models were written with screen colours where light values belong, which washed them out.
    if (!m.map && !seen.has(m)) m.color.convertSRGBToLinear();
    seen.add(m);
    if (m.name === "liquid" || m.name === "paraffin_oil") {
      // The model's liquid is an open tube: give it a floor, a surface and a meniscus.
      o.geometry.computeBoundingBox();
      const { min, max } = o.geometry.boundingBox!;
      const R = max.x;
      o.geometry.dispose();
      o.geometry = liquidGeometry({ r: () => R, y0: min.y, y1: max.y, climb: 0.0016, edge: 0.003, floor: 0.003, floorM: 0.002, seg: 32 });
      m.side = THREE.FrontSide;
      m.flatShading = false;
      asLiquid(m);
      pane(o, root, LIQUID);
      continue;
    }
    if (!o.geometry.attributes.normal || m.flatShading) {
      const g = crease(o.geometry);
      o.geometry.dispose();
      o.geometry = g;
      m.flatShading = false;
      m.needsUpdate = true;
    }
    if (m.name === "pp_cap") asRibbedCap(m);
    else if (/glass|pet_clear/.test(m.name)) {
      const amber = m.name === "amber_glass";
      m.opacity = amber ? 0.8 : 0.07;
      m.roughness = 0.05;
      m.side = THREE.FrontSide;
      asGlass(m, amber ? { edgeColor: "#4a2408", edge: 0.9, shine: 1.5 } : {});
      pane(o, root, NEAR_WALL);
      if (amber) continue; // its far wall cannot be told apart through the near one
      const back = m.clone();
      back.side = THREE.BackSide;
      back.polygonOffset = true; // its base lies exactly on the shelf
      back.polygonOffsetFactor = -1;
      back.polygonOffsetUnits = -4;
      asGlass(back);
      o.parent!.add(pane(new THREE.Mesh(o.geometry, back), root, FAR_WALL));
      const far = o.parent!.children[o.parent!.children.length - 1];
      far.position.copy(o.position);
      far.quaternion.copy(o.quaternion);
      far.scale.copy(o.scale);
    } else if (m.transparent) {
      // HDPE and LDPE: milky, the level inside showing faintly.
      m.side = THREE.FrontSide;
      m.opacity = m.name === "hdpe_natural" ? 0.84 : Math.min(m.opacity, 0.72);
      m.roughness = 0.42;
      asGlass(m, { edgeColor: "#e9ebe6", edge: 0.8, shine: 0.8 });
      pane(o, root, NEAR_WALL);
    }
  }
}
