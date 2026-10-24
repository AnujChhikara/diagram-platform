# Managed private deliveries — reviewed backend

Accepted source: `047b2d3`. This slice implements a private delivery domain, not an end-user publishing release. The HTTP routes and delivery dashboard are not wired yet. The existing dashboard still manages unpublished destination drafts; it must not label a draft as a delivered diagram.

## What a managed delivery owns

Each delivery owns a dedicated source-free SVG copied from an explicit server capture. It retains the capture's identity, source revision and renderer version. It does not render the latest diagram implicitly, share a source bundle, or expose the private capture JSON. Its generic metadata includes its ID, diagram/workspace, label, pinned capture, audience, generation, safe revision digest and timestamps. Object keys, source paths, manifests, token material and URLs are excluded.

Private is the default audience. Public creation is rejected in this accepted slice; public creation, token recovery/rotation and explicit refresh are follow-on work. A local helper's successful private creation does not mean it has been inserted into Google Docs or another host.

## Lifecycle and current access

`createManagedDelivery` requires current write access, a strict input, the current diagram revision and a proven capture. It checks current creator authority over every captured stable dependency before reading private capture bytes and again after copying. A renamed/edited but positively authorized dependency can make a delivery stale; a missing identity or moved/unreadable dependency blocks bytes.

`listManagedDeliveries` and `getManagedDelivery` recheck current root read access and return fresh metadata. Lists are cursor-paginated with at most five records per page. `readManagedDeliveryArtifact` requires a currently authorized private viewer and current creator write authority over all captured dependencies. It returns the dedicated SVG only after lifecycle, expiry and identity/access checks. Missing artifacts do not become successful empty responses.

Lifecycle (`active`, `revoked`, `expired`) is separate from delivery state (`current`, `stale`, `unknown`, `permission-denied`). An authorized stale delivery can serve its pinned bytes; it never silently switches to the latest render. A private delivery may have no expiry; optional expiry is an integer from 1–30 days. Expiry and permission revocation still apply independently.

`revokeManagedDelivery` uses the expected generation, blocks the record durably and increments its generation before best-effort artifact deletion. Revoking one delivery leaves other deliveries and ordinary share links unchanged. Revoked records cannot reactivate. Failed object deletion retains its pointer/charge for later cleanup.

## Transactions and resource limits

Creation and revocation commit metadata, allowlisted audit context and metadata-only idempotency receipts together. Retrying the same request checks current permissions first, then returns fresh authorized metadata before mutable capture/quota/revision checks. Reusing a key with different input returns 409. A successful retry does not return cached source or secrets.

Candidates use unique object keys. A losing or failed attempt deletes only its own object when the database proves it is not a committed winner. An uncertain commit preserves the possible winner for recovery/reconciliation. General orphan reconciliation remains a release/operations follow-up; these tests do not prove a real distributed partial commit.

Database constraints enforce 20 non-expired active deliveries and 200 total records per diagram, 64 MiB charged artifact storage per workspace, and 8 MiB per SVG. Active non-expired deliveries pin their captures; revoked/expired deliveries do not pin forever. Root diagram deletion revokes its deliveries in the same database batch before cascading, then uses the existing purge queue for object cleanup.

## Evidence and deployment

Final independent review passed. The complete suite passed **109 files / 1,440 tests**, with 23 skipped; root/web/Cloud type checks and whitespace checks passed. Focused review reran 131 tests. New tests exercise viewer/creator access, dependency moves, pin/deletion, independent revocation, retries, partial-put failure, concurrent winner cleanup, role downgrade and revision changes during a copy, quota-trigger collisions and uncertain commit recovery. Transport failures use controlled wrappers, and quota collisions use valid synthetic metadata rather than allocating 64 MiB of images.

The reviewed backend and additive migration `0011_managed_deliveries` are deployed, with production publishing still disabled. Public URLs, refresh/reissue, management/viewer routes, dashboard integration, real destination insertion and broader release gates remain pending. See [production release evidence](../docs/releases/2026-10-24-reviewed-incremental.md) and the [execution ledger](../docs/plans/v1-release-execution.md).
