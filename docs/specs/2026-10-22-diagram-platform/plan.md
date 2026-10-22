# Diagram platform: plan

## Stack

- **TypeScript on Node 22, pnpm workspace.** One language for the parser, layout, renderer, CLI, MCP server and the later web editor, so the same code runs in the browser and on the server.
- **Parser:** hand-written recursive descent, for exact error positions and fix suggestions. A parser generator gives worse error messages.
- **Model:** TypeScript types plus zod. The JSON Schema is generated from the zod schemas.
- **Layout:** `elkjs` (layered) for flow and architecture. A custom engine for sequence diagrams, where lifelines are columns and steps are rows. Fixed seeds and sorted inputs keep layout deterministic.
- **Rendering:** SVG strings, built by hand with no DOM. Text is measured from the bundled Inter font with `opentype.js`, so measurement doesn't depend on a browser.
- **PNG, JPEG and PDF:** `@resvg/resvg-js` for PNG, `sharp` for JPEG, `pdfkit` with `svg-to-pdfkit` for PDF. No headless browser anywhere.
- **MCP:** `@modelcontextprotocol/sdk`, over stdio.
- **Tests:** vitest, with snapshot tests on the canonical print output and on the SVG.

## Repo layout

```
packages/
  model/      types, zod schemas, JSON Schema export, patch ops
  dsl/        lexer, parser, printer (fmt), errors and fixes
  layout/     elk adapter, sequence layout, pins and ranks
  render/     svg renderer, themes, icons, fonts
  export/     png/jpeg/pdf, source embedding, docs sizing, mermaid in/out
  cli/        dg command
  mcp/        MCP server over the same operations as the cli
apps/
  docs-addon/ Google Docs Apps Script add-on (M2)
  editor/     web editor (M4)
examples/     .dg files per family, used as tests and docs
evals/        agent prompt set and scoring for the success criteria
docs/specs/   this folder
```

## Milestones

| | Scope | Done when |
|---|---|---|
| M1 core | model, dsl, layout, render, export (SVG, PNG, JPEG, PDF), Mermaid import and export, CLI (`render`, `export`, `fmt`, `validate`, `check`, `import`) | All examples render deterministically; Mermaid export renders on GitLab; `dg check` works in a repo |
| M2 Docs | `--docs` sizing and the clipboard, then the Apps Script add-on (insert, tag, update all) | A diagram inserted in a real doc reads at 100% zoom and refreshes after an edit |
| M3 agents | MCP server, `llms.txt`, skill file, patch ops, the eval prompt set | The eval meets the spec's success criteria |
| M4 editor | Web editor with code and canvas in sync, dragging writes `@layout` | Dragging a node and then editing the code keeps the pin |

## Risks

- **Sequence layout quality** decides whether people use the tool. Build it early in M1, against real diagrams from our docs.
- **ELK output** can look generic. Themes and spacing settings need a design pass.
- **The Docs add-on needs a Workspace admin** to install it for the whole domain. Until then it runs as a test deployment for one user.
- **Font metrics:** text is measured with `opentype.js` but drawn by the viewer. Embed the font subset in the SVG so the two always match.
