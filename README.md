# dg

Diagrams you write as text. One small language and one typed model for 26 kinds of diagram, laid out automatically, running as a fully local static browser tool with an optional local CLI and optional local stdio MCP server.

```dg
sequence "Checkout"
person buyer "Buyer"
service api "API" icon=aws-api-gateway
store db "Orders DB" icon=postgres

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

## Quick start (static browser tool)

On this Mac the prepared checkout includes the build and dependencies. Double-click **Open Diagrams.command** to open the app at http://127.0.0.1:4173. Leave its window open while editing. Return to that same address and browser profile to find your work. The development server uses a separate port and therefore has its own storage.

For a fresh checkout, install workspace dependencies from the repository root:

```bash
pnpm install
```

Start the local development server:

```bash
pnpm dev
```

Or build the static site and preview it locally:

```bash
pnpm build
pnpm preview
```

### Build output & SPA routing

`pnpm build` outputs a static single-page app to `apps/web/dist`.

Client-side routes use `BrowserRouter`:

- `/` — Home
- `/editor` — Local diagram editor
- `/docs` — Language documentation
- `/agents` — Optional local stdio MCP setup
- `/templates` — Starter diagram templates
- `/privacy` — Local storage and MCP privacy notice

Any static file server serving `apps/web/dist` must fall back to `index.html` for unknown paths so direct loads and page refreshes on routes like `/editor` or `/docs` resolve to the app. No remote deployment is required or configured.

## Local storage & backups

Your browser workspace is stored in `localStorage` under the key `dg:workspace` (`{ files, active }`).

- Storage is **local per origin** (scheme, host, and port). Diagrams saved on one port or host are not shared with another origin, browser profile, or device.
- Export or save `.dg` backups before clearing browser data, because clearing site storage permanently deletes `dg:workspace`.

## Optional local CLI

Run commands directly via the root script:

```bash
pnpm dg render examples/place-order.dg
```

Or symlink `bin/dg` onto your `PATH` to invoke `dg` directly.

## Optional local stdio MCP server

The optional MCP server runs as a separate local Node.js process over stdio. It does **not** read from or sync with browser `localStorage` (`dg:workspace`); it works on inline text, JSON models, or local `.dg` files passed to its tools.

After running `pnpm install` from the repository root, configure your MCP client to start `apps/mcp/src/main.ts` with Node.js using your absolute local path (no tokens or secrets needed):

```json
{
  "mcpServers": {
    "dg": {
      "command": "node",
      "args": ["/path/to/diagram-platform/apps/mcp/src/main.ts"]
    }
  }
}
```

Replace `/path/to/diagram-platform` with the absolute path to your local checkout.

**Privacy note:** dg does not include a built-in AI model. Your chosen AI client may send diagram content, rendered previews, or tool outputs to its AI provider according to that provider's privacy policy.

See the in-app `/agents` page for client-specific configuration snippets and the full list of local MCP tools.

## Reference & checks

- Full language reference for plain chat models (and served at `/llms.txt`): [apps/web/public/llms.txt](apps/web/public/llms.txt)
- Type checking and tests:

```bash
pnpm typecheck && pnpm test
```
