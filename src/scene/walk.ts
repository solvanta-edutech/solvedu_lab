/**
 * First-person walking: WASD / arrow keys on a computer, an on-screen joystick on a phone,
 * drag to look around, and tap-to-go glides that route through doorways.
 */
import * as THREE from "three";
import { findPath, move, type Rect } from "./collide";
import { EYE, PLAYER_R, roomAt, type RoomId } from "./layout";

const WALK_SPEED = 1.6; // m/s, a calm walking pace
const TURN_SPEED = 1.8; // rad/s with the arrow keys
const LOOK_SENS = 0.0042; // rad per pixel dragged

export class Walker {
  x = 0;
  z = -4.2;
  yaw = 0; // 0 = facing −z
  pitch = -0.12;
  /** Joystick input, −1..1 (x = strafe right, y = forward). */
  stick = { x: 0, y: 0 };
  private keys = new Set<string>();
  private route: { x: number; z: number }[] = [];
  private finalYaw: number | null = null;
  private onArrive: (() => void) | null = null;
  enabled = false;

  constructor(private colliders: Rect[]) {
    window.addEventListener("keydown", (e) => {
      if (!this.enabled || (e.target as HTMLElement)?.closest?.("input, textarea, select")) return;
      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
        this.keys.add(k);
        this.cancelGlide();
        e.preventDefault();
      }
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener("blur", () => this.keys.clear());
  }

  get room(): RoomId | undefined {
    return roomAt(this.x, this.z)?.id;
  }

  get gliding() {
    return this.route.length > 0;
  }

  look(dxPx: number, dyPx: number) {
    this.yaw -= dxPx * LOOK_SENS;
    this.pitch = Math.max(-1.2, Math.min(0.9, this.pitch - dyPx * LOOK_SENS));
  }

  cancelGlide() {
    this.route = [];
    this.finalYaw = null;
    this.onArrive = null;
  }

  /**
   * Glide to (x, z) along a walkable route (round benches, through doorways).
   * `yaw` (optional) is the direction to face on arrival. Returns false if unreachable.
   */
  glideTo(x: number, z: number, yaw?: number, onArrive?: () => void): boolean {
    const path = findPath(this.x, this.z, x, z, PLAYER_R, this.colliders);
    if (!path) return false;
    this.route = path;
    this.finalYaw = yaw ?? null;
    this.onArrive = onArrive ?? null;
    return true;
  }

  update(dt: number, camera: THREE.PerspectiveCamera) {
    // Keyboard and joystick
    const k = this.keys;
    let fwd = this.stick.y + (k.has("w") || k.has("arrowup") ? 1 : 0) - (k.has("s") || k.has("arrowdown") ? 1 : 0);
    const strafe = this.stick.x + (k.has("d") ? 1 : 0) - (k.has("a") ? 1 : 0);
    this.yaw += ((k.has("arrowleft") ? 1 : 0) - (k.has("arrowright") ? 1 : 0)) * TURN_SPEED * dt;
    fwd = Math.max(-1, Math.min(1, fwd));
    if (fwd || strafe) {
      this.cancelGlide();
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      const dx = (-sin * fwd + cos * strafe) * WALK_SPEED * dt;
      const dz = (-cos * fwd - sin * strafe) * WALK_SPEED * dt;
      [this.x, this.z] = move(this.x, this.z, dx, dz, PLAYER_R, this.colliders);
    } else if (this.route.length) {
      const p = this.route[0];
      const dx = p.x - this.x;
      const dz = p.z - this.z;
      const dist = Math.hypot(dx, dz);
      const speed = WALK_SPEED * 2.6;
      // Turn to face the way we are going (or the final direction on the last leg)
      const wantYaw = dist > 0.25 ? Math.atan2(-dx, -dz) : (this.finalYaw ?? this.yaw);
      this.yaw += angleDiff(wantYaw, this.yaw) * Math.min(1, dt * 5);
      if (dist < 0.05) {
        this.route.shift();
        if (!this.route.length) {
          if (this.finalYaw !== null) this.yaw = this.finalYaw;
          const done = this.onArrive;
          this.cancelGlide();
          done?.();
        }
      } else {
        const step = Math.min(dist, speed * dt);
        const [nx, nz] = move(this.x, this.z, (dx / dist) * step, (dz / dist) * step, PLAYER_R, this.colliders);
        if (Math.hypot(nx - this.x, nz - this.z) < step * 0.2) {
          // Stuck on furniture: skip this waypoint rather than freeze
          this.route.shift();
          if (!this.route.length) this.cancelGlide();
        }
        this.x = nx;
        this.z = nz;
      }
    } else if (this.finalYaw !== null) {
      this.yaw = this.finalYaw;
      this.finalYaw = null;
    }
    camera.position.set(this.x, EYE, this.z);
    const dir = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    camera.lookAt(camera.position.clone().add(dir));
  }
}

function angleDiff(a: number, b: number) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
