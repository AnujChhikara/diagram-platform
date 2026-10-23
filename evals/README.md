# Agent evals

How well does an AI agent write dg diagrams from a plain request? This folder holds 52 requests written the way people actually ask, and a grader that scores the agent's answers automatically.

## What's here

| Path | What it is |
|---|---|
| `prompts.json` | The 52 requests. Every kind appears at least twice. Some are detailed, some vague, three are edits of a given diagram and three are "fix this broken diagram". |
| `../scripts/eval-agents.ts` | The grader. |
| `fixtures/perfect/` | Hand-written answers to four prompts. The grader gives each 100; the test checks this. |

## Running an eval

1. Start a fresh agent session with no knowledge of this repo beyond one of:
   - the language reference, `apps/web/public/llms.txt` (regenerate it first with `pnpm build:reference`), or
   - the dg MCP server (`node apps/mcp/src/main.ts`), so the agent can call `list_kinds`, `language_reference`, `validate` and `render` itself.
2. Give it each prompt from `prompts.json`. For prompts with a `startingSource`, give it that text too and ask for the full edited file back.
3. Have it save each answer as `<id>.dg` in one folder, such as `runs/2026-10-22-sonnet/sequence-login.dg`. Files an answer `use`s go in the same folder, with whatever name the answer refers to (the `architecture-view-of-model` prompt asks for `payments-model.dg`).
4. Grade the folder:

```bash
node scripts/eval-agents.ts runs/2026-10-22-sonnet
```

Add `--json` for a machine-readable report: every check per prompt, the overall score and the average per kind.

Keep the runs out of git, or in a folder of their own, so the prompts and the answers don't mix.

## How scoring works

Each prompt scores 0 to 100 in four parts. An answer with any error, or a missing file, scores 0.

| Part | Points | What it measures |
|---|---|---|
| Correctness | 40 | Right kind (8), required labels (6), minimum size (4), **expected facts** (16), required features (6) |
| Edit fidelity | 10 | For edit and fix prompts: every node of the starting diagram is still there, and for edits every connection too. Full marks for other prompts. |
| Readability | 30 | Measured on the laid-out picture: overlapping nodes (−6 each), a node inside a group frame it does not belong to (−6 each), edges through a node (−3 each), edges through another edge's label (−2 each), Sankey flows behind a stage (−3 each), edge crossings beyond the first (−1.5 each), overlapping text (−2 each), smallest text under 7 pt at Google Docs page width (−6), aspect ratio over 5:1 (−3). Each penalty is capped. |
| Craft | 20 | Raw ids shown as labels (−3 each), warnings (−3 each), no title (−2), unconnected nodes in graph kinds (−2 each), duplicate labels (−2 each). |

### Expected facts

Each prompt lists `relations`: the facts a correct diagram must contain, written with case-insensitive patterns (`"sqs|queue"` matches either). They are checked against the parsed model, not the text, so any correct way of writing the diagram passes.

| `type` | Holds when |
|---|---|
| `link` (default) | an edge, message, tree branch, timeline period or Sankey flow goes from `from` to `to`; `either: true` allows either direction, `label` must match the edge label, `value` must equal the flow amount |
| `contains` | `to` sits inside `from` (group, boundary, lane, nested state, section) |
| `nodetype`, `attr`, `icon`, `key` | the node has that type, an attribute value, an icon name prefix, or a column (with `label` as its key) |
| `pin` | the node is pinned at `to` (`"400,0"`) |
| `in` | a message or guard matching `to` is inside a `from` block (`alt`, `loop`) |
| `children` | the node has at least `to` children |
| `inherits`, `implements`, `aggregation`, `dependency` | the UML relation between the two classes, with the right end and line style |
| `after`, `duration` | from the computed schedule: `to` starts after `from` ends; `from` lasts `to` days |
| `quadrant`, `position` | the point lies in the named quadrant, or on the `low`/`high` side of each axis (exactly 0.5 counts as neither) |
| `region` | a Venn region shared by exactly the sets in `from` (`"engineering & design"`) holds text matching `to` |

`forbiddenVisible` lists things an architecture view must not show.

The report ends with **what cost points** for each prompt: missing facts, lost content, craft notes and the same layout notes `dg render` prints.

### Features the grader knows

`group`, `pin`, `use`, `show`, `icon`, `alt`, `loop`, `note`, `decision`, `pseudo` (a start and an end in a state machine), `nested` (a state inside a state), `lanes` (at least two), `crowsfoot`, `keys` (a primary and a foreign key), `inheritance`, `boundary`, `tech`, `depth3` (a tree at least three levels deep), `after`, `milestone`, `start`, `section`, `axes`, `quadrants` (all four named), `unit`, `three-sets`, `overlap` (a region shared by two or more sets).

## Adding a prompt

1. Add an entry to `prompts.json`: `id`, `prompt`, `expectedKind`, optional `startingSource`, and `checks` with `requiredLabels`, `minNodes`, optional `minEdges` and `minSteps`, `mustUse` and `relations` (the facts above; aim for one per thing the prompt asks for).
2. Keep `requiredLabels` to words any correct answer would use; they are substrings, so `"fulfil"` matches both Fulfilment and Fulfillment.
3. For a fix prompt, put `fix` in the id and make sure the starting text has at least one error. For an edit prompt, make sure it parses. The test checks both.
4. A new feature name needs a check in `FEATURES` in `scripts/eval-agents.ts`. An unknown name fails loudly when the prompts load.
5. Run `pnpm test`.

Changing a prompt changes what the scores mean, so record the date of the change next to any results you compare.
