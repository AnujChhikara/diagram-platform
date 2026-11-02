# Account allowances and security

Free accounts receive 20 newly saved diagram/model files and 1,000 changed saved edits each UTC day. `/account` shows actual server balances, profile, local reset time, personal storage and settings. Limits are configured in `account_plans`; optional `account_plan_assignments` overrides the default free plan. No paid checkout is enabled.

Counts follow the authenticated actor across personal/team, browser, API and MCP writes. Copies/imports count each newly saved file. Unchanged saves, preview/render requests and reads do not spend allowance. Deletion does not refund it. Autosaved changed text consumes an edit even when history coalesces it. Renames that rewrite dependencies consume edits for each changed source. Multi-file copies and renames either commit fully or roll back their accounting. Existing files remain readable at exhaustion; browser drafts remain local and errors display the next reset. Sharing/renaming requires pending changes to save successfully.

The single configured personal admin (ADMIN_EMAIL + ADMIN_PASSWORD) is exempt from these daily allowances and product API/export frequency counters; `/account` reports the save allowance as unlimited. All other accounts, including a Google account whose email matches the admin email, remain subject to them. Login brute-force protection, validation, file/workspace/raster bounds, and provider/infrastructure safety caps still apply to the admin.

D1 triggers enforce quotas atomically with writes, including concurrent requests. R2 sources use immutable candidates with database version/revision compare-and-swap; API saves must pass the opaque `revision` returned by the read/list/create/save response. Legacy rows allow their first revisionless write; subsequent revisionless writes fail 409. The client must reload rather than overwrite a newer revision. Daily exhaustion returns 429 and Retry-After. Render caches carry the full workspace fingerprint, including dependency revisions.

## Resource controls

| Control | Limit |
|---|---|
| Account mutation burst | 60/minute |
| API traffic per source IP | 300/minute |
| Authentication per source IP | 30/minute |
| Public raster export per source IP | 30/minute, including HEAD |
| Files per workspace | 500 |
| Current source per workspace | 16 MiB |
| Source per file | 256 KiB |
| Request body | 4 MiB; development login 16 KiB |
| Raster output | 4 million pixels; 8,192 pixels per side |
| Access tokens / team memberships per account | 20 each |
| Members / active invitation links per team | 100 / 20 |
| Active sessions per account | 20; expired sessions cleaned on login |

Burst rate bindings are configured in Wrangler. Daily usage is persisted in D1. Source totals cover current files; immutable history is separately pruned to the existing history retention. These controls are initial protections, not billing or an exact global spending ceiling.

## Review and verification

Reviewed auth/session flow, account and team authorization, transactional quota boundaries, copy/rename conflicts, stale caches, bounded bodies, public export abuse and session/token/invite growth. Responses include framing/content-type/referrer/permissions protections and HTTPS HSTS. Team-owner guards prevent concurrent edits from removing the last owner. OAuth uses the existing Google authorization-code flow with signed state and PKCE; secrets remain outside Git.

Regression tests exercise actual D1/R2 transactions, concurrent allowances, rollback on failures, revision conflicts, legacy migrations, UI identity isolation/reset/error states, draft preservation and pre-allocation raster rejection. Full release verification: 684 passed, 8 skipped; TypeScript checks, production build and Wrangler dry run passed. A real production Google sign-in and authenticated save still require an interactive account session. Cloud PDF export remains the documented existing gap.
