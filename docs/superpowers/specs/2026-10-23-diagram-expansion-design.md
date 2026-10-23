# Diagram expansion: first release

The user approved adding the researched diagram types. Implement the recommended first expansion now, with developer diagrams and common visuals first. The full catalog remains the longer-term roadmap, not a claim of universal standards support. Continue inline implementation and focused GitHub commits under existing authorization.

## Deliverables

Add usecase, deployment, network, dfd, tree, wbs, git, chart, journey and kanban kinds. Existing 16 kinds remain compatible. The homepage example component remains intact. All additions work through the same DSL, typed model, formatter, compile/layout/SVG pipeline, editor selectors, CLI/API and MCP discovery. No external rendering service or new runtime dependency.

Graph profiles have real typed symbols and validated attributes: use cases and system boundaries; deployment environments/hosts/instances with optional imported model references; network devices/subnets/interfaces; DFD processes/stores/external entities/trust boundaries. Network interfaces are explicit child nodes, not a claim of arbitrary border-port routing. Existing graph operations apply to these kinds.

Tree/WBS use explicit stable item IDs and nested braces, automatic hierarchy layout, and WBS numbering. Git uses declared branches and commits with branch/parent/merge/tag attributes, validated ancestry, and a dedicated ordered branch layout. Charts use a dedicated typed chart payload: plot bar/line/area/scatter/pie/donut, JSON category arrays and series arrays, named axes/unit and explicit missing values. No arbitrary expression evaluation. Journey stages/actions carry actors and bounded experience scores. Kanban columns/cards carry owner/priority metadata.

## Limits and quality

Validate both text and JSON paths, preserve formatting/comments and stable IDs, reject unknown references and malformed numerical data. Bound new charts to 12 series and 100 categories/points per series; hierarchy 200 items/depth 32; Git 200 commits/20 branches; card/journey 100 entries. Existing cloud source/raster limits and account quotas remain. Empty valid kinds render an explanatory empty scene, not invalid dimensions. Long labels wrap; generated scenes must be finite and SVG escaped.

Document all supported subsets, examples and lossy/unsupported interchange. Add agent discovery metadata with aliases/features/limitations and use existing tools. Later standards and specialist modules (BPMN, DMN, full UML, timing/packets, industrial/scientific) remain explicitly pending for later releases.

## Implementation choices

Reuse current registry/model and ELK layouts; isolate family validation, chart syntax and specialized layouts into focused modules. Avoid a repository-wide model rewrite in this additive release. Chart data gets its own typed payload; graph/card/git kinds use the existing typed node/reference primitives and validated attributes. Keep model version dg/1 because the extension is additive; old consumers must discover capabilities rather than assume all newer kinds are known.
