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

- **Not signed in:** the home, docs and agents pages work; editor, diagrams and teams page entries redirect to sign-in.
- **Signed in with Google:** the editor's files are the account's diagrams. Edits save on their own about a second after typing stops. On the first sign-in, the editor offers to copy the browser's files into the account.
- **Versions:** each save makes a version; saves within two minutes of each other merge into one, and the last 50 are kept. A save carries the version it started from, so a second tab can't silently overwrite the first.
- **History in the editor:** *History* lists the versions; clicking one previews it, and *Restore* brings its text back as a new version, so the text it replaced stays in the history.
- **My diagrams** (`/diagrams`, the *Diagrams* link once signed in): every diagram as a card with its thumbnail, kind, title and when it was edited, with search, sorting, and share and delete on each card.
- **Folders, rename and duplicate:** names can include up to five folders (`billing/invoice.dg`). Renaming or moving a diagram keeps its history and share link, and the `use` lines in other diagrams that point at it are updated (each as a new version). The editor groups files under folders and has a ⋯ menu per file; *My diagrams* filters by folder.
- **Teams:** every diagram lives in a workspace, personal or a team's, and names are unique within it. Roles: owners manage members and the team, editors create, edit, share and delete diagrams, viewers only look (the editor opens read-only). Owners invite with links that carry a role and expire after 7 days; a team always keeps at least one owner, and deleting a team deletes its diagrams. The editor, *My diagrams* and the MCP tools (`list_workspaces`, and a `workspace` argument on each tool) switch between workspaces. A workspace that isn't yours answers 404.
- **Sharing:** Export → *Share link…* (or the share button on a card) turns on a link and shows two addresses: the page, `/s/<token>`, and the image, `/s/<token>.svg` (or `.png`), for docs and READMEs. *Stop sharing* turns both off; they then return 404.
- **The share page** shows the diagram's title, kind and last update, the drawing, its source, downloads and *Make a copy*. Link previews (Slack and the like) get the title and a PNG through Open Graph tags the Worker adds; the page asks search engines not to index it. *Make a copy* signs the visitor in if needed, then copies the diagram and every file it `use`s into their account (renaming on a clash and fixing the `use` lines; identical files they already have are reused) and opens it in the editor. The owner sees *Open in editor* instead.
- **Sessions** are random tokens stored hashed in D1, valid 30 days, in an HttpOnly, SameSite=Lax cookie. Changes must come from the site's own origin.

## Pages and routes

The website is one React app: the build writes a single `index.html`, and the client routes are `/`, `/editor`, `/docs`, `/agents`, `/diagrams`, `/teams`, `/account` and `/s/<token>`. The Worker decides what a request is before the asset server sees it, so the account check never depends on the client router.

| Request | Answer |
|---|---|
| `/`, `/docs`, `/agents` | the app shell |
| `/editor`, `/diagrams`, `/teams`, `/account`, `/view/:id`, `/diagrams/:id/publishing` | the account is checked **on the server**: a signed-in visitor gets the shell, an anonymous one is sent to `/auth/google?return=<the page they wanted>` |
| `/editor.html`, `/diagrams.html`, `/teams.html` | the same protection first, then a permanent redirect to the clean route, query string kept; redirects use `no-store` |
| `/index.html`, `/docs.html`, `/agents.html` | a permanent redirect to the clean route, query string kept; redirects use `no-store` |
| `/s/<token>` | the shell with the link's Open Graph tags, or 404 with *Link not found* |
| `/s/<token>.png`, `/s/<token>.svg` | the picture, exactly as before |
| `/api/...`, `/auth/...`, `/mcp` | the API, the sign-in routes and the MCP server, exactly as before |

- The sign-in return path is always a same-origin path: it starts with a single `/`, so a crafted link cannot send somebody to another site after they sign in. The query string of the page they asked for is kept.
- The old page names still work, because old emails and bookmarks point at them; they move to the clean route, so the app only ever sees the routes it knows.
- Static assets are served with `not_found_handling: "single-page-application"`, so a deep link such as `/docs` reaches the app. `run_worker_first` is `["/*", "!/assets/*"]`, so the Worker runs for every request except the built asset directory; the account check cannot be skipped by the asset server, and compiled assets remain asset-first. `html_handling: "none"` lets the internal shell fetch read `/index.html` directly without an HTML canonical redirect.
- The shell is served `no-store` for the signed-in pages and `no-cache` for the public ones. The shared page is `no-store` too, because its metadata depends on the link.
- An unknown `/api`, `/auth` or `/s` path still answers with a JSON 404; it never falls back to the app.
- The sign-in flow is unchanged: `/auth/google` starts Google OAuth (or the local developer sign-in on localhost), and the account cookie is still an HttpOnly, SameSite=Lax session.

## V1 publishing drafts (feature gated)

The lazy React dashboard at `/diagrams/:id/publishing` plans destinations; it never claims a successful publication. V1 publishing is enabled for isolated local testing and remains off in production. Apply migration `0009_publications.sql` before enabling its API in a target environment; this delivery applied it only to isolated local D1, not remotely.

| Request | Answer |
|---|---|
| `GET /api/v1/diagrams/:id/publications` | Current-access diagram metadata/role plus draft list |
| `POST /api/v1/diagrams/:id/publications` | Create latest/pinned draft with retry protection; owners/editors only |
| `GET /api/v1/publications/:id` | Read draft after checking current diagram access |
| `DELETE /api/v1/publications/:id` | Delete draft; owners/editors only |
| `GET /api/diagrams/:id/snapshots` | Up to 50 capture metadata records; no source, R2 key or share hash |

Every draft has `published:false`; there are no host connections, delivery jobs or credentials in this workflow. Twenty draft records per diagram are enforced in D1. A pinned record cannot point at another diagram, and deleting its capture makes it unavailable instead of switching to latest. Snapshot metadata `revision` is a digest for display/identity and is not a source write precondition. Browser mutations require a same-origin request; responses are private/no-store. Account limits and current workspace roles also apply.

Protected page classification is case-insensitive and normalizes repeated slashes for matching, while asset lookup preserves its original path. It follows actual client routes rather than treating arbitrary similar prefixes as private routes. Local developer sign-in also requires an allowed origin after checking that local login is eligible; Google-configured and production environments still return 404 for `/auth/dev`.

An isolated-browser smoke script is available at `scripts/smoke-publishing.cjs`. It refuses non-local HTTP targets and checks drafts, a private capture, deleted-pin behavior, 390px overflow and anonymous guards. Set `DG_PLAYWRIGHT_MODULE` and `DG_CHROMIUM_PATH` to installed local runtimes when they are not on the normal module/browser paths. It creates synthetic local data and writes reference screenshots; it is not a production OAuth check.

## Agents (remote MCP)

`/mcp` is a streamable HTTP MCP server for the signed-in account. Agents authenticate with a personal access token (`Authorization: Bearer dg_…`) created on the Agents page (*Your account*), where each client's setup is shown with the URL and token filled in. Tokens are stored hashed, shown once, record when they were last used, and can be revoked; a revoked token is refused at once.

Tools: `list_diagrams`, `read_diagram`, `write_diagram` (refuses a diagram with errors and returns the fixes; requires the `revision` from `read_diagram` to update an existing diagram so concurrent edits cannot overwrite each other), `edit_diagram` (structured operations that reuse the local edit engine; validates before saving and respects `expectedRevision`), `get_capabilities` (per-kind operation restrictions), `preview_changes` (renders a candidate source plus semantic diff and quality report without saving), `validate_diagram`, `render_diagram` (a PNG to look at), `share_diagram`, `diagram_history`, `read_version`, `delete_diagram`, `list_kinds`, `language_reference`, `list_icons`. It runs stateless (no session state), using the official MCP SDK's web-standard transport.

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

### Personal admin login

Set both `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the Worker environment to enable exactly one admin account. If either is absent (or the email is blank), admin login is disabled; there are no default credentials. Admin login locks an IP for seven days after three incorrect email/password attempts within seven days; a successful login before lockout resets that IP’s failure count. The third failure and all attempts during lockout return 429 with Retry-After, even with correct credentials. Other IPs remain independent. Cloudflare’s trusted client IP is used; direct local requests without it share one local bucket. This applies only to admin login; normal Google OAuth is unchanged. The admin signs in with email/password at `/auth/login`; this is independent of Google OAuth and the local developer login. Authority is stored server-side against the configured admin identity and the session/token credential fingerprint, so a Google account with the same email is never promoted. Rotating the password revokes existing admin sessions and tokens without changing the stable user identity or losing its diagrams. Changing the configured email changes that identity. The admin is exempt from ordinary product diagram creation/MCP/billing usage quotas and product API/export frequency counters, but still follows login brute-force limits, request validation/security caps, and infrastructure/provider/resource limits such as workspace size, file count, body size, raster limits, token caps, and session caps.

Set production secrets interactively (never commit values or paste them into chat):

```bash
pnpm --filter @dg/cloud exec wrangler secret put ADMIN_EMAIL --env production
pnpm --filter @dg/cloud exec wrangler secret put ADMIN_PASSWORD --env production
```

Apply migrations through `0017_admin_login_lockout.sql` before releasing this version (the new authentication queries require its credential tables): `pnpm --filter @dg/cloud exec wrangler d1 migrations apply diagrams --remote --env production`. This includes `0015_admin_quota_exemption.sql` and earlier account allowance migrations. For local development run `pnpm --filter @dg/cloud exec wrangler d1 migrations apply dg --local`, then set your own `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.dev.vars`. Rotating `ADMIN_PASSWORD` invalidates fingerprints on existing sessions and bearer tokens; sign in again to retain the same administrator account and its saved diagrams.

## Production: diagrams.madebetter.dev

Deployed on 2026-10-22 at [diagrams.madebetter.dev](https://diagrams.madebetter.dev), Worker version `32c472ce-f9ae-4b13-8036-1942cad7c694`. Production uses the `production` Wrangler environment. The default environment stays local, with a localhost origin and simulated storage.

| Setting | Production value |
|---|---|
| Public origin | `https://diagrams.madebetter.dev` |
| Worker | `diagrams` |
| D1 | `diagrams` |
| R2 | `diagrams-madebetter` |
| Queue | `diagrams-jobs` |
| Google callback | `https://diagrams.madebetter.dev/auth/google/callback` |

The custom domain is declared in `wrangler.jsonc`. Deploying it creates the domain's DNS record and certificate through Cloudflare. Production disables `workers.dev` and preview URLs.

### First-time account setup

Enable R2 in the Cloudflare account dashboard first. R2 activation can require billing details; an API token cannot activate it. Create resources only if they do not already exist:

```bash
pnpm --filter @dg/cloud exec wrangler d1 create diagrams --location apac
pnpm --filter @dg/cloud exec wrangler r2 bucket create diagrams-madebetter
pnpm --filter @dg/cloud exec wrangler queues create diagrams-jobs
```

Record the D1 UUID under `env.production.d1_databases` in `wrangler.jsonc`. D1, the R2 bucket, and the queue have already been created for this account; do not recreate them.

### Google sign-in

Use a dedicated Google OAuth client of type **Web application** in the intended Google Cloud project:

- App name: `MadeBetter Diagrams`.
- Audience: External for users outside a Google Workspace organisation. Start in Testing and add the accounts that will validate sign-in; publish the consent configuration when opening the app to everyone.
- Authorised domain: `madebetter.dev`.
- Homepage: `https://diagrams.madebetter.dev`.
- Authorised redirect URI: `https://diagrams.madebetter.dev/auth/google/callback`.
- Scopes: `openid`, `email`, `profile`, which are already requested by the application. No Google Drive access is required for sign-in.

A JavaScript origin is not required by this server-side redirect flow; if configuring one, use `https://diagrams.madebetter.dev`.

Keep the OAuth client secret outside the repository. It belongs in a Worker secret, alongside a separately generated random `SESSION_SECRET`. Set production secrets interactively:

```bash
pnpm --filter @dg/cloud exec wrangler secret put SESSION_SECRET --env production
pnpm --filter @dg/cloud exec wrangler secret put GOOGLE_CLIENT_ID --env production
pnpm --filter @dg/cloud exec wrangler secret put GOOGLE_CLIENT_SECRET --env production
```

Wrangler also accepts a JSON or dotenv file through `wrangler secret bulk <file> --env production`. Use an ignored, permission-restricted local file and never paste secrets into chat or commit them. All three names are required by the production configuration. Local developer sign-in is disabled on the public origin.

### Migrate, validate, and deploy

```bash
pnpm --filter @dg/cloud migrate:production
pnpm --filter @dg/cloud types:production
pnpm --filter @dg/cloud deploy:check
pnpm deploy:cloud
```

`deploy:cloud` runs the TypeScript checks, unit tests, reference generator, website build, and production deployment. It does not apply remote database migrations automatically; review and apply new migrations separately first.

### Verify after deployment

1. Open the homepage, editor, docs, and Agents page on the custom domain.
2. Check `/api/health`: expect `ok: true`, `cloud: true`, and `google: true`.
3. Follow `/auth/google` and confirm Google's request uses the exact callback above. Complete a real Google sign-in, then check `/api/me` shows the signed-in account.
4. Save a diagram, reload it, edit it, inspect history, and confirm its background thumbnail appears.
5. Create and revoke a share link. Check SVG and PNG downloads.
6. Create a temporary personal access token on the Agents page, run the existing MCP smoke test with `DG_URL=https://diagrams.madebetter.dev/mcp`, then revoke the token.
7. Confirm `/auth/dev` is unavailable on the public domain.

Google consent and the actual user sign-in need verification with a real Google account; localhost developer login does not validate Google's configuration.

### Public compute rate limits

The Worker limits public render, format, and import requests to approximately 300 requests per minute per client IP. Image exports and shared SVG/PNG downloads have a separate allowance of approximately 30 requests per minute. Exhausted requests receive HTTP 429 and `Retry-After: 60`; health checks, sign-in, diagram saves, and normal page navigation do not consume these allowances.

These are Cloudflare Rate Limiting bindings, so counters are approximate and apply independently in each Cloudflare location. They are abuse protection rather than a strict global quota. Local development simulates the same bindings.

### Deployment verification

Production HTTPS checks pass for the homepage, editor, docs, Agents, and diagrams pages. `/api/health` reports all of `ok`, `cloud`, and `google` as true. Live SVG and PNG rendering pass. Saved diagrams and MCP refuse unauthenticated requests; developer login is unavailable on the public hostname. The Google redirect uses the production callback, PKCE S256, and a Secure/HttpOnly/SameSite cookie.

At deployment time, public resolvers (1.1.1.1 and 8.8.8.8) returned the new hostname, while this network's resolver retained a negative DNS cache entry. The checks used a public DNS answer while retaining HTTPS hostname/certificate verification; normal local browser access may need to wait for that cached negative result to expire.

### Remaining launch items

- Complete a real Google sign-in in a browser, then verify saved diagrams and the authenticated MCP smoke test against production. The credentials are installed, and the live Google redirect has been checked.
- Cloud PDF export remains unavailable; SVG, PNG, and JPEG are supported.

Sources: [Cloudflare rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/), [Cloudflare custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/), [Google server-side OAuth](https://developers.google.com/identity/protocols/oauth2/web-server).

Account allowances, current schema and resource/security controls are documented in [account-allowances.md](../../docs/product/account-allowances.md). Run the deployment script with `pnpm --filter @dg/cloud run deploy`; pnpm 11 reserves `deploy` as a built-in command.

### Release 2026-10-23

Production migrations 0004/0005 applied; Worker version `03ea6bb4-0a9c-4e53-bf22-466aa49575cb` deployed. Live checks verified the React home, `/api/health` (Google configured), unauthenticated `/api/account` 401, editor/account redirects, Google authorization redirect, disabled development login 404, HTTPS and response security headers. Local signed-in account/dashboard and editor render were checked in the browser. A fresh interactive Google login and saved edit on this release were not exercised; prior production Google login/save had been confirmed by Anuj.


## V1 viewer, captures and candidate previews — local verification

The new publishing surfaces default **on for localhost, off for production**. `V1_PUBLISHING_ENABLED="true"` explicitly enables them; `"false"` disables them locally too. `/api/me` exposes a boolean `v1` so the UI can hide unavailable actions. No production rollout is implied by the implementation below. Apply additive migrations 0007/0008 before enabling these surfaces.

Layout optimization (`POST /api/optimize`, `POST /api/v1/diagrams/:id/optimize`, remote `optimize_layout`) has its own `LAYOUT_OPTIMIZER_ENABLED` flag with the same rules: on for localhost, off in production unless set to `"true"`. `/api/me` reports it as `layoutOptimizer`. It only proposes; nothing is saved.

Hosted budgets are server-owned: 100 declared nodes, 120 explicit relations, 1,500 scene items and 500 record fields across the entry and reachable imports, with a 256 KiB body and a 256 KiB aggregate source limit (413 when exceeded). The relation budget is provisional; CPU and memory must be profiled in a real Worker runtime before the flag is enabled in production. Node timing does not prove Worker limits. Top-level `ok` means the source compiled; read `currentSource.qualityOk` for the current quality. The saved route checks read access before parsing the body. Remote `optimize_layout` measures the current revision when `expectedRevision` is omitted; use the result's `baseRevision` for a later edit CAS.

| Route | Access and behavior |
|---|---|
| `GET /view/:id` | Signed-in private viewer shell |
| `GET /api/diagrams/:id/viewer` | Current read ACL; optional `snapshot` |
| `GET /api/diagrams/:id/viewer.svg` or `.png` | Current read ACL before ETag/304; source-free, `private, no-store` |
| `POST /api/diagrams/:id/snapshots` | Current write ACL + same origin; `{theme:"light"|"dark", public?:boolean}` |
| `DELETE /api/diagrams/:id/snapshots/:snapshot` | Current write ACL + same origin; removes capture pointer/object |
| `GET /embed/:shareToken` | Public read-only iframe; successful public responses permit HTTPS framing |
| `POST /api/v1/diagrams/:id/preview-edit` | Current read ACL + same origin; non-saving candidate preview |

`?snapshot=<id>` selects an explicit frozen capture on viewer/share images and shared metadata/copy. A capture freezes the exact source-free SVG and reachable dependency bundle. Public captures require explicit `public:true` plus an enabled share link; they remain tied to that share token's hash. Revocation/rotation and current private ACL are checked on every new origin read. Public sharing still discloses source through page/copy workflows; source-free image bytes do not make a public share private.

Previews require `expectedRevision` and exactly one of `source` or `operations`; optional `preset` defaults to `google-docs`, `theme` to light. Successful responses contain `saved:false`, semantic diff, diagnostics, quality, export sizing, render identity and SVG. Remote MCP `preview_changes` exposes the same contract with PNG/SVG output, and `quality_report` inspects saved content. These tools make no source/R2/usage changes. Existing remote MCP previews remain available independently of the publishing flag.

Captures are capped transactionally at 50/file and 64 MiB/workspace; one serialized bundle is at most 8 MiB. Dependency traversal is at most 64 files / 4 MiB UTF-8 source. Preview evaluation additionally caps 100 operations, 500 nodes and 5,000 scene items. Raster fallback follows the existing 4 MP / 8,192px limit. Private PNG reads use the export limiter too.

Source mutation retry receipts now commit with pointer/usage updates and bind the key to the request hash (migration 0008). Identical concurrent retries have one result/charge; conflicting payloads under one live key fail. Keep the same payload/preconditions for a retry. Receipts expire after 24 hours and expired rows are removed on later keyed writes.

See [implementation evidence and remaining release gates](../../v1/06_IMPLEMENTATION_STATUS.md) and [contracts/rollout](../../v1/07_RENDER_AND_PREVIEW_CONTRACTS.md). A destination publication registry, authenticated private embeds, host-managed refresh and real third-party host checks remain pending.

## Destination export preview and import bounds

`POST /api/export-preview` is V1-gated, authenticated, origin checked, rate limited and private/no-store. Its shared typed contract accepts `files`, `entry`, known `preset`, supported `format`, and validated optional theme/background/source/fonts choices. It returns diagnostics, placement estimates and quality without saving or returning the file bundle. `formatRuntimeCapability` is generic rendering support; `presetExportImplemented` reports whether the exact preset/format is available through `POST /api/export-file`. The file endpoint has the same V1/account/origin/rate guards and returns a private/no-store attachment; it uses the same canvas plan as the preview. SVG is available where the preset lists it, with PNG/JPEG only for eligible cloud-raster presets; PDF and print raster return `501`. The editor exposes these choices through **Export for…**, with editable source off by default. Invalid source returns `422`, bad settings `400` and excessive complexity `413`. Raw quality uses natural dimensions; vector estimates avoid raster caps. The local Node server offers the same preview shape.

Preview limits count entry plus imported declarations (500 maximum), including declarations hidden by the selected view. Shared API source/import limits count UTF-8 bytes and require an own entry file. draw.io decompression is bounded before full output allocation, then decoded XML is limited to **2 MiB**. Embedded PNG source uses an **8 MiB** output limit; image source recovery has a **32 MiB** file limit. The Worker's code-less native capped-inflate RangeError is mapped to the same actionable size-limit message as Node's error code. These are local implementation checks, not a deployed production security certification.
