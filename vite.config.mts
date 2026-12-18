import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Go serves the HTML shell and routes; Vite builds only browser assets.
export default defineConfig({
  publicDir: "public",
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  plugins: [react(), {
    name: "secretdrop:assets",
    apply: "build",
    closeBundle() {
      const dist = new URL("./internal/web/dist/", import.meta.url);
      writeFileSync(new URL(".gitkeep", dist), "");
      // Static bundles only. Keep negotiated gzip variants outside /assets.
      mkdirSync(new URL(".gzip/", dist), { recursive: true });
      for (const name of readdirSync(new URL("assets/", dist))) {
        if (!/\.(js|css|svg)$/.test(name)) continue;
        const raw = readFileSync(new URL("assets/" + name, dist));
        writeFileSync(new URL(".gzip/" + name, dist), gzipSync(raw, { level: 9 }));
      }
    },
  }],
  build: {
    outDir: "internal/web/dist",
    emptyOutDir: true,
    manifest: true,
    // Self-hosted fonts are referenced from CSS and must stay separate files:
    // the CSP allows `font-src 'self'` and nothing inline.
    assetsInlineLimit: 0,
    rollupOptions: { input: ["src/main.tsx", "src/viewer.tsx", "src/tool.tsx"] },
  },
});
