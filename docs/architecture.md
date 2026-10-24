# How dg works

This is the guide for working on dg itself.

## The pipeline

```
text (.dg) ──parse──▶ Document (typed model) ──layout──▶ Scene ──render──▶ SVG ──▶ PNG / JPEG / PDF
     ▲                       │
     └──────print────────────┘   (canonical text; comments kept)
```

- **Document** (`packages/model/src/schema.ts`) is the single typed model, described with zod: nodes, edges, sequence steps, view, layout hints, metadata and comments. JSON in and out is validated against it, and `z.toJSONSchema` gives agents its schema.
- **Scene** (`packages/layout/src/scene.ts`) is a flat list of shapes, lines, bands and text with absolute coordinates. Every layout produces one; the renderer only knows about scenes.
- **Rendering** (`packages/render`) turns a scene into SVG with theme classes. Raster and PDF output (`packages/export`) start from that SVG.

## One registry for every kind

`packages/model/src/kinds.ts` declares every kind once: its syntax family, relation style, layout engine, default direction, node types, containers, notes and example. Everything else reads it:

- the parser picks how to read lines (`syntax`, `relations`);
- the printer picks how to write them;
- `core/render.ts` picks the layout engine;
- the editor's highlighting, completion and *New file* list;
- the docs page's generated sections;
- the agent reference (`llms.txt`, [reference.md](reference.md)) and `list_kinds`.

## Packages

| Package | Role |
|---|---|
| `model` | schema, kind registry, node-type rules, icon catalog |
| `dsl` | lexer, parser with diagnostics and fixes, printer, pin text helpers |
| `fonts` | Inter files (read from disk, or handed in as bytes with `provideFonts`), text measurement and wrapping, font subsetting |
| `layout` | one module per engine (`graph`, `sequence`, `lanes`, `mindmap`, `orgchart`, `gantt`, `timeline`, `quadrant`, `sankey`, `venn`), pins and `rank same` (`pins.ts`), the obstacle-avoiding router (`router.ts`) |
| `render` | SVG renderer, light and dark palettes, icon glyphs |
| `export` | PNG and JPEG (resvg, jpeg-js), PDF (pdfkit, svg-to-pdfkit), embedded source |
| `core` | workspaces with `use`, the render entry points, structured edits, the reference builder, disk input. `core/portable` is the part that runs anywhere (no native PNG or PDF). `core/edit` is the browser-safe structured-edit entry (`applyEdits`, `editSource`, `EditOperation`); its `set_direction` operation sets the entry direction of graph and record diagrams and rejects other kinds. `optimizeLayout` accepts optional `limits` (`nodes`, `relations`, `sceneItems`) that can only tighten the 500 / 500 / 5,000 hard bounds |
| `api` | request validation and the render, format, Mermaid and import handlers shared by the Node server and the Worker |
| `mermaid` | Mermaid import and export |
| `importers` | PlantUML, draw.io and D2 import |

| App | Role |
|---|---|
| `apps/cli` + `bin/dg` | the command line |
| `apps/server` | local HTTP API on port 5180 used by the website |
| `apps/web` | React + TypeScript SPA built with Vite: home, editor, docs, agents, diagrams, teams and shared views |
| `apps/cloud` | Cloudflare Worker: the site and API plus Google sign-in, D1, R2 and a job queue ([README](../apps/cloud/README.md)) |
| `apps/mcp` | MCP server for agents |

## Web application

`apps/web/index.html` is the only HTML entry. `src/main.tsx` creates one React root, BrowserRouter and TanStack Query client. `app/App.tsx` keeps the header mounted outside lazy route features; `components/PageBoundary.tsx` contains page/chunk errors without removing navigation. `app/paths.ts` preserves legacy `.html` bookmarks, queries and fragments. The footer is shared except in the full-height editor.

- `src/app/`: routing, page metadata, theme subscription, query configuration and account reconciliation.
- `src/components/`: header, footer, account controls, links and authentication gate.
- `src/features/{home,docs,agents,diagrams,teams,share,editor}/`: typed React route components and their UI.
- `src/shared/`: typed API transport, account/workspace helpers, source dependencies and browser utilities.
- `src/pages/editor.ts` and `canvas.ts`: bounded imperative adapters for CodeMirror and the existing interactive SVG canvas. `mountEditor(root, options)` returns `ready` and `dispose`; the React workbench owns each instance. Importing the modules acquires no DOM resources.

Authentication has one shared `/api/me` query. Only an explicit `cloud:false` enables local Node mode. Network failures and malformed cloud identity responses keep private pages locked with retry controls. Private query keys contain account and workspace identifiers; changing identity cancels/removes only the previous account's cache. Protected React subtrees remount by account, while the header and reserved account-slot geometry remain stable.

The editor journals unsaved text by account and workspace before scheduling a cloud write. Navigation disposes retries, pending requests, listeners, timers, observers, CodeMirror views, canvas resources and URLs. Confirmed saves clear only an exact matching journal. Reopening compares a draft's base against remote text; concurrent conflicts retain the draft and pause saving. Logout preserves journals on the device. Non-idempotent creates and rejected permission/authentication writes are never automatically replayed.

TanStack Query owns examples, diagram lists/sources/history, teams, members, invites, tokens and shared-view state. Reads accept cancellation signals; mutations invalidate related account data. Shared views scope ownership by viewer and suppress late copy responses after leaving a route. OAuth and file downloads use native browser navigation; normal app links use React Router.

The Cloudflare Worker protects direct editor/diagrams/teams entry, including legacy and encoded spellings. Both deployment configurations run the Worker before page fallback, while compiled `/assets/*` bypass it. The asset binding reads `/index.html` directly; API/auth/MCP/share-image routes retain their server handlers. Shared-page metadata still uses streaming HTMLRewriter. See [the frontend guide](../apps/web/README.md) for development and checks.

## Parsing

The parser reads one line at a time. Each line is a statement; an error aborts that line only, so one file reports every problem at once. Diagnostics carry a code, a position and, where possible, a fix (`{line, column, endColumn, text}`). Undeclared ids used in connections become implicit nodes of the kind's default type (with a W201 warning when they look like a typo). Comment lines attach to whatever the next statement creates, so the printer can write them back in place.

## Layout details

- Graph kinds use ELK layered with absolute coordinates and `INCLUDE_CHILDREN` for groups. After ELK, `rankPins` lines up `rank same` nodes and `applyPins` moves pinned nodes and groups, re-fits groups, translates routes that moved rigidly and re-routes the rest (`router.ts`: a straight or Z route when it is clear, otherwise A* over the corners of the other boxes with a cost per bend).
- Text is measured with opentype.js on the bundled Inter, with kerning, so layouts are identical everywhere.

## Adding a kind

1. Add the name to `DIAGRAM_KINDS` and any new node types to `NODE_TYPES` in `schema.ts`, with `NODE_INFO` entries in `kinds.ts`.
2. Add its `KINDS` entry: syntax, relations, layout engine, node types, notes and an example.
3. If the syntax family is new, teach `parser.ts` to read it and `printer.ts` to write it.
4. If the layout engine is new, add a module in `packages/layout/src`, export it, and dispatch to it in `core/src/render.ts`. New shapes go in `ShapeKind` and `render/src/svg.ts`.
5. Add Mermaid export in `packages/mermaid/src/export.ts` (or let it fall back to a flowchart with a note).
6. Add an example file in `examples/`.
7. Run `pnpm build:reference`, then `pnpm test` and `pnpm typecheck`. The registry tests parse and round-trip every example, lay out every kind, and fail if `llms.txt` is stale.
