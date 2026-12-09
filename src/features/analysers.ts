/**
 * Phase 3: the clinical and analytical instrument room.
 *
 * Each instrument has: what it does, how it is used, safety points, a few samples to run,
 * and a simulated run that draws a result. Results are TEACHING SIMULATIONS built from
 * textbook reference values and simple models (Beer–Lambert, PCR doubling, RCF formula,
 * regression of a standard curve...), with a little run-to-run noise. They are not real
 * measurements and never a diagnosis.
 */

export interface Sample {
  id: string;
  label: string;
}

export interface Analyser {
  id: string;
  name: string;
  /** Short name for the plate on the bench. */
  plate: string;
  does: string;
  how: string[];
  safety: string[];
  samples: Sample[];
  /** How long the real run takes (shown), and how long the simulated run animates (s). */
  realTime: string;
  animS: number;
  run: (sampleId: string, rand: () => number) => string;
}

/* ---------- small helpers ---------- */
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** Multiply by a factor within ±pct % (run-to-run variation). */
const jitter = (rand: () => number, v: number, pct = 2) => v * (1 + ((rand() * 2 - 1) * pct) / 100);
const fx = (v: number, d = 1) => v.toFixed(d);

interface Row {
  test: string;
  value: number;
  unit: string;
  low: number;
  high: number;
  dp?: number;
}
function report(rows: Row[]): string {
  const body = rows
    .map((r) => {
      const flag = r.value < r.low ? "L" : r.value > r.high ? "H" : "";
      return `<tr class="${flag ? "flag" : ""}"><th>${esc(r.test)}</th><td>${fx(r.value, r.dp ?? 1)}</td><td>${esc(r.unit)}</td><td class="ref">${fx(r.low, r.dp ?? 1)}–${fx(r.high, r.dp ?? 1)}</td><td class="fl">${flag}</td></tr>`;
    })
    .join("");
  return `<table class="an-report"><tr><th>Test</th><th>Result</th><th>Unit</th><th>Reference</th><th></th></tr>${body}</table>`;
}

interface Series {
  points: [number, number][];
  color: string;
  label?: string;
}
/** A small line chart (SVG). */
function lineChart(series: Series[], o: { xLabel: string; yLabel: string; xMax?: number; yMax?: number; yMin?: number; marks?: { x: number; label: string }[]; hLines?: { y: number; label: string }[] }): string {
  const W = 320, H = 170, L = 40, B = 28, T = 8, R = 8;
  const xs = series.flatMap((s) => s.points.map((p) => p[0]));
  const ys = series.flatMap((s) => s.points.map((p) => p[1]));
  const x0 = 0, x1 = o.xMax ?? Math.max(...xs);
  const y0 = o.yMin ?? 0, y1 = o.yMax ?? Math.max(...ys) * 1.1;
  const X = (x: number) => L + ((x - x0) / (x1 - x0)) * (W - L - R);
  const Y = (y: number) => H - B - ((y - y0) / (y1 - y0)) * (H - B - T);
  const paths = series
    .map((s) => `<polyline fill="none" stroke="${s.color}" stroke-width="2" points="${s.points.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join(" ")}"/>`)
    .join("");
  const marks = (o.marks ?? []).map((m) => `<line x1="${X(m.x)}" x2="${X(m.x)}" y1="${T}" y2="${H - B}" stroke="#999" stroke-dasharray="3 3"/><text x="${X(m.x) + 3}" y="${T + 10}" font-size="9" fill="#555">${esc(m.label)}</text>`).join("");
  const hl = (o.hLines ?? []).map((m) => `<line x1="${L}" x2="${W - R}" y1="${Y(m.y)}" y2="${Y(m.y)}" stroke="#c0392b" stroke-dasharray="4 3"/><text x="${W - R - 2}" y="${Y(m.y) - 3}" font-size="9" fill="#c0392b" text-anchor="end">${esc(m.label)}</text>`).join("");
  const legend = series.filter((s) => s.label).map((s, i) => `<text x="${L + 6}" y="${T + 12 + i * 11}" font-size="9" fill="${s.color}">■ ${esc(s.label!)}</text>`).join("");
  return `<svg class="an-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.yLabel)} against ${esc(o.xLabel)}">
    <line x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}" stroke="#444"/><line x1="${L}" y1="${T}" x2="${L}" y2="${H - B}" stroke="#444"/>
    <text x="${(L + W) / 2}" y="${H - 6}" font-size="10" text-anchor="middle">${esc(o.xLabel)}</text>
    <text x="10" y="${(H - B) / 2}" font-size="10" text-anchor="middle" transform="rotate(-90 10 ${(H - B) / 2})">${esc(o.yLabel)}</text>
    <text x="${L - 4}" y="${H - B}" font-size="9" text-anchor="end">${fx(y0, y1 < 5 ? 1 : 0)}</text><text x="${L - 4}" y="${T + 8}" font-size="9" text-anchor="end">${fx(y1, y1 < 5 ? 1 : 0)}</text>
    <text x="${W - R}" y="${H - B + 12}" font-size="9" text-anchor="end">${fx(x1, x1 < 5 ? 1 : 0)}</text>
    ${hl}${marks}${paths}${legend}</svg>`;
}

/** Stick spectrum (mass spec). */
function sticks(peaks: [number, number][], label: string): string {
  const W = 320, H = 170, L = 34, B = 28, T = 10, R = 8;
  const mMax = Math.max(...peaks.map((p) => p[0])) + 6;
  const X = (m: number) => L + (m / mMax) * (W - L - R);
  const Y = (i: number) => H - B - (i / 100) * (H - B - T);
  const bars = peaks.map(([m, i]) => `<line x1="${X(m)}" x2="${X(m)}" y1="${H - B}" y2="${Y(i)}" stroke="#1d5fa8" stroke-width="3"/><text x="${X(m)}" y="${Y(i) - 3}" font-size="9" text-anchor="middle">${m}</text>`).join("");
  return `<svg class="an-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}"><line x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}" stroke="#444"/><line x1="${L}" y1="${T}" x2="${L}" y2="${H - B}" stroke="#444"/>
    <text x="${(L + W) / 2}" y="${H - 6}" font-size="10" text-anchor="middle">m/z</text><text x="10" y="${(H - B) / 2}" font-size="10" text-anchor="middle" transform="rotate(-90 10 ${(H - B) / 2})">Relative abundance / %</text>${bars}</svg>`;
}

/** Scatter (flow cytometry). */
function scatter(clusters: { n: number; cx: number; cy: number; sx: number; sy: number; color: string; label: string }[], rand: () => number): string {
  const W = 300, H = 220, L = 34, B = 28, T = 8, R = 8;
  const X = (x: number) => L + (x / 1000) * (W - L - R);
  const Y = (y: number) => H - B - (y / 1000) * (H - B - T);
  const gauss = () => {
    const u = Math.max(1e-9, rand()), v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const dots = clusters
    .flatMap((c) => Array.from({ length: c.n }, () => `<circle cx="${X(Math.min(990, Math.max(5, c.cx + gauss() * c.sx))).toFixed(1)}" cy="${Y(Math.min(990, Math.max(5, c.cy + gauss() * c.sy))).toFixed(1)}" r="1.6" fill="${c.color}" opacity=".7"/>`))
    .join("");
  const legend = clusters.map((c, i) => `<text x="${W - R - 4}" y="${T + 12 + i * 12}" font-size="10" text-anchor="end" fill="${c.color}">● ${esc(c.label)}</text>`).join("");
  return `<svg class="an-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Side scatter against forward scatter"><line x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}" stroke="#444"/><line x1="${L}" y1="${T}" x2="${L}" y2="${H - B}" stroke="#444"/>
    <text x="${(L + W) / 2}" y="${H - 6}" font-size="10" text-anchor="middle">Forward scatter (cell size)</text><text x="10" y="${(H - B) / 2}" font-size="10" text-anchor="middle" transform="rotate(-90 10 ${(H - B) / 2})">Side scatter (granularity)</text>${dots}${legend}</svg>`;
}

const note = (s: string) => `<p class="an-note">${s}</p>`;

/* ---------- the 15 instruments ---------- */
export const ANALYSERS: Analyser[] = [
  {
    id: "clinchem",
    name: "Clinical chemistry analyser",
    plate: "Clinical chemistry",
    does: "Measures substances in blood serum (glucose, urea, creatinine, liver enzymes, cholesterol) by mixing a tiny volume with reagents and reading the colour change with a photometer (Beer–Lambert law).",
    how: ["Centrifuge the blood and load the serum tube in the sample rack.", "Choose the tests, run the calibrators and quality-control samples first.", "Start the run: the probe pipettes serum and reagent into cuvettes and reads absorbance over time."],
    safety: ["Treat every sample as infectious: gloves, coat, eye protection.", "Keep hands clear of the moving probe.", "Dispose of sample cups and cuvettes as clinical waste."],
    samples: [
      { id: "healthy", label: "Healthy adult (fasting)" },
      { id: "diabetes", label: "Uncontrolled diabetes (fasting)" },
      { id: "kidney", label: "Kidney impairment" },
    ],
    realTime: "about 10 minutes for a panel",
    animS: 4,
    run: (s, r) => {
      const v = {
        healthy: [4.8, 4.6, 82, 24, 4.4],
        diabetes: [11.2, 5.9, 96, 31, 6.1],
        kidney: [5.1, 18.5, 340, 22, 4.9],
      }[s] ?? [4.8, 4.6, 82, 24, 4.4];
      return (
        report([
          { test: "Glucose (fasting)", value: jitter(r, v[0]), unit: "mmol/L", low: 3.9, high: 5.5 },
          { test: "Urea", value: jitter(r, v[1]), unit: "mmol/L", low: 2.5, high: 7.8 },
          { test: "Creatinine", value: jitter(r, v[2]), unit: "µmol/L", low: 60, high: 110, dp: 0 },
          { test: "ALT", value: jitter(r, v[3]), unit: "U/L", low: 7, high: 56, dp: 0 },
          { test: "Total cholesterol", value: jitter(r, v[4]), unit: "mmol/L", low: 0, high: 5.2 },
        ]) + note("Glucose is read at 340 nm: the enzyme reaction makes NADH, and absorbance rises in proportion to the glucose (A = εcl). H and L flag results outside the reference range.")
      );
    },
  },
  {
    id: "haem",
    name: "Haematology analyser",
    plate: "Haematology (FBC)",
    does: "Counts and sizes blood cells for a full blood count: red cells, haemoglobin, white cells and platelets. Cells pass one by one through a small aperture (impedance) and a laser.",
    how: ["Mix the EDTA blood tube gently by inversion (8–10 times).", "Present the open tube to the probe, or load it in the rack.", "The analyser aspirates about 20 µL and reports in about a minute."],
    safety: ["Gloves and coat: blood is a biohazard.", "Never mouth-pipette; recap tubes before mixing.", "Wipe spills with 1% hypochlorite."],
    samples: [
      { id: "normal", label: "Healthy adult" },
      { id: "iron", label: "Iron-deficiency anaemia" },
      { id: "sickle", label: "Sickle cell disease (HbSS)" },
    ],
    realTime: "about 1 minute",
    animS: 3,
    run: (s, r) => {
      const v = {
        normal: [14.5, 5.0, 90, 6.8, 260],
        iron: [9.1, 4.3, 68, 7.4, 420],
        sickle: [7.8, 2.6, 86, 13.5, 450],
      }[s] ?? [14.5, 5.0, 90, 6.8, 260];
      return (
        report([
          { test: "Haemoglobin", value: jitter(r, v[0]), unit: "g/dL", low: 12.0, high: 17.0 },
          { test: "Red cells", value: jitter(r, v[1]), unit: "×10¹²/L", low: 4.2, high: 5.9, dp: 2 },
          { test: "MCV (red cell size)", value: jitter(r, v[2], 1), unit: "fL", low: 80, high: 100, dp: 0 },
          { test: "White cells", value: jitter(r, v[3]), unit: "×10⁹/L", low: 4.0, high: 11.0 },
          { test: "Platelets", value: jitter(r, v[4], 4), unit: "×10⁹/L", low: 150, high: 400, dp: 0 },
        ]) +
        note(
          s === "iron"
            ? "Low haemoglobin with small red cells (low MCV) is the classic pattern of iron deficiency."
            : s === "sickle"
              ? "Severe anaemia with a high white count is common in sickle cell disease; diagnosis needs haemoglobin electrophoresis, not an FBC."
              : "All values are within the reference ranges.",
        )
      );
    },
  },
  {
    id: "bloodgas",
    name: "Blood-gas analyser",
    plate: "Blood gas",
    does: "Measures pH, carbon dioxide and oxygen in arterial blood with electrodes, and calculates bicarbonate. Used in emergencies to judge breathing and acid–base balance.",
    how: ["Collect arterial blood in a heparinised syringe and expel air bubbles.", "Analyse within 15 minutes (or keep on ice).", "Inject into the inlet; results in under 2 minutes."],
    safety: ["Sharps: never recap needles by hand.", "Gloves and eye protection.", "Electrode cartridges contain reagents: follow the disposal label."],
    samples: [
      { id: "normal", label: "Healthy adult" },
      { id: "resp", label: "Respiratory acidosis (CO₂ retention)" },
      { id: "dka", label: "Metabolic acidosis (diabetic ketoacidosis)" },
    ],
    realTime: "under 2 minutes",
    animS: 3,
    run: (s, r) => {
      const v = { normal: [7.4, 5.3, 12.0, 24], resp: [7.25, 8.6, 8.0, 28], dka: [7.12, 2.9, 13.5, 7] }[s] ?? [7.4, 5.3, 12.0, 24];
      const ph = v[0] + (r() - 0.5) * 0.02;
      return (
        report([
          { test: "pH", value: ph, unit: "", low: 7.35, high: 7.45, dp: 2 },
          { test: "pCO₂", value: jitter(r, v[1]), unit: "kPa", low: 4.7, high: 6.0 },
          { test: "pO₂", value: jitter(r, v[2]), unit: "kPa", low: 10.6, high: 13.3 },
          { test: "HCO₃⁻ (calculated)", value: jitter(r, v[3]), unit: "mmol/L", low: 22, high: 26 },
        ]) +
        note(
          s === "resp"
            ? "Low pH with high CO₂: the lungs are not removing CO₂ (CO₂ + H₂O ⇌ H₂CO₃ ⇌ H⁺ + HCO₃⁻). Bicarbonate rises as the kidneys compensate."
            : s === "dka"
              ? "Low pH with low bicarbonate: acids from ketones use up the buffer. Fast breathing lowers CO₂ to compensate."
              : "pH, CO₂ and bicarbonate are balanced: the carbonic acid–bicarbonate buffer at work.",
        )
      );
    },
  },
  {
    id: "massspec",
    name: "Mass spectrometer",
    plate: "Mass spectrometer",
    does: "Ionises molecules, separates the ions by mass-to-charge ratio (m/z) and counts them. The molecular ion gives the relative molecular mass; the fragments show the structure.",
    how: ["Inject a small, pure sample (often from a GC).", "Molecules are ionised (electron impact) and fragment.", "A mass analyser sorts the ions; the detector draws the spectrum."],
    safety: ["High voltage and vacuum: never open covers while running.", "Solvent samples are flammable.", "Hot ion source: let it cool before maintenance."],
    samples: [
      { id: "ethanol", label: "Ethanol, C₂H₅OH (M = 46)" },
      { id: "propanone", label: "Propanone, CH₃COCH₃ (M = 58)" },
    ],
    realTime: "a few seconds per spectrum",
    animS: 3,
    run: (s) =>
      s === "propanone"
        ? sticks([[15, 23], [42, 8], [43, 100], [58, 64]], "Mass spectrum of propanone") +
          note("Molecular ion M⁺ at m/z 58. Base peak 43 is CH₃CO⁺ (loss of CH₃, 15). Abundances are typical textbook values.")
        : sticks([[27, 24], [29, 23], [31, 100], [45, 51], [46, 22]], "Mass spectrum of ethanol") +
          note("Molecular ion M⁺ at m/z 46. Base peak 31 is CH₂OH⁺ (loss of CH₃); 45 is loss of H. Abundances are typical textbook values."),
  },
  {
    id: "hplc",
    name: "Chromatograph (HPLC)",
    plate: "HPLC",
    does: "Separates the substances in a mixture as a liquid is pumped through a packed column. Each substance leaves (elutes) at its own retention time; peak area tells how much is there.",
    how: ["Filter the sample and the mobile phase.", "Inject a few microlitres into the flowing mobile phase.", "The UV detector draws a peak for each substance as it leaves the column."],
    safety: ["Solvents (methanol, acetonitrile) are toxic and flammable: work in good ventilation.", "High pressure lines: check fittings before running.", "Dispose of solvent waste in the labelled container."],
    samples: [
      { id: "tablet", label: "Painkiller tablet extract" },
      { id: "standards", label: "Standard mixture" },
    ],
    realTime: "about 8 minutes",
    animS: 4,
    run: (s, r) => {
      const peaks = s === "tablet" ? [[2.1, 1.0, "Paracetamol"], [3.4, 0.35, "Caffeine"]] : [[2.1, 0.6, "Paracetamol"], [3.4, 0.6, "Caffeine"], [5.2, 0.55, "Aspirin"]];
      const pts: [number, number][] = [];
      for (let t = 0; t <= 8; t += 0.02) {
        let y = 0.01 + (r() - 0.5) * 0.006;
        for (const [rt, h] of peaks) y += (h as number) * Math.exp(-((t - (rt as number)) ** 2) / (2 * 0.06 ** 2));
        pts.push([t, y]);
      }
      return (
        lineChart([{ points: pts, color: "#1d5fa8" }], { xLabel: "Time / min", yLabel: "UV absorbance", xMax: 8, yMax: 1.15, marks: peaks.map(([rt, , n]) => ({ x: rt as number, label: n as string })) }) +
        note("Retention times on a C18 column are illustrative. Polar substances come off first. Compare with standards to identify peaks; compare peak areas to measure amounts.")
      );
    },
  },
  {
    id: "centrifuge",
    name: "Clinical centrifuge",
    plate: "Centrifuge",
    does: "Spins tubes fast so denser parts sink. Blood separates into plasma (top), a thin buffy coat of white cells and platelets, and packed red cells (bottom).",
    how: ["Balance the rotor: place tubes of equal mass opposite each other.", "Close the lid and choose speed and time (e.g. 3000 rpm, 10 min).", "Wait for the rotor to stop completely before opening."],
    safety: ["Never open the lid while the rotor spins.", "An unbalanced rotor can break the machine: always balance.", "Use sealed buckets for infectious samples."],
    samples: [
      { id: "normal", label: "Healthy blood (3000 rpm, 10 min)" },
      { id: "anaemia", label: "Anaemic blood (3000 rpm, 10 min)" },
    ],
    realTime: "10 minutes",
    animS: 4,
    run: (s, r) => {
      const hct = jitter(r, s === "anaemia" ? 27 : 44, 3);
      const rcf = 1.118e-5 * 10 * 3000 ** 2;
      const tube = `<svg class="an-chart" viewBox="0 0 220 180" role="img" aria-label="Spun blood tube"><rect x="80" y="10" width="40" height="160" rx="10" fill="#fff" stroke="#555"/>
        <rect x="82" y="${10 + 160 * (1 - hct / 100) - 2}" width="36" height="${(160 * hct) / 100 - 8}" fill="#a3161a"/><rect x="82" y="${10 + 160 * (1 - hct / 100) - 6}" width="36" height="4" fill="#f4f1e6"/>
        <rect x="82" y="22" width="36" height="${160 * (1 - hct / 100) - 28}" fill="#f2d16b" opacity=".8"/>
        <text x="130" y="60" font-size="11">Plasma</text><text x="130" y="${10 + 160 * (1 - hct / 100)}" font-size="11">Buffy coat</text><text x="130" y="150" font-size="11">Red cells</text></svg>`;
      return (
        tube +
        `<p><b>Haematocrit (packed cell volume): ${fx(hct, 0)} %</b> (reference about 36–50 %).</p>` +
        note(`Relative centrifugal force: RCF = 1.118×10⁻⁵ × r × rpm² = 1.118×10⁻⁵ × 10 cm × 3000² ≈ ${fx(rcf, 0)} × g.`)
      );
    },
  },
  {
    id: "incubator",
    name: "CO₂ incubator",
    plate: "Incubator",
    does: "Keeps cells or microbes at body conditions: 37 °C, 5 % CO₂ and high humidity, so cultures grow.",
    how: ["Check temperature and CO₂ on the display.", "Open the door briefly; place plates lid-down.", "Record the time; inspect growth at set intervals."],
    safety: ["Treat cultures as potentially pathogenic: never open plates outside a safety cabinet.", "Clean spills inside with 70 % ethanol.", "CO₂ cylinders must be chained upright."],
    samples: [
      { id: "ecoli", label: "E. coli (non-pathogenic) broth, 37 °C" },
      { id: "cold", label: "Same broth at 25 °C" },
    ],
    realTime: "hours to days",
    animS: 3,
    run: (s, r) => {
      const dbl = s === "cold" ? 90 : 30; // doubling time (min)
      const lag = s === "cold" ? 120 : 60;
      const pts: [number, number][] = [];
      const max = 9.3;
      for (let m = 0; m <= 720; m += 10) {
        let log = 5.0;
        if (m > lag) log = Math.min(max, 5.0 + ((m - lag) / dbl) * Math.log10(2));
        pts.push([m / 60, log + (r() - 0.5) * 0.05]);
      }
      return (
        lineChart([{ points: pts, color: "#2e8b57" }], { xLabel: "Time / h", yLabel: "log₁₀ (cells per mL)", xMax: 12, yMin: 4.5, yMax: 10 }) +
        note(`Lag phase, then exponential (log) growth with a doubling time of about ${dbl} min, then stationary phase when food runs out. ${s === "cold" ? "At 25 °C enzymes work more slowly, so growth is slower." : ""}`)
      );
    },
  },
  {
    id: "autoclave",
    name: "Autoclave",
    plate: "Autoclave",
    does: "Sterilises equipment and media with steam under pressure: 121 °C at about 103 kPa above atmospheric pressure, held for 15 minutes, kills bacteria and their spores.",
    how: ["Load loosely so steam reaches everything; loosen bottle caps.", "Put autoclave indicator tape on each load.", "Run the cycle; wait until pressure is zero and the temperature has fallen before opening."],
    safety: ["Burns and scalds: wear heat-resistant gloves and a face shield when unloading.", "Never open under pressure.", "Never autoclave flammable solvents or sealed containers."],
    samples: [{ id: "glass", label: "Glassware and agar (121 °C, 15 min)" }],
    realTime: "about 60 minutes with heating and cooling",
    animS: 4,
    run: (_s, r) => {
      const pts: [number, number][] = [];
      for (let m = 0; m <= 60; m += 1) {
        const T = m < 20 ? 25 + (96 * m) / 20 : m < 35 ? 121 : Math.max(60, 121 - (m - 35) * 2.4);
        pts.push([m, T + (r() - 0.5) * 0.6]);
      }
      return (
        lineChart([{ points: pts, color: "#c0392b" }], { xLabel: "Time / min", yLabel: "Chamber temperature / °C", xMax: 60, yMin: 0, yMax: 135, hLines: [{ y: 121, label: "121 °C hold (15 min)" }] }) +
        `<p>Indicator tape: <span class="tape done">▬▬ stripes turned black ▬▬</span> — the load reached sterilising conditions.</p>` +
        note("Water boils at 121 °C when the pressure is about 2 atmospheres. Steam carries far more heat than dry air, which is why it sterilises faster.")
      );
    },
  },
  {
    id: "cellcounter",
    name: "Automated cell counter",
    plate: "Cell counter",
    does: "Counts cells in a suspension from a camera image, using trypan blue dye: live cells keep the dye out, dead cells stain blue.",
    how: ["Mix 10 µL of cells with 10 µL of trypan blue (a 1 : 2 dilution).", "Load 10 µL into the counting slide.", "Insert the slide: the counter focuses, counts and corrects for the dilution."],
    safety: ["Trypan blue is a possible carcinogen: gloves and no skin contact.", "Handle cell cultures in a safety cabinet.", "Dispose of slides as clinical waste."],
    samples: [
      { id: "healthy", label: "Healthy culture" },
      { id: "old", label: "Overgrown (old) culture" },
    ],
    realTime: "about 30 seconds",
    animS: 2,
    run: (s, r) => {
      const live = Math.round(jitter(r, s === "old" ? 140 : 230, 5));
      const dead = Math.round(jitter(r, s === "old" ? 95 : 12, 10));
      const countedMl = 0.4e-3; // the counter images 0.4 µL of the slide chamber
      const perMl = ((live + dead) / countedMl) * 2; // × 2 for the 1 : 2 trypan blue dilution
      const grid = Array.from({ length: 60 }, () => `<circle cx="${(10 + r() * 200).toFixed(0)}" cy="${(10 + r() * 120).toFixed(0)}" r="4" fill="${r() < dead / (live + dead) ? "#2a4bb5" : "#f6f6f6"}" stroke="#777"/>`).join("");
      return (
        `<svg class="an-chart" viewBox="0 0 220 140" role="img" aria-label="Cells under the counter"><rect width="220" height="140" fill="#e9eef2"/>${grid}</svg>` +
        `<p>Counted: <b>${live}</b> live, <b>${dead}</b> dead (blue). Viability <b>${fx((100 * live) / (live + dead), 1)} %</b>. Total ${(perMl / 1e6).toFixed(2)} × 10⁶ cells per mL (count ÷ 0.4 µL, × 2 for the trypan blue dilution).</p>` +
        note("Viability = live ÷ total × 100. Healthy cultures are usually above 90 %.")
      );
    },
  },
  {
    id: "platereader",
    name: "Microplate reader",
    plate: "Plate reader",
    does: "Reads the absorbance of all 96 wells of a plate at a chosen wavelength. With a set of standards it gives a calibration line to measure unknowns (here a Bradford protein assay at 595 nm).",
    how: ["Pipette standards and unknowns (in duplicate) into the plate.", "Add the dye reagent and wait 5 minutes.", "Read at 595 nm; plot absorbance against concentration for the standards."],
    safety: ["Coomassie dye stains skin and clothes: gloves.", "Keep the plate level to avoid spills inside the reader.", "Biological samples: treat as infectious."],
    samples: [{ id: "bradford", label: "Protein standards + 2 unknowns" }],
    realTime: "about 1 minute to read",
    animS: 3,
    run: (_s, r) => {
      const std = [0, 0.25, 0.5, 0.75, 1.0, 1.5]; // mg/mL
      const slope = 0.62, icpt = 0.08;
      const pts: [number, number][] = std.map((c) => [c, icpt + slope * c + (r() - 0.5) * 0.02]);
      const n = pts.length;
      const mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
      const b = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
      const a0 = my - b * mx;
      const u = [0.41 + (r() - 0.5) * 0.01, 0.83 + (r() - 0.5) * 0.01];
      const conc = u.map((A) => (A - a0) / b);
      return (
        lineChart(
          [
            { points: pts, color: "#1d5fa8", label: "Standards (measured)" },
            { points: [[0, a0], [1.6, a0 + b * 1.6]], color: "#999", label: `Best-fit line: A = ${fx(b, 3)}c + ${fx(a0, 3)}` },
          ],
          { xLabel: "Protein / mg per mL", yLabel: "Absorbance at 595 nm", xMax: 1.6, yMax: 1.2 },
        ) +
        `<p>Unknown 1: A = ${fx(u[0], 3)} → <b>${fx(conc[0], 2)} mg/mL</b>. Unknown 2: A = ${fx(u[1], 3)} → <b>${fx(conc[1], 2)} mg/mL</b>.</p>` +
        note("The line comes from least-squares regression of the standards. Read unknowns only inside the range of the standards.")
      );
    },
  },
  {
    id: "pcr",
    name: "PCR machine (real-time thermocycler)",
    plate: "PCR / qPCR",
    does: "Copies a chosen piece of DNA over and over by cycling the temperature: 95 °C to separate the strands, about 55 °C for primers to bind, 72 °C for the polymerase to copy. Each cycle doubles the DNA; a dye shows the amount after every cycle.",
    how: ["Mix template DNA, primers, nucleotides, buffer and polymerase on ice.", "Load the tubes and close the heated lid.", "Run 40 cycles; read the cycle where fluorescence crosses the threshold (Ct)."],
    safety: ["Keep pre-PCR and post-PCR areas separate to avoid contamination.", "The block and lid get hot.", "Gloves: protect the samples from your DNA as much as you from the reagents."],
    samples: [
      { id: "series", label: "Dilution series: high, medium, low DNA" },
      { id: "ntc", label: "No-template control (water)" },
    ],
    realTime: "about 1 hour for 40 cycles",
    animS: 5,
    run: (s, r) => {
      const curve = (start: number) => {
        const pts: [number, number][] = [];
        let n = start;
        for (let c = 0; c <= 40; c++) {
          pts.push([c, Math.min(1, n / 1e11) * 100 + 0.3 + (r() - 0.5) * 0.2]);
          n = n * 1.95 * (1 - n / 1.2e11);
        }
        return pts;
      };
      const thr = 10;
      const ct = (pts: [number, number][]) => {
        const i = pts.findIndex((p) => p[1] > thr);
        return i < 0 ? null : i;
      };
      if (s === "ntc") {
        const flat: [number, number][] = Array.from({ length: 41 }, (_, c) => [c, 0.3 + (r() - 0.5) * 0.2]);
        return lineChart([{ points: flat, color: "#555", label: "No template" }], { xLabel: "Cycle", yLabel: "Fluorescence / %", xMax: 40, yMax: 105, hLines: [{ y: thr, label: "threshold" }] }) + note("No amplification: the reagents are free of contaminating DNA, so the other results can be trusted.");
      }
      const sets = [
        { start: jitter(r, 1e6, 5), color: "#c0392b", label: "High" },
        { start: jitter(r, 1e4, 5), color: "#e67e22", label: "Medium" },
        { start: jitter(r, 1e2, 5), color: "#1d5fa8", label: "Low" },
      ].map((x) => ({ ...x, points: curve(x.start) }));
      const cts = sets.map((x) => ct(x.points));
      return (
        lineChart(sets.map((x) => ({ points: x.points, color: x.color, label: `${x.label}: Ct ${cts[sets.indexOf(x)] ?? "–"}` })), { xLabel: "Cycle", yLabel: "Fluorescence / %", xMax: 40, yMax: 105, hLines: [{ y: thr, label: "threshold" }] }) +
        note("Each 100-fold less DNA crosses the threshold about 6.6 cycles later (2⁶·⁶ ≈ 100). That is how qPCR measures how much DNA (or virus) was in a sample.")
      );
    },
  },
  {
    id: "liquidhandler",
    name: "Automated liquid handler",
    plate: "Liquid handler",
    does: "A pipetting robot: it moves tips over plates and tubes to make dilutions, set up assays and transfer samples quickly and the same way every time.",
    how: ["Load tip boxes, reagent troughs and plates in their deck positions.", "Choose the protocol (here a 1 : 2 serial dilution across a row).", "Start, and keep the safety shield closed while the arm moves."],
    safety: ["Keep hands out of the deck while the arm moves.", "Check deck positions before starting: a crash can break tips and spill samples.", "Dispose of used tips as clinical or chemical waste."],
    samples: [{ id: "serial", label: "1 : 2 serial dilution of a 100 µg/mL stock" }],
    realTime: "about 3 minutes",
    animS: 4,
    run: (_s, r) => {
      const concs = Array.from({ length: 12 }, (_, i) => 100 / 2 ** i);
      const wells = concs.map((c, i) => `<g><circle cx="${18 + i * 24}" cy="30" r="10" fill="rgba(46,95,168,${Math.max(0.05, c / 100).toFixed(2)})" stroke="#555"/><text x="${18 + i * 24}" y="56" font-size="8" text-anchor="middle">${c >= 1 ? fx(c, c >= 10 ? 0 : 1) : fx(c, 2)}</text></g>`).join("");
      const cv = jitter(r, 1.2, 15);
      return (
        `<svg class="an-chart" viewBox="0 0 300 66" role="img" aria-label="Row of wells, darker to lighter"><text x="2" y="10" font-size="8">µg/mL</text>${wells}</svg>` +
        `<p>Each well holds half the concentration of the one before: 100 → 50 → 25 … → ${fx(concs[11], 3)} µg/mL after 11 transfers. Pipetting precision (CV) this run: ${fx(cv, 1)} %.</p>` +
        note("Concentration after n twofold steps = C₀ ÷ 2ⁿ. A robot keeps the CV low; a person pipetting by hand is often 2–5 %.")
      );
    },
  },
  {
    id: "flowcyto",
    name: "Flow cytometer",
    plate: "Flow cytometer",
    does: "Sends cells in single file past lasers. Forward scatter shows cell size, side scatter shows granularity, and fluorescent antibodies label cell types (for example CD4 T cells).",
    how: ["Stain the cells with fluorescent antibodies, then wash.", "Run the tube: the fluidics focus cells into a narrow stream.", "Draw gates round populations on the scatter plot to count them."],
    safety: ["Blood and cell samples are a biohazard; the waste tank contains bleach.", "Class 3B lasers: keep covers on.", "Sheath fluid spills: wipe and disinfect."],
    samples: [{ id: "blood", label: "White cells from blood (lysed)" }],
    realTime: "about 2 minutes per tube",
    animS: 3,
    run: (_s, r) => {
      const lym = Math.round(jitter(r, 30, 8)), mono = Math.round(jitter(r, 7, 10));
      const gran = 100 - lym - mono;
      return (
        scatter(
          [
            { n: lym * 4, cx: 250, cy: 120, sx: 35, sy: 30, color: "#1d5fa8", label: `Lymphocytes ${lym} %` },
            { n: mono * 4, cx: 470, cy: 260, sx: 45, sy: 40, color: "#2e8b57", label: `Monocytes ${mono} %` },
            { n: gran * 4, cx: 560, cy: 620, sx: 70, sy: 90, color: "#c0392b", label: `Granulocytes ${gran} %` },
          ],
          r,
        ) + note("Small, smooth lymphocytes sit low-left; large granular neutrophils sit high. Percentages are typical adult values.")
      );
    },
  },
  {
    id: "cryostat",
    name: "Cryostat microtome",
    plate: "Cryostat",
    does: "A freezer with a very sharp blade inside: it cuts frozen tissue into thin sections (5–10 µm) for staining and microscopy, for example during surgery.",
    how: ["Freeze the tissue onto a chuck at about −20 °C.", "Set the section thickness and trim the block.", "Cut sections, pick them up on a warm slide and stain."],
    safety: ["The blade is extremely sharp: use the blade guard and never touch the edge.", "Freezing burns: insulated gloves when handling the chuck.", "Fresh tissue may be infectious: disinfect the chamber."],
    samples: [
      { id: "thin", label: "Liver tissue, 8 µm sections" },
      { id: "thick", label: "Liver tissue, 30 µm sections" },
    ],
    realTime: "about 15 minutes",
    animS: 3,
    run: (s, r) => {
      const t = s === "thick" ? 30 : 8;
      const n = Math.round(jitter(r, 10, 10));
      return (
        `<p>Chamber −20 °C · ${n} sections cut at <b>${t} µm</b>.</p>` +
        note(
          t > 15
            ? "At 30 µm the sections are too thick: cells overlap and light cannot pass cleanly, so detail is lost. Diagnostic sections are usually 5–10 µm."
            : "8 µm sections are about one cell thick, so stained nuclei and cell outlines show clearly. One µm is a thousandth of a millimetre.",
        )
      );
    },
  },
  {
    id: "microscope",
    name: "Digital microscope",
    plate: "Digital microscope",
    does: "A light microscope with a camera and screen. Total magnification = objective × eyepiece (×10 eyepiece: ×4, ×10, ×40, ×100 objectives give ×40 to ×1000).",
    how: ["Start with the lowest-power objective and the stage low.", "Focus with the coarse knob, then the fine knob; move up a power and refocus with the fine knob only.", "Use immersion oil with the ×100 objective."],
    safety: ["Carry it with two hands (arm and base).", "Never let an objective touch the slide.", "Blood smears are a biohazard: handle slides with gloves."],
    samples: [
      { id: "smear", label: "Thin blood smear, ×1000 (oil)" },
      { id: "malaria", label: "Blood smear with malaria parasites, ×1000" },
      { id: "onion", label: "Onion epidermis, ×100" },
    ],
    realTime: "as long as you like",
    animS: 2,
    run: (s, r) => {
      const cells = s === "onion"
        ? Array.from({ length: 12 }, (_, i) => `<rect x="${10 + (i % 4) * 52}" y="${10 + Math.floor(i / 4) * 40}" width="48" height="36" fill="#f4f1d6" stroke="#9b8f55"/><circle cx="${30 + (i % 4) * 52 + r() * 10}" cy="${26 + Math.floor(i / 4) * 40}" r="4" fill="#a9775a"/>`).join("")
        : Array.from({ length: 26 }, (_, i) => {
            const x = 18 + r() * 190, y = 14 + r() * 110;
            const inf = s === "malaria" && i % 5 === 0;
            return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="10" fill="#e8a3a3" stroke="#c77"/>${inf ? `<circle cx="${(x + 3).toFixed(0)}" cy="${(y - 2).toFixed(0)}" r="3" fill="none" stroke="#5b2a86" stroke-width="1.6"/><circle cx="${(x + 5).toFixed(0)}" cy="${(y - 4).toFixed(0)}" r="1.2" fill="#5b2a86"/>` : ""}`;
          }).join("") + `<circle cx="160" cy="70" r="13" fill="#dcc7e8" stroke="#8a6aa6"/><circle cx="160" cy="70" r="7" fill="#6b3d8f"/>`;
      return (
        `<svg class="an-chart" viewBox="0 0 220 140" role="img" aria-label="View down the microscope"><rect width="220" height="140" fill="#fbf7ef"/>${cells}</svg>` +
        note(
          s === "onion"
            ? "×10 objective × ×10 eyepiece = ×100. Brick-shaped cells with a cell wall, and a nucleus in each."
            : s === "malaria"
              ? "×100 objective × ×10 eyepiece = ×1000. Some red cells contain small purple ring forms: Plasmodium falciparum trophozoites (a teaching drawing, not a diagnosis)."
              : "×100 objective × ×10 eyepiece = ×1000. Red cells (no nucleus) and one white cell with a large purple nucleus.",
        )
      );
    },
  },
];

export const analyser = (id: string) => ANALYSERS.find((a) => a.id === id);

/** Seeded random numbers, so a run can be repeated from the session seed. */
export function runRandom(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

/** The card shown before a run: what it does, how to use it, safety, and the sample choice. */
export function aboutHtml(a: Analyser): string {
  return `<p class="an-banner">Teaching simulation: results are modelled from textbook values, not real measurements, and never a diagnosis.</p>
    <p>${esc(a.does)}</p>
    <details open><summary>How it is used</summary><ol class="small">${a.how.map((h) => `<li>${esc(h)}</li>`).join("")}</ol></details>
    <details><summary>Safety</summary><ul class="small">${a.safety.map((h) => `<li>${esc(h)}</li>`).join("")}</ul></details>
    <label class="small">Sample <select id="an-sample">${a.samples.map((s) => `<option value="${s.id}">${esc(s.label)}</option>`).join("")}</select></label>
    <p class="small muted">A real run takes ${esc(a.realTime)}.</p>
    <div id="an-out"></div>`;
}
