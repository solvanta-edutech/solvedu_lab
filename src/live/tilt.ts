/**
 * The liquid in a tipped vessel, from its shape.
 *
 * A vessel is a solid of revolution about its local y axis: a stack of discs of radius r(y) from
 * y0 to y1, with its pouring lip at the rim. It is tipped by `theta` about the z axis, top towards
 * −x, so the lip at (−mouthR, y1) is the lowest point of the rim and the side that pours.
 *
 * Gravity keeps the liquid's surface level. In the vessel's own frame that surface is the plane
 * x·sinθ + y·cosθ = c, and c is whatever holds the vessel's volume beneath it. Each disc's share
 * is a circular segment, which has a closed form, so the volume below a plane is a short sum and
 * the level follows by bisection.
 *
 * Liquid leaves over the lip once the surface rises above it. Its flow is that of a weir:
 * Q = Cd·(2/3)·√(2g)·b·h^1.5, with h the head of liquid over the lip and b the width of the
 * lip that is under water. In real metres this gives about 2 cm³/s from a gently tipped test
 * tube and 20 cm³/s or more from a beaker, as on a real bench.
 */

export interface Profile {
  /** Inner radius at height y (vessel units). */
  r: (y: number) => number;
  /** Bottom and top of the inside. */
  y0: number;
  y1: number;
  /** Inner radius of the mouth, where it pours. */
  mouthR: number;
}

const SLICES = 40;

/** Area of a disc of radius r on the side x ≤ d of the line x = d. */
function segment(r: number, d: number): number {
  if (d >= r) return Math.PI * r * r;
  if (d <= -r) return 0;
  return r * r * Math.acos(-d / r) + d * Math.sqrt(r * r - d * d);
}

/** Volume of the vessel below the level plane x·sinθ + y·cosθ = c. */
export function volumeBelow(p: Profile, theta: number, c: number): number {
  const s = Math.sin(theta);
  const co = Math.cos(theta);
  const dy = (p.y1 - p.y0) / SLICES;
  let v = 0;
  for (let i = 0; i < SLICES; i++) {
    const y = p.y0 + (i + 0.5) * dy;
    const r = p.r(y);
    if (Math.abs(s) < 1e-9) {
      // Upright: the level is a height; count the part of this slice below it.
      const top = co > 0 ? c / co : Infinity;
      v += Math.PI * r * r * Math.max(0, Math.min(dy, top - (y - dy / 2)));
      continue;
    }
    // x ≤ (c − y·cosθ)/sinθ when sinθ > 0
    const d = (c - y * co) / s;
    v += (s > 0 ? segment(r, d) : Math.PI * r * r - segment(r, d)) * dy;
  }
  return v;
}

/** Range of c over the inside of the vessel at this tilt. */
function cRange(p: Profile, theta: number): [number, number] {
  const s = Math.sin(theta);
  const co = Math.cos(theta);
  let lo = Infinity;
  let hi = -Infinity;
  for (const y of [p.y0, p.y1]) {
    for (const x of [-p.r(y), p.r(y)]) {
      const c = x * s + y * co;
      lo = Math.min(lo, c);
      hi = Math.max(hi, c);
    }
  }
  // widest point of a bulging profile (a conical flask's body)
  for (let i = 0; i <= 16; i++) {
    const y = p.y0 + ((p.y1 - p.y0) * i) / 16;
    const r = p.r(y);
    lo = Math.min(lo, -r * Math.abs(s) + y * co);
    hi = Math.max(hi, r * Math.abs(s) + y * co);
  }
  return [lo, hi];
}

/** The level c that holds `vol` (vessel units³). Saturates at the top when it would not fit. */
export function levelFor(p: Profile, theta: number, vol: number): number {
  let [lo, hi] = cRange(p, theta);
  if (!(vol > 0)) return lo;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (volumeBelow(p, theta, mid) < vol) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** The level plane's height at the pouring lip. */
export function lipLevel(p: Profile, theta: number): number {
  return -p.mouthR * Math.sin(theta) + p.y1 * Math.cos(theta);
}

/** Head of liquid over the lip (vessel units, measured straight up), 0 when it isn't pouring. */
export function headOverLip(p: Profile, theta: number, vol: number): number {
  return Math.max(0, levelFor(p, theta, vol) - lipLevel(p, theta));
}

/** The least tilt (radians) at which this volume starts to run over the lip. */
export function onsetTilt(p: Profile, vol: number): number {
  if (!(vol > 0)) return Math.PI / 2;
  let lo = 0;
  let hi = 1.75;
  if (headOverLip(p, lo, vol) > 0) return 0; // brim full
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2;
    if (headOverLip(p, mid, vol) > 0) hi = mid;
    else lo = mid;
  }
  return hi;
}

const G = 9.81;
const CD = 0.6; // discharge coefficient of a sharp-crested lip

/**
 * Pour rate in cm³/s for a profile in real metres holding `volMl`, tipped to theta. The width of
 * lip under water is the chord of the mouth at half the head's depth.
 */
export function weirRateMlS(p: Profile, theta: number, volMl: number): number {
  const h = Math.min(headOverLip(p, theta, volMl * 1e-6), 2 * p.mouthR);
  if (!(h > 0)) return 0;
  const half = h / 2;
  const b = 2 * Math.sqrt(Math.max(0, p.mouthR * p.mouthR - (p.mouthR - half) * (p.mouthR - half)));
  return CD * (2 / 3) * Math.sqrt(2 * G) * b * Math.pow(h, 1.5) * 1e6;
}

/** A straight-sided vessel. */
export function cylinder(r: number, y0: number, y1: number, mouthR = r): Profile {
  return { r: () => r, y0, y1, mouthR };
}
