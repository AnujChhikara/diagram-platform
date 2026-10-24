# Publication registry foundation (C1, draft metadata only)

Status: local implementation slice. It records intended destinations and does
**not** publish, connect, enroll or contact any host. A draft is never evidence
of a successful publication.

## What changed

- `apps/cloud/migrations/0009_publications.sql`: additive table
  `publication_drafts`, a per-diagram cap trigger, a same-diagram snapshot trigger,
  and a snapshot-deletion trigger on `render_snapshots`.
- `apps/cloud/src/publications.ts`: `createPublicationDraft`,
  `listPublicationDrafts`, `readPublicationDraft`, `deletePublicationDraft` and
  runtime validators. No routes, UI, render code, auth, secrets or flags changed.
- `apps/cloud/test/publications.test.ts`: focused Miniflare D1 tests.

## Record and DTO

- Columns: id, diagram FK (cascade), workspace `space` (derived from the diagram),
  destination type (`website | github | google-docs | confluence | notion`),
  plain-text label (1–100 characters after trim, no control characters or `<`/`>`),
  revision policy (`latest | pinned`), optional snapshot id, actor, timestamps.
- No destination URL, host id, credential, share token or request key is stored in
  plain text. Request keys are SHA-256 hashes scoped to the creating actor.
- DTO: `published` is always `false`. `status` is `draft`, or `unavailable` when a
  pinned snapshot has been deleted. An unavailable draft never falls back to latest.
- Input is strict: unknown fields (including `space`, `workspace`, `actor`, `userId`)
  return 400. Workspace and actor always come from the diagram and authenticated user.

## Access

- Every call checks current diagram permission using the existing `access()` helper
  before returning data or changing records: read for list/read, write for create/delete. Cross-account callers get 404; viewers get 403 on create/delete.
  Revoked membership is checked on each call, so it takes effect immediately.
- A publication id alone grants nothing; the diagram ACL is always re-checked.

## Snapshot rules

- Pinned drafts require a snapshot row with the same `diagram_id` and a readable
  storage object. Missing or other-diagram snapshots return 404.
- Latest drafts cannot carry a snapshot id (CHECK constraint and runtime check).
- Deleting a snapshot sets `snapshot_available = 0` through a trigger. The row is not
  deleted and the snapshot FK is not used, so the existing snapshot delete path is
  unchanged.
- Deleting a diagram cascades its drafts.

## Bounds and idempotency

- At most 20 drafts per diagram, enforced by a `BEFORE INSERT` trigger so concurrent
  inserts cannot exceed it. Exceeding it returns 409.
- Optional `idempotencyKey` (1–128 characters). A replay with the same key, user and
  input returns the existing draft. The same key with changed input returns 409.
  Concurrent duplicates are resolved by the unique `request_key_hash` index and a
  re-read. Replays still pass the ACL check first, so revoked users get no draft.
- Order of checks on create: diagram write ACL, then strict input validation, then
  the key/request-hash replay lookup, and only then the pinned snapshot existence
  check for new drafts. A replay of a pinned draft whose snapshot was deleted returns
  the existing draft as `status: unavailable` (it does not 404 and does not fall back
  to latest). A changed input under the same key returns 409 even when the old snapshot
  is gone. New pinned creations still require a same-diagram snapshot and storage object.
- Key storage lifetime: a key lives on its draft and is released only when that draft
  is deleted or its diagram is deleted. Keys have no time-based expiry, and the 24-hour
  `idempotency_keys` table is not used. Storage is bounded because each diagram holds at
  most 20 drafts.
- Creating drafts does not touch `account_daily_usage` (no save or new-diagram
  allowance is charged).

## Verification

Verified locally on 2026-10-24:

- `npx vitest run apps/cloud/test/publications.test.ts`: 10 tests passed. The suite
  was written first and failed (module missing) before implementation. The pinned
  replay-after-deletion test was added later and initially failed on the snapshot
  check; the fix is the check ordering described above.
- `npx vitest run` (full repo): 76 files passed, 998 tests passed, 23 skipped.
- `npm run typecheck` (root, covers repo, web and cloud): exit 0.
- `npx tsc -p apps/cloud/tsconfig.json --noEmit`: exit 0.

## Limitations

- No renderer, host adapter, credential store, refresh, orphan reconciliation or
  public share integration. Those remain C1/C2 gates in `06_IMPLEMENTATION_STATUS.md`.
- Not wired to HTTP routes yet. Routes, rate limits and MCP exposure are a separate slice.
- `actor` uses a foreign key with cascade; deleting a user removes drafts they created.
- The test files are outside the `apps/cloud` tsconfig include, so typecheck does not
  cover them; they run under vitest.
- Miniflare is a local SQLite D1, not production D1. Migration 0009 has not been applied
  to any remote database.


## Delegation and rollout

OpenCode Go Claude Haiku 5.5 implemented the bounded backend task and the replay
correction. Codex independently inspected the changes, reproduced the replay bug
with a failing test, and reran the full suite and type checks. A separate OpenCode
Go GPT-6 Luna session reviewed the final files and reported no actionable findings
(10 focused tests and cloud typecheck passed). Free DeepSeek review was unavailable
after its usage limit; Go DeepSeek was blocked by the region policy. Privacy settings
were not changed.

Migration 0009 is additive. Apply it before any future route uses these functions;
older code can continue with the table/triggers present. Roll back future exposure
through feature gating rather than dropping draft data. No HTTP surface or external
publication was enabled in this slice, and no production migration/deploy occurred.

## Follow-on delivery — 2026-10-24

The backend-only scope above records the original foundation milestone. Protected HTTP routes, snapshot metadata listing and a responsive React draft dashboard are now implemented in `dc6bdf8` and `063217b`. See [delivery progress](09_PUBLISHING_DELIVERY_PROGRESS.md) and the [product reference](../product.md). The foundation’s no-publication/no-host-credentials constraints still apply: these are drafts, not completed external deliveries. Migration 0009 has only been applied locally in this delivery; production publishing remains off.
