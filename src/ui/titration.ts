/**
 * The guided titration card: a coach, checklist, results/calculation form and report.
 * The card never invents chemistry: it renders the state of TitrationExperiment, which
 * reads the real flask and the real burette readings. All transfers still happen through
 * the 3D bench and the Measure card.
 */
import type { TitrationExperiment } from "../features/titration";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface TitrationPanelHooks {
  say: (text: string, kind?: "info" | "warning") => void;
  openMeasure: () => void;
}

export class TitrationPanel {
  private readonly model: TitrationExperiment;
  private readonly hooks: TitrationPanelHooks;
  private readonly modeSel = $<HTMLSelectElement>("tit-mode");
  private readonly progress = $("tit-progress");
  private readonly title = $("tit-title");
  private readonly aim = $("tit-aim");
  private readonly steps = $<HTMLOListElement>("tit-steps");
  private readonly hint = $("tit-hint");
  private readonly actions = $("tit-actions");
  private readonly status = $<HTMLDListElement>("tit-status");
  private readonly calcMsg = $("tit-calc-msg");
  private readonly report = $("tit-report");
  private readonly avgInput = $<HTMLInputElement>("tit-avg");
  private readonly hclInput = $<HTMLInputElement>("tit-hcl");
  private lastSig = "";
  private lastReport = "";
  private lastButtons = "";

  constructor(model: TitrationExperiment, hooks: TitrationPanelHooks) {
    this.model = model;
    this.hooks = hooks;

    this.modeSel.addEventListener("change", () => {
      this.model.setMode(this.modeSel.value as "guided" | "practice" | "exam");
      this.render();
    });
    $("tit-measure").addEventListener("click", () => this.hooks.openMeasure());
    $("tit-check").addEventListener("click", () => {
      const msg = this.model.checkCalculation(this.avgInput.value.trim(), this.hclInput.value.trim());
      this.hooks.say(msg, msg.startsWith("Correct") ? "info" : "warning");
      this.render();
    });
    $("tit-finish").addEventListener("click", () => {
      const msg = this.model.finish();
      this.hooks.say(msg, msg.startsWith("Report ready") ? "info" : "warning");
      this.render();
    });
    $("tit-print").addEventListener("click", () => {
      const msg = this.model.printReport();
      this.hooks.say(msg, msg.startsWith("Report opened") ? "info" : "warning");
    });
    this.actions.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-tit-action]");
      if (!b) return;
      const msg = this.model.runAction(b.dataset.titAction!);
      this.hooks.say(msg);
      this.render();
    });
  }

  render() {
    const v = this.model.view();
    const report = v.reportHtml;
    const sig = JSON.stringify({ ...v, reportHtml: "", assessment: null });
    if (sig !== this.lastSig) {
      this.lastSig = sig;
      if (this.modeSel.value !== v.mode) this.modeSel.value = v.mode;
      this.progress.textContent = `Stage ${v.stageIndex} of ${v.stageCount} · ${v.title}`;
      this.title.textContent = v.title;
      this.aim.textContent = v.aim;
      this.steps.innerHTML = v.steps
        .map((s) => `<li class="${s.done ? "ok" : s.next ? "next" : ""}">${s.done ? "✔" : "○"} ${s.text}</li>`)
        .join("");
      this.hint.textContent = v.hint;
      this.hint.hidden = !v.hint;
      // The readings below change many times a second. A button replaced between the press and the release never gets
      // its click, so the buttons are replaced only when they are different ones.
      const buttons = v.actions
        .map((a) => `<button data-tit-action="${a.id}"${a.primary ? ' class="primary"' : ""}>${a.label}</button>`)
        .join("");
      if (buttons !== this.lastButtons) this.actions.innerHTML = this.lastButtons = buttons;
      this.status.innerHTML = v.status
        .map((s) => `<div><dt>${s.label}</dt><dd>${s.value}</dd></div>`)
        .join("");
      this.calcMsg.textContent = v.calc.message;
      this.calcMsg.className = v.calc.message.startsWith("Correct") ? "hint good" : "hint";
      $<HTMLButtonElement>("tit-print").disabled = !report;
    }
    if (report !== this.lastReport) {
      this.lastReport = report;
      this.report.innerHTML = report;
    }
  }
}
