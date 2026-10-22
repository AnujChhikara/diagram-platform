# Diagram platform: spec

Status: draft, 2026-10-22. Local only: this repo has no remote and is not pushed anywhere.

## 1. Problem

- Creating a diagram means first choosing a tool, and each tool's output only works well in its own place.
- Diagrams don't travel between documents:
  - Google Docs can't take SVG, so diagrams go in as PNGs that readers have to zoom.
  - Mermaid only renders on platforms that support it.
  - Lucid's "SVG" is a PNG wrapped in an SVG.
  - Diagrams embedded from a URL go stale behind GitHub's image cache.
- Authoring is slow:
  - Canvas tools are all dragging.
  - Text tools give little layout control.
  - Every diagram type has its own syntax.
- Agents do badly with today's formats:
  - draw.io XML and Excalidraw JSON cost 10-25× more tokens than Mermaid, and agents get coordinates wrong in them.
  - Agent-written Mermaid fails to parse often (about 30% on the first try in one study).
  - No tool returns errors precise enough to fix, offers small edits instead of full regeneration, or lays out the same input the same way every time.

## 2. Goals

1. **One typed model, one DSL** for every diagram type in v1, with a shared system model so different diagrams of the same system reuse the same nodes.
2. **Agent experience first:**
   - a compact DSL
   - exact errors with suggested fixes
   - a render-and-look loop
   - small patch operations
   - deterministic layout
   - one tool surface for the CLI and the MCP server
3. **Developer experience:**
   - a CLI that fits git and CI
   - later, a web editor where code and canvas stay in sync and dragging pins positions
4. **Export that works where docs live.** v1 targets:
   - Google Docs
   - Markdown on GitHub and GitLab
   - SVG, PNG, JPEG and PDF files
5. **Every export can be edited again:** the diagram source is embedded in the PNG, SVG and PDF.

## 3. Non-goals (v1)

- Data charts (bar, pie, sankey): leave them to Vega-Lite.
- Real-time multi-user editing.
- Hosting the platform for others. It runs locally, and the hosted render service comes later.
- Confluence, Notion and Slides as targets. Plain image export covers them for now.

## 4. Diagram families

| Family | Shape | v1 |
|---|---|---|
| Flow | Graph: flowchart, decision tree, state machine, DFD | yes |
| Sequence | Lifelines and messages: sequence diagram, request flow, API trace | yes |
| Architecture | Nested containers: C4, cloud and infra, deployment, component maps, event topologies | yes |
| Data | Tables and relations: ER, DB schema, class | v2 |
| Lanes / matrix | Swimlanes, cross-functional flow, RACI, quadrant | v2 |
| Time | Gantt, timeline, user journey | v2 |
| Freeform | Sketches and annotations over any of the above | v3 |

## 5. The typed model (IR)

The DSL, Mermaid import, patch operations and, later, the canvas all produce the same JSON model. That model is the source of truth, and every renderer and exporter reads it.

```ts
type Document = {
  version: "dg/1"
  kind: "model" | "flow" | "sequence" | "architecture"
  title?: string
  uses: string[]
  nodes: Node[]
  edges: Edge[]
  steps?: Step[]
  view?: View
  layout?: Layout
}

type Node = {
  id: string
  type: NodeType
  label?: string
  parent?: string
  icon?: string
  attrs: Record<string, string>
}

type NodeType =
  | "person" | "service" | "worker" | "store" | "queue" | "external" | "group"
  | "start" | "end" | "step" | "decision" | "state"

type Edge = {
  id: string
  from: string
  to: string
  label?: string
  style: "sync" | "async" | "reply" | "fail"
}

type Step =
  | { kind: "message"; from: string; to: string; label?: string; style: Edge["style"] }
  | { kind: "note"; over: string[]; text: string }
  | { kind: "fragment"; type: "alt" | "opt" | "loop" | "par"; branches: { guard?: string; steps: Step[] }[] }

type View = { show?: string[]; hide?: string[]; direction: "right" | "down" }

type Layout = { pins: Record<string, { x: number; y: number }>; ranks: string[][] }
```

Rules:
- Node ids are explicit and stable. Edge ids are derived (`from->to#n`), so patches and diffs stay stable.
- What a diagram means (`nodes`, `edges`, `steps`) is stored apart from where things are placed (`layout`). The canvas only ever writes `layout`.
- The model is versioned (`dg/1`), and a JSON Schema generated from the types is published for agents.

## 6. The DSL

Design rules:
- One statement per line, so agents can patch it and diffs stay clean.
- One grammar for every family. The header line says which family it is.
- Arrow syntax is close to Mermaid, so agents can carry over what they already know.
- A line whose first non-space character is `#` is a comment.
- Statements may appear in any order. The canonical form is: the header, `use` and view lines in one block, then nodes, then edges or steps, then `@layout`, with one blank line between blocks.
- Input is lenient and output strict: `a -> b: yes` is accepted in a flow, and `dg fmt` prints it as `a -> b "yes"`.
- Ids are `[A-Za-z_][A-Za-z0-9_]*`. Without `use`, an id used in an edge, message or note that was never declared becomes an implicit node (a `step` in a flow, a `service` elsewhere). Implicit nodes are not printed back. When an implicit id of 4+ characters is close to a declared one, the parser warns (`W201`) with a fix. With `use`, every id must come from this file or the used one (`E104`).
- A canonical formatter (`dg fmt`) guarantees `parse(print(model)) == model`.

### 6.1 Shared system model (`system.dg`)

```
model shop

person customer "Customer"
group cluster "Kubernetes" {
  service api "API" icon=fastapi
  service checkout "Checkout"
  worker fulfil "Fulfilment worker" icon=nodejs
}
store pg "Postgres" icon=postgres
store redis "Redis" icon=redis
external carrier "Shipping carrier"

api -> pg "SQL"
checkout -> redis "cart locks"
fulfil ->> checkout "status updates"
```

### 6.2 Architecture view

```
architecture "Order path"
use ./system.dg
show customer, checkout, fulfil, redis, carrier
direction right
```

### 6.3 Sequence

```
sequence "Place an order"
use ./system.dg

customer -> checkout: POST /orders
checkout -> redis: SET cart lock NX
alt lock free
  checkout ->> fulfil: queue order
  checkout --> customer: 200
else lock held
  checkout -x customer: 409
end
note over fulfil: picks and packs within the hour
```

### 6.4 Flow

```
flow "Assign or queue"
direction down

start in "New support ticket"
decision ready "An agent free with the right skills?"
step admit "Assign to the least busy agent"
end reject "Queue for the next shift"

in -> ready
ready -> admit "yes"
ready -> reject "no"
```

### 6.5 Arrows

| Arrow | Style | Rendered as |
|---|---|---|
| `->` | sync | solid line, filled head |
| `->>` | async | solid line, open head |
| `-->` | reply | dashed line |
| `-x` | fail | solid line, cross head |

### 6.6 Layout hints (written by the canvas, writable by hand)

```
@layout
pin api 120 80
rank same api checkout
```

### 6.7 Errors

Each error has a code, a line and column, a message, and a suggested fix where one exists, for example:

```
system.dg:7:12 E104 unknown node "redsi"; did you mean "redis"?
```

`dg validate --json` prints the same errors as JSON for agents.

## 7. Mermaid

**Import** (`dg import mermaid`):
- `flowchart` and `graph` become `flow`; `sequenceDiagram` becomes `sequence`; subgraphs become groups.
- Anything that doesn't map comes back as a warning with its line number, never as a silent drop.

**Export** (`dg export --mermaid`):
- `flow` becomes `flowchart` and `sequence` becomes `sequenceDiagram`.
- `architecture` becomes a `flowchart` with subgraphs. Icons, pins and arrow styles Mermaid lacks are lost, and each loss is listed as a warning.
- Output is checked against Mermaid 11, the version GitLab renders. GitHub's version still needs confirming.

## 8. Export targets

### 8.1 Files
- **SVG:** fonts embedded, no external references; dark mode through `prefers-color-scheme`; the diagram source stored in `<metadata>`.
- **PNG / JPEG:** rendered from the SVG with resvg (no browser) at 1×, 2× or 3×; the PNG keeps the source in an `iTXt` chunk.
- **PDF:** vector, with the source attached.

### 8.2 Markdown (GitHub / GitLab)
- **Default:** `diagrams/x.dg` sits beside `diagrams/x.svg` in the repo, and the Markdown links the SVG with a relative path. It's versioned with the code and isn't cached by GitHub's image proxy.
- **Optional:** emit a ```` ```mermaid ```` block instead, rendered natively by both platforms (lossy, see section 7).
- `dg check` exits non-zero when an SVG is older than its source; this runs in CI.

### 8.3 Google Docs
Docs API limits: PNG, JPEG or GIF only, under 50 MB, at most 25 megapixels. The image is copied into the doc when inserted, and replacing it in place crops to the old size.

- **Rendering:** sized to the page width, at about 1,870 px wide (3×). The scale drops automatically to stay under 25 MP, and long sequence diagrams can be split into parts.
- **Apps Script add-on:**
  - **Insert:** the add-on fetches the PNG with your sign-in and inserts the image data, so no public URL is needed.
  - **Tagging:** the alt text holds `dg:<id>`, and the image links to the source.
  - **Update all:** refreshes every tagged image. It deletes and re-inserts the image when its aspect ratio changed, so nothing is cropped.
- **Until the add-on exists:** `dg export --docs` writes a page-width 3× PNG, and `--copy` puts it on the clipboard.

## 9. Agent surface

The CLI and the MCP server expose the same operations:

| Operation | Does |
|---|---|
| `get_schema` | DSL reference and JSON Schema, under 1k tokens |
| `validate` | Errors with fixes, plus the common auto-fixes |
| `render` | SVG or PNG; the PNG goes back to the agent so it can look at the result |
| `patch` | Small edits (`add_node`, `add_edge`, `remove`, `set_label`, `move_into`, `pin`) applied to the model, then printed back in canonical form |
| `export` | Any format in section 8 |
| `import` | Mermaid |
| `list_icons` | The available icon names |

The repo also ships an `llms.txt` and an agent skill file.

## 10. Success criteria

- An agent writes a valid diagram on the first try at least 90% of the time, and at least 99% within 3 rounds of `validate`. This is measured on a fixed prompt set in the repo.
- The same input renders a byte-identical SVG every time.
- A 3× PNG inserted in Google Docs reads at 100% zoom with no zooming in.
- Exporting to Mermaid gives output that renders on GitLab for every v1 flow and sequence example.
- Rendering and exporting to SVG or PNG takes under 300 ms for a 50-node diagram on a laptop.
