# Account Allowances Implementation Plan

> Execute authorized product work in scoped backend/frontend tasks; independent review before deployment. Latest user explicitly authorizes Codex implementation and incremental GitHub pushes.

**Goal:** Enforce the approved free daily allowances and show real account usage, then deploy a security-reviewed build.
**Architecture:** Atomic D1 usage/plan accounting shared by every persisted write, immutable R2 source writes with concurrent-save protection, authenticated account snapshot, React/TanStack Query dashboard and existing editor failure/journal behavior.
**Tech stack:** Existing React/TypeScript/TanStack Query and Cloudflare Worker/D1/R2/Queues.
**Spec:** ../specs/2026-10-23-account-allowances-design.md

## Global constraints

20 newly saved files and 1,000 changed saved edits per account/day, UTC reset. Count team/API/MCP/copy/import writes. No retroactive charge or delete refunds. Preserve user work, role enforcement and approved rendering/UI. No credentials exposure, Artifact tools, Remote Control or billing setup.

## Review focus

Concurrent last-credit writes; response/storage failures; copied dependency graphs near quota; multi-account/team isolation; unchanged saves/version coalescing; UTC rollover and stale dashboard caches; production additive migration compatibility.

### Task 1: Atomic quotas and safe diagram persistence
- [ ] Add additive plan/assignment/usage schema and authenticated account snapshot matching spec.
- [ ] Write runtime regressions proving 20/1,000 boundaries, configurable defaults, concurrent exhaustion, rollback, UTC rollover, actor attribution, unchanged saves, all persistence entry points and complete copy behavior.
- [ ] Implement shared accounting and protect R2 objects from losing concurrent saves. Ensure quota failure never destroys saved versions or journals.
- [ ] Run backend checks and independent review; commit/push backend feature.

### Task 2: Authenticated account dashboard and app integration
- [ ] Add typed account transport/query key, `/account` route/alias, account menu link, server entry gate and snapshot endpoint.
- [ ] Implement real usage/profile/storage and theme/settings links with pending/error/exhaustion states, reset/focus refresh and account isolation.
- [ ] Add React regressions, inspect browser, run frontend checks; commit/push feature.

### Task 3: Security fixes and release
- [ ] Review full production request/auth/storage/token/share paths. Fix confirmed issues with regression tests and document review outcomes/schema/usage policy.
- [ ] Run complete typecheck/tests/reference build/web build and deployment dry run; fix fresh review findings.
- [ ] Apply reviewed additive migration locally and to production, deploy, verify live endpoints and browser, record actual results; commit/push release docs.
