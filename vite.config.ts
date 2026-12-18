import { fileURLToPath } from "node:url";
import solidPlugin from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [solidPlugin(), tailwindcss()],
  resolve: {
    alias: {
      // Parts of the Cypher package it does not export: its syntax check
      // without the 5.7 MB semantic analysis (see src/utils/editor/cypherLint.ts).
      // The package version is pinned exactly, so these paths hold.
      "@cypher-internals": fileURLToPath(
        new URL(
          "./node_modules/@neo4j-cypher/language-support/dist/esm/project/language-support/src",
          import.meta.url
        )
      ),
    },
  },
  server: {
    port: 3000,
  },
  build: {
    target: "esnext",
    // The main chunk (Pixi + Neo4j driver) and the lazily loaded Cypher
    // parser are both just over 1 MB minified (~300 KB gzip). That is known
    // and fine; warn only if something grows well beyond it.
    chunkSizeWarningLimit: 1600,
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
