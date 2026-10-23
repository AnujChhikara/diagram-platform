# Diagram Expansion Implementation Plan

> Execute inline with the executing-plans workflow. User approved the researched recommendation and already authorized Codex implementation and GitHub pushes. No redundant approval gate.

**Goal:** Ship ten useful kinds through the existing language, renderer and agent workflow.
**Architecture:** Additive registry/schema entries, family-specific semantic validation, reusable graph/hierarchy geometry and dedicated Git/chart/card layouts. A single compile/format/render path serves all clients.
**Tech stack:** TypeScript, Zod, current ELK, SVG renderer, React, Cloudflare.
**Spec:** ../specs/2026-10-23-diagram-expansion-design.md

## Global constraints

Preserve existing examples/home renderer; no external rendering service, new dependencies, secrets or Artifacts. 12 chart series, 100 categories/points; 200 hierarchy items/depth32; 200 commits/20 branches; 100 cards/actions. Existing auth/quotas preserved.

## Review focus

- Text/JSON semantic parity and round-trip data/comment preservation.
- Bad references, parent cycles and invalid cross-branch merges fail before layout.
- Null/zero/negative/nonfinite chart values and long labels remain correct and bounded.
- Imported model nodes/IDs and deployment instances must not overwrite each other.
- New kinds exposed consistently in editor, reference, CLI/MCP; unsupported export never silently drops data.

## Tasks

- [x] 1. Graph profiles: add failing parser/render tests for usecase, deployment, network, dfd; registry/node symbols/validation; verify round-trip, refs, finite scenes and all legacy tests; commit.
- [x] 2. Hierarchy: test stable item nesting, WBS numbering, long labels/depth/cycle bounds; implement tree/wbs through shared hierarchy layout and JSON validation; commit.
- [x] 3. Git: test branches, merge parents, unknown refs/cycles/limits; implement typed commit attributes and ordered layout; commit.
- [x] 4. Charts: test all six marks, schema/roundtrip/null/negative/pie/scatter/limits; implement typed payload, parser/printer, axes/scales and native scene output; commit.
- [x] 5. Journey/Kanban: test containment, scores/metadata/limits and wrapped cards; implement card/grid family renderer; commit.
- [x] 6. Integration: tests for capability metadata and exports; update editor highlighting/selectors, reference, examples/gallery, migration roadmap/status; commit.
- [ ] 7. Full tests/typecheck/build/dry run; independent review and fix meaningful findings; browser screenshots of examples and old homepage; commit verification and push. Deploy the verified release using existing authorized production workflow, then check live health/auth/reference.

## Execution ledger

Baseline main 0c723d5, working tree clean. Existing research and direct approval provide design intent; scope is the first release above with the rest tracked as future work. Tests precede implementation per family.

Review fixes: empty scatter round-trip, multiline container captions, and imported DFD/deployment endpoints now have regression coverage. Ruling: new profiles other than deployment reject `use` explicitly; deployment imports define only ref= targets and cannot be hidden connection endpoints. This avoids silently rendering invalid or missing relationships.

Browser review also caught merge routing through an unrelated commit; a readability regression now covers it. Unsupported JSON fields and configuration fail explicitly instead of being dropped during formatting.
