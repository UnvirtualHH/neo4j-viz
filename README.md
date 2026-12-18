# neo4j-viz

A browser-based explorer for Neo4j graph databases. Write Cypher with
highlighting and autocompletion, view results as an interactive graph or
table, and edit node properties in place.

Built with [SolidJS](https://solidjs.com), [PixiJS](https://pixijs.com) and
the official [neo4j-driver](https://github.com/neo4j/neo4j-javascript-driver).

## Features

- Cypher editor with syntax highlighting, schema-aware autocompletion,
  problems marked while typing, parameter hints for functions and a
  formatter (the wand button or Shift+Alt+F)
- Graph view (WebGL via PixiJS) with force, radial and tree layouts,
  zoom, minimap and search
- Per-label styling: color, size and caption, like Neo4j Browser
- Drill down: double-click a node to see it with its neighbours, step by
  step through the database; breadcrumbs, Backspace or the mouse's back
  button lead back (Shift+double-click adds neighbours in place instead)
- Multiple databases (choose one in the connection dialog)
- Table view for non-graph results
- Inspect, edit and delete nodes and relationships
- Create nodes and connect them right in the graph: right-click for a
  context menu (create a node at that spot, connect, load neighbours,
  delete), the "+" button, or Shift+drag from one node to another to
  draw a relationship
- Change a node's labels and a relationship's type in its properties
  dialog; dates, times, durations and points are edited in place, keeping
  their time zone or coordinate system
- Undo (Ctrl+Z, or the button in the notice) for creating and deleting:
  a deleted node comes back with its properties and relationships
- Query history and favorites, stored locally in the browser
- Export as PNG or SVG
- German and English UI, light and dark theme

## Getting started

Requirements: Node.js 22.12+ and pnpm (`corepack enable`), Docker for the
local database.

```bash
pnpm install
pnpm db:up                   # Neo4j on bolt://localhost:7687, user neo4j / devpassword
pnpm db:seed                 # optional: sample film graph (replaces all data!)
pnpm dev                     # http://localhost:3000
```

Connect via the database icon in the bottom bar. For sample data run
`:play movies` in the Neo4j Browser at http://localhost:7474.

## Scripts

| Command                       | What it does                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------ |
| `pnpm dev`                    | Dev server with hot reload                                                                 |
| `pnpm build`                  | Production build into `dist/`                                                              |
| `pnpm typecheck`              | TypeScript check                                                                           |
| `pnpm lint` / `pnpm lint:fix` | Biome lint and format                                                                      |
| `pnpm test`                   | Vitest unit tests                                                                          |
| `pnpm check`                  | typecheck, lint and test in one go                                                         |
| `pnpm e2e` / `pnpm e2e:ui`    | Browser tests with Playwright against the local Neo4j (see below)                          |
| `pnpm db:up`                  | Start the local Neo4j (Docker)                                                             |
| `pnpm db:seed`                | Load `scripts/seed.cypher` (wipes the database first)                                      |
| `pnpm db:seed:gods`           | Load the "Graph of the Gods" example instead                                               |
| `pnpm db:seed:synthetic`      | Load a synthetic test graph (2,000 nodes; `scripts/synthetic.cypher` explains other sizes) |
| `pnpm db:seed:labels`         | Load a small town with 200 nodes and 12 labels                                             |

## Browser tests

`e2e/` holds Playwright tests that use the app the way a person does:
running queries, the editor's hints and formatter, creating, linking,
editing and deleting nodes, and undo. They need a running Neo4j:

```sh
pnpm exec playwright install chromium   # once
pnpm db:up
pnpm e2e
```

The tests create their own data (label `E2E`, names starting with
`e2e `) and delete it afterwards; everything else in the database stays
untouched. `NEO4J_URI`, `NEO4J_USER` and `NEO4J_PASSWORD` point them at
another server. A running `pnpm dev` is reused. CI runs them against a
fresh Neo4j container on every pull request.

## Docker

The image builds the app and serves it with nginx:

```bash
docker build -t neo4j-viz .
docker run -p 8080:80 neo4j-viz
```

or `docker compose --profile app up -d --build` for app and database together.

The nginx config sends a Content-Security-Policy and other security headers
(`security-headers.conf`). `connect-src` allows `ws:`/`wss:` to any host,
because the app connects to whatever Neo4j server you enter.

Pushing a version tag (`v1.2.3`) publishes a multi-arch image to
`ghcr.io/unvirtualhh/neo4j-viz` via `.github/workflows/release.yml`.

## Roadmap

See [MODERNISIERUNG.md](MODERNISIERUNG.md) (German) for the modernisation plan,
including the move to Solid 2.
