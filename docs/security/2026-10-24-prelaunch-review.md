# Prelaunch security review: cloud auth, session, OAuth, HTTP and MCP boundaries

Date: 2026-10-24
Scope owner: read-only scoped review (implementation review, not a penetration test or certification)
Repo: `/Users/anujchhikara/anuj/projects/diagram-platform`

## 1. Actual scope

Reviewed by reading source (relevant sections only) and by running focused local tests and in-process Worker calls with fake local credentials and an in-memory stub env:

- `apps/cloud/src/auth.ts`: sessions, Google OAuth start and callback, dev login, logout
- `apps/cloud/src/http.ts`: cookies, bounded body reads, `isLocal`
- `apps/cloud/src/tokens.ts`: bearer tokens, token creation and revocation
- `apps/cloud/src/spaces.ts`, `apps/cloud/src/teams.ts`: roles, workspaces, invites, membership
- `apps/cloud/src/mcp.ts`: MCP tool authorization (`/mcp` bearer path)
- `apps/cloud/src/rate-limit.ts`: IP and account limits
- `apps/cloud/src/spa.ts`: page gating, return-path sanitization
- `apps/cloud/src/index.ts`: router dispatch, `sameOrigin`, page gating, fallthrough to assets (read only the routing table, `sameOrigin` helper, the `route()` function, and the Worker `fetch`)
- `apps/cloud/src/crypto.ts`: signing and random tokens (signing section only)
- `apps/cloud/wrangler.jsonc`: assets config (`not_found_handling`, `run_worker_first`)
- `apps/cloud/migrations/0005_security_caps.sql`: D1 cap triggers
- `apps/cloud/src/diagrams.ts` `access`, `setShare`, `listVersions`, `readVersion`, `deleteDiagram`: only to confirm MCP role checks reach them

Out of scope, handled by other workers: the new publishing UI and API (`/api/v1/*`, snapshots, preview-edit), text metrics, and `features.ts` V1 gating.

Not touched: no production access, no real account, no external probing, no `.env*`, `.dev.vars`, OAuth client secrets or credential stores were read. No implementation or test files were edited.

## 2. Verification run

| Check | Result |
| --- | --- |
| `npx vitest run test/spa-routing.test.ts test/security-caps.test.ts test/rate-limit.test.ts test/http-limits.test.ts test/cloud.test.ts --maxWorkers=2` (in `apps/cloud`) | 5 files, 93 tests passed |
| `pageRoute()` classification via Bun (`bun -e`, no files written) | `//editor`, `/Editor`, `/editor%20`, `/editor;x`, `/editor%3F`, `/%2565ditor` return `{"kind":"asset"}`. `/editor` and `/editor/` return the protected shell |
| Worker `fetch` in Bun with stub env (`APP_URL` https, stub DB, stub `ASSETS` that returns the app shell for any path, like SPA fallback) | `GET /editor` → 302 to `/auth/google?return=%2Feditor`. `GET //editor`, `/Editor`, `/editor%20` → 200 with the app shell, no sign-in redirect |
| Worker `POST /auth/dev` with `APP_URL` https | 404 (dev login disabled outside localhost) |
| Worker `POST /auth/dev` with `APP_URL` localhost, Google not configured | Reaches the user-save step. My stub DB returned no `RETURNING` row, so the test ended in a 500 from the stub, not from the auth gate |
| Worker `GET /auth/google` with localhost, Google not configured | 200 local sign-in page, containing the `/auth/dev` form |

Limits: the stub `ASSETS` binding is a model of Cloudflare's SPA fallback as declared in `wrangler.jsonc`. I did not run `wrangler dev` or deploy, so the real asset server's response to these paths is inferred from config, not observed.

## 3. Verified controls (source-backed)

- **Session cookie handling.** Session tokens are 32 random bytes (`crypto.ts:15-17`), stored only as SHA-256 hashes (`auth.ts:58-59`, `auth.ts:44`). Cookies are `HttpOnly; SameSite=Lax`, with `Secure` when `APP_URL` is https (`http.ts:69-73`, `auth.ts:22-24`). Sessions expire after 30 days, and expiry is checked on every lookup (`auth.ts:42`). Logout deletes the session row (`auth.ts:157-161`).
- **OAuth state and PKCE (Google).** Start creates a 48-byte verifier, an S256 challenge, a random `state`, and a 10-minute signed state cookie scoped to `/auth` (`auth.ts:87-102`). The callback checks cookie signature (HMAC verified via `crypto.subtle.verify`, constant-time, `crypto.ts:32-37`), expiry (`auth.ts:110`), and `state` equality (`auth.ts:125`) before the token exchange. The state cookie is cleared on success (`auth.ts:147`).
- **ID-token claim checks.** Issuer, audience, expiry, `email_verified`, and presence of `sub`/`email` are required (`auth.ts:143-145`). The token comes straight from Google's token endpoint over TLS, so skipping JWS signature verification is consistent with OIDC for this flow. Account linking is by `google_sub`, not by email (`auth.ts:64-73`), so no email-based takeover path exists.
- **Open redirect.** `safeReturnPath` rejects non-leading-slash, `//`, `/\`, control characters, and any value whose origin is not the placeholder origin (`spa.ts:77-82`). The return path is re-sanitized on `beginGoogle` and `devLogin`, and the signed state carries only a sanitized value (`auth.ts:84`, `auth.ts:154`). Tested at `test/spa-routing.test.ts:152-159`.
- **Bearer and session separation.** `currentUser`/`requireUser` read only the `dg_session` cookie (`auth.ts:38-53`). `bearerUser` reads only `Authorization: Bearer dg_…` (`tokens.ts:52-54`). `/mcp` requires bearer and never reads cookies (`index.ts:433-441`). Account routes (`/api/tokens`, `/api/teams`, etc.) use `accountUser`, which is cookie-only (`index.ts:82-86`), so a leaked bearer token cannot mint tokens, manage teams, or revoke tokens.
- **Origin checks on cookie-authenticated writes.** Every mutating cookie route in the router calls `sameOrigin` (`index.ts:74-80`), which requires an `Origin` header matching the app or request origin, plus the localhost twin only when local. I checked all `POST`, `PUT`, `PATCH`, and `DELETE` routes: the only ones without it are the public stateless POSTs (`/api/render`, `/api/format`, `/api/mermaid`, `/api/import`, `/api/import-mermaid`, `/api/file`, `/api/png`), which read no session, plus `POST /auth/dev`, covered in the findings below. `/auth/logout` is POST-only and checks `sameOrigin` (`index.ts:161-168`).
- **Role checks.** `requireRole` ranks viewer < editor < owner and returns 404 for non-members and 403 for insufficient role (`spaces.ts:37-46`). Diagram access returns 404 when the caller has no role in the diagram's space (`diagrams.ts:167-173`), so IDs are not confirmed to non-members. Team management routes require `manage` (`teams.ts:73-146`). Invites can only grant `editor` or `viewer` (`teams.ts:41-43`), and accepting an invite never changes an existing member's role (`teams.ts:168-175`). Invites are random 24-byte tokens, stored hashed, expire after 7 days, and are checked for expiry (`teams.ts:127-156`).
- **MCP tool authorization.** Every MCP tool resolves the workspace through the caller's own team list (`mcp.ts:80-87`). Read tools call `requireRole(…, "read")`, `write_diagram` calls `"write"` (`mcp.ts:206-277`). Tools that take a diagram name, including delete, share, history, and version read, go through `existing()` and then `deleteDiagram`/`setShare`/`listVersions`/`readVersion`, which call `access()` (`diagrams.ts:167-173`, `402-434`). Viewers therefore cannot delete, share, or write. Non-HttpError exceptions are rethrown, not echoed (`mcp.ts:50-70`).
- **Token handling.** Tokens are `dg_` + 32 random bytes and are stored only as SHA-256 hashes (`tokens.ts:31-45`). Names are restricted to 60 safe characters (`tokens.ts:7`, `21-24`). Each user is capped at 20 tokens, with a D1 trigger backing the count (`tokens.ts:32-33`, `0005_security_caps.sql:4`). Revocation is scoped by `user_id` (`tokens.ts:48`). `last_used_at` is updated at most every 5 minutes (`tokens.ts:63-65`).
- **Rate limits and body bounds.** `limitIncomingRequest` runs before any session or DB lookup, keyed by `CF-Connecting-IP` (`rate-limit.ts:21-32`). `/auth/*` gets a separate sign-in limiter (`rate-limit.ts:27-30`). Per-account limits apply after authentication, separately for reads and writes (`rate-limit.ts:35-40`). Request bodies are read with a byte cap (`http.ts:24-50`, 4 MB default, 16 KB for dev login). The `/mcp` POST path reads the body through the same cap before handing it to the transport (`index.ts:439`).
- **Dev login gating.** `devLoginAllowed` requires that Google is not configured and that both the request URL and `APP_URL` are localhost or 127.0.0.1 (`auth.ts:34-36`). `GET /auth/google` and `POST /auth/dev` both enforce it (`auth.ts:85`, `151`). Outside localhost, `POST /auth/dev` returns 404 (verified above). The production `wrangler.jsonc` env sets `APP_URL` to an https origin (`wrangler.jsonc:77`). Note: I found no existing test that asserts the production 404 directly; the 404 was confirmed by my runtime check.
- **Information disclosure.** Protected-page HTML is served with `cache-control: no-store` (`spa.ts:104`). The sign-in page HTML-escapes `return` (`auth.ts:78`). Shared-link responses expose team IDs only to members (`share.ts:32-35`). Error bodies do not include stack traces (`index.ts:494-508`).

## 4. Findings

Severity is a judgment from code and config alone, without a deployed environment.

### F1. Private-page spelling variants — resolved locally (Low, defense in depth)

The initial review reproduced `//editor` and `/Editor` reaching the public SPA shell without the server’s page-entry redirect. API authorization and the client AuthGate still protected user data; the shell contains no private data. Commit `dc6bdf8` makes page classification case-insensitive and collapses repeated slashes for matching, preserving the original asset request path.

The initial report also grouped `/editor%20`, `/editor;x`, `/editor%3F` and double-encoded paths with valid editor routes. That overstates the finding: they do not resolve to the editor in the client router. The fix deliberately matches actual routes, rather than protecting every vaguely similar prefix. Focused routing tests cover valid private spellings. The isolated local browser smoke confirms anonymous `/Editor` and absolute localhost `//editor` requests redirect to sign-in. This has not been deployed or tested against production asset fallback.

### F2. Local developer login origin — resolved locally (Low, dev-only)

The original local developer login checked localhost eligibility but omitted the same-origin guard applied to other cookie mutations. Commit `dc6bdf8` moves the shared origin helper into `http.ts` and checks it inside `devLogin` after eligibility. Missing or foreign origins are rejected; permitted localhost/127.0.0.1 development origins remain usable. Production and Google-configured environments retain their 404 behavior.

Focused auth and HTTP tests pass; the isolated local smoke confirms a foreign-origin developer-login POST receives 403. Browser-specific historical cross-site cookie acceptance was not reproduced and is not needed to establish the new server-side denial. Real production Google OAuth remains untested in this review.

### F3. Session cleanup claim rejected after checking D1 triggers

The initial source-only finding missed `security_session_cap` in migration
`0005_security_caps.sql:31–35`. Before each session insert, this trigger deletes
expired sessions for that user and retains only the newest 19 existing sessions,
so the new session leaves at most 20. `security-caps.test.ts` explicitly tests this.
Expiry is also enforced on reads. No extra cleanup implementation is required by
this finding. Inactive accounts can retain their bounded expired rows until the
next issuance; this is different from the reported unbounded-growth claim.

## 5. Design observations (not defects; decisions for launch)

- **No API token expiry or scope.** `api_tokens` has no `expires_at`, and a bearer token grants the caller's full MCP surface (reads, writes, deletes, sharing) across all of the user's workspaces. Revocation is manual. Decide whether launch needs expiry or scopes.
- **No idle timeout or sign-out-everywhere.** Sessions last 30 days from creation, regardless of activity. Logout deletes only the current session. Decide whether this is acceptable.
- **Team members see each other's email addresses.** `listMembers` returns `email` to any member, including viewers (`teams.ts:83-91`). This is common for team products, but confirm it is intended for viewers.
- **Invite links grant access to whoever holds them.** They are not bound to an email. Acceptance is capped at 100 members and 20 active invites, and invites expire in 7 days. Confirm the threat model is acceptable.
- **Rate-limit key.** Limits key on `CF-Connecting-IP` with an `unknown` fallback that shares one bucket. This is correct behind Cloudflare, where the header is set by the edge.

## 6. Untested release gates

These were not exercised, and a pass here should not be inferred from this review:

1. **Production Google sign-in.** Not exercised. No real Google client, account, or redirect was used. The OAuth code was reviewed statically and in the local-sign-in configuration only.
2. **Deployed asset fallback.** Whether `//editor`-style spellings serve the shell in production (F1) was inferred from `wrangler.jsonc` and a stub, not observed.
3. **Cookie flags in a deployed https environment**, including `Secure` and `HSTS`.
4. **Cloudflare rate-limiter bindings** and their real key behavior (`CF-Connecting-IP`).
5. **Browser-level CSRF behavior** for F2, and `SameSite` handling of `Set-Cookie` on cross-site navigations.
6. **Bearer token and MCP abuse**, including MCP transport behavior, malformed JSON-RPC, and denial of service through large tool inputs, beyond the 4 MB body cap.
7. **Concurrency** of the token-cap and team-cap triggers under real D1 parallel writes (the D1 triggers were not load-tested).
8. **Full test suite** was outside the original reviewer scope. Codex separately ran the broader local suite; see the delivery ledger for its results. This does not substitute for production checks.
9. **Dependency and supply-chain scan**, backup and restore, logging and PII retention, and incident response.

## 7. Conclusion

No high or critical issue was found in the reviewed auth, session, OAuth, token, role, origin, or MCP boundaries. The two low-severity findings (F1 and F2) have local fixes and regression coverage. F3 was rejected after checking the existing database trigger. Production verification remains outstanding. This is a source-level implementation review with focused local verification. It is not a penetration test, a certification, or evidence that production sign-in works.

## Follow-up verification

The three focused cloud routing/auth files passed 48 tests after hardening. Combined publishing API/security/UI checks subsequently passed 84 tests across six files. The reusable isolated-browser script also passed mobile overflow, private-capture and anonymous guards with fake local data. No production sign-in, remote migration, deployment, real bearer token, secret read or external-host operation was performed.
