# dg

[Source on GitHub](https://github.com/AnujChhikara/diagram-platform) · [Try the hosted app](https://diagrams.madebetter.dev)

Diagrams you write as text. One small language and one typed model for 26 kinds of diagram, laid out automatically, running as a fully local static browser tool with an optional local CLI and optional local stdio MCP server.

```dg
sequence "Checkout"
buyer -> api: POST /orders
api -> db: INSERT order
api --> buyer: 201 Created
```

The editor runs in your browser and stores your workspace there. Export your .dg files before clearing site data or changing devices.

**Kinds:** system model, architecture (with AWS, Google Cloud, Azure, Kubernetes and technology icons), sequence, flow, state, swimlane, database schema, class, C4, mind map, org chart, gantt, timeline, quadrant, Sankey, Venn, use case, deployment, network, DFD, kanban, user journey, chart, git graph, tree, and WBS.

**Exports:** SVG that follows light and dark themes (fonts and source embedded), PNG, JPEG, vector PDF, a Google Docs-sized PNG, Mermaid, and JSON.

**Imports:** Mermaid, PlantUML, draw.io, and D2.

## Requirements

- **Node.js 24+**
- **pnpm 11+**
- **Git**

## Quick start

Use the hosted app at [diagrams.madebetter.dev](https://diagrams.madebetter.dev), or run the app locally from the public repository:

```bash
git clone https://github.com/AnujChhikara/diagram-platform.git
cd diagram-platform
pnpm install --frozen-lockfile
```

If you [fork the repository](https://github.com/AnujChhikara/diagram-platform/fork), use your fork’s clone URL in the first command above.

Start the local development server:

```bash
pnpm dev
```

Open http://127.0.0.1:5173/editor and paste the example above into the editor. The development server uses its own browser origin and storage.

### Optional build, preview & self-hosting

Build the static site and preview it locally:

```bash
pnpm build
pnpm preview
```

Open the local URL printed by Vite. `pnpm build` outputs a static single-page app to `apps/web/dist`.

To self-host, serve `apps/web/dist` with any static file server that falls back to `index.html` for unknown paths. Client-side routes use `BrowserRouter`:

- `/` — Home
- `/editor` — Local diagram editor
- `/docs` — Language documentation
- `/agents` — Optional local stdio MCP setup
- `/templates` — Starter diagram templates
- `/privacy` — Local storage and MCP privacy notice

Direct loads and refreshes on routes like `/editor` or `/docs` need that fallback. You can run the editor without deploying anything.

## Local storage, backups & privacy

Your browser workspace is stored only in `localStorage` under the key `dg:workspace` (`{ files, active }`). There is no account, backend sync, or tracking; diagrams stay in this browser unless you export or share them. The hosted app behaves the same way, with storage local to that browser origin.

- Storage is **local per origin** (scheme, host, and port). Diagrams saved on one port or host are not shared with another origin, browser profile, or device. The dev, preview, and hosted origins each have their own storage.
- Export or save `.dg` backups before clearing browser data, because clearing site storage permanently deletes `dg:workspace`.

## Optional local CLI

Run commands directly via the root script:

```bash
pnpm dg render examples/place-order.dg
```

Or symlink `bin/dg` onto your `PATH` to invoke `dg` directly.

## Optional local stdio MCP server

The optional MCP server runs as a separate local Node.js process over stdio. It does **not** read from or sync with browser `localStorage` (`dg:workspace`); it works on inline text, JSON models, or local `.dg` files passed to its tools. It has no hosted backend, tokens, or API keys.

Source and setup: https://github.com/AnujChhikara/diagram-platform. Clone and install from the repository root using the [Quick start](#quick-start) commands, then configure your MCP client to start `apps/mcp/src/main.ts` with Node.js using your absolute local path:

```json
{
  "mcpServers": {
    "dg": {
      "command": "node",
      "args": ["/absolute/path/to/diagram-platform/apps/mcp/src/main.ts"]
    }
  }
}
```

Find your absolute checkout path by running `pwd` from the repository root (Windows PowerShell: `(Get-Location).Path`), then replace `/absolute/path/to/diagram-platform` above. If the path contains spaces, keep it quoted in shell commands (for example `node "/absolute/path with spaces/diagram-platform/apps/mcp/src/main.ts"`) and as one JSON string, using forward slashes or escaped backslashes.

Restart or reload your MCP client, then ask it to call `list_kinds`. It should return dg's supported diagram kinds. MCP tools run with your file permissions. Edits with write enabled, imports and exports can overwrite files. Use absolute paths and check the destination folder exists before approving writes.

**Before sharing** — MCP exports include diagram source in SVG, PNG and PDF by default. Set `include_source` to false to omit it. Your AI client may send diagram text, previews and tool results to its provider. Keep secrets out of diagrams.

See [the MCP setup page](https://diagrams.madebetter.dev/agents) for client-specific configuration snippets and the full list of local MCP tools.

## Reference & checks

- Full language reference for plain chat models (and served at `/llms.txt`): [apps/web/public/llms.txt](apps/web/public/llms.txt)
- Type checking and tests:

```bash
pnpm typecheck && pnpm test
```
