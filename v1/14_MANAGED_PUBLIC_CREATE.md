# Managed public delivery creation — backend slice

Adds explicit public creation to the reviewed private registry. This is a backend function, not an exposed user workflow. HTTP routes, URL recovery, token-based public reads, refresh/reissue and dashboard controls remain pending; production feature flags stay off.

Public creation requires literal `acknowledgePublic: true`, current creator write permission for the parent and every captured dependency, and a live parent share token. Its hash is bound to the delivery; creation rechecks permission after storage and guards the parent token and source revision in the atomic database batch. Public copies expire after seven days by default, with explicit integer lifetimes from one to thirty days.

Tokens use 32 random bytes. Only a hash and authenticated encrypted envelope are persisted; metadata responses, audit context and idempotency receipts contain neither tokens nor URLs. Missing encryption configuration rejects new public creation before private capture bytes are copied. Existing private creation and replay hashes are preserved.

Validation: eleven public-create tests plus twelve contract regressions and the existing delivery suites, 110 tests total, passed. The complete suite passed 1463 tests with 23 skips, and all three typechecks passed. New contract tests rejected eleven behaviors in a deliberately broken implementation. Independent Antigravity Gemini review found no actionable issue in the supplied source; its evidence excluded database schema definitions and later read/lifecycle slices. Private list/get/revoke/read declarations were checked unchanged. These checks do not replace the pending public HTTP and lifecycle release gates.

Migration 0012 adds uniqueness for non-null token hashes. No production encryption keys have been provisioned for this feature. No destination integration is claimed by this work.
