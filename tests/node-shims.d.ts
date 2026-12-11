// The project ships no @types/node (zero runtime/dev dependencies beyond vite/vitest).
// tests/scenarios.test.ts regenerates the shared fixture once with node:fs; these are
// the two declarations that path needs. Delete this file if @types/node is ever added.
declare const process: { env: Record<string, string | undefined> };

declare module "node:fs" {
  export function writeFileSync(path: string | URL, data: string): void;
}
