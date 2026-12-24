/**
 * Building blocks for the equipment models: metals and plastics, turned and rounded shapes, soft
 * rings, and `fuse`, which joins the parts of a model that share a material into one mesh, so a
 * detailed item costs a handful of draw calls and not one for each screw.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export type RP = [number, number];

/* ---------- materials (shared: never change one in place, clone it) ---------- */

/** Metal shows only what it reflects, and the lab's pale walls are dimmer than white: its tint is lifted to look like bright steel. */
function metal(color: string, lift: number, roughness: number) {
  const m = new THREE.MeshStandardMaterial({ metalness: 1, roughness });
  m.color.set(color).multiplyScalar(lift);
  return m;
}
export const STEEL = metal("#cdd2d6", 1.35, 0.3);
export const CHROME = metal("#e6e9ec", 1.45, 0.12);
export const BRASS = metal("#e2c48a", 1.45, 0.3);
/** Brushed steel of small hand tools: duller, so it stays light wherever it is turned. */
export const SATIN = new THREE.MeshStandardMaterial({ color: "#d3d8dc", metalness: 0.62, roughness: 0.4 });
export const CAST = new THREE.MeshStandardMaterial({ color: "#39424a", metalness: 0.15, roughness: 0.48 });
export const RUBBER = new THREE.MeshStandardMaterial({ color: "#1b1d1f", roughness: 0.8 });
export const HOLE = new THREE.MeshStandardMaterial({ color: "#08090a", roughness: 1 });

const plastics = new Map<string, THREE.MeshStandardMaterial>();
/** A moulded plastic; one material for each colour and finish, so parts can be joined. */
export function plastic(color: string, roughness = 0.45) {
  const k = `${color}/${roughness}`;
  let m = plastics.get(k);
  if (!m) plastics.set(k, (m = new THREE.MeshStandardMaterial({ color, roughness })));
  return m;
}

/* ---------- shapes ---------- */

/** A shape turned on a lathe from (radius, height) pairs: sharp corners stay sharp, shallow ones are smoothed. */
export function turnedGeometry(profile: RP[], seg = 24, crease = 0.6): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  profile.forEach(([r, y], i) => {
    pts.push(new THREE.Vector2(r, y));
    if (!i || i === profile.length - 1) return;
    const [pr, py] = profile[i - 1];
    const [nr, ny] = profile[i + 1];
    const turn = Math.atan2(ny - y, nr - r) - Math.atan2(y - py, r - pr);
    if (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > crease) pts.push(new THREE.Vector2(r, y));
  });
  const g = new THREE.LatheGeometry(pts, seg);
  // Doubled corners and points on the axis leave triangles with no area: drop them.
  const p = g.attributes.position;
  const at = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i);
  const from = g.index!.array;
  const keep: number[] = [];
  for (let i = 0; i < from.length; i += 3) {
    const [a, b, c] = [at(from[i]), at(from[i + 1]), at(from[i + 2])];
    if (b.sub(a).cross(c.sub(a)).length() > 1e-14) keep.push(from[i], from[i + 1], from[i + 2]);
  }
  g.setIndex(keep);
  return g;
}

export function turned(profile: RP[], mat: THREE.Material, seg = 24) {
  return new THREE.Mesh(turnedGeometry(profile, seg), mat);
}

/** A box with rounded edges, centred. One step is enough at bench distance. */
export function roundedBox(w: number, h: number, d: number, mat: THREE.Material, r: number, steps = 1) {
  return new THREE.Mesh(new RoundedBoxGeometry(w, h, d, steps, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), mat);
}

/** A straight rod from a to b. */
export function rodBetween(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, seg = 10) {
  const d = b.clone().sub(a);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), seg), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}

/** Ribbed rubber tubing along a curve: every other ring stands a little proud. */
export function ribbedHose(curve: THREE.Curve<THREE.Vector3>, r: number, rings: number, mat: THREE.Material, seg = 8) {
  const g = new THREE.TubeGeometry(curve, rings, r, seg);
  const p = g.attributes.position;
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= rings; i++) {
    curve.getPointAt(i / rings, c);
    for (let j = 0; j <= seg; j++) {
      const k = i * (seg + 1) + j;
      v.fromBufferAttribute(p, k).sub(c).multiplyScalar(i % 2 ? 1.1 : 0.9).add(c);
      p.setXYZ(k, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

/** Move each vertex of a geometry, then work its normals out again. */
export function bend<T extends THREE.BufferGeometry>(g: T, f: (v: THREE.Vector3) => void): T {
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    f(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** A flat ring with a crisp middle that fades out at both edges: reads as light on the bench, not a sticker. */
export function softRing(r: number, core: number, halo: number, seg = 64): THREE.RingGeometry {
  const g = new THREE.RingGeometry(0.5, 1, seg, 5);
  // Rows from the inside out: faint edge, halo, core, core, halo, faint edge.
  const rows = [
    [r - core / 2 - halo, 0],
    [r - core / 2 - halo * 0.12, 0.26],
    [r - core / 2, 1],
    [r + core / 2, 1],
    [r + core / 2 + halo * 0.12, 0.26],
    [r + core / 2 + halo, 0],
  ];
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 4).fill(1);
  for (let j = 0; j < rows.length; j++)
    for (let i = 0; i <= seg; i++) {
      const k = j * (seg + 1) + i;
      const a = (i / seg) * Math.PI * 2;
      p.setXYZ(k, Math.cos(a) * rows[j][0], Math.sin(a) * rows[j][0], 0);
      col[k * 4 + 3] = rows[j][1];
    }
  g.setAttribute("color", new THREE.BufferAttribute(col, 4));
  g.computeBoundingSphere();
  return g;
}

/* ---------- joining ---------- */

/** A part that something else moves, recolours or hides: `fuse` leaves it (and what is in it) alone. */
export function live<T extends THREE.Object3D>(o: T): T {
  o.userData.live = true;
  return o;
}

/** Join every still part of `root` that shares a material into one mesh. */
export function fuse<T extends THREE.Object3D>(root: T): T {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const byMat = new Map<THREE.Material, THREE.Mesh[]>();
  const visit = (o: THREE.Object3D) => {
    if (o !== root && (o.userData.live || !o.visible)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && m !== (root as THREE.Object3D) && !(m as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(m.material) && !m.renderOrder) {
      const list = byMat.get(m.material);
      if (list) list.push(m);
      else byMat.set(m.material, [m]);
    }
    for (const c of o.children) visit(c);
  };
  visit(root);
  for (const [mat, list] of byMat) {
    if (list.length < 2 || list.some((m) => m.children.length)) continue;
    const joined = new THREE.Mesh(joinGeometry(list.map((m) => [m.geometry, inv.clone().multiply(m.matrixWorld)])), mat);
    joined.userData = { ...list[0].userData };
    for (const m of list) {
      m.parent!.remove(m);
      m.geometry.dispose();
    }
    root.add(joined);
  }
  // Groups left with nothing in them
  const empty: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o !== root && !o.children.length && !(o as THREE.Mesh).isMesh && !(o as THREE.Light).isLight && !o.userData.live) empty.push(o);
  });
  for (const o of empty) o.removeFromParent();
  return root;
}

/** One indexed geometry (position, normal, uv) from many, each placed by its matrix. */
export function joinGeometry(list: [THREE.BufferGeometry, THREE.Matrix4][]): THREE.BufferGeometry {
  let nv = 0;
  let ni = 0;
  for (const [g] of list) {
    nv += g.attributes.position.count;
    ni += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(nv * 3);
  const nor = new Float32Array(nv * 3);
  const uv = new Float32Array(nv * 2);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const v = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  let v0 = 0;
  let i0 = 0;
  for (const [g, mx] of list) {
    const { position, normal } = g.attributes;
    const guv = g.attributes.uv;
    nm.getNormalMatrix(mx);
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(mx).toArray(pos, (v0 + i) * 3);
      v.fromBufferAttribute(normal, i).applyMatrix3(nm).normalize().toArray(nor, (v0 + i) * 3);
      if (guv) {
        uv[(v0 + i) * 2] = guv.getX(i);
        uv[(v0 + i) * 2 + 1] = guv.getY(i);
      }
    }
    const n = g.index ? g.index.count : position.count;
    for (let i = 0; i < n; i++) idx[i0 + i] = v0 + (g.index ? g.index.getX(i) : i);
    v0 += position.count;
    i0 += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/** A canvas texture that stays sharp when seen at a slant. */
export function printTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

let grain: THREE.MeshStandardMaterial | null = null;
/** Pale birch, with its grain along v. */
export function wood(): THREE.MeshStandardMaterial {
  return (grain ??= new THREE.MeshStandardMaterial({
    roughness: 0.82,
    map: printTexture(32, 128, (g) => {
      g.fillStyle = "#dcbd88";
      g.fillRect(0, 0, 32, 128);
      for (let i = 0; i < 46; i++) {
        const x = (i * 13.7) % 32;
        g.fillStyle = i % 3 ? `rgba(120,78,34,${0.06 + (i % 5) * 0.025})` : "rgba(255,240,205,.22)";
        g.fillRect(x, (i * 37) % 90, 0.7 + (i % 4) * 0.5, 40 + ((i * 23) % 90));
      }
    }),
  }));
}
