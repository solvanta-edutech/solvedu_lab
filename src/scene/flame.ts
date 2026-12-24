/**
 * Flames and the pop of burning hydrogen, drawn on one upright card that turns to the camera:
 * two triangles, soft edges, and a flicker worked out in the shader.
 *
 * The flicker is a shader uniform, which the still-frame watcher in stage.ts cannot see. Whatever
 * owns the flame also changes its scale each frame, and that keeps the picture live.
 */
import * as THREE from "three";

const VERT = /* glsl */ `
varying vec2 vP;
void main() {
  // x in flame radii, y in flame heights; the card is wider and taller than the flame for its glow and haze.
  vP = vec2((uv.x * 2.0 - 1.0) * 1.7, uv.y * 1.55 - 0.05);
  vec3 c = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 up = (modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  float sx = length((modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
  vec3 side = normalize(cross(up, -c)) * sx;
  gl_Position = projectionMatrix * vec4(c + side * position.x * 1.7 + up * (position.y * 1.55 - 0.05 * HEIGHT), 1.0);
}`;

const FRAG = /* glsl */ `
uniform float uT;
varying vec2 vP;
float wave(float y) { return sin(uT * 13.0 - y * 7.0) * 0.6 + sin(uT * 21.0 - y * 11.0 + 1.7) * 0.4; }
void main() {
  float y = vP.y;
  float x = vP.x + wave(y) * 0.07 * max(y, 0.0) * SWAY;
  float in01 = step(0.0, y);
  float top = clamp(1.0 - y, 0.0, 1.0);
  vec3 col = vec3(0.0);
  float a = 0.0;
#ifdef BLUE
  // Outer cone: a thin violet-blue mantle, brighter where the eye looks along it.
  float w = sqrt(top) * (0.9 + 0.45 * y);
  float d = abs(x) / max(w, 0.02);
  float body = (1.0 - smoothstep(0.62, 1.05, d)) * smoothstep(0.0, 0.3, top) * in01;
  float rim = smoothstep(0.25, 0.8, d);
  col = mix(vec3(0.24, 0.36, 0.98), vec3(0.46, 0.44, 1.0), clamp(y, 0.0, 1.0));
  a = body * mix(0.3, 0.52, rim) * mix(1.0, 0.7, y);
  // Inner cone of unburnt gas: a soft blue-green skin, brightest at its rounded tip, round a darker middle.
  float h = 0.52 + 0.015 * wave(0.0);
  float yh = clamp(y / h, 0.0, 1.0);
  float wi = 0.76 * pow(1.0 - yh, 0.8);
  float di = abs(x) - wi;
  float skin = (di < 0.0 ? exp(-di * di * 34.0) : exp(-di * di * 120.0)) * in01 * (1.0 - smoothstep(h * 0.94, h * 1.1, y));
  skin *= 0.55 + 0.45 * yh;
  float inside = (1.0 - smoothstep(-0.1, 0.05, di)) * step(y, h) * in01;
  col = mix(col, vec3(0.2, 0.46, 0.96), inside * 0.6);
  a = max(a, inside * 0.45);
  col = mix(col, vec3(0.52, 0.86, 1.0), skin);
  a = max(a, skin * 0.88);
#else
  // A small wood flame: blue at the foot, white-yellow heart, orange tip.
  float w = pow(top, 0.75) * (0.55 + 1.5 * y * (1.0 - 0.35 * y));
  float d = abs(x) / max(w, 0.02);
  float body = (1.0 - smoothstep(0.45, 1.0, d)) * smoothstep(0.0, 0.18, top) * in01;
  float heart = (1.0 - smoothstep(0.1, 0.8, d)) * smoothstep(0.05, 0.3, y) * (1.0 - smoothstep(0.45, 0.95, y));
  col = mix(vec3(1.0, 0.72, 0.22), vec3(1.0, 0.45, 0.1), smoothstep(0.45, 1.0, y));
  col = mix(vec3(0.3, 0.45, 1.0), col, smoothstep(0.0, 0.2, y));
  col = mix(col, vec3(1.0, 0.96, 0.78), heart);
  a = body * mix(0.55, 0.95, heart);
#endif
  // A little light spills round it, and hot air wavers above.
  float glow = exp(-x * x * 1.6) * smoothstep(-0.05, 0.25, y) * (1.0 - smoothstep(0.7, 1.4, y)) * 0.09;
  float haze = (0.5 + 0.5 * sin(x * 5.0 + sin(uT * 9.0 - y * 9.0) * 1.6)) * smoothstep(0.8, 1.05, y) * (1.0 - smoothstep(1.1, 1.5, y)) * (1.0 - smoothstep(0.3, 1.1, abs(x))) * 0.05;
  vec3 light = col * a + GLOW * glow + vec3(haze);
  // Mostly adds light, and still shows against a pale wall. Colours here are screen colours already.
  gl_FragColor = vec4(light, a * 0.72 + haze * 0.5);
}`;

/** A flame standing on its own origin, `r` in radius and `h` tall. */
export function makeFlame(kind: "burner" | "wood", r: number, h: number): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const blue = kind === "burner";
  const geo = new THREE.PlaneGeometry(r * 2, h);
  geo.translate(0, h / 2, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 } },
    defines: { HEIGHT: h.toFixed(5), SWAY: blue ? "1.0" : "2.2", GLOW: blue ? "vec3(0.3, 0.45, 1.0)" : "vec3(1.0, 0.6, 0.2)", ...(blue ? { BLUE: "" } : {}) },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false; // the card is drawn a little larger than its geometry
  m.onBeforeRender = () => void (mat.uniforms.uT.value = (performance.now() / 1000) % 600);
  return m;
}

/** The flash of a pop test: a pale ball of light with a soft edge. Its size and opacity are the caller's. */
export function makePop(): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.3, "rgba(255,240,196,.95)");
  grad.addColorStop(0.55, "rgba(255,186,92,.6)");
  grad.addColorStop(0.78, "rgba(120,160,255,.28)");
  grad.addColorStop(1, "rgba(90,130,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
  s.renderOrder = 5;
  s.raycast = () => {}; // light cannot be tapped
  return s;
}
