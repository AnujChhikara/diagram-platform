# Diagram platform: tasks

## M1 core
- [x] pnpm workspace, tsconfig, vitest, `.gitignore` (lint still to add)
- [x] `model`: types, zod schemas, JSON Schema export, derived edge ids
- [x] `dsl`: lexer and parser for model, architecture, sequence, flow, `@layout`
- [x] `dsl`: canonical printer, with a round-trip test over every example
- [x] `dsl`: error codes and "did you mean" fixes (the `--json` output comes with the CLI)
- [ ] `dsl`: keep comments through `dg fmt` (today the printer drops them)
- [ ] `dsl`: resolve `use` transitively and relative to the using file (today the resolver is given by the caller)
- [x] `layout`: elk adapter for flow, architecture and model (groups, direction, show/hide views, decision clipping, labels on edges)
- [ ] `layout`: apply `@layout` pins and ranks in graph layouts (parsed today, ignored by ELK)
- [ ] `layout`: lift edges to the nearest visible ancestor when a view hides an endpoint (today they are dropped)
- [x] `layout`: sequence engine (lifelines, messages, self-messages, notes, nested alt/opt/loop/par), on a shared scene model
- [ ] `layout`: kerning in text measurement (opentype.js cannot read Inter's GPOS kerning, so widths run slightly wide)
- [x] `render`: SVG with themes (light, dark, `prefers-color-scheme`), participant shapes (box, person, store, external)
- [ ] `render`: embedded font subset, queue shape, icons (first set: generic, postgres, redis, kafka, k8s, aws basics)
- [x] `export`: PNG at any scale via resvg with the bundled Inter fonts
- [ ] `export`: JPEG, PDF
- [ ] `export`: embed the source in SVG metadata, the PNG iTXt chunk and a PDF attachment, and read it back
- [ ] `export`: Mermaid import (flowchart, sequenceDiagram) with warnings
- [ ] `export`: Mermaid export, checked against Mermaid 11
- [ ] `cli`: `dg render|export|fmt|validate|check|import`
- [ ] examples: 3 per family, written as general examples (order path, place an order, assign or queue)
- [ ] determinism test: render twice, compare bytes

## M2 Google Docs
- [ ] `dg export --docs`: page-width 3× PNG, scaled under 25 MP, splits long sequence diagrams
- [ ] `--copy` puts the PNG on the macOS clipboard
- [ ] Apps Script add-on: insert as image data, alt text `dg:<id>`, link to the source
- [ ] Add-on: update all, re-inserting when the aspect ratio changed
- [ ] Test in a real doc at 100% zoom

## M3 agents
- [ ] MCP server: get_schema, validate, render, patch, export, import, list_icons
- [ ] `llms.txt` and an agent skill file under 1k tokens
- [ ] Eval prompt set (30 prompts across families) and a scoring script
- [ ] Run the eval and record the results

## M4 editor
- [ ] Split view with code and canvas, live render
- [ ] Dragging writes `@layout` pins and the code updates
- [ ] Export buttons for every target
