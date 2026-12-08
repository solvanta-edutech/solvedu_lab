import "./style.css";
import itemsJson from "./data/items.json";
import dataJson from "./data/reactions.json";
import { addItem, addVolume, createVessel, gasTest, readings, step } from "./engine/chemistry";
import { Recorder } from "./engine/recorder";
import type { Item, ReactionData, Vessel } from "./engine/types";
import { PRACTICALS, stepContext, type TaskFlags } from "./features/practicals";
import { GREEN_TIPS, INFO_TEXT, type GreenTally, type PPEKey } from "./features/safety";
import { isFlammable, portionMassG, withInventory } from "./data/inventory";
import { InstrumentPanel } from "./ui/instruments";
import { LabScene } from "./scene/lab";
import type { InfoKey } from "./scene/room";
import { Panel } from "./ui/panel";

const items = withInventory(itemsJson as Item[]);
const data = dataJson as unknown as ReactionData;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let vessel = createVessel(250);
const recorder = new Recorder();
let selected: string | null = null;
let t = 0;

const note = (text: string, kind: "info" | "warning" | "test" = "info") => vessel.observations.push({ t, text, kind });

/* ---------- PPE, green tally, undo ---------- */
const ppe: Record<PPEKey, boolean> = { goggles: false, coat: false, gloves: false };
let safetySlips = 0;
let burnerOn = false;
let coatWarned = false;
const green: GreenTally = { liquidMl: 0, portions: 0, drops: 0, wasteMl: 0, wasteSolids: 0 };
const undoStack: { vessel: Vessel; green: GreenTally }[] = [];

const hasSolids = (v: Vessel) => Object.keys(v.species).some((k) => k.endsWith("(s)") && v.species[k] > 1e-6);

function snapshot() {
  undoStack.push({ vessel: structuredClone(vessel), green: { ...green } });
  if (undoStack.length > 30) undoStack.shift();
  renderUndo();
}

function undo() {
  if (scene.busy || !undoStack.length) return;
  const u = undoStack.pop()!;
  vessel = u.vessel;
  Object.assign(green, u.green);
  panel.resetObs();
  note("Last step undone. Practice mode: mistakes are how you learn.");
  recorder.log(t, "undo");
  renderUndo();
  renderGreen();
}

function afterPour(item: Item, ok: boolean) {
  if (!ok) {
    undoStack.pop();
    renderUndo();
    return;
  }
  if (item.kind === "solid") green.portions++;
  else if (item.kind === "indicator") green.drops++;
  else green.liquidMl += item.dispense.volumeMl;

  if (item.hazard && !ppe.goggles) {
    safetySlips++;
    note(`Safety: you handled ${item.name} without goggles. In a real lab, put goggles on before opening any bottle.`, "warning");
    recorder.log(t, "ppe-missing", { item: item.id, missing: "goggles" });
  } else if (item.hazard && /Corrosive/.test(item.hazard) && !ppe.gloves) {
    note(`Tip: gloves protect your skin from corrosive ${item.name}.`);
  }
  if (!ppe.coat && !coatWarned) {
    coatWarned = true;
    note("Tip: a buttoned lab coat protects your clothes and skin from splashes.");
  }
  renderPPE();
  renderGreen();
}

function disposeAndReset() {
  if (vessel.volumeMl > 0 || hasSolids(vessel)) {
    snapshot();
    green.wasteMl += vessel.volumeMl;
    if (hasSolids(vessel)) green.wasteSolids++;
  }
  const hadContents = vessel.volumeMl > 0 || hasSolids(vessel);
  vessel = createVessel(250);
  if (hadContents) note("Beaker emptied into the labelled waste container (never down the sink for metal salts). Fresh beaker ready.");
  recorder.log(t, "reset");
  task.startIdx = recorder.events.length;
  renderGreen();
}

function renderUndo() {
  $<HTMLButtonElement>("undo").disabled = !undoStack.length;
}

function renderPPE() {
  document.querySelectorAll<HTMLButtonElement>("#ppe .chip").forEach((b) =>
    b.setAttribute("aria-pressed", String(ppe[b.dataset.ppe as PPEKey])),
  );
  const ready = ppe.goggles && ppe.coat && ppe.gloves;
  $("ppe-status").innerHTML =
    (ready ? '<span class="good">✔ Dressed for the lab.</span>' : '<span class="hazard">Put on your PPE before handling chemicals.</span>') +
    ` <span class="muted">Safety slips: ${safetySlips}</span>`;
}

function renderGreen() {
  const parts = [`${green.liquidMl} mL of solution`];
  if (green.portions) parts.push(`${green.portions} solid portion${green.portions > 1 ? "s" : ""}`);
  if (green.drops) parts.push(`${green.drops} indicator dose${green.drops > 1 ? "s" : ""}`);
  $("green").innerHTML = `<div><dt>Chemicals used</dt><dd>${parts.join(", ")}</dd></div><div><dt>Sent to waste</dt><dd>${green.wasteMl.toFixed(1)} mL${
    green.wasteSolids ? ` + ${green.wasteSolids} solid lot${green.wasteSolids > 1 ? "s" : ""}` : ""
  }</dd></div>`;
  $("green-tip").textContent = "♻ " + GREEN_TIPS[Math.floor(green.liquidMl / 10 + green.portions) % GREEN_TIPS.length];
}

function showInfo(key: InfoKey) {
  note(INFO_TEXT[key]);
  recorder.log(t, "safety-info", { item: key });
  if (key === "notebook") {
    const nb = $<HTMLTextAreaElement>("nb");
    nb.scrollIntoView({ behavior: "smooth", block: "center" });
    nb.focus();
  }
}

/* ---------- guided practicals ---------- */
const task: { id: string; startIdx: number; flags: TaskFlags; complete: boolean } = { id: "", startIdx: 0, flags: {}, complete: false };

function chooseTask(id: string) {
  Object.assign(task, { id, startIdx: recorder.events.length, flags: {}, complete: false });
  recorder.log(t, "practical", { id });
  if (id && vessel.volumeMl > 0) note("Tip: press “Dispose & new beaker” to start this practical with a clean beaker.");
  renderTask();
}

function tickTask() {
  if (!task.id) return;
  const r = readings(vessel, data);
  const f = task.flags;
  if (r.bubbleRate > 0) f.bubbles = true;
  if (/pink/.test(r.colourLabel)) f.pink = true;
  if (f.pink && vessel.indicators.includes("phenolphthalein") && r.hasLiquid && /^colourless/.test(r.colourLabel)) f.neutral = true;
  if (r.tempC >= 27) f.warm = true;
  if (r.solids.precipitate > 1e-5) f.precip = true;
  if (r.solids.cu > 1e-4) f.copper = true;
  if (vessel.indicators.includes("methyl-orange") && r.hasLiquid && /^(orange|red)/.test(r.colourLabel)) f.moEnd = true;
  renderTask();
}

function renderTask() {
  const box = $("task-body");
  const p = PRACTICALS[task.id];
  if (!p) {
    box.innerHTML = '<p class="muted">Free practice: mix anything on the shelf. Choose a practical above for step-by-step guidance.</p>';
    return;
  }
  const ctx = stepContext(task.flags, recorder.events, task.startIdx);
  let firstOpen = -1;
  const rows = p.steps
    .map(([label, check], i) => {
      const ok = check(ctx);
      if (!ok && firstOpen < 0) firstOpen = i;
      return `<li class="${ok ? "ok" : firstOpen === i ? "next" : ""}">${ok ? "✔" : i + 1} ${label}</li>`;
    })
    .join("");
  const all = firstOpen < 0;
  if (all && !task.complete) {
    task.complete = true;
    note("Practical complete! " + p.done, "test");
    recorder.log(t, "practical-complete", { id: task.id });
  }
  box.innerHTML = `<p class="aim"><strong>Aim:</strong> ${p.aim}</p><ol class="steps">${rows}</ol>${all ? `<p class="done">✅ ${p.done}</p>` : ""}`;
}

/* ---------- lab notebook ---------- */
const nb = $<HTMLTextAreaElement>("nb");
try {
  nb.value = localStorage.getItem("edulabs-notebook") || "";
} catch {
  /* storage unavailable */
}
nb.addEventListener("input", () => {
  try {
    localStorage.setItem("edulabs-notebook", nb.value);
  } catch {
    /* storage unavailable */
  }
});
$("nb-add").addEventListener("click", () => {
  const last = [...vessel.observations].reverse().find((o) => o.kind === "observation" || o.kind === "test");
  if (!last) return;
  nb.value += (nb.value && !nb.value.endsWith("\n") ? "\n" : "") + `[${last.t.toFixed(0)}s] ${last.text}\n`;
  nb.dispatchEvent(new Event("input"));
});

recorder.extra = () => ({
  notebook: nb.value,
  ppe: { ...ppe },
  safetySlips,
  green: { ...green },
  practical: task.id ? { id: task.id, complete: task.complete } : null,
});

/* ---------- core actions ---------- */
const flameWarning = (item: Item) =>
  `${item.name} is highly flammable (GHS02). P210: keep away from heat, sparks and open flames. Turn the Bunsen burner off before you open it.`;

/** Stockroom bottle currently standing in the stock slot, if any. */
let stockOut: string | null = null;

const select = (id: string) => {
  if (scene.busy) return;
  // Tapping the selected reagent again keeps it selected, so repeat pours are one tap on "Add".
  if (selected === id) return;
  const item = items.find((i) => i.id === id);
  // A stockroom bottle is fetched to the stock slot on the bench (replacing the last one fetched).
  if (item?.shelf === "stock" && stockOut !== id) {
    stockOut = id;
    scene.showStock(id);
    recorder.log(t, "fetch-stock", { item: id, chemId: item.chemId });
  }
  selected = id;
  scene.setSelected(selected);
  panel.setSelected(selected);
  recorder.log(t, "select", { item: selected });
  if (scene.labelFocused) scene.unfocusLabel();
  if (burnerOn && isFlammable(item)) note(flameWarning(item!), "warning");
};

function setBurner(on: boolean) {
  burnerOn = on;
  scene.setBurner(on);
  const b = $<HTMLButtonElement>("burner");
  b.setAttribute("aria-pressed", String(on));
  b.textContent = on ? "🔥 Bunsen burner: lit" : "🔥 Bunsen burner: off";
  recorder.log(t, "burner", { on });
  const item = items.find((i) => i.id === selected);
  if (on) {
    note(
      isFlammable(item)
        ? `Burner lit while ${item!.name} is out. ${flameWarning(item!)}`
        : "Bunsen burner lit: blue roaring flame. Keep flammable bottles (flame pictogram) away while it burns.",
      isFlammable(item) ? "warning" : "info",
    );
  } else {
    note("Bunsen burner turned off at the gas tap.");
  }
}

const add = async () => {
  if (!selected || scene.busy) return;
  const item = items.find((i) => i.id === selected)!;
  if (burnerOn && isFlammable(item)) {
    // Flame rule: block the pour and record a safety slip, as a teacher would stop the student.
    safetySlips++;
    note(`Stopped: ${flameWarning(item)}`, "warning");
    recorder.log(t, "flame-rule", { item: item.id, blocked: true });
    renderPPE();
    return;
  }
  panel.setBusy(true);
  snapshot();
  await scene.pour(item, () => {
    const mass = portionMassG(item);
    const ok = addItem(vessel, item, data, t, mass !== null ? { shown: `${set.balance.reading(mass)!.toFixed(2)} g on the balance` } : {});
    recorder.log(t, ok ? "pour" : "warning", { item: item.id, volumeMl: item.dispense.volumeMl, accepted: ok });
    afterPour(item, ok);
  });
  panel.setBusy(false);
};

/* ---------- measuring instruments ---------- */
const instruments = new InstrumentPanel(items, {
  selectedItem: () => items.find((i) => i.id === selected),
  deliver: (item, trueCm3, how, shown) => {
    if (burnerOn && isFlammable(item)) {
      safetySlips++;
      note(`Stopped: ${flameWarning(item)}`, "warning");
      renderPPE();
      return false;
    }
    if (how !== "burette") snapshot();
    const ok = addVolume(vessel, item, trueCm3, data, t, how === "burette" ? { quiet: true } : { shown });
    if (how !== "burette") afterPour({ ...item, dispense: { ...item.dispense, volumeMl: trueCm3 } }, ok);
    else if (ok) green.liquidMl += trueCm3;
    return ok;
  },
  log: (type, detail) => recorder.log(t, type, detail),
  note,
});
const set = instruments.set;
recorder.log(0, "instruments", { seed: set.seed });

const panel = new Panel(items, {
  select,
  add,
  test: (kind) => {
    const result = gasTest(vessel, kind, t);
    recorder.log(t, "test", { test: kind, result });
  },
  reset: disposeAndReset,
  readLabel: () => {
    if (scene.labelFocused) {
      scene.unfocusLabel();
      panel.setLabelFocus(false);
    } else if (selected && scene.focusLabel(selected)) {
      panel.setLabelFocus(true);
      recorder.log(t, "read-label", { item: selected });
    }
  },
  exportLog: async () => {
    // Downloads are blocked in some embedded viewers, so also copy the log to the clipboard.
    const json = JSON.stringify(recorder.toJSON(), null, 2);
    try {
      recorder.download(`edulabs-session-${Date.now()}.json`);
    } catch {
      /* ignore */
    }
    try {
      await navigator.clipboard.writeText(json);
      note(`Session log (${recorder.events.length} events) downloaded and copied to the clipboard.`);
    } catch {
      note(`Session log has ${recorder.events.length} events. If no file downloaded, run the app locally to export it.`);
    }
  },
});

const scene = new LabScene($("stage"), items, select, add, showInfo, () => setBurner(!burnerOn));
$<HTMLButtonElement>("burner").addEventListener("click", () => setBurner(!burnerOn));
panel.setSelected(null);

/* ---------- wire new controls ---------- */
document.querySelectorAll<HTMLButtonElement>("#ppe .chip").forEach((b) =>
  b.addEventListener("click", () => {
    const k = b.dataset.ppe as PPEKey;
    ppe[k] = !ppe[k];
    recorder.log(t, "ppe", { item: k, on: ppe[k] });
    renderPPE();
  }),
);
const taskSel = $<HTMLSelectElement>("task");
for (const [id, p] of Object.entries(PRACTICALS)) {
  const o = document.createElement("option");
  o.value = id;
  o.textContent = p.name;
  taskSel.appendChild(o);
}
taskSel.addEventListener("change", () => chooseTask(taskSel.value));
$("undo").addEventListener("click", undo);
window.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "z" && !(e.target instanceof HTMLTextAreaElement)) {
    e.preventDefault();
    undo();
  } else if (e.key === "Enter" && selected && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLSelectElement)) {
    add();
  }
});
renderPPE();
renderGreen();
renderTask();
renderUndo();

/* ---------- main loop: fixed-step simulation, decoupled from frame rate ---------- */
const SIM_DT = 0.05;
let acc = 0;
let uiAcc = 1;
let taskAcc = 0;
let last = performance.now();

function loop(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt;
  while (acc >= SIM_DT) {
    t += SIM_DT;
    step(vessel, data, SIM_DT, t);
    acc -= SIM_DT;
  }
  const r = readings(vessel, data);
  scene.frame(dt, r);
  uiAcc += dt;
  taskAcc += dt;
  if (uiAcc > 0.2) {
    uiAcc = 0;
    panel.update(r, vessel.observations);
    const th = set.thermometer.reading(r.tempC);
    $("r-temp").textContent = th === null ? "off the scale" : `${th.toFixed(1)} °C`;
  }
  if (taskAcc > 0.3) {
    taskAcc = 0;
    tickTask();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
