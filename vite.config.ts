import { defineConfig } from "vite";

/** Large parts that seldom change, each in a file of its own: fetched side by side, and kept by the browser when only the lab changes. */
function part(id: string): string | undefined {
  if (id.includes("/node_modules/three/")) return "three";
  if (id.endsWith("/src/data/chemicals_inventory.json")) return "inventory";
}

export default defineConfig({
  base: "./",
  json: { stringify: true }, // JSON.parse reads the big tables faster than the same thing written as code
  build: { target: "es2020", outDir: "dist", assetsInlineLimit: 100000000, cssCodeSplit: false, rollupOptions: { output: { manualChunks: part } } },
});
