// HTML side panel: works without the 3D view too (keyboard and screen-reader friendly).

import type { Item, Observation, Readings } from "../engine/types";
import { explain } from "../engine/events";
import { assetUrl, propertyRows, recordFor, sourceHost, type ChemicalRecord, type PropStatus } from "../data/inventory";

const STATUS_TEXT: Record<PropStatus, string> = { sourced: "Sourced", estimate: "Estimate", unverified: "Unverified", general: "" };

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
  const props = propertyRows(r)
    .map(
      (p) => `<tr><th scope="row">${esc(p.name)}</th><td>${esc(p.value)}${p.basis ? `<div class="basis">${esc(p.basis)}</div>` : ""}</td>` +
        `<td>${STATUS_TEXT[p.status] ? `<span class="pstat ${p.status}">${STATUS_TEXT[p.status]}</span>` : ""}</td></tr>`,
    )
    .join("");
  const srcs = (r.sources ?? [])
    .map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(sourceHost(s.url))}</a></li>`)
    .join("");
  return `<div class="sheet">
    <button type="button" class="read-label" aria-pressed="false">🔍 Read the label on the bottle</button>
    <div class="ghs-row">${pics}${signal}</div>
    ${hs}
    <p class="muted small">${esc(r.concentration)} · CAS ${r.cas_number} · ${esc(r.container.container_type)}, ${esc(r.container.material)}</p>
    <p class="small"><b>PPE:</b> ${r.safety.ppe.map(esc).join(", ")}</p>
    <details><summary>Label and safety sheet (${r.chemical_id})</summary>
      <img class="label-img" src="${assetUrl(L.texture)}" alt="Bottle label for ${esc(r.chemical_name)} (tap to enlarge)" title="Tap to enlarge" loading="lazy">
      ${ps ? `<p class="small"><b>Precautions</b></p><ul class="hlist">${ps}</ul>` : ""}
      <p class="small"><b>First aid.</b> Eyes: ${esc(fa.eyes)} Skin: ${esc(fa.skin)} Swallowed: ${esc(fa.ingestion)}</p>
      <p class="small"><b>Keep away from:</b> ${r.safety.incompatibilities.map(esc).join("; ")}</p>
      <p class="small"><b>Storage:</b> ${esc(L.storage_information)}</p>
      <p class="small"><b>Disposal:</b> ${esc(r.safety.disposal)}</p>
      ${props ? `<p class="small"><b>Properties</b></p><table class="props"><tbody>${props}</tbody></table>` : ""}
      <p class="small"><b>Watch out for:</b> ${r.educational_usage.common_mistakes.map(esc).join("; ")}</p>
      <p class="muted small">Educational label from a fictional supplier. ${esc(L.classification_basis)}</p>
      ${srcs ? `<p class="small"><b>Sources</b></p><ol class="sources">${srcs}</ol>` : ""}
    </details>
  </div>`;
}

export interface PanelHandlers {
  select: (id: string) => void;
  add: () => void;
  test: (kind: "splint" | "limewater") => void;
  reset: () => void;
  exportLog: () => void;
  /** Toggle the camera close-up on the selected bottle's label. */
  readLabel: () => void;
}

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

export class Panel {
  private obsCount = -1;

  constructor(private items: Item[], h: PanelHandlers) {
    const shelf = $("#shelf");
    for (const item of items) {
      if (item.shelf === "stock") continue;
      const b = document.createElement("button");
      b.className = "chip";
      b.dataset.id = item.id;
      b.setAttribute("aria-pressed", "false");
      b.innerHTML = `<span class="swatch" style="background:${item.color}"></span>${item.label}`;
      b.addEventListener("click", () => h.select(item.id));
      shelf.appendChild(b);
    }
    this.buildStockroom(shelf, h.select);
    $("#add").addEventListener("click", h.add);
    $("#splint").addEventListener("click", () => h.test("splint"));
    $("#limewater").addEventListener("click", () => h.test("limewater"));
    $("#reset").addEventListener("click", h.reset);
    $("#export").addEventListener("click", h.exportLog);
    $("#selected").addEventListener("click", (e) => {
      const el = e.target as HTMLElement;
      if (el.closest(".read-label")) h.readLabel();
      const img = el.closest<HTMLImageElement>(".label-img");
      if (img) openLightbox(img.src, img.alt);
    });
  }

  /**
   * Stockroom: every other inventory bottle, grouped by category with a search box.
   * Picking one fetches it to the stock slot on the bench (the 3D scene loads its model then).
   */
  private buildStockroom(after: HTMLElement, select: (id: string) => void) {
    const stock = this.items.filter((i) => i.shelf === "stock");
    if (!stock.length) return;
    const box = document.createElement("details");
    box.id = "stockroom";
    box.className = "stockroom";
    box.innerHTML = `<summary>📦 Stockroom list <span class="muted">(${stock.length} bottles · or walk into the stockroom)</span></summary>
      <p class="muted small">Picking a bottle here carries it to your bench tray (6 at most). Bottles on your bench are marked 🧪.</p>
      <input type="search" id="stock-q" placeholder="Search name, formula or CHEM number" aria-label="Search the stockroom" autocomplete="off">
      <div id="stock-list"></div>
      <p class="muted small" id="stock-none" hidden>No bottle matches.</p>`;
    after.insertAdjacentElement("afterend", box);

    const groups = new Map<string, Item[]>();
    for (const item of stock) {
      const cat = recordFor(item)?.category ?? "Other";
      groups.set(cat, [...(groups.get(cat) ?? []), item]);
    }
    const list = box.querySelector<HTMLElement>("#stock-list")!;
    for (const [cat, its] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
      const g = document.createElement("div");
      g.className = "stock-group";
      g.innerHTML = `<h3>${esc(cat)}</h3>`;
      const row = document.createElement("div");
      row.className = "shelf";
      for (const item of its) {
        const rec = recordFor(item);
        const b = document.createElement("button");
        b.className = "chip";
        b.dataset.id = item.id;
        b.dataset.search = [item.name, item.label, item.formula, rec?.chemical_id, rec?.chemical_name, rec?.formula]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        b.setAttribute("aria-pressed", "false");
        const signal = rec?.label.signal_word;
        const flag = signal === "Danger" ? `<span class="sig danger" title="Danger">!</span>` : signal === "Warning" ? `<span class="sig warning" title="Warning">!</span>` : "";
        b.innerHTML = `<span class="swatch" style="background:${item.color}"></span>${esc(item.label)}${flag}`;
        b.title = `${item.name}${rec ? ` (${rec.chemical_id})` : ""}`;
        b.addEventListener("click", () => select(item.id));
        row.appendChild(b);
      }
      g.appendChild(row);
      list.appendChild(g);
    }
    box.querySelector<HTMLInputElement>("#stock-q")!.addEventListener("input", (e) => {
      const q = (e.target as HTMLInputElement).value.trim().toLowerCase();
      let any = false;
      list.querySelectorAll<HTMLElement>(".stock-group").forEach((g) => {
        let shown = 0;
        g.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) => {
          const hit = !q || b.dataset.search!.includes(q);
          b.hidden = !hit;
          if (hit) shown++;
        });
        g.hidden = shown === 0;
        any ||= shown > 0;
      });
      box.querySelector<HTMLElement>("#stock-none")!.hidden = any;
    });
  }

  /** Show whether the 3D view is in a label close-up. */
  setLabelFocus(on: boolean) {
    const b = document.querySelector<HTMLButtonElement>("#selected .read-label");
    if (!b) return;
    b.setAttribute("aria-pressed", String(on));
    b.textContent = on ? "↩ Back to the bench view" : "🔍 Read the label on the bottle";
  }

  /**
   * During the guided titration the acid is the teacher's bottle: replace the known
   * "HCl 0.1 M" chip so the concentration is not leaked before the student finds it.
   */
  maskTeacherAcid(on: boolean) {
    const chip = document.querySelector<HTMLButtonElement>('#shelf .chip[data-id="hcl01"]');
    if (!chip) return;
    if (on) {
      if (!chip.dataset.originalHtml) chip.dataset.originalHtml = chip.innerHTML;
      chip.innerHTML = '<span class="swatch" style="background:#e8f2fb"></span>HCl (unknown)';
      chip.title = "Teacher's bottle: concentration unknown";
    } else if (chip.dataset.originalHtml) {
      chip.innerHTML = chip.dataset.originalHtml;
      delete chip.dataset.originalHtml;
      chip.removeAttribute("title");
    }
  }

  /** Mark the stockroom bottles that are standing on your bench tray. */
  markOnBench(ids: string[]) {
    document.querySelectorAll<HTMLButtonElement>("#stock-list .chip").forEach((b) => b.classList.toggle("onbench", ids.includes(b.dataset.id!)));
  }

  private vesselName = "beaker";

  /** The working vessel's name, for the Add and Dispose buttons. */
  setVesselName(name: string) {
    this.vesselName = name;
    $<HTMLButtonElement>("#reset").textContent = name === "beaker" ? "Dispose & new beaker" : `Dispose & wash ${name}`;
    const cur = document.querySelector<HTMLButtonElement>('#shelf .chip[aria-pressed="true"], #stock-list .chip[aria-pressed="true"]');
    this.setSelected(cur?.dataset.id ?? null);
  }

  setSelected(id: string | null, busy = false) {
    document.querySelectorAll<HTMLButtonElement>("#shelf .chip, #stock-list .chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === id)));
    const item = this.items.find((i) => i.id === id);
    const info = $("#selected");
    const add = $<HTMLButtonElement>("#add");
    if (!item) {
      info.innerHTML = `<p class="muted">Tap a bottle on the bench or a button above.</p>`;
      add.disabled = true;
      add.textContent = `Add to ${this.vesselName}`;
      return;
    }
    const drops = Math.max(1, Math.round(item.dispense.volumeMl / 0.05));
    const amount = item.kind === "solid" ? "one portion" : item.kind === "indicator" ? `${drops} drops` : `${item.dispense.volumeMl} mL`;
    const rec = recordFor(item);
    info.innerHTML = `<p><strong>${item.name}</strong> <span class="muted">${item.formula}</span></p>${
      rec ? sheetHtml(rec) : item.hazard ? `<p class="hazard">⚠ ${item.hazard}</p>` : ""
    }`;
    add.disabled = busy;
    add.textContent = `Add ${amount} to ${this.vesselName}`;
  }

  /** Force the observation list to redraw (after undo replaces the vessel). */
  resetObs() {
    this.obsCount = -1;
  }

  setBusy(busy: boolean) {
    $<HTMLButtonElement>("#add").disabled = busy || !document.querySelector('#shelf .chip[aria-pressed="true"], #stock-list .chip[aria-pressed="true"]');
  }

  update(r: Readings, obs: Observation[]) {
    $("#r-vol").textContent = `${r.volumeMl.toFixed(1)} mL`;
    $("#r-temp").textContent = `${r.tempC.toFixed(1)} °C`;
    // pH is NaN when the beaker holds a substance the engine does not model yet.
    $("#r-ph").textContent = r.hasLiquid && Number.isFinite(r.pH) ? r.pH.toFixed(1) : r.hasLiquid ? "not modelled" : "–";
    $("#r-col").textContent = r.hasLiquid ? r.colourLabel : "empty";
    $("#r-gas").textContent = r.bubbleRate > 0 ? "yes, bubbling" : "none";

    if (obs.length !== this.obsCount) {
      this.obsCount = obs.length;
      const list = $("#obs");
      list.innerHTML = "";
      for (const o of [...obs].reverse().slice(0, 40)) {
        const li = document.createElement("li");
        li.className = o.kind;
        // Stage 6: the stream is typed; consumers style and explain from `type`/`ruleId`.
        if (o.type) li.dataset.type = o.type;
        if (o.ruleId) li.dataset.rule = o.ruleId;
        const when = document.createElement("span");
        when.className = "t";
        when.textContent = `${o.t.toFixed(0)}s`;
        const msg = document.createElement("span");
        msg.className = "msg";
        msg.textContent = o.text;
        li.append(when, msg);
        const why = explain(o);
        if (why && why !== o.text) {
          const details = document.createElement("details");
          details.className = "why";
          const summary = document.createElement("summary");
          summary.textContent = "why?";
          const body = document.createElement("p");
          body.textContent = why;
          details.append(summary, body);
          li.appendChild(details);
        }
        list.appendChild(li);
      }
    }
  }
}


/** Full-size label viewer: the 4096 px label, scrollable and zoomable (Fit / 1:1). */
function openLightbox(src: string, alt: string) {
  let box = document.getElementById("lightbox");
  if (!box) {
    box = document.createElement("div");
    box.id = "lightbox";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.innerHTML = `<div class="lb-bar">
        <button type="button" class="lb-zoom" aria-pressed="false">Zoom: fit</button>
        <span class="lb-hint">Scroll or drag to move around the label</span>
        <button type="button" class="lb-close">Close ✕</button>
      </div>
      <div class="lb-scroll"><img alt=""></div>`;
    document.body.appendChild(box);
    const close = () => box!.setAttribute("hidden", "");
    box.querySelector(".lb-close")!.addEventListener("click", close);
    // Heard before anything else, wherever the focus is: the enlarged label covers the whole lab.
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || box!.hasAttribute("hidden")) return;
      close();
      e.stopPropagation(); // it closes the enlarged label only, not the card behind it or the bench's selection
    }, { capture: true });
    box.querySelector(".lb-zoom")!.addEventListener("click", (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      const full = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", String(full));
      b.textContent = full ? "Zoom: 100 %" : "Zoom: fit";
      box!.classList.toggle("full", full);
    });
  }
  const img = box.querySelector<HTMLImageElement>(".lb-scroll img")!;
  img.src = src;
  img.alt = alt.replace(" (tap to enlarge)", "");
  box.removeAttribute("hidden");
  box.querySelector<HTMLButtonElement>(".lb-close")!.focus();
}
