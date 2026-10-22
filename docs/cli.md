# Command line

`dg` is the whole platform from a terminal: check, format, draw, export, import and recover diagrams. It needs no server and no browser.

```bash
ln -s /Users/anuj.chhikara/diagram-platform/bin/dg ~/.local/bin/dg   # once
dg help
```

Paths default to the current folder, and folders are searched for `.dg` files (skipping `node_modules`, `.git`, `dist` and `out`).

Exit codes: `0` fine, `1` problems found, `2` bad usage.

## Drawing

```bash
dg render diagram.dg                         # diagram.svg next to it
dg render diagram.dg -o out.png              # format from the extension: .svg .png .jpg .pdf
dg render diagram.dg -o out.png --theme dark --scale 3
dg export diagram.dg -f docs                 # diagram.docs.png, sized for a Google Docs page
dg export diagram.dg -f mermaid -o -         # Mermaid on stdout
dg export diagram.dg -f json -o -            # the typed model on stdout
```

| Option | Meaning |
|---|---|
| `-o, --output` | output file, or `-` for stdout (text formats only) |
| `-f, --format` | `svg`, `png`, `jpeg`, `pdf`, `docs`, `mermaid` or `json` (`export` only) |
| `--theme` | `auto` (SVG follows the reader), `light` or `dark`; raster and PDF use light unless `dark` |
| `--scale` | pixel ratio for PNG and JPEG, up to 6 (default 2) |
| `--no-source` | leave the diagram text out of SVG and PNG, and the `.dg` attachments out of PDF |
| `--no-fonts` | leave the embedded font subset out of SVG |

## Checking and formatting

```bash
dg validate                 # every .dg file under the current folder
dg validate --json          # machine-readable, with fixes, for agents and CI
dg fmt                      # rewrite files in canonical form (comments kept)
dg fmt --check              # list files that would change, exit 1 if any
dg check                    # fail if a committed .svg is older than its .dg
dg check --write            # re-render the stale ones
```

`dg check` looks at every `.dg` file that has an `.svg` with the same name beside it, renders it again in the same way (with or without embedded source and fonts, matching what is committed), and compares. A typical CI step:

```bash
dg fmt --check && dg validate && dg check
```

## Importing and recovering

```bash
dg import flow.mmd                    # Mermaid → flow.dg
dg import api.puml                    # PlantUML
dg import system.drawio               # draw.io (compressed or plain)
dg import shop.d2                     # D2
dg import - -f d2 < shop.d2           # from stdin; the format is sniffed if -f is omitted
dg source diagram.png                 # print the text embedded in an exported SVG or PNG
dg source diagram.svg -o restored/    # write it and every file it uses
```

## Learning the language

```bash
dg kinds                    # every kind with a one-line summary
dg reference gantt          # syntax and an example for one kind
dg reference                # the whole reference (the same text as llms.txt)
dg icons aws queue          # search the icon names
```
