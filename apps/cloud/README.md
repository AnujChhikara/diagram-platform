# dg cloud

A Cloudflare Worker that serves the dg website and API, with Google sign-in and saved diagrams.

| Piece | Cloudflare product | What it holds |
|---|---|---|
| Website and API | Worker + static assets | The built site (`apps/web/dist`) and every `/api`, `/auth` and `/s` route |
| Accounts and metadata | D1 (`dg`) | `users`, `sessions`, `api_tokens`, `teams`, `team_members`, `team_invites`, `diagrams`, `diagram_versions` (`migrations/`) |
| Diagram files | R2 (`dg-diagrams`) | `users/<user>/diagrams/<id>/v<n>.dg` sources, `renders/<id>/v<n>.svg` and `renders/<id>/thumb.png` |
| Background work | Queues (`dg-jobs`) | Render the SVG and thumbnail after a save, prune old versions, purge a deleted diagram's files |

Rendering runs in the Worker: the same engine as the CLI, with Inter handed in as bytes and PNG/JPEG through resvg's WebAssembly build. PDF export answers 501 in the cloud for now.

## How it behaves

- **Not signed in:** the home, docs and agents pages work, and the editor is a scratchpad kept in the browser.
- **Signed in with Google:** the editor's files are the account's diagrams. Edits save on their own about a second after typing stops. On the first sign-in, the editor offers to copy the browser's files into the account.
- **Versions:** each save makes a version; saves within two minutes of each other merge into one, and the last 50 are kept. A save carries the version it started from, so a second tab can't silently overwrite the first.
- **History in the editor:** *History* lists the versions; clicking one previews it, and *Restore* brings its text back as a new version, so the text it replaced stays in the history.
- **My diagrams** (`/diagrams.html`, the *Diagrams* link once signed in): every diagram as a card with its thumbnail, kind, title and when it was edited, with search, sorting, and share and delete on each card.
- **Folders, rename and duplicate:** names can include up to five folders (`billing/invoice.dg`). Renaming or moving a diagram keeps its history and share link, and the `use` lines in other diagrams that point at it are updated (each as a new version). The editor groups files under folders and has a ⋯ menu per file; *My diagrams* filters by folder.
- **Teams:** every diagram lives in a workspace, personal or a team's, and names are unique within it. Roles: owners manage members and the team, editors create, edit, share and delete diagrams, viewers only look (the editor opens read-only). Owners invite with links that carry a role and expire after 7 days; a team always keeps at least one owner, and deleting a team deletes its diagrams. The editor, *My diagrams* and the MCP tools (`list_workspaces`, and a `workspace` argument on each tool) switch between workspaces. A workspace that isn't yours answers 404.
- **Sharing:** Export → *Share link…* (or the share button on a card) turns on a link and shows two addresses: the page, `/s/<token>`, and the image, `/s/<token>.svg` (or `.png`), for docs and READMEs. *Stop sharing* turns both off; they then return 404.
- **The share page** shows the diagram's title, kind and last update, the drawing, its source, downloads and *Make a copy*. Link previews (Slack and the like) get the title and a PNG through Open Graph tags the Worker adds; the page asks search engines not to index it. *Make a copy* signs the visitor in if needed, then copies the diagram and every file it `use`s into their account (renaming on a clash and fixing the `use` lines; identical files they already have are reused) and opens it in the editor. The owner sees *Open in editor* instead.
- **Sessions** are random tokens stored hashed in D1, valid 30 days, in an HttpOnly, SameSite=Lax cookie. Changes must come from the site's own origin.

## Agents (remote MCP)

`/mcp` is a streamable HTTP MCP server for the signed-in account. Agents authenticate with a personal access token (`Authorization: Bearer dg_…`) created on the Agents page (*Your account*), where each client's setup is shown with the URL and token filled in. Tokens are stored hashed, shown once, record when they were last used, and can be revoked; a revoked token is refused at once.

Tools: `list_diagrams`, `read_diagram`, `write_diagram` (refuses a diagram with errors and returns the fixes; every write is its own version), `validate_diagram`, `render_diagram` (a PNG to look at), `share_diagram`, `diagram_history`, `read_version`, `delete_diagram`, `list_kinds`, `language_reference`, `list_icons`. It runs stateless (no session state), using the official MCP SDK's web-standard transport.

Check it against a running Worker with a token:

```bash
DG_TOKEN=dg_… pnpm --filter @dg/cloud smoke:mcp
```

## Run it locally

Everything (D1, R2, Queues) runs on your machine through wrangler; no Cloudflare account is needed.

```bash
pnpm dev:cloud
```

Then open http://localhost:5173. With no Google client configured, *Sign in* offers a local developer account (only on localhost).

`apps/cloud/.dev.vars` holds the local secrets; copy `.dev.vars.example` and set `SESSION_SECRET` to a long random string (`openssl rand -hex 32`).

## Deploy

1. **Google sign-in.** In Google Cloud Console → APIs & Services → Credentials, create an *OAuth client ID* of type *Web application*. Add the authorised redirect URI `https://<your-domain>/auth/google/callback`. Keep the client ID and secret.
2. **Log wrangler in:** `pnpm --filter @dg/cloud exec wrangler login`.
3. **Create the resources** and put the D1 `database_id` it prints into `wrangler.jsonc`:

   ```bash
   pnpm --filter @dg/cloud exec wrangler d1 create dg
   pnpm --filter @dg/cloud exec wrangler r2 bucket create dg-diagrams
   pnpm --filter @dg/cloud exec wrangler queues create dg-jobs
   ```

4. **Set `APP_URL`** in `wrangler.jsonc` to the public origin, for example `https://dg.example.com`.
5. **Secrets:**

   ```bash
   pnpm --filter @dg/cloud exec wrangler secret put SESSION_SECRET
   pnpm --filter @dg/cloud exec wrangler secret put GOOGLE_CLIENT_ID
   pnpm --filter @dg/cloud exec wrangler secret put GOOGLE_CLIENT_SECRET
   ```

6. **Migrate and deploy:**

   ```bash
   pnpm --filter @dg/cloud exec wrangler d1 migrations apply dg --remote
   pnpm build:reference && pnpm --filter @dg/web build
   pnpm --filter @dg/cloud run deploy
   ```

After changing `wrangler.jsonc`, run `pnpm --filter @dg/cloud run types` to refresh `worker-configuration.d.ts`.
