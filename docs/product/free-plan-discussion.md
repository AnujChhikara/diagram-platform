# Free plan and product readiness — discussion draft

Historical discussion from 2026-10-22. The implemented release and final limits are documented in [account-allowances.md](account-allowances.md); proposals below are retained as design context.

## Confirmed

- Anuj has verified production Google login and saving diagrams.
- Free accounts may save 20 new diagrams per day and 1,000 saved edits per day (both confirmed by Anuj).
- The allowance must be configurable so it can increase and support paid plans later.
- Protect the editor and account areas behind authentication.
- Add an account dashboard with remaining credits, usage, and settings.
- Review security across the product after implementation, resolve findings, then update documentation.
- Keep local development available and explain the current database schema.

## Starting limits to discuss

These are proposed launch defaults, not measured cost guarantees. Validate them against representative diagrams and production usage before treating them as a sustainable pricing model.

| Resource | Proposed free allowance | Meaning |
|---|---|---|
| New saved diagrams | 20 per day (confirmed) | Every newly persisted source file, regardless of website, MCP, import, duplication, shared copy, or workspace |
| Saved edits | 1,000 per day (confirmed); 20 per minute (proposed) | Changed source accepted by the server; identical retries and no-op saves do not consume another unit |
| Live previews | 2,000 per day; 60 per minute | Separate compute allowance; do not consume new-diagram credits; reuse identical results where safe |
| Downloads | 50 per day; 5 per minute | User-requested raster/vector exports; public shared-image requests need their own cached delivery controls |
| Saved diagrams | 100 per account | Storage allowance, not a daily credit balance; deleting a diagram does not refund its daily create credit |
| Version history | 10 retained versions per diagram | Bound source/render retention and prune generated assets too |
| Source size | 64 KiB per file | Apply a combined request/workspace bound as well |

Start with a single free plan and no payment checkout. Give every user the free plan on migration; existing diagrams remain accessible. Do not retrospectively spend today's credits for old diagrams. Existing over-limit accounts should still read/delete their content and receive clear guidance before creating more.

Daily allowances reset at 00:00 UTC (05:30 India time), do not accumulate, and show the local reset time in the dashboard. This timezone is proposed, not yet approved.

The 20 daily creates and 1,000 daily saved edits are agreed. Other numbers above still need product agreement. A hard byte budget covering sources, retained versions, generated renders, and thumbnails also needs to be selected after measuring their sizes. Limit output pixels and graph complexity independently of source bytes; a small source file can still request expensive rendering.

## What spends a new-diagram credit

A credit represents a newly saved diagram, not an AI model call. The app currently renders text and accepts diagrams authored by people or external agents; it has no built-in AI generation service.

Charge at the shared server-side creation path. Website creates, imported files, duplicates, shared copies, and MCP writes must all use it. Count usage per acting account across all workspaces and API tokens, so creating a team or more tokens does not multiply that account's allowance. Storage ownership and future team subscriptions need an explicit policy before introducing team billing.

A shared diagram can reference several source files. Preview the number of files that will be added and reserve enough credits for the entire copy before writing, rather than partially copying files until the allowance runs out. Reused files do not spend another create credit.

Do not spend another create credit for edits, renames, moves, preview renders, or retries. A future built-in AI feature would need its own metered allowance.

## Enforcement

Use persisted account quotas for exact daily allowances. Existing Cloudflare per-IP rate limits are approximate burst/abuse protection and are not a credit ledger. Keep both layers.

Each operation needs an idempotency key, atomic quota reservation, completion accounting, and a way to release a reservation after a failed operation. Two tabs or concurrent MCP calls must not spend the same remaining allowance. D1 statements can be batched transactionally, but a D1 transaction does not include R2 or Queues; the design must handle failures between those services.

Dashboard balances come from the server. Limits belong to a versioned plan configuration, not scattered frontend constants. Raising the free limit from 20 to 50 should preserve today's usage and change the computed remaining allowance.

Autosave must batch/debounce changes, retain unsaved drafts, and stop blind retries on exhausted quotas. Reading and downloading existing work remain available within their separate allowances. Never discard a user's in-progress source because a quota was reached.

## Authentication boundary

Public: landing page, documentation, legal pages, and explicitly shared read-only diagram links.

Signed-in: editor, diagram library, dashboard/profile, account settings, team management, compute/import/export APIs, and token management. MCP continues using bearer authentication, with the same account plan enforcement.

Enforce page protection in the Worker before static assets are served, including canonical extensionless and `.html` URLs. Frontend redirects alone are insufficient. Public shared links should use cached outputs and must not expose unrestricted rendering endpoints.

## Account dashboard content

- Google profile identity and current plan.
- Remaining new-diagram credits, today's edits/previews/downloads, and reset time.
- Stored diagram count and storage usage once byte accounting is in place.
- Recent diagrams and clear create/open actions.
- Active sessions and sign out everywhere.
- API tokens with revocation; consider a lower free token cap and expiry.
- Theme preferences and account data export/deletion.
- Honest limit-reached states. No functioning paid upgrade button until billing exists.

## Existing schema

Eight application tables: users, sessions, diagrams, diagram_versions, api_tokens, teams, team_members, team_invites. See [the column reference](../database/README.md) and [complete current SQL](../database/current-schema.sql).

Diagram sources and derived images live in R2. `diagrams.space` currently uses a checked text convention instead of a workspace foreign key. There are no billing or usage tables today.

## Proposed additions, not migrations yet

| Table | Purpose / proposed key fields |
|---|---|
| plans | Plan ID, display name, versioned limits, active state |
| account_plans | User/account, plan, effective dates; later attach a real subscription |
| usage_daily | Account, UTC bucket start, metric, consumed and reserved units; unique per account/bucket/metric |
| usage_events | Operation ID/idempotency key, account, action, units, reservation/completion/refund state, timestamps |

Keep creation, edits, previews, and downloads as distinct usage metrics. Do not create a second product account identity unless needed: use the existing users and Google subject identity for now. Payment subscriptions and verified provider webhooks are a later phase.

## Delivery order

1. Agree on free limits, reset rules, what counts as an edit, and treatment of teams/shared copies.
2. Write and review the implementation design and dashboard states.
3. Add plan/usage migrations, concurrency-safe enforcement, and route protection locally.
4. Add the dashboard, limit messages, and safe autosave behavior.
5. Verify website/MCP/import/copy paths, concurrent quota attempts, retry accounting, resets, and existing-account migration.
6. Review the complete app for authentication/authorization, cross-account/team access, CSRF, redirects, token/session lifecycle, XSS and SVG/import handling, bounded bodies/graphs/images, shared-link abuse, background job bounds, secrets, and dependency/configuration issues. Fix verified findings.
7. Update user/admin/API documentation; deploy after the reviewed local behavior is accepted.

Cloudflare reference: [D1 batch transaction behavior](https://developers.cloudflare.com/d1/worker-api/d1-database/).

## Visual direction agreed on 2026-10-22

Use the supplied screenshot as the reference for a spacious black-and-white visual theme: large centered sans-serif heading, restrained navigation, subtle gray borders, and monochrome actions. Preserve the existing homepage live diagram/source component and its behavior. Anuj explicitly requested delegation to OpenCode, initially with DeepSeek, and then authorized another free model when DeepSeek was unavailable. MiniMax M3.1 Flash Free implemented the theme; the primary agent reviewed and integrated it. Existing diagram rendering internals remain outside the visual redesign scope. See [the UI handoff](monochrome-ui-handoff.md) for validation and local/deployment status.

## Existing issues observed during local UI review

- Opening a homepage example in an otherwise empty signed-in workspace copies the selected source but does not include its referenced `system.dg`. The editor reports `E113` for the missing dependency. Address example dependency transfer during the product-readiness work; the theme leaves the existing controller unchanged.
- The local footer update now accurately describes signed-in cloud saves, replacing the old "nothing is uploaded" claim. Review the remaining privacy/storage copy alongside the authenticated cloud flows.
- At a 320px viewport, the existing editor toolbars extend beyond the viewport even though the redesigned navigation fits. Improve narrow-editor toolbar layout during the editor usability work.
