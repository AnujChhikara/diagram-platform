# Agents

dg is built so an AI agent can draw a correct diagram on the first try and fix it from the error messages when it doesn't. There are three ways in, from most to least capable.

## 1. The MCP server

Register it once for every project:

```bash
claude mcp add --scope user dg -- node /Users/anuj.chhikara/diagram-platform/apps/mcp/src/main.ts
```

Inside this repository `.mcp.json` registers it automatically. Any MCP client works; the server speaks stdio. The website's Agents page (http://127.0.0.1:5173/agents.html) has copy-ready setup for Claude Code, Codex, OpenCode, Cursor, VS Code, Gemini CLI and Claude Desktop, with this machine's path filled in.

Every diagram tool takes the diagram one of three ways: `source` (the text), `model` (the JSON model, validated against the schema), or `path` (a `.dg` file; files it `use`s are read from the same folder). `files` can carry extra files for `use`.

| Tool | What it does |
|---|---|
| `list_kinds` | Every kind with what it is for, its node types and an example. Start here to pick a kind. |
| `language_reference` | The syntax for one kind (a few hundred tokens), or for everything (about 2,000). |
| `list_icons` | Cloud and technology icon names, filtered by words such as `aws queue`. |
| `list_examples`, `get_example` | Working examples of every kind. |
| `validate` | Errors and warnings with line, column and a fix; optionally the parsed model. |
| `format` | The canonical text. |
| `render` | A PNG the agent can look at (or SVG markup), plus every node's position for pinning. |
| `optimize_layout` | Read-only layout proposal at a destination preset (default `google-docs`): before/after quality and the better of `right` or `down`. Never writes or exports; `applied` and `saved` are always `false`. Specialized kinds get advice only. Core/local MCP defaults refuse diagrams over 500 declared nodes, 500 explicit relations (graph edges and entry sequence messages) or 5,000 scene items before layout. Hosted remote use is tighter (100 nodes, 120 relations, 1,500 scene items, 500 record fields and a 256 KiB bundle); when `expectedRevision` is omitted it measures the current revision, so use the result's `baseRevision` for a later edit. |
| `edit` | Small structured changes: `add_node`, `remove`, `rename`, `set_label`, `set_attr`, `connect`, `disconnect`, `add_field`, `remove_field`, `pin`, `unpin`. Returns the new text and its validation; with `path` and `write: true` the file is updated. |
| `import_diagram` | Mermaid, PlantUML, draw.io or D2 to dg (format detected when omitted). `import_mermaid` remains for Mermaid only. |
| `export` | Write SVG, PNG, JPEG, PDF, a Google Docs PNG, Mermaid or JSON. `include_source` and `include_fonts` default to true. |

The loop that works best, and that the server's instructions describe:

1. `list_kinds`, then `language_reference` for the chosen kind.
2. Write the text (or a JSON model).
3. `validate`, and apply each error's `fix` until it is clean.
4. `render` as PNG and look at it.
5. Use `edit` for small changes rather than rewriting.
6. `export` to a file.

### Remote: your dg account

With the cloud version, agents can work on the diagrams saved in your account from any machine. Create an access token on the Agents page (*Your account*), then add `https://<your-dg-site>/mcp` as a streamable HTTP server with `Authorization: Bearer <token>`. The page shows the exact setup for Claude Code, Codex, OpenCode, Cursor, VS Code, Gemini CLI and Claude Desktop (through `mcp-remote`).

Saving refuses diagrams with errors and makes each successful save its own version. **Updating an existing diagram requires the `revision` from `read_diagram`**; a stale or missing revision returns a 409 conflict with the current revision, version and a semantic diff so the agent can retry safely. Use `preview_changes` to render the candidate picture and see the diff and quality report without spending your save allowance. You can also pass an `idempotencyKey` to make retries safe.

For small targeted changes, `edit_diagram` accepts structured operations (`add_node`, `remove`, `rename`, `set_label`, `set_attr`, `connect`, `disconnect`, `add_field`, `remove_field`, `set_series`, `pin`, `unpin`). It reuses the same engine as the local MCP `edit` tool, validates the result before saving, and rejects stale revisions with the same 409 conflict response. Call `get_capabilities` first to see which operations each kind supports — for example, `mindmap` has no connections, `sequence` has no pins, and only record-style kinds (`er`, `class`) support `add_field`/`remove_field`. Invalid edits return structured diagnostics and are never persisted.

| Tool | What it does |
|---|---|
| `list_workspaces` | Personal workspace and teams, with roles. |
| `list_diagrams` | Saved diagrams with kind, version and revision. |
| `read_diagram` | The source of a saved diagram; copy its `revision` for edits. |
| `write_diagram` | Replace a diagram's full source; requires `revision` for updates. |
| `edit_diagram` | Apply structured operations; validates, audits, and respects `expectedRevision`. |
| `get_capabilities` | Per-kind supported operations and global limits. |
| `preview_changes` | Preview exactly one of `source`/`operations` using `diagramId` and `expectedRevision`; includes diff, quality, diagnostics and PNG/SVG without saving. |
| `quality_report` | Check a saved diagram at a named destination size without saving. |
| `validate_diagram`, `render_diagram` | Check a source or draw a PNG. |
| `share_diagram`, `diagram_history`, `read_version`, `delete_diagram` | Sharing, history and deletion. |

See [apps/cloud](../apps/cloud/README.md#agents-remote-mcp).

## 2. The command line

An agent with a shell can do the same with `dg`:

```bash
dg reference sequence > /tmp/ref.txt
dg validate --json diagram.dg          # fixes included
dg render diagram.dg -o diagram.png    # to look at
dg render diagram.dg                   # the SVG to commit
```

## 3. Just the reference

For a model with no tools, give it [`apps/web/public/llms.txt`](../apps/web/public/llms.txt) (the same text as [the reference](reference.md)) and ask for a `.dg` file. The website serves it at `/llms.txt`.

## Measuring how well agents do

[`evals/`](../evals/README.md) holds 52 prompts written like real requests, covering all 26 kinds, edits of existing diagrams and three broken files to fix, plus a grader:

```bash
node scripts/eval-agents.ts <answers-folder>
```

Each answer is scored on four parts: **correctness** (40: the right kind, labels and 221 expected facts, such as "QA starts after both Backend and Frontend" or "SSO lands in Quick wins"), **edit fidelity** (10), **readability** measured on the rendered picture (30: overlaps, edges through nodes or labels, nodes inside group frames they don't belong to, crossings, text too small at Google Docs page width) and **craft** (20: readable labels, no warnings, a title, nothing unconnected). The report ends with what cost points for each prompt. See [evals/README.md](../evals/README.md).

### Results, 2026-10-22

| Run | Agent's tools | Score | Problems found |
|---|---|---|---|
| 1 | `llms.txt` and `dg validate` | 99 | 5 diagrams too small on a page, 2 quadrant points on the midline |
| 2 | the same, plus layout notes from `dg render` and looking at PNGs | 99 | 3 diagrams still slightly small on a page (two kinds that cannot turn) |

Both runs got every requested fact right except the two midline points in run 1. The stricter grader's value was in finding problems in dg itself. Overlapping labels, a pin dropping a node onto another, parallel edges drawn on top of each other, Sankey labels and flows hidden behind bars, group frames stretched around other nodes, gantt files reporting only their first error, and multi-word icon searches finding nothing were all fixed. Layout notes now tell agents and people when a picture won't read well on a page, and the reference was clarified wherever the agents hesitated.

After long swimlanes and timelines learned to wrap onto several rows, the same answers re-graded at 99 (run 1) and 100 (run 2). The remaining notes are all diagrams that could have used `direction down`.

New kinds expose intent aliases, supported features, limits and Mermaid export compatibility through `list_kinds`. Use `language_reference` with a specific kind to keep context short. Native charts accept a typed `chart` JSON payload and can update individual series with `set_series` in the local MCP `edit` tool. Cloud MCP supports revision-safe structured edits, non-saving previews and full-source writes.

### Revision-safe preview example

After `read_diagram`, call `preview_changes` with:

```json
{
  "diagramId": "<id from read_diagram>",
  "expectedRevision": "<revision from read_diagram>",
  "operations": [{ "op": "set_label", "id": "api", "label": "Public API" }],
  "preset": "github-readme-dark",
  "theme": "dark",
  "format": "png"
}
```

Preview does not save or publish. After reviewing the report/image, apply the same operations through `edit_diagram` with the original `expectedRevision`. If another writer wins first, read and reconcile the 409 response. Use the same idempotency key and payload when retrying a write; different input under the same unexpired key is rejected. Concurrent identical requests commit their receipt and quota usage atomically. The legacy workspace/name/source preview selector is accepted for compatibility; new clients should use the explicit revision contract.

Preview bounds are 100 operations, 64 reachable files / 4 MiB combined source, 500 nodes, 5,000 scene items and 8 MiB SVG. A quality report identifies measurable concerns; it does not guarantee readability in an external document host. See [V1 contracts](../v1/07_RENDER_AND_PREVIEW_CONTRACTS.md).
