# Command line

`dg` is the whole platform from a terminal: check, format, draw, export, import and recover diagrams. It needs no server and no browser.

```bash
ln -s "$(pwd)/bin/dg" ~/.local/bin/dg   # once, from the repository root
dg help
```

Paths default to the current folder, and folders are searched for `.dg` files (skipping `node_modules`, `.git`, `dist` and `out`).

Exit codes: `0` fine, `1` problems found, `2` bad usage.

## Drawing

```bash
dg render diagram.dg                         # diagram.svg next to it
dg render diagram.dg -o out.png              # format from the extension: .svg .png .jpg .pdf
dg render diagram.dg -o out.png --theme dark --scale 3
dg render diagram.dg -o slide.pdf --preset a4-portrait   # PDF on an A4 page with 72 px margins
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
| `--preset` | a destination preset from `dg presets`. Without `-f`, its first format is used. A format the preset does not support is refused |
| `--margin` | margin in CSS px on every side. It sets PDF page margins and changes the fitted raster scale, but it does not add a border to PNG, JPEG or SVG |
| `--transparent` | no opaque background, where the chosen preset supports transparency (the default `raw` preset does) |
| `--no-source` | leave the diagram text out of SVG and PNG, and the `.dg` attachments out of PDF |
| `--no-fonts` | leave the embedded font subset out of SVG |

### Presets and page sizes

`dg presets` lists each destination preset with its formats. With `--preset`, the CLI keeps the diagram's own geometry for PNG, JPEG and SVG: the preset supplies the default density or fitted scale, and the output is not placed on a page. Only PDF uses the preset's page size and margins.

The editor's **Export for…** dialog and the local `/api/export-file` place content on the full preset canvas described in the [product reference](../product.md#12-export-and-source-recovery). The CLI does not use that canvas planner, so the same preset id can produce different pixels from the CLI and from the dialog. Use the dialog when you need the exact placement a destination was designed for.

## Checking and formatting

```bash
dg validate                 # every .dg file under the current folder
dg validate --json          # machine-readable, with fixes, for agents and CI
dg fmt                      # rewrite files in canonical form (comments kept)
dg fmt --check              # list files that would change, exit 1 if any
dg check                    # fail if a committed .svg is older than its .dg
dg check --write            # re-render the stale ones
dg quality diagram.dg --target github --json   # readability at a destination size
```

`dg check` looks at every `.dg` file that has an `.svg` with the same name beside it, renders it again in the same way (with or without embedded source and fonts, matching what is committed), and compares. A typical CI step:

```bash
dg fmt --check && dg validate && dg check
```

`dg quality` scores a diagram at a destination size. `--target` accepts `docs`, `slides`, `a4`, `letter`, `confluence`, `notion` or `github`, and `--theme` accepts `light`, `dark` or `both`. It exits `1` when the report is not ok.

### Layout proposals

```bash
dg optimize diagram.dg                              # Google Docs page width (default)
dg optimize diagram.dg --preset slides-16-9 --json  # JSON for agents and CI
```

`dg optimize` measures the diagram at a preset's exact content size, compares the current direction with the other layered direction (`right` or `down`), and prints a before/after summary, the remaining errors and warnings, and the recommendations. **It never changes a file and never writes an export.** Text output begins with "No files were changed"; JSON is `{ "applied": false, "saved": false, "optimization": { ... } }`. There is no option that writes; to apply a direction, edit the `.dg` source yourself and re-run `dg quality` or `dg render`.

- **Exit codes:** `0` only when the *current* source already passes (`before.quality.ok`). A proposal that fixes every error still exits `1`, because the source was not changed, so a CI gate cannot pass on an unapplied proposal. Unknown `--preset` values and unsupported arguments (for example `-o`, `-f`, `--write`) exit `2`. A missing file, compile errors and diagrams over the optimizer bounds (500 declared nodes, 500 explicit relations counted as graph edges across the entry and imports plus entry sequence messages, 5,000 scene items) exit `1` with a message. The relation bound is checked before layout runs; it is a bound for advisory compute, not a general render limit.
- **What it can change:** only the layout direction of ordinary layered graphs (flow, architecture, and similar). Pins and ranks in the entry file or a reachable source suppress the alternatives; the report says so and keeps them.
- **Specialized kinds** (gantt, sequence, tree and other engines with their own layout) get advice only. Tree already has a readable default.
- Quality checks measure the rendered picture; they do not prove a diagram reads well inside Google Docs or any other host.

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

### Recovering source safely

`dg source` reads only regular files, and refuses a file larger than **32 MiB** before reading it. A folder, pipe, socket or device is refused without being opened (exit `2`). An oversized or malformed embedded source exits `1`.

- Without `-o` (or with `-o -`), it prints the entry file to stdout and notes any other files it uses.
- With `-o folder`, it writes the entry and every file it uses, keeping their relative folders and creating them as needed.

When writing to a folder, every target is checked before the first file is written. Unsafe output is refused with exit `2` and nothing is written:

- names that are absolute, escape the folder with `..`, or contain a NUL byte;
- two names that resolve to the same path, or a file and a folder that need the same path;
- names that differ only by letter case or Unicode form (for example `Café.dg` and `Cafe` followed by a combining accent), because macOS and Windows treat them as one file;
- a symbolic link anywhere below the output folder. The output folder itself may be a symlink you chose;
- an existing target that is a folder, a pipe or device, or a file with more than one hard link;
- an output path that is an existing file, or whose parent is a file.

An existing regular file with the same name is **overwritten**. Writes happen one file at a time after the checks pass. If the disk fails partway through, files already written stay in place.

This policy covers `dg source`. Other commands, including `dg import`, read their inputs as before.

## Learning the language

```bash
dg kinds                    # every kind with a one-line summary
dg reference gantt          # syntax and an example for one kind
dg reference                # the whole reference (the same text as llms.txt)
dg icons aws queue          # search the icon names
```
