import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/* Stage B3: the bridge is the only way in. Types cannot enforce that, so this does. */

const CHANGES_A_VESSEL = [
  "addItem", "addVolume", "note", "recordUnrinsed", "flushUnrinsed", "seal", "unseal", "heatStep", "step", "fastForward", "splintTest", "gasTest",
  "transfer", "filter", "centrifuge", "decant", "drainLowerLayer", "distil", "tipOutSolids", "createVessel", "seedDissolvedAir", "releaseToOpen", "openGasStep",
];

const files = readdirSync("src", { recursive: true }).filter((f) => f.endsWith(".ts") && !f.startsWith("engine"));

/** Names a file imports as values (not types) from the engine or from live/air. */
function imported(source: string): string[] {
  const out: string[] = [];
  for (const [, names, from] of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    if (!/engine\/|\/air$/.test(from)) continue;
    for (const n of names.split(",")) if (n.trim() && !n.trim().startsWith("type ")) out.push(n.trim().split(/\s+as\s+/)[0]);
  }
  return out;
}

describe("B3 one way into the chemistry engine", () => {
  it("looks at the whole app", () => {
    expect(files.length).toBeGreaterThan(30);
    expect(files).toContain("main.ts");
    expect(imported('import { step as go, readings } from "./engine/chemistry";')).toEqual(["step", "readings"]);
  });
  it.each(files)("%s does not change a vessel behind the bridge", (f) => {
    const source = readFileSync(`src/${f}`, "utf8");
    expect(imported(source).filter((n) => CHANGES_A_VESSEL.includes(n))).toEqual([]);
    expect(source).not.toMatch(/import\s*\*\s*as\s+\w+\s+from\s+"[^"]*engine\//);
    expect(source).not.toMatch(/\.engineVessel\(|registry\.replace\(/);
  });
});
