// Stage 2 shared fixture: the SAME JSON file is run by this Vitest suite and by
// app/test/scenarios_test.dart in the Flutter app, so the two engines must agree
// tick for tick on condition-dependent rates.
//
// Golden values are produced by the TS engine:
//   REGEN_FIXTURE=1 npx vitest run tests/scenarios.test.ts    (PowerShell: $env:REGEN_FIXTURE=1; ...)
// then committed; the Dart run must reproduce them within the tolerances below.

import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fixture from "../fixtures/scenarios/rates.json";
import dataJson from "../src/data/reactions.json";
import { createVessel, fastForward } from "../src/engine/chemistry";
import type { ReactionData } from "../src/engine/types";

const data = dataJson as unknown as ReactionData;

interface RunSpec {
  label: string;
  tempC?: number;
  volumeMl: number;
  species: Record<string, number>;
  forms?: Record<string, Record<string, number>>;
  stirred?: boolean;
  expect: { progress: number; tempC: number };
}

/** Declarative cross-run checks, evaluated identically by the Dart suite. */
interface Relation {
  op: "gt" | "eq" | "ratio";
  lhs: string;
  rhs: string;
  value?: number; // ratio: expected lhs/rhs
  tolerance?: number; // ratio: allowed absolute deviation
}

interface Scenario {
  id: string;
  description: string;
  reaction: string;
  ticks: number;
  runs: RunSpec[];
  relations: Relation[];
}

const scenarios = (fixture as unknown as { scenarios: Scenario[] }).scenarios;

function run(sc: Scenario, spec: RunSpec) {
  const v = createVessel();
  v.volumeMl = spec.volumeMl;
  v.tempC = spec.tempC ?? 25;
  for (const [s, n] of Object.entries(spec.species)) v.species[s] = n;
  if (spec.forms) v.forms = structuredClone(spec.forms);
  v.stirred = spec.stirred ?? false;
  fastForward(v, data, sc.ticks * 0.05, 0);
  return { progress: v.progress[sc.reaction] ?? 0, tempC: v.tempC };
}

function evaluate(rel: Relation, values: Record<string, number>) {
  const lhs = values[rel.lhs];
  const rhs = values[rel.rhs];
  expect(lhs, `${rel.lhs} exists`).toBeDefined();
  expect(rhs, `${rel.rhs} exists`).toBeDefined();
  if (rel.op === "gt") expect(lhs, `${rel.lhs} > ${rel.rhs}`).toBeGreaterThan(rhs);
  else if (rel.op === "eq") expect(lhs, `${rel.lhs} == ${rel.rhs}`).toBe(rhs);
  else expect(Math.abs(lhs / rhs - (rel.value ?? NaN)), `${rel.lhs}/${rel.rhs}`).toBeLessThanOrEqual(
    rel.tolerance ?? 0,
  );
}

if (process.env.REGEN_FIXTURE) {
  const rebuilt = {
    description: fixture.description,
    tickDt: fixture.tickDt,
    scenarios: scenarios.map((sc) => ({
      id: sc.id,
      description: sc.description,
      reaction: sc.reaction,
      ticks: sc.ticks,
      runs: sc.runs.map((r) => ({ ...r, expect: run(sc, r) })),
      relations: sc.relations,
    })),
  };
  writeFileSync(
    new URL("../fixtures/scenarios/rates.json", import.meta.url),
    `${JSON.stringify(rebuilt, null, 2)}\n`,
  );
}

describe("stage 2 shared fixture: fixtures/scenarios/rates.json", () => {
  for (const sc of scenarios) {
    it(`${sc.id}: ${sc.description}`, () => {
      const progress: Record<string, number> = {};
      const temps: Record<string, number> = {};
      for (const spec of sc.runs) {
        const got = run(sc, spec);
        progress[spec.label] = got.progress;
        temps[spec.label] = got.tempC;
        expect(got.progress, `${sc.id}/${spec.label} progress`).toBeCloseTo(spec.expect.progress, 9);
        expect(got.tempC, `${sc.id}/${spec.label} tempC`).toBeCloseTo(spec.expect.tempC, 6);
      }
      for (const rel of sc.relations) evaluate(rel, progress);
    });
  }
});
