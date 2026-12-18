# neo4j-viz

A browser-based explorer for Neo4j graph databases. Write Cypher with
highlighting and autocompletion, view results as an interactive graph or
table, and edit node properties in place.

Built with [SolidJS](https://solidjs.com), [PixiJS](https://pixijs.com) and
the official [neo4j-driver](https://github.com/neo4j/neo4j-javascript-driver).

## Getting it

The app runs entirely in the browser and talks to Neo4j directly (Bolt over
WebSocket); there is no server part. Pick what suits you:

- **Desktop app** for Windows, macOS and Linux: download it from the
  latest [release](https://github.com/UnvirtualHH/neo4j-viz/releases).
  It connects to any Neo4j, `bolt://` included, with no HTTPS limits. The
  builds are not signed, so the system warns the first time: on Windows
  choose "More info" → "Run anyway"; on macOS open it once, then
  allow it under System Settings → Privacy & Security → "Open Anyway".

- **Online:** <https://unvirtualhh.github.io/neo4j-viz/>. Works right away
  with Neo4j Aura (`neo4j+s://…`). Because the page is served over HTTPS,
  browsers only allow encrypted connections to other machines: use
  `bolt+s://` or `neo4j+s://`, which needs a certificate on the server. A
  Neo4j on your own machine (`bolt://localhost:7687`) works too; some
  browsers ask first whether the page may reach the local network.
- **Docker**, next to your own Neo4j, also without HTTPS:
  `docker run -p 8080:80 ghcr.io/unvirtualhh/neo4j-viz`, then open
  <http://localhost:8080>.
- **Any web server:** every [release](https://github.com/UnvirtualHH/neo4j-viz/releases)
  has the built app as a zip. Unpack it anywhere, at any path.

## Features

- Cypher editor with syntax highlighting, schema-aware autocompletion,
  problems marked while typing, parameter hints for functions and a
  formatter (the wand button or Shift+Alt+F)
- Graph view (WebGL via PixiJS) with force, radial and tree layouts,
  zoom, minimap and search; the force layout runs in a Web Worker, so the
  page stays responsive while large graphs settle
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
- Backup and restore (see below): save a database, some labels or what
  the graph shows,
  to a file and load it back, on any edition and on Aura; plus the
  matching `neo4j-admin` commands for a real server backup
- A warning before a query deletes or changes a lot, with "back up and
  run"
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

## Backup and restore

The database button with the arrow in the bottom bar opens a wizard with
three tabs:

- **Back up** writes data and schema (constraints, indexes) to a file,
  the whole database, only nodes with chosen labels, or just what the
  graph shows at the moment. It works over the
  normal connection, so also with Community Edition and Aura, where
  `neo4j-admin backup` is not available. Files are JSON Lines, gzipped by
  default; property values keep their exact type (integers, floats, dates
  with time zones, points, durations, byte arrays). The format is
  described in `src/utils/backup/format.ts`.
- **Restore** checks a file first and shows what it holds, then either
  adds it to the database or replaces everything (after typing the
  database name). A restore that is cancelled or fails can be taken back:
  until it finishes, everything it added carries a temporary label.
- **Server backup** builds the `neo4j-admin` commands for a real backup
  of your setup (Docker Compose, Docker, Linux service, zip/tar install,
  Aura) and edition, for Bash or PowerShell, ready to copy.

Not included in the file: users, roles and server settings. Neo4j offers
no frozen snapshot over a connection, so back up while nobody writes.

Before the editor runs a query that deletes or changes anything, it asks
Neo4j for the plan (`EXPLAIN`, which runs nothing) and reads how many
nodes and relationships would be hit. From about 25 deleted or 250
changed it asks first: cancel, run, or back up the whole database and
then run. Small changes and queries that only read or add never ask.
"Don't ask again in this session" and a switch in the settings turn it
off.

## Browser tests

`e2e/` holds Playwright tests that use the app the way a person does:
running queries, the editor's hints and formatter, creating, linking,
editing and deleting nodes, undo, backup and restore, and the warning
before large changes. They need a running Neo4j:

```sh
pnpm exec playwright install chromium   # once
pnpm db:up
pnpm e2e
```

The tests create their own data (label `E2E`, names starting with
`e2e `) and delete it afterwards; everything else in the database stays
untouched. `NEO4J_URI`, `NEO4J_USER` and `NEO4J_PASSWORD` point them at
another server. The test for "replace everything" empties the database and
only runs with `E2E_ALLOW_WIPE=1`, as in CI; locally, point it at a
throwaway database. A running `pnpm dev` is reused. CI runs them against a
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

The built page also carries the policy as a meta tag (`vite.config.ts`),
for hosts that cannot send headers, such as GitHub Pages.

## Releasing

1. Add a section for the new version to [CHANGELOG.md](CHANGELOG.md) and
   set the same version in `package.json`.
2. Merge that to `main`, then tag it and push the tag:

   ```bash
   git tag v0.3.0
   git push origin v0.3.0
   ```

`.github/workflows/release.yml` then runs all checks, including the browser
tests, and ships:

- a multi-arch image to `ghcr.io/unvirtualhh/neo4j-viz` (`0.3.0`, `0.3`,
  `latest`),
- the app to GitHub Pages,
- a GitHub release with the changelog section as notes, the desktop apps
  (Windows installer, macOS dmg for Apple silicon and Intel, Linux AppImage
  and deb) and the built web app as a zip.

A tag with a suffix (`v0.4.0-rc.1`) is a prerelease: image and release,
but no `latest` and no Pages update. The tag has to match `package.json`.

Once, before the first release, in the repository settings:

- under Pages, choose "GitHub Actions" as the source;
- under Environments → `github-pages`, add a deployment rule for tags
  matching `v*` (by default only `main` may deploy, and a release comes
  from a tag).

## Desktop app

The desktop app ([Tauri](https://tauri.app)) is the same web app in a
native window, using the system's web view; there is no native code
beyond opening the window. Building it needs
[Rust](https://rustup.rs) and, per platform, the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) (on Windows:
the Visual Studio C++ build tools).

```bash
pnpm tauri dev     # the app window on the Vite dev server, with hot reload
pnpm tauri build   # installer for this platform in src-tauri/target/release/bundle
```

Its version comes from `package.json`. Without a local Rust setup, let
GitHub build it: `.github/workflows/desktop.yml` runs for pull requests
that touch the app (`src-tauri/`, `package.json`) and on demand (Actions →
Desktop → Run workflow), and attaches the installers to the run.

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md): free to use, change and share
for any noncommercial purpose, such as personal use, study, research,
hobby projects, and use by schools, charities and public bodies.
Commercial use, including use inside a company and selling or bundling the
app or code, needs a separate license: please
[open an issue](https://github.com/UnvirtualHH/neo4j-viz/issues) to ask.

neo4j-viz is an independent project, not made or endorsed by Neo4j, Inc.
Neo4j is a trademark of Neo4j, Inc.
