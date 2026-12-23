// The project ships no @types/node (zero runtime/dev dependencies beyond vite/vitest).
// The build/test tooling only needs these few declarations: fixture regeneration writes JSON,
// and the timeline CLI reads a fixture file and prints to the terminal.
// Delete this file if @types/node is ever added.

declare const process: {
  env: Record<string, string | undefined>;
  argv: string[];
  stdout: { write(text: string): void };
  stderr: { write(text: string): void };
  exitCode?: number;
};

declare module "node:fs" {
  export function writeFileSync(path: string | URL, data: string): void;
  export function readFileSync(path: string | URL, encoding: "utf8"): string;
  export function readdirSync(path: string, options: { recursive: true }): string[];
}

declare module "node:path" {
  export function resolve(...parts: string[]): string;
}
