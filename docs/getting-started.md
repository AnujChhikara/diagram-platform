# Getting started

This guide takes you from a fresh checkout to a diagram in a Google Doc and in a GitHub README, in about ten minutes.

## 1. Install

You need Node.js 24.14 or later and pnpm 11.22.0.

```bash
cd /Users/anuj.chhikara/diagram-platform
pnpm install
```

Put the `dg` command on your PATH (once):

```bash
ln -s /Users/anuj.chhikara/diagram-platform/bin/dg ~/.local/bin/dg
```

`dg kinds` should now list sixteen kinds of diagram from any folder.

## 2. Write your first diagram

Create `checkout.dg`:

```dg
sequence "Checkout"
person buyer "Buyer"
service api "API"
store db "Orders DB"

buyer -> api: POST /orders
api -> db: INSERT order
alt card declined
  api --> buyer: 402
else paid
  api --> buyer: 201 Created
end
```

The first line names the kind and, optionally, a title. Each line after it is one statement. Lines starting with `#` are comments, and they are kept when you format the file.

## 3. Check and draw it

```bash
dg validate checkout.dg      # errors with line, column and a suggested fix
dg render checkout.dg        # writes checkout.svg next to the file
dg render checkout.dg -o checkout.png --theme light
dg render checkout.dg -o checkout.pdf
```

If something is wrong you get a precise message, for example:

```
checkout.dg:6:1 E102 unknown statement "setp"; did you mean "step"?
```

## 4. Use the editor

```bash
pnpm dev
```

Open http://127.0.0.1:5173/editor.html. You get the text on the left and a live preview on the right. Problems appear under the text with a button that applies the fix. In graph diagrams (flows, architecture, models, state machines, schemas, class and C4) you can drag nodes in the preview to fine-tune the layout; the position is saved into the text. See [the editor guide](editor.md).

## 5. Put it in a document

- **Google Docs:** in the editor, press *Copy for Docs* and paste. The image is sized to the page width at three times the resolution, so it stays sharp at 100% zoom.
- **GitHub or GitLab:** commit `checkout.svg` next to `checkout.dg` and link it from Markdown: `![Checkout](checkout.svg)`. The SVG follows the reader's light or dark theme. Add `dg check` to CI to fail the build when an SVG is out of date. Or export Mermaid with `dg export checkout.dg -f mermaid -o -` and paste the block; GitHub, GitLab and Notion draw it natively.
- **Slides, Confluence, Notion, Slack:** download a PNG.
- **Print or email:** download a PDF.

Every SVG and PNG carries its own source. Drop one onto the editor, or run `dg source checkout.png`, to get the text back. See [exports](exports.md).

## 6. Let an agent draw for you

Register the MCP server once:

```bash
claude mcp add --scope user dg -- node /Users/anuj.chhikara/diagram-platform/apps/mcp/src/main.ts
```

Then ask Claude Code for a diagram in plain words, such as "draw the login flow of this service as a sequence diagram and save it to docs/login.svg". See [agents](agents.md).

## Next

- [Language reference](reference.md): every kind, with syntax and an example.
- [Gallery](gallery.md): every example, rendered.
- [Command line](cli.md), [Editor](editor.md), [Exports](exports.md), [Importing](importing.md), [Agents](agents.md).
