// HTML side panel: works without the 3D view too (keyboard and screen-reader friendly).

import type { Item, Observation, Readings } from "../engine/types";
import { assetUrl, recordFor, type ChemicalRecord } from "../data/inventory";

const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** GHS label summary and safety sheet for a bottle from the EduLabs inventory. */
function sheetHtml(r: ChemicalRecord): string {
  const L = r.label;
  const pics = L.ghs_pictograms
    .map((p) => `<img class="ghs" src="${assetUrl(`pictograms/${p}.png`)}" alt="GHS pictogram ${p}" title="${p}">`)
    .join("");
  const signal = L.signal_word && L.signal_word !== "None" ? `<span class="signal ${L.signal_word.toLowerCase()}">${esc(L.signal_word)}</span>` : "";
  const hs = L.hazard_statements.length
    ? `<ul class="hlist">${L.hazard_statements.map((h) => `<li><b>${h.code}</b> ${esc(h.text)}</li>`).join("")}</ul>`
    : `<p class="good">No GHS hazard classification at this concentration.</p>`;
  const ps = L.precautionary_statements.map((p) => `<li><b>${p.code}</b> ${esc(p.text)}</li>`).join("");
  const fa = r.safety.first_aid;
  return `<div class="sheet">
    <div class="ghs-row">${pics}${signal}</div>
    ${hs}
    <p class="muted small">${esc(r.concentration)} · CAS ${r.cas_number} · ${esc(r.container.container_type)}, ${esc(r.container.material)}</p>
    <p class="small"><b>PPE:</b> ${r.safety.ppe.map(esc).join(", ")}</p>
    <details><summary>Label and safety sheet (${r.chemical_id})</summary>
      <img class="label-img" src="${assetUrl(L.texture)}" alt="Bottle label for ${esc(r.chemical_name)}" loading="lazy">
      ${ps ? `<p class="small"><b>Precautions</b></p><ul class="hlist">${ps}</ul>` : ""}
      <p class="small"><b>First aid.</b> Eyes: ${esc(fa.eyes)} Skin: ${esc(fa.skin)} Swallowed: ${esc(fa.ingestion)}</p>
      <p class="small"><b>Keep away from:</b> ${r.safety.incompatibilities.map(esc).join("; ")}</p>
      <p class="small"><b>Storage:</b> ${esc(L.storage_information)}</p>
      <p class="small"><b>Disposal:</b> ${esc(r.safety.disposal)}</p>
      <p class="small"><b>Watch out for:</b> ${r.educational_usage.common_mistakes.map(esc).join("; ")}</p>
      <p class="muted small">Educational label from a fictional supplier. ${esc(L.classification_basis)}</p>
    </details>
  </div>`;
}

export interface PanelHandlers {
  select: (id: string) => void;
  add: () => void;
  test: (kind: "splint" | "limewater") => void;
  reset: () => void;
  exportLog: () => void;
}

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

export class Panel {
  private obsCount = -1;

  constructor(private items: Item[], h: PanelHandlers) {
    const shelf = $("#shelf");
    for (const item of items) {
      const b = document.createElement("button");
      b.className = "chip";
      b.dataset.id = item.id;
      b.setAttribute("aria-pressed", "false");
      b.innerHTML = `<span class="swatch" style="background:${item.color}"></span>${item.label}`;
      b.addEventListener("click", () => h.select(item.id));
      shelf.appendChild(b);
    }
    $("#add").addEventListener("click", h.add);
    $("#splint").addEventListener("click", () => h.test("splint"));
    $("#limewater").addEventListener("click", () => h.test("limewater"));
    $("#reset").addEventListener("click", h.reset);
    $("#export").addEventListener("click", h.exportLog);
  }

  setSelected(id: string | null, busy = false) {
    document.querySelectorAll<HTMLButtonElement>("#shelf .chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === id)));
    const item = this.items.find((i) => i.id === id);
    const info = $("#selected");
    const add = $<HTMLButtonElement>("#add");
    if (!item) {
      info.innerHTML = `<p class="muted">Tap a bottle on the bench or a button above.</p>`;
      add.disabled = true;
      add.textContent = "Add to beaker";
      return;
    }
    const drops = Math.max(1, Math.round(item.dispense.volumeMl / 0.05));
    const amount = item.kind === "solid" ? "one portion" : item.kind === "indicator" ? `${drops} drops` : `${item.dispense.volumeMl} mL`;
    const rec = recordFor(item);
    info.innerHTML = `<p><strong>${item.name}</strong> <span class="muted">${item.formula}</span></p>${
      rec ? sheetHtml(rec) : item.hazard ? `<p class="hazard">⚠ ${item.hazard}</p>` : ""
    }`;
    add.disabled = busy;
    add.textContent = `Add ${amount} to beaker`;
  }

  /** Force the observation list to redraw (after undo replaces the vessel). */
  resetObs() {
    this.obsCount = -1;
  }

  setBusy(busy: boolean) {
    $<HTMLButtonElement>("#add").disabled = busy || !document.querySelector('#shelf .chip[aria-pressed="true"]');
  }

  update(r: Readings, obs: Observation[]) {
    $("#r-vol").textContent = `${r.volumeMl.toFixed(1)} mL`;
    $("#r-temp").textContent = `${r.tempC.toFixed(1)} °C`;
    $("#r-ph").textContent = r.hasLiquid ? r.pH.toFixed(1) : "–";
    $("#r-col").textContent = r.hasLiquid ? r.colourLabel : "empty";
    $("#r-gas").textContent = r.bubbleRate > 0 ? "yes, bubbling" : "none";

    if (obs.length !== this.obsCount) {
      this.obsCount = obs.length;
      const list = $("#obs");
      list.innerHTML = "";
      for (const o of [...obs].reverse().slice(0, 40)) {
        const li = document.createElement("li");
        li.className = o.kind;
        li.innerHTML = `<span class="t">${o.t.toFixed(0)}s</span> ${o.text}`;
        list.appendChild(li);
      }
    }
  }
}
