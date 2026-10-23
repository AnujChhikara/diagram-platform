# dg — Competitive research, platform constraints and open decisions

**Date:** 2026-10-23. This document records researched external capabilities, not implemented dg functionality. Sources were consulted for major competitor/host claims; features change and must be revalidated during integration development.

## Verified competitor references

- Eraser documentation lists AI diagrams, codebase/file/image conversion, MCP agent tooling, VS Code, Git and Notion/Confluence integrations. Do not position AI generation or MCP as uniquely dg: https://docs.eraser.io/ ; https://docs.eraser.io/mcp ; https://docs.eraser.io/what-is-eraser
- Eraser's agent docs describe agent-initiated diagram generation/rendering and editing pathways: https://docs.eraser.io/using-ai-agent-integrations
- D2 documents multi-board composition and SVG, GIF, PDF and PPTX output: https://www.d2lang.com/tour/composition-formats/
- Google Docs API explicitly says `InsertInlineImageRequest` fetches an image once and stores a copy; `ReplaceImageRequest` replaces an existing inserted image, which may remove image effects: https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request
- Research during implementation: verify Forge Custom UI macro contract, Google Workspace marketplace review, Docs sidebar OAuth scopes, Notion embeds and API, GitHub Markdown sanitization, browser zoom/accessibility guidance and VS Code extension APIs in their current official docs.

## Competitor posture and areas to win

| Reference product | Strength to respect | dg's potential advantage (hypothesis, must measure) |
|---|---|---|
| Mermaid / Mermaid Chart | de facto textual integration and ecosystem | reusable semantic sources, multi-target page QA, safe structured modifications |
| D2 | composition, layouts, export quality, multiple boards | team/cloud integrations and managed publishing lifecycle |
| Excalidraw | fluid freehand canvas and approachability | semantic validation, model reuse, CLI/MCP workflows |
| draw.io / diagrams.net | broad compatibility, shape library, free visual editor | agent-first source control + constrained repeatable layouts |
| Eraser | AI diagrams, agents, codebase ingestion, integrations | demonstrable correctness, safer revision/changesets, explicit destination quality and maintenance |
| Structurizr | disciplined architecture model and multiple C4 views | broader diagram types and cross-document publishing |
| Lucidchart | mature collaboration/integrations | lighter developer-local workflows, source transparency, deterministic CI |

There is no credible blanket claim that dg outperforms all competitors today. Run user evaluations (task completion, export readability, maintenance latency, price willingness) against representative tasks rather than feature-count marketing.

## Platform support matrix — proposed behavior and limitations

| Host | Native static? | Interactive viewer? | Updating after source changes? | Practical first delivery |
|---|---|---|---|---|
| Google Docs | PNG/JPEG/GIF insertion | not arbitrary in-body web iframe | explicit `ReplaceImage` with add-on/API mapping | page-ready PNG + add-on refresh |
| Google Slides | imported images | native in-slide interaction limited | explicit image/object replacement via API | static slide preset then add-on |
| Confluence | images/macros | Forge/custom macro feasible | viewer fetches latest on load/refresh | native macro with permissions |
| Notion | images and embeddable pages | URL embed if allowed by workspace/platform | embed fetch behavior differs from image | embed URL + static fallback |
| GitHub README | SVG/PNG/Markdown | no arbitrary scripts/iframes | commit regenerated assets or use remote image caching caveats | CI render/check recipe |
| Web/docs site | SVG/image/iframe | yes if host permits | viewer can fetch current authorized revision | embeddable viewer |
| PDF/Office | SVG/PNG/PDF/PPTX depends format | generally static content | regenerate/replace | export presets |

## Benchmark and experiment plan

1. Export 100 representative fixtures (dense, small, long labels, dark/light, icons) to Docs/Slides/Confluence/Notion; capture insertion snapshots and measure page-scale min font, clipping, conversion failures, aspect changes.
2. Benchmark 50 source-edit tasks (agent adds/renames/splits a node, repairs invalid flow, handles concurrent conflict) against present local/remote behavior; score factual diagram correctness, exact target fidelity, visual quality and time.
3. Run five-team study: show diagram in original editor then doc, modify model, ask team to update all destinations, record refresh latency and errors.
4. Test competitive parity with one architecture + one sequence + one ERD + one roadmap per platform; record quality and effort. Publish fair reproducible comparisons, not cherry-picked claims.

## Architecture/Product Decision Records to resolve before major coding

| Decision | Options | Suggested default | Blocking |
|---|---|---|---|
| Brand | dg vs Tranquil Flow vs new | retain technical `dg`, decide public brand separately | marketing/domain only |
| Initial market | developers vs all business users | developer/technical writer wedge | visual editing priority |
| First integrated host | Docs vs Confluence | parallel feasibility spikes, release first validated | PUB timeline |
| Private embedding | authenticated iframe vs short-lived image render | authenticated viewer + expiring fetch token | C3/D1/D2 |
| Prompt model | BYOK vs hosted | BYOK opt-in first | E1 |
| Hosted AI retention | no history vs optional history | minimal logging + optional history | E1 compliance |
| Source in exports | always embedded vs optional | default source for user downloads, off for private external publishes | PUB security |
| Write compatibility | required If-Match vs legacy optional | versioned API strict, legacy deprecate | B1 |
| Publication refresh | automatic vs manual | explicit Docs, fetch-current Confluence, per-host disclosure | C2/D1/D2 |
| Price meter | saved files vs generations vs integrations | retain current until costs measured | billing later |
| Real-time collaboration | CRDT vs locks/OT | defer; conflict-safe revision MVP | P2 |
| Full visual editor | every diagram kind vs targeted | top recurring families first | F2 |

## Current-code grounding checklist

Prior to first implementation PR, confirm these exact reference areas in code: `packages/model/src/kinds.ts`, `packages/model/src/schema.ts`, core workspace/renderer, `apps/web/src/pages/editor.ts`, `apps/cloud/src/mcp.ts`, cloud `diagrams.ts` and `share.ts`, D1 migrations, local MCP edit tools, `docs/exports.md`, `docs/importing.md`, `docs/TODO.md`. The supplied source reference is dated 23 Oct 2026 and may diverge from the current checkout.

## Public claims to recheck at launch

- Exact native diagram count and chart subtypes.
- Whether each named MCP client is currently smoke-tested.
- Cloud vs Node PDF support and export pixel caps.
- Whether generated image source metadata is visible to anyone with shared links.
- Whether the add-on/macro actually works in a real tenant/document.
- Whether integrated AI is opt-in and retention/model expenses are transparent.
- Import/export warnings on every supported kind.

## Research URLs

- https://docs.eraser.io/
- https://docs.eraser.io/mcp
- https://docs.eraser.io/using-ai-agent-integrations
- https://docs.eraser.io/what-is-eraser
- https://www.d2lang.com/tour/composition-formats/
- https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request
- https://developer.atlassian.com/platform/forge/ui-kit-components/macro/
- https://developers.google.com/workspace/add-ons/concepts/workspace-addons
- https://developers.notion.com/
- https://code.visualstudio.com/api
