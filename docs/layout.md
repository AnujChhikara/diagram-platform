# Layout

dg lays every diagram out automatically. You describe what is connected to what; dg decides where things go. Most of the time that is all you need. When it isn't, there are two hints, both written as text so they live in the file, show up in diffs and work the same for people, the command line and agents.

## How each kind is laid out

| Kinds | Engine |
|---|---|
| model, architecture, flow, state, er, class, c4 | ELK layered: nodes in layers along the flow, edges routed at right angles. `direction right` or `direction down` sets the flow. |
| swimlane | ELK layered for the columns, lanes stacked as bands, steps kept inside their lane. A long process wraps onto several rows (below) |
| sequence | participants in declaration order, then first use; messages top to bottom |
| mindmap | a tree growing to the right with curved branches |
| orgchart | a top-down tree with merged connectors |
| gantt | a date axis, one row per task, dependency drops |
| timeline | periods along an axis, events stacked per period. A long timeline wraps onto several rows (below) |
| quadrant | four quadrants, points placed by their coordinates |
| sankey | stages in columns by how far they are from a source; flow widths in proportion to amounts |
| venn | one to three circles in fixed positions |

## Wrapping long swimlanes and timelines

Swimlanes and timelines always run left to right, so `direction down` cannot help when they get long. Instead dg wraps them onto several rows, each about 880 units wide, so the text stays at 7 pt or more on a Google Docs page.

- The rows are balanced: twelve periods become two rows of six, not one of ten and one of two.
- A swimlane repeats every lane on each row, in the same order. A lane with nothing in that row is drawn thin.
- An arrow between rows becomes a pair of numbered connector circles: the arrow leaves its step into circle 1 at the end of one row and comes out of circle 1 into the next step on a later row. Its label stays at the start.
- A timeline section that spans two rows gets its band on both.
- Arrows inside a row go around steps in the way instead of through them.

Short diagrams are unchanged. There is nothing to switch on; to keep a long one on one line, split it into smaller diagrams.

## Pins

```dg
@layout
pin api 320 96
pin vpc 0 400
```

`pin id x y` fixes the top-left corner of a node, or of a group with everything inside it, in layout units (one unit is one pixel at 1×). The `@layout` section goes at the end of the file.

- Everything you did not pin is laid out automatically, as before.
- A group grows or shrinks to fit its children.
- Edges keep their route when both ends moved together (a whole group moved). Otherwise they are re-routed at right angles, around other boxes when the direct path is blocked, with edges that share a side of a node spread along it.
- A pinned node never lands on top of an unpinned one: the unpinned node moves aside.
- Parallel edges between the same two nodes are kept apart, and edge labels that would collide are nudged clear of each other and of nodes.
- Pins apply to the graph kinds in the first row of the table above. Other kinds ignore them.

You rarely type pins: drag the node in the editor, use the arrow keys, or ask an agent (the `render` tool reports every node's position, and `edit` has `pin` and `unpin`). See [the editor](editor.md).

## Rank same

```dg
@layout
rank same ship refund
```

Puts nodes on the same level of the flow: the same column in a left-to-right diagram, the same row in a top-down one. They are lined up with the furthest of them and moved aside if they would overlap something. A pin wins over a rank for the node it pins.

## Layout notes

`dg render`, the MCP `render` tool and the editor's Problems panel report readability problems found in the laid-out picture: overlapping nodes or labels, edges passing through nodes, crossings, and text that would be smaller than 7 pt on a Google Docs page. Each note says what to try.

## When the layout still isn't right

- Change the order of declarations. ELK keeps the written order where it can.
- Switch `direction`.
- Split one big diagram into a model and several views with `use` and `show`. Smaller pictures read better.
