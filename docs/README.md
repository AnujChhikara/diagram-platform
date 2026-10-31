# dg documentation

dg turns a few lines of text into a clean diagram, and puts it wherever your documents live: Google Docs, GitHub and GitLab, slides, wikis, PDFs. People write it by hand or in the editor; agents write it through MCP or the command line.

## Start here

- [Getting started](getting-started.md): install, first diagram, into a Google Doc and a README.
- [Gallery](gallery.md): every example, rendered, with its source.

## Using dg

- [Language reference](reference.md): all 26 kinds, with syntax and an example each (generated from the kind registry).
- [The editor](editor.md): live preview, one-click fixes, dragging nodes, importing, exporting.
- [Command line](cli.md): `dg render`, `export`, `fmt`, `validate`, `check`, `import`, `source`, `icons`.
- [Exports](exports.md): which format for which destination, embedded fonts and source.
- [Importing](importing.md): Mermaid, PlantUML, draw.io and D2.
- [Layout](layout.md): how each kind is laid out, pins and `rank same`.
- [Agents](agents.md): the MCP server, the loop that works, and the agent evals.

## Working on dg

- [How dg works](architecture.md): the pipeline, the packages, adding a kind.
- [Contributing](contributing.md): setup, checks, style.
- [CI/CD](ci-cd.md): checks on pull requests, production deploy pipeline and safeguards.
- [Product analytics](product/analytics-events.md): the opt-in events, their bounded props and the consent gate.
- [TODO](TODO.md): what is planned, shelved or known to be missing.
- [Specs](specs/2026-10-22-diagram-platform/): the original spec, plan and tasks.

## What dg can draw

| Kind | For |
|---|---|
| `model` | a system described once, reused by views |
| `architecture` | a system map or a view of a model, with AWS, Google Cloud, Azure, Kubernetes and technology icons |
| `sequence` | messages over time, with alt, opt, loop, par and notes |
| `flow` | steps and decisions |
| `state` | state machines with nested states |
| `swimlane` | a flow split by who does each step |
| `er` | database schemas with crow's feet |
| `class` | classes, interfaces and enums with UML relations |
| `c4` | context, container and component views |
| `mindmap` | ideas as an indented outline |
| `orgchart` | who reports to whom |
| `gantt` | tasks, durations, dependencies and milestones |
| `timeline` | events by date or period |
| `quadrant` | items on two axes, such as effort against impact |
| `sankey` | flows with widths in proportion to amounts |
| `venn` | two or three overlapping sets |
