# Importing

dg reads diagrams from four other tools and turns them into editable `.dg` text. Anything that cannot be carried over is reported line by line (in the editor, as comments at the top of the new file).

```bash
dg import diagram.mmd        # Mermaid
dg import diagram.puml       # PlantUML (.puml, .plantuml, .pu)
dg import diagram.drawio     # draw.io (.drawio, .xml)
dg import diagram.d2         # D2
dg import - < anything       # stdin; the format is detected, or pass -f
```

In the editor, use *Import a diagram*, or drop the file onto the page. Agents use `import_diagram`.

## Mermaid

`flowchart`/`graph`, `sequenceDiagram`, `erDiagram`, `classDiagram`, `stateDiagram-v2`, `mindmap`, `gantt`, `timeline`, `quadrantChart` and `sankey-beta`. Labels, shapes, subgraphs, blocks, keys, nested states, dates and dependencies come across. Styling, `classDef`, click handlers and icons do not.

## PlantUML

| PlantUML | Becomes |
|---|---|
| Sequence: participants, actors, databases, queues, aliases, arrows, `alt`/`else`/`opt`/`loop`/`par`, `note over` | sequence |
| Activity (new syntax): `start`, `:step;`, `if`/`elseif`/`else`, `while`, `repeat`, `fork`, `stop` | flow, or swimlane when `|Lane|` is used |
| Class: classes, interfaces, enums, abstract classes, members, all relation arrows | class |
| State: `[*]`, aliases, nested states, `<<choice>>` | state |
| Component, use case, deployment: components, actors, databases, queues, packages and nodes as groups | architecture |
| `@startmindmap`, `@startwbs` | mind map |

Warned about and skipped: `skinparam` and styling, `activate`, `autonumber`, separators, notes on messages, multiplicities, state descriptions, concurrent regions. Other `@start` kinds, such as gantt, are refused.

## draw.io

Plain and compressed `.drawio` files both work. Shapes are mapped by style: rhombus to decision, ellipse and terminator to start or end, cylinder to store, actor to person, queue, cloud and dashed shapes to external. Containers and swimlanes become groups, AWS shapes keep their icon, and edge labels and dashed edges come across. The drawing's positions become `@layout` pins, so the imported diagram looks like the original; remove the pins (or press *Reset positions*) to let dg lay it out. The kind is flow when there are decisions or terminals, otherwise architecture.

Extra pages, free text, arrows with a loose end, colours and styles are reported and skipped.

## D2

Shapes and labels, nested containers with dotted references (`vpc.api`), `shape:` declarations, `->`, `<-`, `<->` and `--` connections with labels, chains, `direction` and `title`. `sql_table` shapes become a database schema (`primary_key`, `foreign_key` and `unique` become `pk`, `fk`, `uk`), `shape: class` a class diagram, and a root `shape: sequence_diagram` a sequence diagram.

Styles, layout hints, left and up directions, two-way and headless arrows, markdown blocks and sequence groups are reported and approximated or skipped.
