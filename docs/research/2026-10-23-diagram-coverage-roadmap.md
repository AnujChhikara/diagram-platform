# Diagram coverage research and proposed roadmap

Research date: 2026-10-23. Historical baseline below predates the first expansion. See [implemented coverage](../product/diagram-expansion.md) for the released subset. Compared the current repository with primary documentation from Mermaid, PlantUML, OMG, C4, OWASP, draw.io, Graphviz, Vega, WaveDrom and specialist projects. This is a recommendation for discussion, not an implementation commitment or a claim that the proposed syntax already works. No product code or deployed behavior changed.

## Findings

Expand the language around shared semantic/layout families, not one bespoke parser for every marketing name. We can cover software, business, infrastructure and most ordinary data visualization with a manageable number of engines. Engineering, geographic and scientific diagrams need specialist modules. There is no finite, universally agreed catalog of “every diagram”; a general drawing/composition layer and extension contract are needed for the long tail.

Priority and effort below are engineering/product judgments based on the code and documented notation, not measured demand, a benchmark, delivery estimates, or proof that any external engine runs in our Worker.

## Current coverage, verified in code

`packages/model/src/schema.ts` registers 16 kinds. `packages/model/src/kinds.ts` defines their grammar, symbols, notes and layout selection. `packages/core/src/draw.ts` dispatches to 10 layout families.

| Registered kind | Actual scope | Important boundary |
|---|---|---|
| model | Reusable system nodes and relationships | A reusable source model, not an additional independent visual notation |
| architecture | System graph, groups, cloud/service icons, filtered model views | No typed host instances, network interfaces or deployment semantics |
| sequence | Participants, messages, alt/opt/loop/par, notes | No first-class activation, creation/destruction, ref/break/critical fragments |
| flow | Steps, decisions, starts/ends and groups | Not a complete UML activity or BPMN implementation |
| state | Nested states, choice, initial/final and transitions | No typed fork/join/history or orthogonal-region semantics |
| swimlane | Lane-based process flow | No BPMN pools, message flows, boundary events or gateways |
| er | Typed table records, keys, crow's-foot links | Relationships attach to tables, not particular columns; no Chen notation |
| class | Class/interface/enum/abstract records and UML relations | Endpoint multiplicities are labels rather than distinct endpoint fields |
| c4 | People, systems, containers, components, boundaries | Dedicated dynamic/deployment/instance semantics absent |
| mindmap | Indented topic trees | Not a file/JSON tree or weighted hierarchy |
| orgchart | Reporting hierarchy with names/roles | Not a generic typed tree/data structure |
| gantt | Calendar-day tasks, dependencies, milestones | Working calendars and richer scheduling semantics absent |
| timeline | Period labels and grouped events | Not a time-scaled signal/timing diagram |
| quadrant | Normalized points in labeled quadrants | Not a general numeric charting engine |
| sankey | Weighted acyclic flows | Not a general cyclic network, chord or alluvial implementation |
| venn | Up to three sets and region text | Not arbitrary Euler sets or area-proportional overlap |

Decision trees, basic dependency graphs, CI/CD pipelines, API request flows and simple cloud diagrams are already expressible through these kinds. Improve templates/discovery for them rather than count them as newly supported types. C4 and UML support are useful subsets, not declarations of full standards conformance.

## A. Software, architecture and security

Status: **missing** means no dedicated semantic support; **partial** means a rough picture is possible, but necessary notation/model features are absent. Effort: S = reuse and limited new symbols; M = substantial model/validation/layout work; L = major new engine or standard. These are relative sizes only.

| Family | Status | Why add it | Proposed route | Priority / effort | Evidence |
|---|---|---|---|---|---|
| UML use case | Missing | Actors, product scope, include/extend relationships | Typed use cases and system boundary; oval symbols; existing layered layout | First / S–M | [PlantUML use case](https://plantuml.com/use-case-diagram) |
| UML object | Missing | Runtime instance snapshots and field values | Reuse record layout; add instance/type and slot model | Next / S–M | [PlantUML object](https://plantuml.com/object-diagram) |
| UML package | Partial through groups | Package dependencies, imports and layered code organization | Package symbol/profile over grouped graphs; typed dependency relations | Next / S | [OMG UML overview](https://www.omg.org/gettingstarted/what_is_uml.htm) |
| UML component | Partial through C4 components | Provided/required interfaces, ports, connectors | Extend typed nodes/ports and lollipop/socket symbols | First foundations, then notation / M | [OMG UML overview](https://www.omg.org/gettingstarted/what_is_uml.htm) |
| UML composite structure | Missing | Internal parts, connectors and ports | Reuse component/port foundations and nested graph layout | Later / L | [UML specification](https://www.omg.org/spec/UML/2.5.1/) |
| Deployment and C4 deployment | Partial through architecture | Distinguish a service definition from instances on real hosts/environments | Typed host/environment/instance; references to reusable model nodes; nested layout | First / M | [C4 deployment](https://c4model.com/diagrams/deployment) |
| C4 landscape and dynamic views | Partial | Broad system context and numbered interactions from one model | Landscape template/filter; dynamic view with ordered relationships | Next / S–M | [C4 model](https://c4model.com/) |
| UML activity | Partial through flow/swimlane | Fork/join, object flows and activity partitions | Extend flow/state primitives with typed control nodes and validation | First foundation / M | [UML specification](https://www.omg.org/spec/UML/2.5.1/) |
| UML communication | Partial generic graph | Numbered messages on object links | Project sequence interactions onto graph; preserve message identity/order | Later / M | [OMG UML overview](https://www.omg.org/gettingstarted/what_is_uml.htm) |
| UML interaction overview | Missing | Compose sub-interactions into a higher-level control flow | Activity graph with references to sequence documents | Later / M–L | [UML specification](https://www.omg.org/spec/UML/2.5.1/) |
| Requirements and traceability | Missing | Connect requirements to designs, implementation and verification | Requirement/test/element records; satisfies/verifies/derives relations; dangling-link checks | Next / M | [Mermaid requirements](https://mermaid.js.org/syntax/requirementDiagram.html) |
| SysML views | Missing as a standard | Block/internal-block/parametric and engineering requirements | Dedicated, explicitly versioned profile; reuse records/ports; do not equate one requirement diagram with full SysML | Specialist / L | [OMG specifications](https://www.omg.org/spec) |
| Network topology | Partial through architecture | Subnets, devices, interfaces, protocols, logical/physical views | Network profile over graph: typed ports, address metadata, zone boundaries and labels | First / M | [PlantUML nwdiag](https://plantuml.com/nwdiag), [draw.io networks](https://www.drawio.com/docs/diagram-types/network-diagrams/) |
| Rack/equipment layout | Missing | Rack-unit placement and port/cable inventory | Constrained grid, unit dimensions, collision checks and port connections | Later / M–L | [draw.io technical diagrams](https://www.drawio.com/docs/getting-started/technical-diagrams/) |
| Data-flow diagrams / threat-model views | Partial rough graph | Data movement, processes, stores and explicit trust boundaries | DFD profile with typed elements and flows; optional security metadata; no claim of automatic security assurance | First / M | [OWASP pytm](https://owasp.org/projects/pytm?tab=usage) |
| Data lineage / ETL | Partial graph | Field-to-field transformations and provenance | Port/field anchors, transformation nodes; SQL/schema import later | Next / M | [ELK port support](https://eclipse.dev/elk/); this product recommendation follows from the existing graph/ER gaps |
| Git history / branching | Missing | Explain branches, merges, releases and rebases | Dedicated ordered commit/branch layout with parent validation | First / M | [Mermaid GitGraph](https://mermaid.js.org/syntax/gitgraph.html) |
| Packet / register / bit-field layout | Missing | Binary formats, protocol headers and hardware registers | Width/range-based grid; reject overlap/out-of-bounds; explicit bit order | Next / M | [Mermaid packet](https://mermaid.js.org/syntax/packet.html) |
| Timing / waveforms | Missing | Clock/data signals and time constraints | Dedicated shared-time-axis engine; states, edges, periods and annotations | Next / M–L | [WaveDrom tutorial](https://wavedrom.com/tutorial.html), [PlantUML timing](https://plantuml.com/timing-diagram) |
| Railroad / grammar / regex visualization | Missing | Explain language grammar, input formats and parsers | Parse a bounded grammar subset into an expression AST and railroad layout | Later / M–L | [PlantUML EBNF](https://plantuml.com/ebnf) |
| Data structures: arrays, lists, trees, heaps, pointers | Partial rough graph | Algorithms, teaching and debugging | Typed record cells/ports and tree profiles; arbitrary graph fallback | Next / M | [Graphviz gallery](https://www.graphviz.org/gallery/) |

## B. Business, product and planning

| Family | Status | Proposed route | Priority / effort | Evidence |
|---|---|---|---|---|
| Tree / file tree / JSON-YAML structure / WBS | Partial via mindmap/orgchart | Shared typed hierarchy engine; styles for directories, structured data and work breakdown; preserve keys/arrays | First / S–M | [PlantUML catalog](https://plantuml.com/), [Mermaid TreeView](https://mermaid.js.org/syntax/treeView.html) |
| User journey | Missing | Ordered stages, actors, actions and experience scores; distinct from a swimlane | First / M | [Mermaid journey](https://mermaid.js.org/syntax/userJourney.html) |
| Service blueprint | Partial via lanes | Extend journey with customer/frontstage/backstage/support rows and visibility separators | Next / M | Proposed composition of journey and lane capabilities; requires dedicated semantic design |
| Kanban / story map / roadmap board | Missing | Column/card model and grid layout; stable IDs and owner/status metadata; story-map profile adds backbone/activity rows | First Kanban, then profiles / S–M | [Mermaid Kanban](https://mermaid.js.org/syntax/kanban.html) |
| BPMN process/collaboration | Missing as BPMN | Separate semantic AST: pools, lanes, typed events/tasks/gateways; distinguish message and sequence flows; declare subset and XML round-trip scope | First spec/prototype, staged release / L | [OMG BPMN](https://www.omg.org/spec/BPMN/2.0.2/), [bpmn-js](https://bpmn.io/toolkit/bpmn-js/) |
| DMN decision requirements / decision tables | Missing | Decision/input/knowledge graph plus typed rule table; rendering first, execution a separate future capability | Later / L | [OMG DMN](https://www.omg.org/dmn/) |
| Event modeling / event-storming views | Missing | Commands, events, read models and actors in ordered lanes; clearly distinguish the two related methods | Next / M | [Mermaid Event Modeling](https://mermaid.js.org/syntax/eventmodeling.html) |
| Fishbone / Ishikawa | Missing | Cause/category tree laid along a spine | Next / S–M | [Mermaid Ishikawa](https://mermaid.js.org/syntax/ishikawa.html) |
| Fault / attack trees | Partial rough tree | Typed AND/OR gates and leaf events/attack steps; probability/security analysis is separate | Later / M | [draw.io diagram families](https://www.drawio.com/docs/manual/generate/ai-assistants/diagram-types/) and proposed tree extension |
| PERT / critical-path network | Partial via graphs and Gantt | Task-duration DAG, earliest/latest dates and slack; distinguish deterministic CPM from PERT three-point estimates | Next / M | [Microsoft diagram catalog](https://support.microsoft.com/en-us/visio/types-of-diagrams-that-are-supported-in-visio-in-microsoft-365) |
| Value-stream map | Partial via lanes | Process/inventory symbols plus time/data boxes and lead-time ladder | Later / M–L | [Microsoft diagram catalog](https://support.microsoft.com/en-us/visio/types-of-diagrams-that-are-supported-in-visio-in-microsoft-365) |
| Wardley map | Missing | Evolution/visibility coordinates plus dependencies, anchors and evolution moves; reuse axes, not the quadrant semantics | Later / M | [Mermaid Wardley](https://mermaid.js.org/syntax/wardley.html) |
| Cynefin / strategy canvases / SWOT | Missing dedicated profiles | Mostly constrained regions/cards and labels; template/profile support before new general-purpose grammars | Later / S–M | [Mermaid Cynefin](https://mermaid.js.org/syntax/cynefin.html); SWOT/canvases are product recommendations |
| ArchiMate enterprise architecture | Missing as a standard | Typed business/application/technology elements and relationship rules in a separate versioned profile | Specialist / L | [The Open Group](https://www.opengroup.org/archimate-forum/archimate-overview) |
| Wireframe / screen-flow | Missing | Grid/flex-like widget layout with screen references and navigation links; not free-form HTML generation | Later / M–L | [PlantUML Salt](https://plantuml.com/salt) |

## C. Charts and quantitative visuals

Our quadrant/Sankey/Venn support does not provide ordinary statistical charting. Build a shared `chart` family with explicit data, units, axes, scales and series; expose named presets rather than a different language for every chart. Vega's gallery documents many of the relevant quantitative and hierarchical forms; its compiler shows one possible adapter boundary. That does not prove compatibility with our Cloudflare runtime. [Vega examples](https://vega.github.io/vega/examples/), [Vega-Lite compiler](https://vega.github.io/vega-lite/usage/compile.html).

| Chart group | Missing capabilities | Proposed implementation | Priority |
|---|---|---|---|
| Bar, grouped bar, stacked bar, line, area | Basic categories, series and numeric/time axes | Shared cartesian scales/axes/legend; line/bar/area marks | First |
| Pie / donut | Part-to-whole sectors and labels | Arc layout; validate nonnegative values and meaningful totals | First or quick next |
| Scatter / bubble | Paired numeric values and size encoding | Reuse cartesian axes; optional quantitative radius/area encoding | First |
| Histogram / density | Distribution and bin semantics | Explicit bin configuration and shared data transforms; density later | Next |
| Box / violin | Summary distributions or raw samples | Typed statistics model; disclose summary versus raw data | Next box, later violin |
| Heatmap / calendar heatmap | Color-encoded matrices or dates | Grid + bounded color scale + legend | Next |
| Radar / polar | Multiaxis comparison | Dedicated radial axes; consistent domains | Next |
| Treemap / sunburst / circle packing | Weighted hierarchies | Shared hierarchy data plus distinct area/radial/packing layouts | Next treemap, later others |
| Funnel / waterfall / Pareto | Conversion, contributions and ranked counts | Cartesian/stacked transforms and presets; preserve underlying numeric meaning | Next |
| Chord / alluvial / adjacency matrix | Dense relationships or categorical transitions | Dedicated ribbon/matrix layouts; not a renamed Sankey | Later |
| Error bars / intervals / confidence bands | Uncertainty | Shared interval annotations with explicit units and interpretation | Next foundation |
| Geographic maps / choropleth / routes | Coordinates, projections, shapes and geo data | Specialist geographic module, bounded local datasets and explicit projection | Specialist |

Additional primary references: [PlantUML charts](https://plantuml.com/chart-diagram), [Mermaid treemap](https://mermaid.js.org/syntax/treemap.html), [Vega-Lite heatmap](https://vega.github.io/vega-lite/examples/rect_binned_heatmap.html). The specific priority and engine grouping above are our proposed design.

## D. Specialist coverage needed for the literal “everything” goal

Do not silently represent these with ordinary boxes and arrows. They require domain-specific symbols, constraints or data models. Offer them under the same authoring/agent interface through optional modules, with separate capability and runtime declarations.

| Domain | Types to consider | What is required |
|---|---|---|
| Electronics and control | Logic gates, circuit schematics, wiring, control/block diagrams | Named terminals, nets, junctions, symbol orientation, units; schematic correctness separate from simulation. [Schemdraw](https://schemdraw.readthedocs.io/en/stable/) |
| Industrial engineering | P&ID, process-flow and instrumentation, hydraulic/pneumatic diagrams | Domain symbol libraries, typed ports and connectivity rules. [draw.io technical catalog](https://www.drawio.com/docs/getting-started/technical-diagrams/) |
| Buildings and spatial plans | Floor plans, seating plans, HVAC layouts, evacuation/site plans | Units, dimensions, spatial constraints and symbol libraries. Diagrams do not establish building/code compliance. [draw.io catalog](https://www.drawio.com/docs/manual/generate/ai-assistants/diagram-types/) |
| Chemistry | Molecular structure and reaction schemes | Molecular graph, bonds, stereochemistry and a specialized renderer. [RDKit drawing API](https://rdkit.org/docs/source/rdkit.Chem.Draw.html) |
| Biology | Pathway and molecular interaction diagrams | Explicit biological semantics, including separate SBGN notations. [SBGN](https://sbgn.github.io/learning) |
| Mathematical/scientific figures | Function plots, geometry, vector fields, specialized graph views | Math expression subset, coordinates, units and deterministic geometry/plot modules; no arbitrary code execution |
| General technical illustration | Custom labeled shapes, connectors, dimensions and multi-panel compositions | A declarative scene/composition layer; an escape hatch for new visual forms, without claiming domain validation |

This is a broad practical coverage map, not an exhaustive scientific taxonomy. Further domains such as genealogy, phylogenetics, music notation or mechanical CAD should be driven by concrete user demand and appropriate specialist formats.

## Existing types should improve alongside expansion

1. Sequence: activation bars, participant creation/destruction, self-message layout, numbered messages, ref/break/critical fragments, duration/time annotations and more note positions. Validate their nesting and lifetime semantics.
2. State/activity: fork/join, history, entry/exit actions, orthogonal regions and explicit guards/actions. Avoid inferring semantics solely from an arbitrary label.
3. ER/class: field/port-level edge anchors, endpoint multiplicities, role names, richer constraint display and optional Chen profile.
4. Architecture/C4: instances, environments, ports/interfaces, deployment nodes, explicit model-to-view references and legends.
5. Layout: correct ranks inside nested groups, labels that avoid edges, better cross-group routing, page fitting, pagination and deterministic ordering. A renderer that accepts the text but yields an unreadable image is not complete support.
6. Gantt: working calendars, dependencies with relation/lag, progress, critical path and shared PERT task data.
7. Venn/Euler: explicitly retain the current three-set limit until a different solver exists; never imply proportional set sizes from decorative circles.

## Agent experience: make breadth discoverable and reliable

The current MCP already offers `list_kinds`, `language_reference`, `validate_diagram`, `render_diagram` and `write_diagram`. Extend those instead of forcing an agent to learn a second tool suite for every family.

- Add machine-readable capabilities: kind/profile, schema version, supported features, limitations, examples, import/export support, render runtime and cost class. List only production-supported capabilities by default; distinguish experimental ones.
- Add intent aliases and selection examples: “deployment topology” should resolve to deployment, “folder structure” to tree, “customer happiness” to journey. Explain the choice when more than one kind fits. This can be deterministic metadata; it does not require paid AI inference on our server.
- Return only the chosen kind's concise reference and a working template. Avoid placing a giant language manual in every agent context.
- Keep one predictable authoring pattern: header, stable IDs, labels, typed attributes and explicit relationships. Family-specific data blocks are appropriate for charts, timing and packets; they should not be forced into ordinary node/edge syntax.
- Offer typed JSON as an alternative to DSL text. Both must compile into the same validated semantic model, support canonical formatting and round-trip without losing meaning.
- Preserve the current model/view reuse idea. One service catalog can feed architecture, deployment, sequence and threat-model views, with source mappings back to the owning definition.
- Structured patches should target stable semantic IDs: add a use case, change a series value, rename a signal. Preserve unrelated content/comments and detect revision conflicts.
- Diagnostics should identify exact spans, error codes, permitted values and safe fixes; add semantic checks such as packet overlap, unknown branch parent, invalid gateway links, missing chart values and cyclic schedule dependencies.
- Add visual feedback: clipped labels, overlaps, excessive density, missing legend/units, render dimensions and suggested split/view. Automated geometry checks complement screenshot review.
- Build an agent evaluation set per family: realistic user intent → selected kind → valid source → legible render → small edit → retained semantics. Measure first-pass validity, repair attempts, tokens and layout quality. Do not claim “easy for agents” based only on parser success.

## How to implement in this repository

Current model, registry, DSL, layout, rendering, API and MCP provide a useful starting point. Do not replace the home-page renderer or introduce separate editor implementations per kind.

1. **Introduce an extensible family registry.** Keep typed/versioned metadata, parse/validate/format, schema, examples, layout/render, edit operations and import/export capabilities together. Generate `list_kinds` and references from it. Avoid extending today's monolithic `Document` with dozens of unrelated optional fields. Use a discriminated union of family documents and shared node/reference primitives. Preserve dg/1 compatibility and make any new version explicit.
2. **Extend common geometry first.** Ports and anchored edges, endpoint labels, reusable symbols/paths, clipped groups, dimensions, legends, axes and pagination unlock many entries in this roadmap. ELK is already a dependency; its official docs describe ports and hierarchical nodes. Reuse it where suitable rather than introduce another graph engine automatically. [ELK](https://eclipse.dev/elk/).
3. **Share layout families.** Layered/compound graphs for UML/network/DFD; hierarchy for tree/WBS; rows/cards for Kanban/journey; cartesian/radial charts; shared-time axes for timing; grids for packet/rack; distinct engines for BPMN, fishbone and specialist spatial work.
4. **Choose native versus adapter deliberately.** Prefer native compact typed DSL and existing SVG pipeline for common forms. Prototype adapters for chart specifications, BPMN XML, waveform formats and specialist diagrams. Browser-only libraries such as a web modeler are not automatically suitable for a Worker. Measure bundle size, CPU, fonts, SVG fidelity, licensing, offline behavior and parity before selecting one. Never depend on a public rendering server for private sources.
5. **Keep imports/exports honest.** Native rendering support does not imply lossless Mermaid, PlantUML, BPMN or other interchange. Publish a per-feature compatibility matrix; warn on lossy export. Preserve original source/model metadata in our own round-trip formats.
6. **Bound work by family.** The current source, file and raster limits remain necessary but insufficient: add node/edge, sample, row/card, hierarchy-depth, bit-width and constraint-work bounds. Charts may produce many marks from little source. Do not permit arbitrary scripts, remote fetches, user HTML or arbitrary SVG in a new module. Large exports may require an isolated asynchronous renderer; test this rather than promising all engines run at the edge.
7. **Release complete slices.** A type is supported when schema, parser, formatter, diagnostics, layout, rendering, edit operations, APIs/MCP, docs/examples, tests and resource limits all work. Update kind selectors/gallery intentionally. Do not just add a keyword to the parser.

## Recommended release sequence

No calendar estimates until representative prototypes establish effort and rendering quality.

| Wave | Deliverable | Why this order |
|---|---|---|
| 0: foundations | Capability registry; ports/endpoint labels; state/sequence gaps; hierarchy and chart data models; per-family budgets | Avoid duplicate engines and agent confusion |
| 1: developer + common visuals | Use case, deployment/network/DFD profiles, Git graph, tree/WBS, basic bar/line/scatter/pie charts | High relevance to existing developer/agent workflows, plus basic chart parity |
| 2: product/workflows | Journey, Kanban, fishbone, requirements, packet/register, timing, object/package/component refinements; BPMN subset prototype | Broader docs/product value and meaningful specialist gaps |
| 3: standards + richer data | Reviewed BPMN subset with XML scope, DMN views, remaining UML, richer charts, event modeling, lineage, PERT/value streams, Wardley | More semantic and layout complexity |
| 4: optional domains | ArchiMate/SysML profiles, electronics, industrial, geo, floor plans, chemistry/biology, custom composition | Specialized correctness, runtime and audience needs |

BPMN discovery/design can run early, but a conformant subset should not be advertised merely because swimlane-like shapes render. New types should inherit the existing creation/edit quota rules; keep render budgets separate from saved-file credits.

## Suggested first acceptance examples

- Use case: actor with three use cases, include/extend and one system boundary.
- Deployment: one service definition deployed twice into separate environments; database instance and explicit network connection.
- DFD: actor → process → store across a trust boundary; validation preserves boundary membership.
- Git: branch, two commits, merge and release tag; unknown parent is rejected.
- Tree: directory with nested files and long labels, plus WBS identifiers.
- Chart: two series with missing values, negative values and units; correct axis bounds/legend.
- Journey: stages, actions, actors and scores; clear long-label wrapping.
- Kanban: columns/cards with owner and priority; stable card edits.
- Packet: incremental widths and explicit ranges; overlaps rejected.
- Timing: clock plus data/control signals on a shared axis; duration annotations.

A release review should verify these examples in light/dark, SVG/raster, local/cloud and through the agent tools. Proposed features remain pending until those checks exist.
