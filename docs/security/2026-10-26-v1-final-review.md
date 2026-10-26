# V1 final security/privacy release review — 2026-10-26

Scope owner: independent read-only source review. No application or test files were edited. Secrets, env values, OAuth client JSON, session stores and account CLI config were not read; native source only.

## Automated evidence

Command run from repository root:

`pnpm exec vitest run apps/cloud/test/allowances.test.ts apps/cloud/test/rate-limit.test.ts apps/cloud/test/security-caps.test.ts apps/cloud/test/http-limits.test.ts`

Result: 4 files passed, 54 tests passed, duration 2.12s.

## Reviewed source areas

- `apps/cloud/src/accounts.ts`, `spaces.ts`, `teams.ts`: paid Contact-plan team gate.
- `apps/cloud/src/auth.ts`, `http.ts`, `spa.ts`: sessions, Google OAuth start/callback, dev login, origin checks, cache headers.
- `apps/cloud/src/rate-limit.ts`, import/render snapshot paths, `managed-deliveries.ts`, `delivery-cleanup.ts`, `delivery-crypto.ts`, `delivery-policy.ts`: resource budgets, token URLs, source exposure, cleanup safety.
- `apps/cloud/src/index.ts`: routing, anonymous managed viewer responses, conditional responses.
- Existing reviews: `docs/security/2026-10-24-prelaunch-review.md`, `docs/security/2026-10-24-import-resource-review.md`.

## Source-backed controls

- **Paid-team gate.** `hasTeamAccess` checks the acting account's `team_workspaces` flag; `roleIn` also requires every team member's assigned plan to have `team_workspaces = 1`. `requireRole` calls `requireTeamAccess` before role lookup. Free remains default; manual Contact assignment is intended and is not a blocker.
- **Auth, CSRF and cache headers.** Session cookies are HttpOnly/SameSite=Lax with Secure on https and 30-day expiry checked on lookup. Mutating cookie routes call `sameOrigin`; dev login additionally requires localhost eligibility and origin. Protected shell HTML uses `no-store`; public managed SVG uses `no-store`, nosniff and a restrictive CSP.
- **Import and resource budgets.** Managed delivery SVG is read from a frozen capture, capped at 8 MiB, validated source-free, and charged against a 64 MiB workspace artifact budget. Shared render/import limits remain as documented in the prior import review.
- **Token URLs and source exposure.** Managed delivery tokens are 32-byte random values stored only as SHA-256 hashes and encrypted at rest with AES-GCM. URL recovery requires current root write access, active/unexpired public delivery, live parent-share binding and dependency authority. Managed metadata excludes object keys, manifests, token material and URLs. Artifact reads are source-free.
- **Anonymous viewer before 304.** `/p/:token.svg` calls `readPublicManagedDeliveryArtifact` before evaluating `If-None-Match`; lifecycle, expiry, dependency and parent-share checks therefore precede any 304. Tests cover revoked/expired/permission loss with matching ETags.
- **Cleanup late-commit safety.** Create/refresh use unique candidate keys, durable pending cleanup rows, CAS guards and ambiguous-commit preservation. The ambiguous-commit test confirms a lost D1 response preserves the winner and does not delete its artifact.

## Findings

No blocking code defect was identified in the independently reviewed native source. One non-blocking observation:

1. `apps/cloud/src/teams.ts:66-81` attempts an intentionally malformed first batch before a fallback batch during team creation; functionally safe but wasteful and should be cleaned in a later revision.

After this review, the delivery cleanup worker gained a 48-hour bounded tombstone recheck, a duplicate-candidate fence, and race coverage for an upload completing after an earlier successful delete. The focused cleanup/delivery suite passed 63 tests and the full repository suite passed 1,567 tests (23 skipped); the project type check passed. This later revision was not part of the independent source review, so its test evidence and the remaining production checks should be assessed separately.

## Untested release gates

These are not established by the 54-test run and must not be inferred from it:

1. Production Google OAuth sign-in, callback, PKCE and account linking with a real client.
2. Real browser/touch flows, mobile layout and cross-site cookie behavior.
3. Managed Worker/D1/R2/Queue production writes and production asset fallback after feature activation.
4. Peak Worker memory and concurrency under parallel writes. Three anonymous synthetic render requests have matched Worker CPU telemetry, but those single samples are not a budget proof.
5. Production backup, restore, migration rollback and token-key recovery. A disposable Miniflare D1/R2 restore rehearsal passed; real account recovery was not attempted.
6. Dependency and supply-chain scan.

## Conclusion

The reviewed native auth, paid-team, CSRF, cache, import/resource, managed-viewer, token and cleanup controls are source-backed and pass the scoped automated checks. This is an implementation review, not a penetration test or certification. Production verification remains outstanding before V1 activation.

Report path: `docs/security/2026-10-26-v1-final-review.md`.
