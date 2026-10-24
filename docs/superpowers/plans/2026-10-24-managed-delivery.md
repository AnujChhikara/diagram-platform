# Managed Delivery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans task-by-task. Steps use checkbox syntax. The user already chose OpenCode delegation and continuous execution; retain that method and the free-model preference.

**Goal:** Deliver independently revocable, pinned, source-free diagram publications with working authenticated private access and explicit expiring public access.

**Architecture:** Captures retain stable dependency identities from their source-loading pass. A separate managed-delivery registry owns source-free artifacts and audience policy; ordinary share URLs and unpublished destination drafts retain their existing roles. Every delivery read checks current authority before returning bytes.

**Tech Stack:** TypeScript, Cloudflare Workers/Web Crypto, D1, R2, React/TanStack Query, Vitest/Miniflare and isolated browser checks.

**Spec:** [V1 requirements](../../../v1/01_V1_PRODUCT_REQUIREMENTS.md), PUB-03..10; [technical architecture](../../../v1/02_TECHNICAL_ARCHITECTURE.md), sections E/F; [approved execution ledger](../../plans/v1-release-execution.md).

## Global Constraints

- Prefer free GLM 5.3 Flash and DeepSeek V4.1 Flash until capped; explicitly free Beam is the current fallback. Do not use paid Go.
- Latest user authorization permits separate reviewed incremental production releases and their reviewed migrations. Unfinished or ungated publishing features stay disabled; no external-provider publication follows merely from implementing code. No credential-file reads, Artifact tools, or Remote Control.
- Keep unpublished drafts `published:false`; managed website delivery is not a Google Docs/Confluence/Notion integration.
- Private audience is the default and works through current dg authentication. It does not promise third-party hosts can fetch private images with browser cookies.
- Public audience requires explicit acknowledgement and an enabled current parent share token. Bind its hash at publication time; disabling/rotating parent sharing invalidates the delivery, and re-enabling never revives old URLs.
- Capture stable diagram IDs, original workspace, revisions and source digests. Never resolve an old path to a replacement diagram as identity proof. Missing, unreadable or unknown proof blocks bytes; positively authorized stale captures may serve pinned bytes with stale status.
- Each publication revokes independently. Lifecycle `active/revoked/expired` is distinct from delivery status `current/stale/unknown/permission-denied`.
- Public expiry defaults to seven days, selectable integer 1..30 days. Private expiry is optional; no expiry still requires current ACL.
- Raw public bearer tokens/URLs never appear in generic DTOs, receipts, audit, analytics or logs. URL retrieval is a separate authenticated writer action.
- All source application/refresh is explicit; no silent latest substitution. No raw source metadata in managed artifacts.

## Review Focus

1. A dependency is renamed, moved, deleted, or replaced with identical text: follow captured identity, retain original workspace boundary, and deny missing/unauthorized proof.
2. A writer loses workspace membership or is demoted while an artifact is cached: recheck creator write authority and private viewer read authority before bytes or conditional responses.
3. Sharing is disabled and enabled again: an old public publication must remain unusable until explicit reissue.
4. A mutation is retried after a race or crash: atomic metadata/audit/receipt updates and owned-object cleanup must not delete the winning artifact or replay a secret.
5. A capture/diagram is removed or a publication expires: no permanent snapshot pin or owner-deletion deadlock; revoke before cascade and fail closed on missing artifacts.

## Task A: Captured dependency identity

**Files:** `apps/cloud/src/source-bundle.ts`, `render-snapshots.ts`; migration `0010_dependency_manifest.sql`; dedicated identity parser/integration tests.

**Interface:** `CapturedDependencyIdentity { version:1, persisted:true, entryPath, entries:[{diagramId,originalSpace,path,revision,version,sourceDigest}] }`; `dependencyBundle()` returns `{files,identity:null|CapturedDependencyIdentity}`. `parseCapturedDependencyIdentity(value,context)` requires root/workspace/revision context. `readSnapshotIdentity(env,diagramId,snapshotId)` reads metadata only; legacy NULL is unknown.

- [ ] Add parser and real-database regressions for the five review-focus conditions relevant to capture, including alias/default/version rejection and same-name replacement.
- [ ] Run new tests against missing/unsafe behavior and retain genuine red evidence; never describe existing tests as new coverage.
- [ ] Bind new capture IDs to canonical manifest digest/version from the exact loaded bytes. Preserve original snapshot DTOs, overrides, budgets, and R2 winner cleanup; avoid duplicate render/source reads.
- [ ] Run dedicated identity tests, existing snapshot/viewer/publication/optimizer tests and type checks. Independently review strict parsing and source-free image behavior.
- [ ] Commit only accepted capture files; retain the nullable migration for release review.

## Task B: Public-token crypto and delivery authorization

**Files:** create `apps/cloud/src/delivery-crypto.ts`, `delivery-policy.ts` and matching tests; extend only typed optional Env fields for configured encryption keys.

**Interfaces:** Token envelope `{version,iv,ciphertext}`; `encryptDeliveryToken(keys,version,token,{publicationId,diagramId})` / matching decrypt use Web Crypto AES-256-GCM, random 12-byte IV and authenticated context. Keyring is an explicitly configured bounded version-to-base64url-32-byte-key map, with a selected active version; no derived/dummy production keys. `deliveryAccess(env,{creatorId,audience,manifest,viewer?,parentShareHash?})` returns a discriminated allowed-current/allowed-stale/unknown/permission-denied result with no source payload.

- [ ] Add crypto tests for round-trip, unique IVs, tampered ciphertext/context, wrong/missing version and malformed key material. Add policy tests for all five review-focus cases, creator demotion, private outsider/viewer, and parent-share disable/rotation.
- [ ] Run failing tests before implementation.
- [ ] Implement minimal standalone helpers using existing ACL and crypto primitives. Fetch the at-most-64 current dependency rows by captured ID in one bounded query and compare each current workspace to captured original space. Reuse existing workspace role rules once per actor/workspace, not one ACL query per dependency; add a query-budget regression (at most eight queries for 64 entries). Current name/revision changes indicate stale only after rights are proven; do not fall back by path. No unknown state grants bytes.
- [ ] Run focused tests/type checks; independent security review of actual source. This task creates no live routes and stores no production secrets.
- [ ] Commit accepted helpers separately.

## Task C: Managed registry and source-free artifact lifecycle

**Files:** new migration `0011_managed_deliveries.sql`, `apps/cloud/src/managed-deliveries.ts`, typed audit helper; integration tests. Keep existing `publications.ts` draft API unchanged.

**Interfaces:** Managed record stores diagram/workspace/creator, pinned snapshot, audience, lifecycle, expiry, generation/CAS version, artifact key/hash, parent share hash and encrypted public token/hash. Generic metadata contains identifiers, revision digest, timestamps and safe status only. Domain functions create/list/get/refresh/reissue/revoke; each accepts the current user and strict input, returns metadata, and uses Task A/B contracts.

- [ ] Add real-D1/R2 tests for private default, explicit public acknowledgement, fresh proven capture requirement, independent revocation, expiry, stale/denied/unknown state, snapshot pin/delete and owner diagram deletion.
- [ ] Add race/idempotency tests: changed request key 409, same request replay after ACL revocation denied, refresh CAS conflict, receipt/audit token absence, concurrent artifact winner cleanup.
- [ ] Implement a pinned website vertical only. Create a dedicated SVG object from source-free capture bytes after ACL validation, never expose the private snapshot JSON. Public expiry is bounded; no successful row until artifact exists. Mutations atomically update registry, allowlisted audit context and metadata-only retry receipt; use existing account rate guards at the route boundary. Bound active records and artifact storage.
- [ ] Revoke delivery rows before diagram cascade in the same D1 batch. Expired rows must not pin snapshots forever. Preserve existing public snapshots and unrelated share links.
- [ ] Run integration tests, full suite, type checks and independent security review; commit only after acceptance. Apply any production migration only through a separate reviewed release.

## Task D: HTTP delivery and private/public viewing

**Files:** dedicated route module integrated into `apps/cloud/src/index.ts`, typed web API, viewer/dashboard features and tests. Use a distinct `/api/v1/deliveries` namespace so existing `/api/v1/publications` drafts do not collide.

**Interfaces:** Authenticated management routes expose metadata, explicit refresh/reissue/revoke, and separate writer-only URL retrieval. Private image/viewer routes require current dg authentication; public image/viewer routes resolve only independently scoped delivery tokens. Both use Task B policy before artifact reads or 304 responses.

- [ ] Add HTTP tests for feature-off, anonymous/foreign-origin mutation, strict body limits, current ACL before sensitive body processing, rate limiting, missing artifact, wrong/expired/revoked token, ETag authorization, source extraction and cache headers.
- [ ] Implement source-free SVG serving with `no-store`, `nosniff`, restrictive CSP/referrer policy. Reuse renderer/viewer controls; no diagram-authored JS or embedded source. Private framing remains denied unless a later explicit authenticated host-proxy integration supplies tenant-bound authority.
- [ ] Add React management UI with stable loading states, account-scoped query keys, explicit public warning/expiry and distinct lifecycle/delivery states. Never turn a draft into a published-success badge.
- [ ] Run browser checks on desktop/mobile, sign-out/demotion, revoke/refresh/reissue, and cached reopen. Run full suite/types/build and review release/migration/restore instructions.
- [ ] Commit and push accepted UI/server/docs slices. Phase 2 is complete only when this vertical works; external destination insertion remains phase 3 and production enablement remains phase 5 after phase 4 gates.

## Acceptance updates — October 24

Tasks A/B are accepted in focused commits: capture identity, actual-renderer SVG privacy, token crypto and current-access policy. Task C has an accepted private backend slice (`047b2d3`), 36 registry tests plus 25 policy tests, and a complete 1,440-pass suite. Its reviewed migration 0011 and backend are deployed with publishing disabled. Public creation/URL controls, refresh/reissue and all Task D integration remain pending. The initial production deferral above is superseded only for reviewed incremental releases by the latest user instruction; full feature exposure retains its release gates.
