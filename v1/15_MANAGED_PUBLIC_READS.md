# Managed public URL recovery and reads — backend slice

Two internal functions extend the managed delivery registry. They are not yet wired into HTTP routes, viewers or dashboard actions.

`getManagedDeliveryUrls` requires current root write access before revealing audience or lifecycle state. It then requires an active, unexpired public delivery, its original creator's current permission for the captured root/dependencies, and a valid live parent-share binding. Only then can it decrypt the token and return the canonical viewer/image URLs, expiry and generation. Missing keys fail generically; private deliveries are not convertible through this action.

`readPublicManagedDeliveryArtifact` validates canonical 32-byte base64url tokens before database/storage access, hashes the token for lookup and checks lifecycle, capture identity, current original-creator access and parent sharing before reading R2 or returning an ETag. Unknown or permission-invalid links fail closed. Authorized stale deliveries keep their pinned artifact; neither function refreshes, rebinds or reactivates a delivery. Existing known-token reads remain available without encryption keys.

Validation: 13 new public-read tests and the complete suite passed: 1476 tests, 23 existing skips, 112 files. All three typechecks passed. Independent Antigravity Gemini review covered the token/policy/crypto implementation; root review added regression coverage for authorizing URL recovery before exposing delivery state. A mechanical comparison verified every previously reviewed managed-delivery function/body unchanged, apart from added imports.

Production currently runs the alpine UI release at 70c4c5b. This read slice is committed separately and has no production HTTP exposure. Remaining work: explicit refresh and reissue with concurrency/retention guards; authenticated routes and source-free public viewer; dashboard controls; real destination integration; the remaining release gates. No production delivery keys were provisioned and v1/optimizer flags remain off.
