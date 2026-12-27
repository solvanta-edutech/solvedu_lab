/**
 * EduLabs timeline CLI (core): replays a scenario fixture and prints the typed event stream
 * with explanations plus the readings' curves. No extra dependencies: scripts/timeline.mjs
 * loads this module through Vite's SSR loader, and tests/timeline.test.ts imports it directly.
 *
 *   npm run timeline -- fixtures/scenarios/events.json
 *   npm run timeline -- fixtures/scenarios/events.json acid-metal --every 1
 *   npm run timeline -- fixtures/scenarios/consequences.json --json
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import itemsJson from "../src/data/items.json";
import reactionsJson from "../src/data/reactions.json";
import { addItem, addVolume, createVessel, fastForward, gasTest, readings, seal, unseal } from "../src/engine/chemistry";
import { explain } from "../src/engine/events";
import { centrifuge, decant, distil, drainLowerLayer, filter, transfer } from "../src/engine/separation";
import type { Item, Observation, ReactionData, Vessel } from "../src/engine/types";

const items = itemsJson as unknown as Item[];
const data = reactionsJson as unknown as ReactionData;
const item = (id: string) => {
  const found = items.find((i) => i.id === id);
  if (!found) throw new Error(`unknown item id "${id}"`);
  return found;
};

export interface FixAction {
  op: "ticks" | "seal" | "unseal" | "transfer" | "filter" | "decant" | "centrifuge" | "addVolume" | "addItem" | "separate" | "distil" | "gasTest";
  n?: number;
  ml?: number;
  rateMlS?: number;
  item?: string;
  volumeMl?: number;
  headC?: number;
  test?: "splint" | "limewater";
}
export interface FixRun {
  id: string;
  description: string;
  setup: {
    capacityMl?: number;
    volumeMl?: number;
    tempC?: number;
    species?: Record<string, number>;
    indicators?: string[];
    forms?: Record<string, Record<string, number>>;
    sealed?: boolean;
  };
  receiver?: { capacityMl?: number; volumeMl?: number; tempC?: number; species?: Record<string, number> };
  actions: FixAction[];
}

export interface TimedEvent {
  t: number;
  type: string;
  ruleId: string;
  text: string;
  why: string;
  vessel: "source" | "receiver";
}

export interface CurvePoint {
  t: number;
  volumeMl: number;
  tempC: number;
  pH: number | null;
  colour: string;
  bubbles: number;
}

export interface RunTimeline {
  id: string;
  description: string;
  events: TimedEvent[];
  curves: CurvePoint[];
  final: CurvePoint;
}

const round = (x: number, dp = 2) => Math.round(x * 10 ** dp) / 10 ** dp;

function makeVessel(s: FixRun["setup"]): Vessel {
  const v = createVessel(s.capacityMl ?? 250);
  v.volumeMl = s.volumeMl ?? 0;
  v.tempC = s.tempC ?? 25;
  for (const [sp, n] of Object.entries(s.species ?? {})) v.species[sp] = n;
  for (const i of s.indicators ?? []) v.indicatorDrops[i] = 3; // a usual dose
  for (const [sp, by] of Object.entries(s.forms ?? {})) (v.forms ??= {})[sp] = { ...by };
  v.sealed = s.sealed ?? false;
  return v;
}

const point = (t: number, v: Vessel): CurvePoint => {
  const r = readings(v, data);
  return {
    t: round(t),
    volumeMl: round(r.volumeMl),
    tempC: round(r.tempC, 1),
    pH: Number.isFinite(r.pH) && r.hasLiquid ? round(r.pH, 2) : null,
    colour: r.hasLiquid ? r.colourLabel : "empty",
    bubbles: round(r.bubbleRate, 4),
  };
};

/** Replay one fixture run, collecting the typed event timeline and reading curves. */
export function playRun(r: FixRun, everyS = 5): RunTimeline {
  const v = makeVessel(r.setup);
  const recv = r.receiver ? makeVessel(r.receiver) : null;
  const events: TimedEvent[] = [];
  const curves: CurvePoint[] = [];
  const cursors = new Map<Vessel, number>();

  const drain = () => {
    for (const [vl, tag] of [
      [v, "source"],
      [recv, "receiver"],
    ] as const) {
      if (!vl) continue;
      const from = cursors.get(vl) ?? 0;
      for (const o of vl.observations.slice(from)) events.push(timed(o, tag));
      cursors.set(vl, vl.observations.length);
    }
  };
  const timed = (o: Observation, vessel: TimedEvent["vessel"]): TimedEvent => ({
    t: round(o.t),
    type: o.type ?? "observation",
    ruleId: o.ruleId ?? "",
    text: o.text,
    why: explain(o),
    vessel,
  });

  let t = 0;
  let next = everyS;
  const push = (p: CurvePoint) => {
    const lastPoint = curves[curves.length - 1];
    if (
      lastPoint &&
      lastPoint.t === p.t &&
      lastPoint.volumeMl === p.volumeMl &&
      lastPoint.tempC === p.tempC &&
      lastPoint.pH === p.pH &&
      lastPoint.colour === p.colour &&
      lastPoint.bubbles === p.bubbles
    )
      return;
    curves.push(p);
  };
  push(point(t, v));
  for (const a of r.actions) {
    switch (a.op) {
      case "ticks": {
        const n = a.n ?? 0;
        for (let i = 0; i < n; i++) {
          t = fastForward(v, data, 0.05, t);
          if (t >= next) {
            push(point(t, v));
            next = Math.round((next + everyS) * 1000) / 1000;
          }
        }
        break;
      }
      case "seal":
        seal(v, t);
        break;
      case "unseal":
        unseal(v, t);
        break;
      case "transfer":
        transfer(v, recv!, a.ml ?? 0, t, a.rateMlS);
        break;
      case "filter":
        filter(v, recv!, t);
        break;
      case "decant":
        decant(v, recv!, t);
        break;
      case "centrifuge":
        centrifuge(v, t);
        break;
      case "addVolume":
        addVolume(v, item(a.item!), a.volumeMl ?? 0, data, t);
        break;
      case "addItem":
        addItem(v, item(a.item!), data, t);
        break;
      case "separate":
        drainLowerLayer(v, recv!, t);
        break;
      case "distil":
        distil(v, recv!, a.headC ?? 100, t);
        break;
      case "gasTest":
        gasTest(v, a.test ?? "splint", t);
        break;
    }
    drain();
    push(point(t, v));
  }
  return { id: r.id, description: r.description, events, curves, final: point(t, v) };
}

const pad = (s: string, n: number) => (s.length >= n ? s : s + " ".repeat(n - s.length));

/** Human-readable timeline: one line per event, its explanation, then the curve table. */
export function formatTimeline(r: RunTimeline): string {
  const out: string[] = [];
  out.push(`run ${r.id} — ${r.description}`);
  out.push(`  ${pad("t", 6)}${pad("type", 14)}${pad("rule", 24)}event`);
  for (const e of r.events) {
    const tag = e.vessel === "receiver" ? " (receiver)" : "";
    out.push(`  ${pad(`${e.t.toFixed(2)}s`, 6)}${pad(e.type, 14)}${pad(e.ruleId, 24)}${e.text}${tag}`);
    if (e.why && e.why !== e.text) out.push(`  ${pad("", 6)}${pad("", 14)}${pad("why:", 24)}${e.why}`);
  }
  if (r.curves.length > 1) {
    out.push("  curve:");
    out.push(`  ${pad("t", 7)}${pad("cm³", 8)}${pad("°C", 7)}${pad("pH", 7)}${pad("colour", 20)}bubbles`);
    for (const p of r.curves) {
      out.push(
        `  ${pad(`${p.t.toFixed(1)}`, 7)}${pad(p.volumeMl.toFixed(1), 8)}${pad(p.tempC.toFixed(1), 7)}${pad(p.pH === null ? "–" : p.pH.toFixed(2), 7)}${pad(p.colour, 20)}${p.bubbles.toFixed(4)}`,
      );
    }
  }
  return out.join("\n");
}

interface FixtureFile {
  runs: FixRun[];
}

export interface CliOptions {
  fixture: string;
  runId?: string;
  everyS: number;
  json: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const args = argv.slice(2);
  const opts: CliOptions = { fixture: resolve("fixtures/scenarios/events.json"), everyS: 5, json: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--json" || a === "json") opts.json = true;
    else if (a === "--every") opts.everyS = Math.max(0.05, Number(args[++i]));
    else if (a.startsWith("--every=")) opts.everyS = Math.max(0.05, Number(a.slice(8)));
    else if (a.startsWith("every=")) opts.everyS = Math.max(0.05, Number(a.slice(6))); // npm swallows --every
    else if (!a.startsWith("--") && !opts.runId && !/\.json$/i.test(a)) opts.runId = a;
    else opts.fixture = resolve(a);
  }
  return opts;
}

/** CLI entry point: prints timelines (or JSON) for one or every run in the fixture. */
export function main(argv: string[] = process.argv): void {
  const opts = parseArgs(argv);
  const file = JSON.parse(readFileSync(opts.fixture, "utf8")) as FixtureFile;
  const runs = (file.runs ?? []).filter((r) => !opts.runId || r.id === opts.runId);
  if (runs.length === 0) {
    const ids = (file.runs ?? []).map((r) => r.id).join(", ");
    console.error(`No run "${opts.runId}" in ${opts.fixture}. Available: ${ids || "(none)"}`);
    process.exitCode = 1;
    return;
  }
  const timelines = runs.map((r) => playRun(r, opts.everyS));
  if (opts.json) {
    process.stdout.write(`${JSON.stringify({ fixture: opts.fixture, timelines }, null, 2)}\n`);
    return;
  }
  process.stdout.write(`EduLabs timeline — ${opts.fixture}\n\n${timelines.map(formatTimeline).join("\n\n")}\n`);
}
