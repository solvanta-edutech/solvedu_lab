/**
 * Test-tube rack with five 150 × 16 mm tubes (about 20 cm³ each). Each tube is a working
 * vessel; its liquid column follows the engine (volume, colour, cloudiness). Metres.
 */
import * as THREE from "three";

export const TUBES = 5;
export const TUBE_H = 0.15;
const TUBE_R = 0.008;
export const INNER_R = 0.0072;
const SPACING = 0.04;
/** Area of the bore (m²): 20 cm³ fills about 12 cm of the tube. */
const AREA = Math.PI * INNER_R * INNER_R;

export interface TubeLook {
  volumeMl: number;
  color: string;
  alpha: number;
  /** Packed pellet after centrifuging (drawn at the bottom). */
  pellet?: string | null;
}

export class TubeRack {
  readonly group = new THREE.Group();
  private liquids: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial>[] = [];
  private pellets: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>[] = [];
  private shownH: number[] = [];
  /** One group per tube (glass, hit box, liquid, pellet), so a tube can be lifted out and tipped. */
  readonly slots: THREE.Group[] = [];
  /** Index of the tube the learner is holding (its liquid runs to the brim, clipped at the level by the bench), or −1. */
  held = -1;

  constructor() {
    const wood = new THREE.MeshStandardMaterial({ color: "#d7b98b", roughness: 0.8 });
    const glass = new THREE.MeshStandardMaterial({ color: "#d6ecff", transparent: true, opacity: 0.28, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false });
    const w = SPACING * TUBES + 0.02;
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, 0.012, 0.06), wood);
    base.position.y = 0.006;
    const top = new THREE.Mesh(new THREE.BoxGeometry(w, 0.012, 0.06), wood);
    top.position.y = 0.076;
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.08, 0.05), wood);
      post.position.set((sx * w) / 2, 0.04, 0);
      this.group.add(post);
    }
    this.group.add(base, top);
    const pts = [new THREE.Vector2(0, 0.012), new THREE.Vector2(TUBE_R * 0.9, 0.014), new THREE.Vector2(TUBE_R, 0.02), new THREE.Vector2(TUBE_R, TUBE_H), new THREE.Vector2(TUBE_R + 0.0012, TUBE_H + 0.002)];
    for (let k = 0; k < TUBES; k++) {
      const x = this.tubeX(k);
      const slot = new THREE.Group();
      slot.position.x = x;
      const tube = new THREE.Mesh(new THREE.LatheGeometry(pts, 16), glass);
      // Invisible hit box so a tube is easy to tap
      const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, TUBE_H, 8), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.set(0, TUBE_H / 2, 0);
      hit.userData.tube = k;
      const geo = new THREE.CylinderGeometry(INNER_R, INNER_R, 1, 12);
      geo.translate(0, 0.5, 0);
      const liquid = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: "#dff1ff", transparent: true, opacity: 0.6, depthWrite: false }));
      liquid.position.set(0, 0.015, 0);
      liquid.visible = false;
      const pellet = new THREE.Mesh(new THREE.SphereGeometry(INNER_R * 0.95, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#8ec5f0", roughness: 1 }));
      pellet.position.set(0, 0.022, 0);
      pellet.visible = false;
      this.liquids.push(liquid);
      this.pellets.push(pellet);
      this.shownH.push(0);
      slot.add(tube, hit, liquid, pellet);
      this.slots.push(slot);
      this.group.add(slot);
    }
    this.group.visible = false;
  }

  /** Height of tube k's liquid surface above the rack base, metres (as currently drawn). */
  surfaceY(k: number) {
    return 0.015 + this.shownH[k];
  }

  liquidMaterial(k: number) {
    return this.liquids[k].material;
  }

  tubeX(k: number) {
    return (k - (TUBES - 1) / 2) * SPACING;
  }

  update(dt: number, looks: TubeLook[]) {
    for (let k = 0; k < TUBES; k++) {
      const l = looks[k];
      const want = l ? (l.volumeMl * 1e-6) / AREA : 0;
      this.shownH[k] += (want - this.shownH[k]) * Math.min(1, dt * 6);
      const m = this.liquids[k];
      m.visible = this.shownH[k] > 0.0005;
      m.scale.y = k === this.held ? TUBE_H - 0.015 : Math.max(0.0005, this.shownH[k]);
      if (l) {
        m.material.color.lerp(new THREE.Color(l.color), Math.min(1, dt * 3));
        m.material.opacity = Math.max(0.45, l.alpha);
        this.pellets[k].visible = !!l.pellet && k !== this.held;
        if (l.pellet) this.pellets[k].material.color.set(l.pellet);
      }
    }
  }
}
