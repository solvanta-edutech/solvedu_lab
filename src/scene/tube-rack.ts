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
    // Stage 4B: a clear acrylic two-tier rack (top plate with rimmed holes, a base with shallow
    // recesses, end plates with handle cut-outs). The tubes, their places and behaviour are unchanged.
    const acrylic = new THREE.MeshStandardMaterial({ color: "#dfeef8", transparent: true, opacity: 0.22, roughness: 0.08, metalness: 0, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.2 });
    const edge = new THREE.MeshStandardMaterial({ color: "#cfe3f1", transparent: true, opacity: 0.55, roughness: 0.1, depthWrite: false });
    const glass = new THREE.MeshStandardMaterial({ color: "#d6ecff", transparent: true, opacity: 0.28, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false });
    const w = SPACING * TUBES + 0.02;
    const D = 0.06;
    const plate = (y: number) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(w, 0.005, D), acrylic);
      p.position.y = y;
      p.renderOrder = 3;
      this.group.add(p);
      for (const sz of [-1, 1]) {
        const e = new THREE.Mesh(new THREE.BoxGeometry(w, 0.005, 0.0015), edge);
        e.position.set(0, y, (sz * D) / 2);
        this.group.add(e);
      }
    };
    plate(0.004);
    plate(0.076);
    for (const sx of [-1, 1]) {
      const end = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.085, D), acrylic);
      end.position.set((sx * w) / 2, 0.0425, 0);
      end.renderOrder = 3;
      this.group.add(end);
      // handle cut-out, seen by its polished edge
      const slot = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0012, 6, 20), edge);
      slot.scale.set(1, 0.55, 1);
      slot.rotation.y = Math.PI / 2;
      slot.position.set((sx * w) / 2, 0.055, 0);
      this.group.add(slot);
    }
    for (let k = 0; k < TUBES; k++) {
      const x = (k - (TUBES - 1) / 2) * SPACING;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(TUBE_R + 0.002, 0.0011, 6, 20), edge);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, 0.0788, 0);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(TUBE_R + 0.001, TUBE_R + 0.001, 0.0015, 16), edge);
      cup.position.set(x, 0.0068, 0);
      this.group.add(ring, cup);
    }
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
