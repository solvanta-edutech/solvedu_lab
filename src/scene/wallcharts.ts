/** The printed charts on the lab's walls, drawn large enough to read from the bench. */
import * as THREE from "three";

const FONT = "system-ui, -apple-system, Segoe UI, sans-serif";

export function chartTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const SYMBOLS =
  "H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og".split(" ");

/** Row (1–7, or 8–9 for the two rows underneath) and group (1–18) of an element in the 18-column table. */
export function placeInTable(z: number): [row: number, col: number] {
  if (z === 1) return [1, 1];
  if (z === 2) return [1, 18];
  if (z >= 57 && z <= 71) return [8, z - 57 + 3];
  if (z >= 89 && z <= 103) return [9, z - 89 + 3];
  const starts = [3, 11, 19, 37, 55, 87];
  const r = starts.filter((s) => z >= s).length;
  const i = z - starts[r - 1];
  if (r <= 2) return [r + 1, i < 2 ? i + 1 : i + 11];
  if (r <= 4) return [r + 1, i + 1];
  return [r + 1, i < 2 ? i + 1 : i - 13]; // the f block has been lifted out
}

const KINDS: [tint: string, name: string, test: (z: number, row: number, col: number) => boolean][] = [
  ["#c9dcf2", "Lanthanoids and actinoids", (_z, r) => r >= 8],
  ["#cfeccb", "Non-metals", (z) => [1, 6, 7, 8, 15, 16, 34].includes(z)],
  ["#f6ec9d", "Halogens", (z, _r, c) => c === 17 && z < 117],
  ["#dfd0f0", "Noble gases", (z, _r, c) => c === 18 && z < 118],
  ["#f9c9bd", "Group 1 metals", (_z, _r, c) => c === 1],
  ["#fbdcae", "Group 2 metals", (_z, _r, c) => c === 2],
  ["#cde9ea", "Metalloids", (z) => [5, 14, 32, 33, 51, 52].includes(z)],
  ["#e6e8ea", "Properties not yet known", (z) => z >= 109 && z !== 112],
  ["#f6d8e4", "Transition metals", (_z, _r, c) => c >= 3 && c <= 12],
  ["#dbe2e8", "Other metals", () => true],
];

/** The periodic table: atomic number and symbol of all 118 elements, in the usual 18 columns. */
export const periodicTable = () =>
  chartTexture(1536, 560, (g) => {
    g.fillStyle = "#fcfdfe";
    g.fillRect(0, 0, 1536, 560);
    g.fillStyle = "#123a5c";
    g.fillRect(0, 0, 1536, 58);
    g.fillStyle = "#ffffff";
    g.font = `700 36px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("PERIODIC TABLE OF THE ELEMENTS", 768, 31);
    const CW = 83;
    const CH = 53;
    const at = (row: number, col: number): [number, number] => [21 + (col - 1) * CW, 68 + (row - 1) * CH + (row >= 8 ? 8 : 0)];
    const cell = (row: number, col: number, tint: string) => {
      const [x, y] = at(row, col);
      g.fillStyle = tint;
      g.fillRect(x + 1.5, y + 1.5, CW - 3, CH - 3);
      g.strokeStyle = "rgba(32,56,76,.38)";
      g.lineWidth = 1.5;
      g.strokeRect(x + 1.5, y + 1.5, CW - 3, CH - 3);
      return [x, y];
    };
    SYMBOLS.forEach((s, i) => {
      const z = i + 1;
      const [row, col] = placeInTable(z);
      const [x, y] = cell(row, col, KINDS.find((k) => k[2](z, row, col))![0]);
      g.fillStyle = "#12283a";
      g.font = `700 29px ${FONT}`;
      g.textAlign = "center";
      g.fillText(s, x + CW / 2 + 5, y + CH / 2 + 5);
      g.font = `600 14px ${FONT}`;
      g.textAlign = "left";
      g.fillText(String(z), x + 6, y + 12);
    });
    g.font = `600 17px ${FONT}`;
    g.textAlign = "center";
    for (const [row, t] of [
      [6, "57–71"],
      [7, "89–103"],
    ] as const) {
      const [x, y] = cell(row, 3, KINDS[0][0]);
      g.fillStyle = "#12283a";
      g.fillText(t, x + CW / 2, y + CH / 2);
    }
    // The key, in the space above the transition metals.
    g.textAlign = "left";
    g.font = `600 17px ${FONT}`;
    KINDS.forEach(([tint, name], i) => {
      const x = 224 + (i % 2) * 330;
      const y = 78 + Math.floor(i / 2) * 29;
      g.fillStyle = tint;
      g.fillRect(x, y, 26, 20);
      g.strokeStyle = "rgba(32,56,76,.38)";
      g.strokeRect(x, y, 26, 20);
      g.fillStyle = "#26404f";
      g.fillText(name, x + 36, y + 11);
    });
    g.strokeStyle = "#9fb2c0";
    g.lineWidth = 5;
    g.strokeRect(2.5, 2.5, 1531, 555);
  });

/** The safety notice beside the shelf. */
export const safetyPoster = () =>
  chartTexture(1024, 724, (g) => {
    g.fillStyle = "#fbfdfe";
    g.fillRect(0, 0, 1024, 724);
    g.fillStyle = "#123a5c";
    g.fillRect(0, 0, 1024, 170);
    g.fillStyle = "#ffffff";
    g.font = `700 78px ${FONT}`;
    g.textAlign = "center";
    g.fillText("LAB SAFETY", 512, 112);
    g.fillStyle = "#1f6fd6";
    g.font = `600 52px ${FONT}`;
    g.fillText("Goggles · Coat · Gloves", 512, 268);
    g.fillStyle = "#26343f";
    g.font = `500 45px ${FONT}`;
    for (const [i, line] of ["Know the hazards before you pour.", "Keep the bench clear.", "Wash spills at once.", "Report every accident."].entries()) g.fillText(line, 512, 370 + i * 80);
    g.strokeStyle = "#b9c9d5";
    g.lineWidth = 8;
    g.strokeRect(4, 4, 1016, 716);
  });
