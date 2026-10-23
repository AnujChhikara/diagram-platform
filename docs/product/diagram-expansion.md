# Diagram expansion: supported release

The language now has **26 registered kinds**, including the reusable system `model`, and six plot choices within `chart`. This is an additive extension of dg/1, preserving existing kinds and the homepage live-example component. New examples are in `examples/`; `docs/gallery.md` and `docs/reference.md` are generated with `pnpm build:reference`.

| New kind | What works | Important limits |
|---|---|---|
| usecase | Actors, use-case ovals, system boundaries, include/extend links | Typed graph profile, not full UML interchange |
| deployment | Environments, hosts, instances, visible technology and model-reference captions | Instances belong to hosts; use imports define ref= targets only; edges target local deployment nodes |
| network | Subnets, devices, explicit device interfaces, address/protocol captions | Interfaces are child nodes, not arbitrary border ports; addresses are descriptive |
| dfd | Processes, stores, external entities, labeled flows and trust boundaries | Flows pass through processes; no imports; no automatic security analysis |
| tree | Explicit item IDs, nested items, automatic hierarchy | One root, 200 items, depth32 |
| wbs | The same stable hierarchy with generated work-package numbering | Numbering changes with sibling order; no scheduling engine |
| git | Declared branches, chronological commits, parent/merge ancestry and tags | 200 commits, 20 branches; parents precede children; no Git execution/import |
| chart | Bar, line, area, scatter, pie and donut; axes, units, legends and typed data | 12 series, 100 categories/points; category counts must match; pie/donut one nonnegative series with positive total |
| journey | Stages, actions, actors, experience scores | 100 actions, 20 stages; integer score1–5 |
| kanban | Columns, cards, owners, priorities | 100 cards, 20 columns; priority low/normal/high |

New graph profiles require explicit IDs for connection endpoints. All other new profiles reject unsupported model imports instead of silently discarding them. Charts use JSON data arrays and never execute expressions. Missing line/area data uses `null` and does not connect across the gap; numeric scatter x positions remain numeric. The chart engine scales finite extreme values without overflowing intermediate domain/total arithmetic. Chart categories use sampled tick labels for crowded axes; data points themselves are retained.

## Agent workflow

Call `list_kinds` to discover intent aliases, features, limits, render formats and Mermaid compatibility. Then request `language_reference` for a single kind, validate, render and save. Both native text and typed JSON pass the same family checks. Unsupported view/pin configuration on automatic layouts, record fields, weighted/cardinality edges, and multiline node/series labels fail explicitly instead of losing data. JSON chart data uses `chart: {type, categories?, xLabel?, yLabel?, unit?, series:[{id,label?,values?,points?}]}` alongside the ordinary document envelope. Examples expose every new kind and all six plot choices.

The local MCP `edit` operation `set_series` replaces/adds a chart series by ID and preserves other series and existing comments. Existing node operations work for graph/hierarchy/Git/board kinds. Git renames update branch and explicit parent/merge references; invalid dangling edits are rejected. Cloud MCP retains its existing revision-aware read/write workflow.

SVG, PNG and JPEG use the same rendering pipeline locally and in Cloudflare. PDF still requires the Node runtime. Mermaid export of usecase/deployment/network/DFD/tree/WBS is an explicitly approximate flowchart with warnings. Native chart/Git/journey/Kanban Mermaid conversion is not yet implemented and returns an actionable error, rather than dropping the data. Existing imports are unchanged; adding a native kind does not imply lossless import from another notation.

## Product integration

The editor kind selector and highlighting, docs with live examples, CLI and local/cloud MCP all derive from the expanded registry. The homepage reports its count dynamically while keeping its existing live diagram component unchanged. A new cloud account's starter includes one diagram and its dependencies; the cloud editor's Browse examples link opens the docs so the larger gallery does not automatically spend the account's creation allowance. Existing local drafts remain intact.

## Verification and remaining roadmap

Regression coverage includes native syntax/format/JSON parity, schema errors, invalid references, hierarchy bounds, chronological merges, null gaps/negative and extreme chart values, empty charts, multiline container labels, agent edits and explicit interchange limitations. Representative examples are checked through the browser and API; this is not a measured claim about every external AI model's generation accuracy. The evaluation catalog now contains 52 prompts, at least two per registered kind.

BPMN, DMN, full UML/SysML/ArchiMate, packet/timing/grammar diagrams, richer statistical charts, specialist industrial/geographic/scientific modules and broader interchange remain on the [research roadmap](../research/2026-10-23-diagram-coverage-roadmap.md). Do not advertise them as supported yet.
