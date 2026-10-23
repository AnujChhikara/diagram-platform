# Loading and session behavior

The shared TanStack Query client is the browser tab's session store. Signed-in, signed-out and local-server answers all remain fresh for five minutes and stay in memory for the tab's lifetime. Route changes reuse that answer. Focus and visibility events use the same freshness check and in-flight request, rather than invalidating on every browser-tab switch. A full reload still checks the server.

A successful sign-out cancels an outstanding session request, clears that account's private queries, and immediately updates the shared session cache without an extra `/api/me` request. A storage event notifies other tabs to refresh after sign-in/sign-out; storage contains only an opaque change stamp, never account details or credentials. If storage is unavailable, the ordinary freshness check still works.

Initial session failures show an error with retry and never enable the local editor by accident. A failed background check keeps the last known identity and the mounted editor, preserving unsaved work. A successful refresh that changes the identity clears the former account's private cache and remounts protected state. The session cache only controls the interface: the server still authorizes every private request.

Page imports, initial auth checks, account and diagram data, team/member/invite/token lists, shared diagrams, and editor workspace startup now have decorative skeletons with a loading announcement. The editor placeholder remains until workspace initialization finishes and is removed on both success and a recoverable startup error. Placeholders reserve their page's basic geometry; the header has a fixed account slot and centered navigation. Empty authentication panels reserve viewport space to keep the footer from jumping up.

The shimmer animates only a highlight's transform. Reduced-motion preferences disable it and retain the static placeholders. No animation library or separate state store is required.

Regression checks cover fresh anonymous caches, repeated focus/visibility, expired session refresh deduplication, cross-tab changes, background failures, sign-out without an extra session read, editor loading completion, and accessible loading layouts. Local browser checks with a deliberately delayed session response verified one `/api/me` across Account → Docs → Diagrams and unchanged navbar coordinates (x=493.3125, y=9.90625, width=282.375 at the tested desktop viewport). This is a targeted geometry check, not a claim of zero layout shift on every device.

![Account placeholders during the deliberately delayed initial auth check](references/account-loading.png)

Verification: 866 tests passed with 23 existing compatibility skips; type checks, production web build, Worker deployment dry run and independent review passed.

Deployed 2026-10-23 as Cloudflare Worker version `308a6d44-8739-49cf-944f-7261b5b1d6d0`. Production browser navigation from Docs to Diagrams preserved the same navbar bounds and resolved to the signed-out gate. Live health returned 200, unauthenticated account access 401, and direct editor navigation an authentication redirect. The temporary local delay proxy was stopped after verification.
