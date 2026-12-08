/**
 * Walking collisions on the floor plan (x–z plane, metres). Pure functions, no Three.js,
 * so they are unit-tested. Walls, benches and cupboards are axis-aligned boxes; the
 * learner is a circle. Moves slide along walls instead of stopping dead.
 */

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const rect = (cx: number, cz: number, w: number, d: number): Rect => ({
  minX: cx - w / 2,
  maxX: cx + w / 2,
  minZ: cz - d / 2,
  maxZ: cz + d / 2,
});

/** True when a circle at (x, z) overlaps the box. */
export function hits(x: number, z: number, r: number, b: Rect): boolean {
  const nx = Math.max(b.minX, Math.min(x, b.maxX));
  const nz = Math.max(b.minZ, Math.min(z, b.maxZ));
  return (x - nx) ** 2 + (z - nz) ** 2 < r * r;
}

export function blocked(x: number, z: number, r: number, boxes: Rect[]): boolean {
  return boxes.some((b) => hits(x, z, r, b));
}

/**
 * Move from (x, z) by (dx, dz). Steps are split so a fast move cannot tunnel through a thin
 * wall; each step tries the full move, then each axis alone (sliding).
 */
export function move(x: number, z: number, dx: number, dz: number, r: number, boxes: Rect[]): [number, number] {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (r * 0.5)));
  const sx = dx / steps;
  const sz = dz / steps;
  for (let i = 0; i < steps; i++) {
    if (!blocked(x + sx, z + sz, r, boxes)) {
      x += sx;
      z += sz;
    } else if (!blocked(x + sx, z, r, boxes)) {
      x += sx;
    } else if (!blocked(x, z + sz, r, boxes)) {
      z += sz;
    } else {
      break;
    }
  }
  return [x, z];
}

/**
 * A wall along x (constant z) or z (constant x) with door gaps, as boxes.
 * `from`..`to` is the wall's extent; each gap is [start, end] along the wall.
 */
export function wall(axis: "x" | "z", at: number, from: number, to: number, gaps: [number, number][] = [], thick = 0.12): Rect[] {
  const cuts = [...gaps].sort((a, b) => a[0] - b[0]);
  const out: Rect[] = [];
  let start = from;
  for (const [g0, g1] of [...cuts, [to, to] as [number, number]]) {
    if (g0 > start + 1e-6) {
      out.push(
        axis === "x"
          ? { minX: start, maxX: g0, minZ: at - thick / 2, maxZ: at + thick / 2 }
          : { minX: at - thick / 2, maxX: at + thick / 2, minZ: start, maxZ: g0 },
      );
    }
    start = Math.max(start, g1);
  }
  return out;
}

/** True when a circle can travel straight from a to b without touching a box. */
export function clearLine(ax: number, az: number, bx: number, bz: number, r: number, boxes: Rect[]): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.08));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (blocked(ax + (bx - ax) * t, az + (bz - az) * t, r, boxes)) return false;
  }
  return true;
}

/**
 * Shortest walkable route from (ax, az) to (bx, bz) on a grid (A*, 8 directions), then
 * smoothed so the glide takes straight lines where it can. Returns waypoints after the
 * start, or null when the target cannot be reached.
 */
export function findPath(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  r: number,
  boxes: Rect[],
  bounds = { minX: -15, maxX: 15, minZ: -7, maxZ: 13 },
  cell = 0.2,
): { x: number; z: number }[] | null {
  if (blocked(bx, bz, r, boxes)) return null;
  if (clearLine(ax, az, bx, bz, r, boxes)) return [{ x: bx, z: bz }];
  const W = Math.round((bounds.maxX - bounds.minX) / cell);
  const H = Math.round((bounds.maxZ - bounds.minZ) / cell);
  const ix = (x: number) => Math.round((x - bounds.minX) / cell);
  const iz = (z: number) => Math.round((z - bounds.minZ) / cell);
  const wx = (i: number) => bounds.minX + i * cell;
  const wz = (j: number) => bounds.minZ + j * cell;
  const free = new Map<number, boolean>();
  const isFree = (i: number, j: number) => {
    const k = j * W + i;
    let f = free.get(k);
    if (f === undefined) {
      f = i >= 0 && j >= 0 && i <= W && j <= H && !blocked(wx(i), wz(j), r, boxes);
      free.set(k, f);
    }
    return f;
  };
  // Snap start/goal to the nearest free cell
  const snap = (x: number, z: number): [number, number] | null => {
    const i0 = ix(x);
    const j0 = iz(z);
    for (let rad = 0; rad < 4; rad++) {
      for (let di = -rad; di <= rad; di++) for (let dj = -rad; dj <= rad; dj++) if (isFree(i0 + di, j0 + dj)) return [i0 + di, j0 + dj];
    }
    return null;
  };
  const s = snap(ax, az);
  const g = snap(bx, bz);
  if (!s || !g) return null;
  const key = (i: number, j: number) => j * (W + 1) + i;
  const gScore = new Map<number, number>([[key(...s), 0]]);
  const came = new Map<number, number>();
  const h = (i: number, j: number) => Math.hypot(i - g[0], j - g[1]);
  // Small binary heap
  const heap: [number, number, number][] = [[h(...s), s[0], s[1]]];
  const push = (n: [number, number, number]) => {
    heap.push(n);
    let c = heap.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (heap[p][0] <= heap[c][0]) break;
      [heap[p], heap[c]] = [heap[c], heap[p]];
      c = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let c = 0;
      for (;;) {
        const l = 2 * c + 1;
        const rr = l + 1;
        let m = c;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (rr < heap.length && heap[rr][0] < heap[m][0]) m = rr;
        if (m === c) break;
        [heap[m], heap[c]] = [heap[c], heap[m]];
        c = m;
      }
    }
    return top;
  };
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  let found = false;
  let guard = 0;
  while (heap.length && guard++ < 60000) {
    const [, i, j] = pop();
    if (i === g[0] && j === g[1]) {
      found = true;
      break;
    }
    const gc = gScore.get(key(i, j))!;
    for (const [di, dj] of dirs) {
      const ni = i + di;
      const nj = j + dj;
      if (!isFree(ni, nj)) continue;
      if (di && dj && (!isFree(i + di, j) || !isFree(i, j + dj))) continue; // no corner cutting
      const ng = gc + (di && dj ? Math.SQRT2 : 1);
      const k = key(ni, nj);
      if (ng < (gScore.get(k) ?? Infinity)) {
        gScore.set(k, ng);
        came.set(k, key(i, j));
        push([ng + h(ni, nj), ni, nj]);
      }
    }
  }
  if (!found) return null;
  const cells: { x: number; z: number }[] = [];
  let k = key(...g);
  while (k !== key(...s)) {
    cells.push({ x: wx(k % (W + 1)), z: wz(Math.floor(k / (W + 1))) });
    k = came.get(k)!;
  }
  cells.reverse();
  cells[cells.length - 1] = { x: bx, z: bz };
  // Smooth: from each point, jump to the furthest point still in clear line of sight
  const out: { x: number; z: number }[] = [];
  let cx = ax;
  let cz = az;
  let idx = 0;
  while (idx < cells.length) {
    let far = idx;
    for (let t = cells.length - 1; t > idx; t--) {
      if (clearLine(cx, cz, cells[t].x, cells[t].z, r * 0.95, boxes)) {
        far = t;
        break;
      }
    }
    out.push(cells[far]);
    cx = cells[far].x;
    cz = cells[far].z;
    idx = far + 1;
  }
  return out;
}
