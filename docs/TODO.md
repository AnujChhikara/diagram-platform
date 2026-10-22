# TODO

What is planned but not built, in rough order. Shelved items wait for a decision from Anuj.

## In progress

### Cloud deploy: diagrams.madebetter.dev

The production Wrangler environment targets `https://diagrams.madebetter.dev`. D1 (`diagrams`) and Queue (`diagrams-jobs`) are provisioned. Local cloud checks cover login/session storage, diagram saves and versions, sharing, rendering, queued thumbnails, and remote MCP operations.

Still required: activate R2 on the account, create `diagrams-madebetter`, configure the Google OAuth web client and production secrets, deploy the Worker/custom domain, and verify real Google sign-in. See `apps/cloud/README.md` for the exact setup and callback URL. The site is not deployed yet.

## Shelved

### Google Docs add-on

An Apps Script add-on that inserts a diagram from a `.dg` file or text, stores the source with the image (in its alt-text description or document properties), and updates every diagram in a document at once. This also fixes the one export gap below.

## Known gaps

- **PDF export in the cloud.** The Worker renders SVG, PNG and JPEG; PDF still needs the Node server. pdfkit's browser build could bring it to the Worker.
- **No rate limits yet on the cloud API.** Public render endpoints should get Cloudflare rate limiting before the site is public.

- **Source lost on paste into Google Docs.** Docs re-encodes pasted images, dropping the embedded text. Only the add-on can keep it; until then, keep the `.dg` in a repository and link it.
- **Kerning in embedded SVG fonts.** The font subset has no kerning table, while layout measures with kerning. Lines can come out a pixel or two narrower than measured.
- **`rank same` across groups.** Ranked nodes are aligned after layout, so a node in a group can be pulled away from its siblings.
- **Edge-to-edge overlaps.** The router avoids boxes but not other edges; two re-routed edges can share a stretch of line.
- **Eval prompts that test judgement.** The prompts check facts and readability; more open requests ("explain our deploy pipeline") would test whether an agent picks a good kind and level of detail.

## Next features (cloud)

- **OAuth for the remote MCP server,** so clients that only take OAuth connectors (claude.ai, Claude Desktop without `mcp-remote`) can connect by signing in instead of pasting a token.
- **Team activity and comments:** who changed what in a team, and comments on diagrams.
- **Account export and deletion:** download every diagram as a zip; delete the account and its files.
- **Integration tests for the Worker routes** with the Workers test pool.

## Ideas

- Excalidraw and Lucidchart import.
- A VS Code extension with preview and fixes.
- Themes beyond light and dark (a brand palette per organisation).
- Animated sequence diagrams for presentations.
