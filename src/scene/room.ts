// v0.2 lab room: glass partition, neighbouring lab, timber cabinets, fume cupboard,
// safety station, write-up zone and plants. Design cues from award-winning real labs.
// Objects tagged with userData.info are clickable and explain themselves.

import * as THREE from "three";

export type InfoKey = "eyewash" | "extinguisher" | "blanket" | "firstaid" | "exit" | "fume" | "notebook";

function labelTex(text: string, bg: string, fg: string, w = 256, h = 96) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d")!;
  x.fillStyle = bg;
  x.fillRect(0, 0, w, h);
  x.fillStyle = fg;
  x.font = `bold ${Math.round(h * 0.34)}px system-ui, sans-serif`;
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(text, w / 2, h / 2 + 2, w - 16);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function box(w: number, h: number, d: number, color: string, opts: THREE.MeshStandardMaterialParameters = {}) {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...opts }));
}

function sign(w: number, h: number, text: string, bg: string, fg: string, texW = 256) {
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: labelTex(text, bg, fg, texW, 96) }));
}

/** Builds the room around the bench and returns the clickable safety/info objects. */
export function buildRoom(sc: THREE.Scene, oldWall: THREE.Object3D): THREE.Object3D[] {
  const info: THREE.Object3D[] = [];
  sc.background = new THREE.Color("#dfe9f2");
  oldWall.visible = false; // replaced by a glass partition (visible science)

  const glassMat = new THREE.MeshStandardMaterial({ color: "#cfe8ff", transparent: true, opacity: 0.16, roughness: 0.05, depthWrite: false });
  const lower = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.8), new THREE.MeshStandardMaterial({ color: "#eef1f4" }));
  lower.position.set(0, 0.55, -1.81);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.9), glassMat);
  glass.position.set(0, 2.9, -1.8);
  const header = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.2), new THREE.MeshStandardMaterial({ color: "#c9a272", roughness: 0.85 }));
  header.position.set(0, 5.45, -1.8);
  sc.add(lower, glass, header);
  for (let x = -7; x <= 7.01; x += 1.75) {
    const m = box(0.05, 2.9, 0.05, "#8a9aa8", { metalness: 0.4 });
    m.position.set(x, 2.9, -1.79);
    sc.add(m);
  }
  const sill = box(14, 0.06, 0.08, "#8a9aa8");
  sill.position.set(0, 1.45, -1.79);
  const brand = sign(2.4, 0.45, "EduLabs · Open Lab", "#c9a272", "#2b1d0e", 512);
  brand.position.set(0, 4.75, -1.78);
  sc.add(sill, brand);

  // Neighbouring lab seen through the glass (open-plan, daylit)
  const floor2 = new THREE.Mesh(new THREE.PlaneGeometry(14, 6), new THREE.MeshStandardMaterial({ color: "#d9dee3" }));
  floor2.rotation.x = -Math.PI / 2;
  floor2.position.set(0, -0.3, -4.8);
  const farWall = new THREE.Mesh(new THREE.PlaneGeometry(14, 7), new THREE.MeshStandardMaterial({ color: "#f3f1ec" }));
  farWall.position.set(0, 3, -7.8);
  sc.add(floor2, farWall);
  for (const x of [-4.5, -1.5, 1.5, 4.5]) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.6), new THREE.MeshBasicMaterial({ color: "#bfe1ff" }));
    win.position.set(x, 2.3, -7.78);
    const frame = box(2.5, 0.06, 0.06, "#ffffff");
    frame.position.set(x, 2.3, -7.76);
    sc.add(win, frame);
  }
  for (const z of [-4.5, -6.3]) {
    const top = box(9, 0.08, 1.1, "#2f3b44");
    top.position.set(0, 0.95, z);
    const base = box(8.8, 1.2, 1, "#c9a272");
    base.position.set(0, 0.3, z);
    sc.add(top, base);
    for (const x of [-3, 0, 3]) {
      const sh = box(2, 0.05, 0.3, "#c9a272");
      sh.position.set(x, 1.6, z - 0.35);
      sc.add(sh);
    }
  }
  const coat = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.9 });
  const skin = ["#7a4b2a", "#5a3620", "#9a6a44"];
  [[-1.2, -5.1], [1.2, -5.1], [3.0, -6.9], [-3.0, -6.9]].forEach(([x, z], i) => {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.9, 16), coat);
    body.position.set(x, 1.05, z);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), new THREE.MeshStandardMaterial({ color: skin[i % 3] }));
    head.position.set(x, 1.68, z);
    const gog = box(0.24, 0.06, 0.05, "#3aa0ff", { transparent: true, opacity: 0.8 });
    gog.position.set(x, 1.7, z + 0.13);
    sc.add(body, head, gog);
  });
  const sun = new THREE.DirectionalLight("#fff1d6", 0.6);
  sun.position.set(-3, 6, -8);
  sc.add(sun);

  // Timber cabinets under the bench (warm, low-carbon materials)
  const cab = box(7.0, 0.95, 0.05, "#b98a5a", { roughness: 0.9 });
  cab.position.set(0, -0.78, 1.62);
  sc.add(cab);
  for (let x = -3.5 + 7 / 6; x < 3.5; x += 7 / 6) {
    const g = box(0.02, 0.9, 0.06, "#8c6238");
    g.position.set(x, -0.78, 1.63);
    sc.add(g);
  }
  for (let k = 0; k < 6; k++) {
    const hdl = box(0.18, 0.03, 0.04, "#444");
    hdl.position.set(-3.5 + 7 / 12 + (k * 7) / 6, -0.42, 1.66);
    sc.add(hdl);
  }

  // Fume cupboard beside the bench
  const fc = new THREE.Group();
  fc.position.set(3.0, 0, -1.3);
  const steel = "#dfe4e8";
  const sideL = box(0.06, 2.1, 0.9, steel);
  sideL.position.set(-0.52, 1.05, 0);
  const sideR = box(0.06, 2.1, 0.9, steel);
  sideR.position.set(0.52, 1.05, 0);
  const back = box(1.0, 2.1, 0.04, "#c6ced5");
  back.position.set(0, 1.05, -0.43);
  const roof = box(1.1, 0.35, 0.95, steel);
  roof.position.set(0, 2.2, 0);
  const sashMat = glassMat.clone();
  sashMat.opacity = 0.3;
  const sash = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.7), sashMat);
  sash.position.set(0, 1.3, 0.46);
  const sashBar = box(1.02, 0.05, 0.05, "#5d6b77");
  sashBar.position.set(0, 0.95, 0.46);
  const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.06), new THREE.MeshBasicMaterial({ color: "#fffbe0" }));
  lamp.rotation.x = Math.PI / 2;
  lamp.position.set(0, 2.02, 0);
  const fcSign = sign(0.9, 0.2, "FUME CUPBOARD", "#1f2d3a", "#ffffff", 448);
  fcSign.position.set(0, 2.2, 0.48);
  const flask = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.14, 0.28, 16),
    new THREE.MeshStandardMaterial({ color: "#cfe8ff", transparent: true, opacity: 0.5 }),
  );
  flask.position.set(0, 0.14, 0);
  fc.add(sideL, sideR, back, roof, sash, sashBar, lamp, fcSign, flask);
  fc.userData.info = "fume";
  sc.add(fc);
  info.push(fc);

  // Safety station, always in view
  const eye = new THREE.Group();
  eye.position.set(-3.2, 0, -1.35);
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.25, 12), new THREE.MeshStandardMaterial({ color: "#9aa5ad" }));
  ped.position.y = 0.12;
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.08, 0.08, 20), new THREE.MeshStandardMaterial({ color: "#2fae5f" }));
  bowl.position.y = 0.28;
  const eyeSign = sign(0.5, 0.3, "EYEWASH", "#13844a", "#ffffff");
  eyeSign.position.set(0, 1.0, -0.41);
  eye.add(ped, bowl, eyeSign);
  eye.userData.info = "eyewash";

  const ext = new THREE.Group();
  ext.position.set(-2.7, 0, -1.45);
  const extB = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.5, 18), new THREE.MeshStandardMaterial({ color: "#c62828", roughness: 0.4 }));
  extB.position.y = 0.25;
  const extT = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.1, 10), new THREE.MeshStandardMaterial({ color: "#222" }));
  extT.position.y = 0.55;
  ext.add(extB, extT);
  ext.userData.info = "extinguisher";

  const blanket = new THREE.Group();
  blanket.position.set(-2.7, 1.0, -1.76);
  const bBox = box(0.36, 0.4, 0.08, "#d32f2f");
  const bLab = sign(0.32, 0.14, "FIRE BLANKET", "#d32f2f", "#ffffff", 300);
  bLab.position.z = 0.045;
  blanket.add(bBox, bLab);
  blanket.userData.info = "blanket";

  const aid = new THREE.Group();
  aid.position.set(-3.25, 0, -0.55);
  const aBox = box(0.38, 0.24, 0.26, "#13844a");
  aBox.position.y = 0.12;
  const aLab = sign(0.34, 0.14, "+ FIRST AID", "#13844a", "#ffffff", 300);
  aLab.position.set(0, 0.12, 0.135);
  aid.add(aBox, aLab);
  aid.userData.info = "firstaid";

  const exit = new THREE.Group();
  exit.position.set(-3.0, 2.45, -1.72);
  const eBox = box(0.7, 0.25, 0.06, "#0b7a3e");
  const eLab = sign(0.66, 0.21, "EXIT  →", "#0b7a3e", "#ffffff", 300);
  eLab.position.z = 0.035;
  exit.add(eBox, eLab);
  exit.userData.info = "exit";

  sc.add(eye, ext, blanket, aid, exit);
  info.push(eye, ext, blanket, aid, exit);

  // Dry write-up zone right beside the wet bench
  const wz = new THREE.Group();
  wz.position.set(1.75, 0, 0.85);
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.7), new THREE.MeshStandardMaterial({ color: "#e9ecef", roughness: 1 }));
  mat.rotation.x = -Math.PI / 2;
  mat.position.y = 0.003;
  const pL = box(0.28, 0.02, 0.36, "#ffffff");
  pL.position.set(-0.15, 0.012, 0);
  pL.rotation.z = 0.05;
  const pR = box(0.28, 0.02, 0.36, "#ffffff");
  pR.position.set(0.15, 0.012, 0);
  pR.rotation.z = -0.05;
  const spine = box(0.02, 0.025, 0.36, "#123a5c");
  spine.position.set(0, 0.012, 0);
  const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 8), new THREE.MeshStandardMaterial({ color: "#1f6fd6" }));
  pen.rotation.z = Math.PI / 2;
  pen.rotation.y = 0.5;
  pen.position.set(0.38, 0.015, 0.12);
  const wLab = sign(0.6, 0.16, "WRITE-UP ZONE", "#e9ecef", "#123a5c", 400);
  wLab.rotation.x = -Math.PI / 2;
  wLab.position.set(0, 0.004, 0.28);
  wz.add(mat, pL, pR, spine, pen, wLab);
  wz.userData.info = "notebook";
  sc.add(wz);
  info.push(wz);

  // Plants: calm, low-stress spaces
  for (const [x, z] of [[-3.25, 1.25], [3.25, 1.25], [3.25, 0.2]]) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.09, 0.2, 16), new THREE.MeshStandardMaterial({ color: "#b5651d" }));
    pot.position.set(x, 0.1, z);
    sc.add(pot);
    for (let k = 0; k < 5; k++) {
      const lf = new THREE.Mesh(
        new THREE.SphereGeometry(0.1, 10, 8),
        new THREE.MeshStandardMaterial({ color: k % 2 ? "#3f8f4a" : "#56a85f", roughness: 0.8 }),
      );
      lf.position.set(x + Math.cos(k * 1.3) * 0.07, 0.3 + (k % 3) * 0.06, z + Math.sin(k * 1.3) * 0.07);
      lf.scale.set(1, 1.3, 1);
      sc.add(lf);
    }
  }
  return info;
}
