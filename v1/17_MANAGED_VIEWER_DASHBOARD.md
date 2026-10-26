# Managed public viewer and dashboard — bounded V1 increment

## Availability

These features remain behind `V1_PUBLISHING_ENABLED`. Production activation, delivery-key provisioning and broader release acceptance remain separate work. Existing legacy sharing and publication drafts are unchanged.

## Public viewer

`GET /p/:token` validates a managed public delivery and serves an anonymous standalone viewer. `GET /p/:token.svg` reads the stored source-free SVG. Tokens are the existing 43-character base64url handles. Unknown/malformed paths do not fall through to arbitrary app assets.

Each read checks current delivery lifecycle, expiry, parent sharing and dependency authority before considering a conditional 304 response. Revoked or expired links fail closed. Responses use no-store, no-referrer and nosniff; SVG has a restrictive content security policy. Successful viewer pages alone are frameable under the existing HTTPS embed policy. The SVG is displayed through an image/blob context, never inserted into application markup. There are no editor, copy-to-account, navbar or footer controls; the theme is locked to the captured artifact.

Private managed deliveries are not made anonymously accessible. Their standalone transport is still pending.

## Dashboard

The gated publishing page contains a separate **Managed website links** panel beneath the draft controls. Draft plans remain explicitly unpublished. Managed listings show lifecycle/currentness, audience, capture, generation and expiry, with bounded pagination and account/diagram-scoped query caches.

Writers can create a public link only after explicitly acknowledging public exposure. The existing root diagram must already be shared; the panel never enables root sharing automatically. A real server capture and expected source revision are required. Refresh captures the current source and sends the expected generation. Reissue and revoke require confirmation. Revoked/expired rows retain status but have no mutation actions. Read-only users cannot retrieve managed token URLs or mutate delivery state.

Copy/Open retrieves authenticated public URLs only on explicit action. URLs stay in temporary component state, not persistent storage. Permission loss clears URL state and query data, cancels requests and disables further list fetching. Identity changes clear temporary state. Mutations use idempotency keys and surface server conflicts; results are refetched rather than optimistically claiming success. Status notifications use the shared Sonner host.

## Evidence and limits

Beam Free implemented the slices and repairs; Antigravity supplied focused review. Focused tests cover viewer responses/cache invalidation, panel roles/consent/lifecycle/pagination/conflicts and existing draft regressions. The local browser smoke uses fixtures, not real account publishing or real-host insertion.

Remaining: durable orphan reconciliation, deeper race/retention acceptance, private managed viewer transport, actual destination validation, mobile/a11y/performance acceptance, production key provisioning and deliberate activation. This is not complete managed delivery or host synchronisation.
