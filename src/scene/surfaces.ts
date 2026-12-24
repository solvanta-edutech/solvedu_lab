/**
 * What the room and its furniture are made of: textures worked out in code (each made once, when
 * first asked for, and shared), softened edges that catch the light, and baked shade where things meet.
 *
 * Textures are plain pixel arrays rather than canvases: quicker to fill, and they work without a DOM.
 * Colour maps are near-neutral, so a material's `color` still decides the hue.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/* ================================================================== textures */

const cache = new Map<string, THREE.DataTexture>();
type Bytes = Uint8Array;

/** `slant` is how many samples (anisotropy) it is worth where seen edge-on: most for floors and worktops. */
function texture(name: string, w: number, h: number, srgb: boolean, fill: (px: Bytes) => void, slant = 1): THREE.DataTexture {
  const old = cache.get(name);
  if (old) return old;
  const px = new Uint8Array(w * h * 4);
  fill(px);
  const t = new THREE.DataTexture(px, w, h, THREE.RGBAFormat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = slant;
  t.needsUpdate = true;
  cache.set(name, t);
  return t;
}

/** A repeatable random, so the lab looks the same every time. */
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Smooth noise (0..1) that tiles, with `cx` by `cy` bumps across the picture. */
function noise(w: number, h: number, cx: number, cy: number, seed: number): Float32Array {
  const r = random(seed);
  const grid = Float32Array.from({ length: cx * cy }, r);
  const col0 = new Uint16Array(w);
  const col1 = new Uint16Array(w);
  const fx = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const g = (x / w) * cx;
    const i = Math.floor(g);
    const f = g - i;
    col0[x] = i;
    col1[x] = (i + 1) % cx;
    fx[x] = f * f * (3 - 2 * f);
  }
  const out = new Float32Array(w * h);
  for (let y = 0, k = 0; y < h; y++) {
    const g = (y / h) * cy;
    const j = Math.floor(g);
    const f = g - j;
    const fy = f * f * (3 - 2 * f);
    const a = j * cx;
    const b = ((j + 1) % cy) * cx;
    for (let x = 0; x < w; x++, k++) {
      const p = grid[a + col0[x]] + (grid[a + col1[x]] - grid[a + col0[x]]) * fx[x];
      const q = grid[b + col0[x]] + (grid[b + col1[x]] - grid[b + col0[x]]) * fx[x];
      out[k] = p + (q - p) * fy;
    }
  }
  return out;
}

const grey = (px: Bytes, k: number, v: number) => {
  px[k] = px[k + 1] = px[k + 2] = v < 0 ? 0 : v > 255 ? 255 : v;
  px[k + 3] = 255;
};

/** Fill a picture with greys worked out pixel by pixel, writing each in one go. */
function greys(px: Bytes, w: number, h: number, at: (x: number, y: number, i: number) => number) {
  const out = new Uint32Array(px.buffer);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) out[i] = 0xff000000 | ((at(x, y, i) & 255) * 0x010101);
}

/** Fine even grain, 0..1, to be laid twice each way over a 512 picture. */
function grain(seed: number): Float32Array {
  const r = random(seed);
  return Float32Array.from({ length: 65536 }, r);
}
const twice = (x: number, y: number) => (y & 255) * 256 + (x & 255);

/** Small chips of a lighter or darker grey, scattered over a picture. */
function chips(px: Bytes, w: number, h: number, n: number, size: number, tones: number[], seed: number) {
  const r = random(seed);
  for (let i = 0; i < n; i++) {
    const x0 = Math.floor(r() * w);
    const y0 = Math.floor(r() * h);
    const sx = 1 + Math.floor(r() * size);
    const sy = 1 + Math.floor(r() * size);
    const tone = tones[Math.floor(r() * tones.length)];
    const a = 0.35 + r() * 0.65;
    for (let y = 0; y < sy; y++)
      for (let x = 0; x < sx; x++) {
        const k = (((y0 + y) % h) * w + ((x0 + x) % w)) * 4;
        grey(px, k, px[k] + (tone - px[k]) * a);
      }
  }
}

/** Phenolic/epoxy worktop: a dense, slightly clouded resin with fine speckle. Mean about 0.4 (linear). */
export const resin = () =>
  texture("resin", 512, 512, true, (px) => {
    const cloud = noise(128, 128, 7, 7, 3);
    const fine = grain(5);
    greys(px, 512, 512, (x, y) => 156 + cloud[(y >> 2) * 128 + (x >> 2)] * 16 + fine[twice(x, y)] * 14);
    chips(px, 512, 512, 3000, 2, [240, 220, 112, 100], 17);
    chips(px, 512, 512, 160, 3, [240, 215], 18);
  }, 4);

/** How shiny a smooth surface is from place to place: wiped, not perfectly even. Used as a roughness map. */
export const sheen = () => {
  const t = texture("sheen", 256, 256, false, (px) => {
    const a = noise(256, 256, 4, 4, 21);
    const b = noise(256, 256, 11, 11, 22);
    greys(px, 256, 256, (_x, _y, i) => 170 + a[i] * 52 + b[i] * 30);
  });
  t.repeat.set(0.4, 0.4); // broader than the picture it goes with, so the two never repeat together
  return t;
};

/** Painted panel: the fine stipple a roller leaves, lit from above, and one panel joint per tile. */
export const paint = () =>
  texture("paint", 512, 512, true, (px) => {
    // The stipple repeats twice each way across the picture; the joint does not.
    const dab = noise(256, 256, 88, 88, 31);
    greys(px, 512, 512, (x, y) => {
      if (x < 2) return 176; // the joint: a dark gap with a soft lip on each side
      const i = twice(x, y);
      const v = 248 + (dab[i] - dab[(i + 256) & 65535]) * 8;
      return x < 6 ? v - (6 - x) * 5 : x > 508 ? 254 : v;
    });
  }, 2);

/** Seamless epoxy floor: resin with small flakes in it. */
export const epoxy = () =>
  texture("epoxy", 512, 512, true, (px) => {
    // No large clouds: the picture repeats every metre or so, and across a room they would show as a grid.
    const fine = grain(43);
    greys(px, 512, 512, (x, y) => 224 + fine[twice(x, y)] * 9);
    chips(px, 512, 512, 5200, 3, [250, 246, 196, 184, 205], 44);
  }, 4);

const TILES = 4;
const TILES_PX = 256;
const TILE_PX = TILES_PX / TILES;

/** Glazed white tiles (4 by 4 in the picture) with pale grey grout. */
export const tiles = () =>
  texture("tiles", TILES_PX, TILES_PX, true, (px) => {
    const r = random(51);
    const tint = Float32Array.from({ length: TILES * TILES }, () => 240 + r() * 9);
    greys(px, TILES_PX, TILES_PX, (x, y) => {
      const u = x % TILE_PX;
      const v = y % TILE_PX;
      const d = Math.min(u, v, TILE_PX - 1 - u, TILE_PX - 1 - v);
      return d < 1 ? 198 : d < 2 ? 228 : tint[((y / TILE_PX) | 0) * TILES + ((x / TILE_PX) | 0)];
    });
  }, 4);

/** The same tiles' relief: rounded edges down to the grout, each tile set a hair out of true. */
export const tileRelief = () =>
  texture("tileRelief", TILES_PX, TILES_PX, false, (px) => {
    const N = TILES_PX;
    const r = random(52);
    const lean = Float32Array.from({ length: TILES * TILES * 2 }, () => (r() - 0.5) * 0.05);
    const wave = noise(N, N, 14, 14, 53);
    const slope = (d: number) => (d < 1 ? 0 : d < 5 ? (5 - d) * 0.08 : 0);
    for (let y = 0, k = 0, i = 0; y < N; y++)
      for (let x = 0; x < N; x++, k += 4, i++) {
        const u = x % TILE_PX;
        const v = y % TILE_PX;
        const n = (((y / TILE_PX) | 0) * TILES + ((x / TILE_PX) | 0)) * 2;
        const wx = wave[y * N + ((x + 1) & (N - 1))] - wave[i];
        const wy = wave[((y + 1) & (N - 1)) * N + x] - wave[i];
        const nx = lean[n] - wx * 0.3 - slope(u) + slope(TILE_PX - 1 - u);
        const ny = lean[n + 1] - wy * 0.3 - slope(v) + slope(TILE_PX - 1 - v);
        const l = 127 / Math.sqrt(nx * nx + ny * ny + 1);
        px[k] = 128 + nx * l;
        px[k + 1] = 128 + ny * l;
        px[k + 2] = 128 + l;
        px[k + 3] = 255;
      }
  });

/** The part of the wood picture that is face grain; the plies of a cut edge fill the top of it. */
const GRAIN = 0.8;

/** Beech-faced ply: face grain running along u, with the cut edge's plies in the top fifth. */
export const beech = () =>
  texture("beech", 1024, 256, true, (px) => {
    const W = 1024;
    const H = 256;
    const line = noise(W, H, 5, 64, 61);
    const fibre = noise(W / 2, H, 12, 128, 62); // its two halves are alike, which nobody will see
    const put = (k: number, m: number) => {
      px[k] = Math.min(255, 219 * m);
      px[k + 1] = Math.min(255, 188 * m);
      px[k + 2] = Math.min(255, 148 * m);
      px[k + 3] = 255;
    };
    const edge = Math.floor(H * GRAIN);
    for (let y = 0, i = 0; y < H; y++)
      for (let x = 0; x < W; x++, i++) {
        if (y < edge) put(i * 4, 0.91 + line[i] * 0.1 + fibre[y * 512 + (x & 511)] * 0.07);
        else {
          // Five plies: end grain and long grain turn about, with a thin dark glue line between.
          const p = ((y - edge) / (H - edge)) * 5;
          const f = p - Math.floor(p);
          put(i * 4, (Math.floor(p) % 2 ? 0.74 : 0.97) + fibre[y * 512 + (x & 511)] * 0.08 - (f < 0.12 ? 0.16 : 0));
        }
      }
    // Beech's short dark flecks.
    const r = random(64);
    for (let n = 0; n < 2600; n++) {
      const x0 = Math.floor(r() * W);
      const y = Math.floor(r() * edge);
      const len = 4 + Math.floor(r() * 10);
      const m = 0.86 + r() * 0.07;
      for (let x = 0; x < len; x++) {
        const k = (y * W + ((x0 + x) % W)) * 4;
        px[k] *= m;
        px[k + 1] *= m;
        px[k + 2] *= m;
      }
    }
  }, 4);

/** Brushed stainless: fine lines along u. Both the colour and the roughness of the metal. */
export const brushed = () =>
  texture("brushed", 256, 256, false, (px) => {
    const a = noise(256, 256, 3, 256, 71);
    const b = noise(256, 256, 9, 128, 72);
    greys(px, 256, 256, (_x, _y, i) => 196 + a[i] * 40 + b[i] * 18);
  });

/* ================================================================== geometry */

/** Planar UVs from position, so one tiling texture lines up across separate pieces. */
export function worldUV(g: THREE.BufferGeometry, scale: number) {
  const pos = g.getAttribute("position");
  const nor = g.getAttribute("normal");
  const uv = g.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const nz = Math.abs(nor.getZ(i));
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (ny >= nx && ny >= nz) uv.setXY(i, x / scale, z / scale);
    else if (nx >= nz) uv.setXY(i, z / scale, y / scale);
    else uv.setXY(i, x / scale, y / scale);
  }
  uv.needsUpdate = true;
  return g;
}

/**
 * A box of the same outside size with its edges taken off by `c`. It has no more corners than a plain
 * box: the narrow edge faces borrow the flat faces' normals, so they shade as if rounded.
 * `sidesOnly` leaves out the top and bottom, for a slab that has a hole in it.
 */
export function bevelBox(w: number, h: number, d: number, c: number, sidesOnly = false): THREE.BufferGeometry {
  const half = [w / 2, h / 2, d / 2];
  c = Math.min(c, half[0], half[1], half[2]);
  const pos: number[] = [];
  const nor: number[] = [];
  // Three vertices at each of the eight corners, one lying in each face that meets there.
  for (let o = 0; o < 8; o++)
    for (let a = 0; a < 3; a++)
      for (let k = 0; k < 3; k++) {
        const s = o & (1 << k) ? 1 : -1;
        pos.push(s * (half[k] - (k === a ? 0 : c)));
        nor.push(k === a ? s : 0);
      }
  const index: number[] = [];
  const tri = (i: number, j: number, k: number) => {
    // Wind it to face outwards, whichever way round it was named.
    const p = (n: number) => new THREE.Vector3().fromArray(pos, n * 3);
    const n = p(j).sub(p(i)).cross(p(k).sub(p(i)));
    if (n.dot(p(i).add(p(j)).add(p(k))) < 0) index.push(i, k, j);
    else index.push(i, j, k);
  };
  const quad = (i: number, j: number, k: number, l: number) => {
    tri(i, j, k);
    tri(i, k, l);
  };
  for (let a = 0; a < 3; a++) {
    const p = 1 << ((a + 1) % 3);
    const q = 1 << ((a + 2) % 3);
    if (a !== 1 || !sidesOnly) for (const s of [0, 1 << a]) quad(s * 3 + a, (s | p) * 3 + a, (s | p | q) * 3 + a, (s | q) * 3 + a);
    // The four edges running along this axis.
    for (const e of [0, p, q, p | q]) quad(e * 3 + ((a + 1) % 3), e * 3 + ((a + 2) % 3), (e | (1 << a)) * 3 + ((a + 2) % 3), (e | (1 << a)) * 3 + ((a + 1) % 3));
  }
  for (let o = 0; o < 8; o++) tri(o * 3, o * 3 + 1, o * 3 + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(48), 2));
  g.setIndex(index);
  return g;
}

/** A bevelled box centred at (x, y, z), textured by position at `scale` units per picture. */
export function block(w: number, h: number, d: number, x: number, y: number, z: number, c: number, scale = 1) {
  return worldUV(bevelBox(w, h, d, c).translate(x, y, z), scale);
}

/**
 * A ply board: length along x, thickness along y. Its faces show the grain and its edges the plies.
 * `long` is the length one wood picture covers; `shift` starts each board at a different place in it.
 */
export function plyBoard(len: number, thick: number, depth: number, c: number, long: number, shift: number) {
  const g = bevelBox(len, thick, depth, c);
  const pos = g.getAttribute("position");
  const nor = g.getAttribute("normal");
  const uv = g.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) {
    const face = Math.abs(nor.getY(i)) > 0.5;
    const along = Math.abs(nor.getX(i)) > 0.5 ? pos.getZ(i) : pos.getX(i);
    const v = face ? 0.02 + (GRAIN - 0.04) * (pos.getZ(i) / depth + 0.5) : GRAIN + 0.01 + (0.98 - GRAIN) * (pos.getY(i) / thick + 0.5);
    uv.setXY(i, along / long + shift, v);
  }
  return g;
}

/** Merge pieces that share a material into one mesh, and let the pieces go. */
export function joined(parts: THREE.BufferGeometry[], m: THREE.Material): THREE.Mesh {
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return new THREE.Mesh(g, m);
}

/* ================================================================== baked shade */

type V3 = [number, number, number];

/**
 * Soft shade where surfaces meet, laid just proud of them: strips that are darkest (or, for daylight
 * and lamp glow, brightest) along one edge and fade to nothing. All of them draw in one call, with no texture.
 */
export class Shade {
  private pos: number[] = [];
  private col: number[] = [];
  private index: number[] = [];

  /**
   * One strip. `from` is a point on the dark edge, `along` runs down that edge and `out` across to
   * where it has faded. `flare` widens the far edge at both ends, so strips round a box meet at its corners.
   */
  strip(from: V3, along: V3, out: V3, strength: number, flare = 0, light = false) {
    const n = this.pos.length / 3;
    const len = Math.hypot(...along);
    const tone = light ? 1 : 0.004;
    // Three steps are enough to look like a curve.
    for (const [t, k] of [
      [0, 1],
      [0.3, 0.45],
      [1, 0],
    ])
      for (const e of [0, 1]) {
        const a = e + ((e ? 1 : -1) * flare * t) / len;
        for (let i = 0; i < 3; i++) this.pos.push(from[i] + along[i] * a + out[i] * t);
        this.col.push(tone, tone * (light ? 1 : 1.4), tone * (light ? 1 : 1.9), strength * k);
      }
    for (const r of [0, 2]) this.index.push(n + r, n + r + 1, n + r + 3, n + r, n + r + 3, n + r + 2);
  }

  /** An evenly shaded rectangle (the floor right under something). */
  flat(from: V3, a: V3, b: V3, strength: number) {
    const n = this.pos.length / 3;
    for (const [s, t] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      for (let i = 0; i < 3; i++) this.pos.push(from[i] + a[i] * s + b[i] * t);
      this.col.push(0.004, 0.0056, 0.0076, strength);
    }
    this.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }

  /** Strips on the floor (or a worktop) at height `y`, all round a rectangle. */
  around(x0: number, x1: number, z0: number, z1: number, y: number, reach: number, strength: number, light = false) {
    this.strip([x0, y, z1], [x1 - x0, 0, 0], [0, 0, reach], strength, reach, light);
    this.strip([x0, y, z0], [x1 - x0, 0, 0], [0, 0, -reach], strength, reach, light);
    this.strip([x1, y, z0], [0, 0, z1 - z0], [reach, 0, 0], strength, reach, light);
    this.strip([x0, y, z0], [0, 0, z1 - z0], [-reach, 0, 0], strength, reach, light);
  }

  mesh(name: string): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 4));
    g.setIndex(this.index);
    const m = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
    );
    m.name = name;
    m.renderOrder = -1; // on the solid things, behind every piece of glass
    m.raycast = () => undefined; // a tap goes to what is shaded, not to the shade
    m.matrixAutoUpdate = false;
    return m;
  }
}
