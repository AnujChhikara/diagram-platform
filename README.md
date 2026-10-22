# dg

Diagrams you write as text. One small language and one typed model for sixteen kinds of diagram, laid out automatically, exported to wherever your documents live, and easy for both people and AI agents to write.

```dg
sequence "Checkout"
person buyer "Buyer"
service api "API" icon=aws-api-gateway
store db "Orders DB" icon=postgres

buyer -> api: POST /orders
api -> db: INSERT order
api --> buyer: 201 Created
```

**Kinds:** system model, architecture (with AWS, Google Cloud, Azure, Kubernetes and technology icons), sequence, flow, state, swimlane, database schema, class, C4, mind map, org chart, gantt, timeline, quadrant, Sankey, Venn.

**Exports:** SVG that follows light and dark themes (fonts and source embedded), PNG, JPEG, vector PDF, a Google Docs PNG that is sharp at 100% zoom, Mermaid for GitHub and GitLab, and JSON.

**Imports:** Mermaid, PlantUML, draw.io and D2.

**Ways to use it:** a local editor with live preview, one-click fixes and drag-to-position; the `dg` command line; an MCP server for agents; and a Cloudflare deployment with Google sign-in, saved diagrams, version history and share links ([apps/cloud](apps/cloud/README.md)).

Everything runs locally by default. Source is maintained in the private [diagram-platform GitHub repository](https://github.com/AnujChhikara/diagram-platform).

Hosted app: [diagrams.madebetter.dev](https://diagrams.madebetter.dev). The cloud version uses Google sign-in to save diagrams.

## Quick start

Use Node.js 24.14 or later and pnpm 11.22.0.

```bash
pnpm install
pnpm dev                                   # editor at http://127.0.0.1:5173/editor.html
ln -s "$PWD/bin/dg" ~/.local/bin/dg        # the command line, once
dg render examples/place-order.dg             # writes examples/place-order.svg
claude mcp add --scope user dg -- node "$PWD/apps/mcp/src/main.ts"   # for agents
pnpm dev:cloud                             # the cloud version locally: sign-in, saved diagrams, sharing
```

If port 5173 is already in use, start the API and editor in separate terminals:

```bash
pnpm --filter @dg/server dev
pnpm --filter @dg/web dev --port 5174
```

Then open http://127.0.0.1:5174/editor.html.

## Repository history

The project was imported from `diagram.zip` without a `.git` directory. Its initial commits group the existing source by subsystem; they do not reconstruct the original development history.

## Documentation

Start with [getting started](docs/getting-started.md), then the [language reference](docs/reference.md) and the [gallery](docs/gallery.md). Everything else is indexed in [docs/](docs/README.md): the [editor](docs/editor.md), [command line](docs/cli.md), [exports](docs/exports.md), [importing](docs/importing.md), [layout](docs/layout.md), [agents](docs/agents.md), [how dg works](docs/architecture.md), [contributing](docs/contributing.md) and the [TODO](docs/TODO.md).

## Checks

```bash
pnpm typecheck && pnpm test
```
