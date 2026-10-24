# Managed delivery foundation

This is phase 2 infrastructure, not a live publishing release. Destination drafts still report `published:false`. Existing share links and viewers retain their existing behavior.

New frozen captures retain a private versioned dependency manifest containing stable diagram IDs, original workspaces, paths, revisions and exact source digests. The manifest is collected from the source-loading pass, so a replacement file with identical name/text cannot inherit another diagram's identity. Its digest participates in the capture ID. Legacy captures remain readable; their missing identity is unknown and cannot authorize a future managed publication. Migration `0010_dependency_manifest.sql` adds a nullable column; it was subsequently applied in the reviewed October 24 incremental production release with publishing disabled.

The parser requires the canonical version, persisted state, root/workspace/revision context, unique bounded entries and valid digest/version shapes. It does not repair aliases, guess missing versions, infer identity by current name, or turn draft overrides into proof. Snapshot/list response shapes retain their existing fields. A dependency change during capture rejects the attempt and removes only its owned temporary object.

Public-token helpers use configured, versioned AES-256-GCM keys, random 12-byte IVs and authenticated publication/diagram context. They support key rotation, reject malformed/tampered data and return generic errors. Plaintext tokens are not stored or logged by these helpers. No production key or insecure fallback is created. Private publication access will not require a public-token key.

Tests use the real core renderer, fonts, capture implementation and SQLite/R2 harness to verify source-free SVGs. Source-included controls recover the private comments/files; source-free outputs omit that payload and unshown model labels. WASM/raster imports are mocked because this test concerns SVG. It does not validate PNG transport or third-party embedding.

Combined local verification: **107 files, 1,379 tests passed, 23 skipped**; root/web/cloud type checks passed. Capture identity and crypto/privacy each passed separate review. Current-access policy, per-publication registry/refresh/revocation, live serving and dashboard remain in progress or pending. External destination validation, performance/accessibility/security/restore gates and production deployment remain later phases.

See the [implementation plan](../docs/superpowers/plans/2026-10-24-managed-delivery.md) and [release ledger](../docs/plans/v1-release-execution.md).

Follow-on: current-access policy and the private managed registry are now accepted; the reviewed backend and migration 0011 are deployed with publishing off. See [private delivery details](13_MANAGED_PRIVATE_DELIVERIES.md). Earlier verification counts above describe the foundation slice; the current accepted registry suite is 1,440 passed / 23 skipped. Public lifecycle, route/dashboard integration and launch gates remain open.
