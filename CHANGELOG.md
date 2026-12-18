# Changelog

What changed from version to version. The newest version comes first.
A release takes its notes from its section here.

## Unreleased

- New license: PolyForm Noncommercial 1.0.0 (see LICENSE.md) instead of
  MIT. Free for any noncommercial use; commercial use needs a separate
  license.

## 0.4.0

### New

- Desktop app for Windows, macOS and Linux, built with Tauri: the same app
  in its own window, with no HTTPS limits on the connection. Every release
  now has an installer for Windows, a dmg for macOS (Apple silicon and
  Intel) and an AppImage and a deb for Linux.

## 0.3.0

The first release with ready-made builds: on GitHub Pages, as a Docker
image and as a zip to host anywhere.

### New

- Graph engine rewritten on PixiJS 8 and d3-force, with force, radial and
  tree layouts. The force layout runs in a Web Worker, so the page stays
  responsive while large graphs settle.
- Drill-down: double-click a node to see its neighbourhood, and go back.
- Create, connect, edit and delete nodes and relationships in the graph,
  including labels, relationship types, dates and points, with undo.
- Per-label styling (colour, size, caption) and a legend for all labels.
- Cypher editor with highlighting, autocomplete, parameter hints, syntax
  checks while typing and a formatter (Shift+Alt+F).
- Backup and restore: save the whole database, some labels or what the
  graph shows to a file and load it back, on any edition and on Aura;
  plus the matching `neo4j-admin` commands for a real server backup.
- A warning before a query deletes or changes a lot, with "back up and
  run".
- Search with Enter to jump between matches, minimap, PNG and SVG export,
  light and dark mode, German and English.
- Connection dialog: Enter connects, and a hint explains why a page
  served over HTTPS needs `bolt+s://` or `neo4j+s://`.

### Under the hood

- Solid 2, Vite 8, TypeScript 7, Tailwind 4, Biome, Vitest.
- Browser tests with Playwright against a real Neo4j, in CI.
- The built page carries its Content Security Policy as a meta tag, and
  uses relative paths, so it runs at any path.
