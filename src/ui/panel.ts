// HTML side panel: works without the 3D view too (keyboard and screen-reader friendly).

import type { Item, Observation, Readings } from "../engine/types";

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
    const amount = item.kind === "solid" ? "one portion" : item.kind === "indicator" ? "a few drops" : `${item.dispense.volumeMl} mL`;
    info.innerHTML = `<p><strong>${item.name}</strong> <span class="muted">${item.formula}</span></p>${
      item.hazard ? `<p class="hazard">⚠ ${item.hazard}</p>` : ""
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
