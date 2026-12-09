/**
 * Test-mode marking for titration practicals, in the style of a WASSCE practical
 * marking scheme. Out of 30:
 *
 *   Results table   4  rough titre plus at least two accurate titres, readings at eye level
 *   Concordance     4  the closest pair of accurate titres (0.10 cm³ for full marks)
 *   Accuracy       10  the learner's average against the supervisor's (expected) titre
 *   Averaging       4  the average the learner states, against their own concordant titres
 *   Procedure       4  practical steps carried out (from the session log)
 *   Safety          4  goggles, coat and gloves worn; no safety slips
 *
 * Grade bands follow the WASSCE A1–F9 letters as a guide (percentages are EduLabs' own).
 */
import { summariseTitration, titreOf, type TitrationRow } from "../engine/instruments";

export interface MarkInput {
  rows: TitrationRow[];
  /** Supervisor's titre for the practical (cm³). */
  expected: number;
  /** The average titre the learner writes on hand-in (null if left blank). */
  stated: number | null;
  ppe: { goggles: boolean; coat: boolean; gloves: boolean };
  safetySlips: number;
  stepsDone: number;
  stepsTotal: number;
  minutesUsed: number;
  limitMin: number;
}

export interface MarkLine {
  label: string;
  got: number;
  max: number;
  note: string;
}

export interface MarkResult {
  lines: MarkLine[];
  total: number;
  max: number;
  percent: number;
  grade: string;
  /** The average the marker uses (concordant mean, else the mean of the accurate titres). */
  learnerAverage: number | null;
}

const band = (x: number, steps: [number, number][]) => {
  for (const [limit, marks] of steps) if (x <= limit + 1e-9) return marks;
  return 0;
};

export function gradeFor(percent: number): string {
  const bands: [number, string][] = [[80, "A1"], [70, "B2"], [65, "B3"], [60, "C4"], [55, "C5"], [50, "C6"], [45, "D7"], [40, "E8"]];
  for (const [p, g] of bands) if (percent >= p) return g;
  return "F9";
}

export function markTitration(i: MarkInput): MarkResult {
  const lines: MarkLine[] = [];
  const titres = i.rows.map(titreOf);
  const accurateIdx = i.rows.map((r, k) => (r.rough ? -1 : k)).filter((k) => k >= 0);
  const accurate = accurateIdx.map((k) => titres[k]);
  const hasRough = i.rows.some((r) => r.rough);

  // 1. Results table
  const table = hasRough && accurate.length >= 2 ? 4 : accurate.length >= 2 ? 3 : hasRough && accurate.length === 1 ? 2 : i.rows.length ? 1 : 0;
  lines.push({
    label: "Table of results",
    got: table,
    max: 4,
    note: i.rows.length ? `${i.rows.length} titration${i.rows.length > 1 ? "s" : ""} recorded${hasRough ? " (including a rough one)" : ", no rough titre"}; readings to 2 d.p.` : "No titrations recorded.",
  });

  // 2. Concordance: closest pair of accurate titres
  let spread = Infinity;
  for (let a = 0; a < accurate.length; a++) for (let b = a + 1; b < accurate.length; b++) spread = Math.min(spread, Math.abs(accurate[a] - accurate[b]));
  const conc = Number.isFinite(spread) ? band(spread, [[0.1, 4], [0.2, 3], [0.3, 2], [0.5, 1]]) : 0;
  lines.push({
    label: "Concordance",
    got: conc,
    max: 4,
    note: Number.isFinite(spread) ? `Closest two accurate titres differ by ${spread.toFixed(2)} cm³ (0.10 cm³ or less for full marks).` : "Fewer than two accurate titres.",
  });

  // 3. Accuracy against the supervisor's titre
  const s = summariseTitration(i.rows);
  const avg = s.average ?? (accurate.length ? accurate.reduce((x, y) => x + y, 0) / accurate.length : null);
  const dev = avg === null ? Infinity : Math.abs(avg - i.expected);
  const acc = band(dev, [[0.1, 10], [0.2, 8], [0.3, 6], [0.5, 4], [1.0, 2]]);
  lines.push({
    label: "Accuracy",
    got: acc,
    max: 10,
    note: avg === null ? "No accurate titre to compare." : `Your average ${avg.toFixed(2)} cm³ against the supervisor's ${i.expected.toFixed(2)} cm³ (difference ${dev.toFixed(2)} cm³).`,
  });

  // 4. Averaging: the learner's own stated average
  let avgMarks = 0;
  let avgNote = "No average stated.";
  if (i.stated !== null && Number.isFinite(i.stated)) {
    if (s.average === null) avgNote = `You stated ${i.stated.toFixed(2)} cm³, but you have no two concordant titres to average.`;
    else {
      const d = Math.abs(i.stated - s.average);
      avgMarks = d <= 0.011 ? 4 : d <= 0.05 ? 2 : 0;
      avgNote = `You stated ${i.stated.toFixed(2)} cm³; the average of your concordant titres is ${s.average.toFixed(2)} cm³${avgMarks === 4 ? "." : ". Average only the titres that agree within 0.10 cm³, never the rough one."}`;
    }
  }
  lines.push({ label: "Average titre", got: avgMarks, max: 4, note: avgNote });

  // 5. Procedure
  const proc = i.stepsTotal ? Math.round((4 * i.stepsDone) / i.stepsTotal) : 0;
  lines.push({ label: "Procedure", got: proc, max: 4, note: `${i.stepsDone} of ${i.stepsTotal} steps carried out.` });

  // 6. Safety
  const worn = (["goggles", "coat", "gloves"] as const).filter((k) => i.ppe[k]);
  const safety = (worn.length === 3 ? 2 : worn.length === 2 ? 1 : 0) + (i.safetySlips === 0 ? 2 : i.safetySlips === 1 ? 1 : 0);
  lines.push({
    label: "Safety",
    got: safety,
    max: 4,
    note: `${worn.length === 3 ? "Goggles, coat and gloves worn" : `Missing: ${(["goggles", "coat", "gloves"] as const).filter((k) => !i.ppe[k]).join(", ")}`}; ${i.safetySlips} safety slip${i.safetySlips === 1 ? "" : "s"}.`,
  });

  const total = lines.reduce((x, l) => x + l.got, 0);
  const max = lines.reduce((x, l) => x + l.max, 0);
  const percent = Math.round((100 * total) / max);
  return { lines, total, max, percent, grade: gradeFor(percent), learnerAverage: avg };
}
