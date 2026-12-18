import { fileURLToPath } from "node:url";
import solidPlugin from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

/**
 * The Content Security Policy, for hosts that cannot send headers (GitHub
 * Pages, the desktop app). nginx sends the same policy as a header, plus
 * frame-ancestors, which only works there: keep security-headers.conf in
 * step. connect-src allows ws:/wss: to any host, because the browser
 * talks to whatever Neo4j server the user enters (Bolt over WebSocket).
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

/** Adds the policy to the built page only: the dev server needs more. */
const cspMeta = (): Plugin => ({
  name: "csp-meta",
  apply: "build",
  transformIndexHtml: () => [
    {
      tag: "meta",
      attrs: { "http-equiv": "Content-Security-Policy", content: CSP },
      injectTo: "head-prepend",
    },
  ],
});

export default defineConfig({
  // Relative paths: the same build runs at the root (Docker), under a
  // path (GitHub Pages: /neo4j-viz/) and in the desktop app.
  base: "./",
  plugins: [solidPlugin(), tailwindcss(), cspMeta()],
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
