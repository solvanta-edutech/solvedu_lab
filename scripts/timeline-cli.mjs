// Launches the TypeScript timeline core through Vite's SSR loader.
// No extra dependencies: Vite is already a devDependency and transpiles TS + JSON for us.
//
//   npm run timeline -- fixtures/scenarios/events.json
//   npm run timeline -- fixtures/scenarios/events.json acid-metal
//   node scripts/timeline-cli.mjs fixtures/scenarios/events.json acid-metal --every 1 --json
//
// (npm reserves leading --flags for itself, hence the `every=1` form is accepted too.)

import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  appType: "custom",
  logLevel: "error",
  server: { middlewareMode: true },
});
try {
  const core = await server.ssrLoadModule("/scripts/timeline.ts");
  core.main(process.argv);
} finally {
  await server.close();
}
