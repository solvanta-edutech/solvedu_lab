/**
 * Fewer things to draw, with nothing taken away.
 *
 *  - `fuseStill` draws parts that never move, change or go away as one mesh for each kind of surface.
 *    The parts themselves stay where they are for tapping and measuring; they are only not drawn.
 *  - `RoomSight` leaves out the contents of a room whose doorways and glass are out of view.
 */
import * as THREE from "three";
import { DOORS, DOOR_HEAD, PARTITION, ROOF, ROOMS, WINDOWS, roomAt, type RoomId } from "./layout";

/* ---------- joining still parts ---------- */

/** Parts that are drawn by a joined copy are on this layer: rays look at it, the camera does not. */
export const TAP_ONLY = 5;

type Plain = THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;

/** What must match for two parts to be one. A plain paint may differ in colour: that goes into the corners of the mesh. */
function kind(o: THREE.Mesh, m: Plain): string {
  const own = m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile || m.vertexColors || Object.values(m).some((v) => (v as THREE.Texture)?.isTexture);
  const s = m as THREE.MeshStandardMaterial;
  const look = own ? [m.uuid] : [m.type, m.side, m.fog, m.toneMapped, s.roughness, s.metalness, s.flatShading, s.emissive?.getHex(), s.emissiveIntensity, s.envMapIntensity, m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits];
  return [own ? "own" : "paint", o.castShadow, o.receiveShadow, o.renderOrder, ...look].join("|");
}

/** Can this part be drawn by a joined copy? Solid, one surface, shown, and not one of many. */
function plain(o: THREE.Object3D): o is THREE.Mesh<THREE.BufferGeometry, Plain> {
  const o3 = o as THREE.Mesh;
  if (!o3.isMesh || (o3 as THREE.InstancedMesh).isInstancedMesh || (o3 as THREE.SkinnedMesh).isSkinnedMesh || Array.isArray(o3.material)) return false;
  const m = o3.material as Plain;
  const g = o3.geometry;
  return (
    ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as THREE.MeshBasicMaterial).isMeshBasicMaterial) &&
    m.visible && !m.transparent && !m.wireframe && !m.clippingPlanes && o3.layers.mask === 1 &&
    !!g.attributes.position && !!g.attributes.normal && !g.attributes.color && !Object.keys(g.morphAttributes).length && g.drawRange.count === Infinity
  );
}

/**
 * Draw the still parts found in `from` as joined meshes in `into`. Everything in `from` must stay as it
 * is for good (shown, unmoved, its materials unchanged). `skip` names what is not still.
 */
export function fuseStill(into: THREE.Object3D, from: THREE.Object3D[], skip: (o: THREE.Object3D) => boolean = () => false) {
  into.updateWorldMatrix(true, true);
  const home = into.matrixWorld.clone().invert();
  const sets = new Map<string, THREE.Mesh<THREE.BufferGeometry, Plain>[]>();
  const look = (o: THREE.Object3D) => {
    if (!o.visible || skip(o)) return;
    if (plain(o)) {
      const k = kind(o, o.material);
      const list = sets.get(k);
      if (list) list.push(o);
      else sets.set(k, [o]);
    }
    o.children.forEach(look);
  };
  from.forEach(look);
  for (const [k, list] of sets) {
    if (list.length < 2) continue;
    const mesh = join(list, home, k.startsWith("paint"));
    mesh.name = "still";
    mesh.userData.shadowed = true;
    [mesh.castShadow, mesh.receiveShadow, mesh.renderOrder] = [list[0].castShadow, list[0].receiveShadow, list[0].renderOrder];
    mesh.raycast = () => {};
    mesh.matrixAutoUpdate = false;
    into.add(mesh);
    for (const o of list) o.layers.set(TAP_ONLY);
  }
}

function join(list: THREE.Mesh<THREE.BufferGeometry, Plain>[], home: THREE.Matrix4, paint: boolean) {
  let verts = 0;
  let corners = 0;
  const uv = !paint && list.every((o) => o.geometry.attributes.uv);
  for (const { geometry: g } of list) {
    verts += g.attributes.position.count;
    corners += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(verts * 3);
  const nor = new Float32Array(verts * 3);
  const col = paint ? new Float32Array(verts * 3) : null;
  const uvs = uv ? new Float32Array(verts * 2) : null;
  const idx = verts > 65535 ? new Uint32Array(corners) : new Uint16Array(corners);
  const at = new THREE.Matrix4();
  const turn = new THREE.Matrix3();
  const v = new THREE.Vector3();
  let base = 0;
  let n = 0;
  for (const o of list) {
    const g = o.geometry;
    const { position, normal } = g.attributes;
    at.multiplyMatrices(home, o.matrixWorld);
    turn.getNormalMatrix(at);
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(at).toArray(pos, (base + i) * 3);
      v.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize().toArray(nor, (base + i) * 3);
      if (col) o.material.color.toArray(col, (base + i) * 3);
      if (uvs) uvs.set([g.attributes.uv.getX(i), g.attributes.uv.getY(i)], (base + i) * 2);
    }
    const mirrored = at.determinant() < 0;
    const count = g.index ? g.index.count : position.count;
    for (let i = 0; i < count; i++) {
      const j = mirrored ? i - (i % 3) + 2 - (i % 3) : i;
      idx[n++] = base + (g.index ? g.index.getX(j) : j);
    }
    base += position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  if (col) g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  if (uvs) g.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  let m = list[0].material as Plain;
  if (paint) {
    m = m.clone() as Plain;
    m.color.set("#ffffff");
    m.vertexColors = true;
  }
  return new THREE.Mesh(g, m);
}

/* ---------- many of the same thing ---------- */

/** Split one instanced mesh into a few by place, so that those behind the learner are not drawn. */
export function splitByPlace(inst: THREE.InstancedMesh, cell: number): THREE.InstancedMesh[] {
  const m = new THREE.Matrix4();
  const sets = new Map<string, THREE.Matrix4[]>();
  for (let i = 0; i < inst.count; i++) {
    inst.getMatrixAt(i, m);
    const k = `${Math.floor(m.elements[12] / cell)},${Math.floor(m.elements[14] / cell)}`;
    sets.set(k, [...(sets.get(k) ?? []), m.clone()]);
  }
  return [...sets.values()].map((list) => {
    const part = new THREE.InstancedMesh(inst.geometry, inst.material, list.length);
    list.forEach((x, i) => part.setMatrixAt(i, x));
    part.name = inst.name;
    part.userData = { ...inst.userData };
    [part.castShadow, part.receiveShadow, part.renderOrder] = [inst.castShadow, inst.receiveShadow, inst.renderOrder];
    part.computeBoundingSphere();
    return part;
  });
}

/* ---------- rooms out of sight ---------- */

/** Openings between the main lab and each side room, a little larger than they are. */
const OPENINGS: Record<Exclude<RoomId, "lab">, THREE.Box3[]> = { stockroom: [], store: [], instruments: [] };
{
  const wide = 0.35;
  const add = (axis: "x" | "z", at: number, from: number, to: number, y0: number, y1: number) => {
    const room = axis === "x" ? "instruments" : at < 0 ? "stockroom" : "store";
    const b = axis === "x" ? new THREE.Box3(new THREE.Vector3(from, y0, at), new THREE.Vector3(to, y1, at)) : new THREE.Box3(new THREE.Vector3(at, y0, from), new THREE.Vector3(at, y1, to));
    OPENINGS[room].push(b.expandByScalar(wide));
  };
  for (const d of DOORS) if (d.open) add(d.axis, d.at, d.from, d.to, 0, DOOR_HEAD);
  for (const w of WINDOWS) if (w.interior) add(w.axis, w.at, w.from, w.to, w.sill, w.head);
  add(PARTITION.axis, PARTITION.at, PARTITION.from, PARTITION.to, 0, ROOF); // glass from wall to wall
}

export class RoomSight {
  private readonly things: Record<RoomId, THREE.Object3D[]> = { lab: [], stockroom: [], store: [], instruments: [] };
  private readonly view = new THREE.Frustum();
  private readonly m = new THREE.Matrix4();
  private readonly put: THREE.Object3D[] = [];

  /** `o` stands wholly in one room and may be left out when that room cannot be seen. Returns false if it does not. */
  add(o: THREE.Object3D, box = new THREE.Box3().setFromObject(o)): boolean {
    const r = ROOMS.find((q) => box.min.x >= q.minX - 0.01 && box.max.x <= q.maxX + 0.01 && box.min.z >= q.minZ - 0.01 && box.max.z <= q.maxZ + 0.01);
    if (!r || box.isEmpty()) return false;
    this.things[r.id].push(o);
    return true;
  }

  /** The rooms that can be seen from here. All of them, if the camera is in none (in a wall, outside). */
  seen(camera: THREE.Camera): Set<RoomId> {
    const e = camera.matrixWorld.elements;
    const here = e[13] > 0 && e[13] < ROOF ? roomAt(e[12], e[14])?.id : undefined;
    const out = new Set<RoomId>(here ? [here] : ROOMS.map((r) => r.id));
    if (!here) return out;
    this.view.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const open = (r: Exclude<RoomId, "lab">) => OPENINGS[r].some((b) => this.view.intersectsBox(b));
    // Every side room opens on the main lab only.
    if (here !== "lab") {
      if (!open(here)) return out;
      out.add("lab");
    }
    for (const r of ["stockroom", "store", "instruments"] as const) if (r !== here && open(r)) out.add(r);
    return out;
  }

  /** Leave out what cannot be seen, until `back()`. */
  away(camera: THREE.Camera) {
    this.back();
    const seen = this.seen(camera);
    for (const r of ROOMS)
      if (!seen.has(r.id))
        for (const o of this.things[r.id])
          if (o.visible) {
            o.visible = false;
            this.put.push(o);
          }
  }

  back() {
    for (const o of this.put) o.visible = true;
    this.put.length = 0;
  }
}
