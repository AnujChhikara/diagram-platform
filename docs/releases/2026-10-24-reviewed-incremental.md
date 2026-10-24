# Reviewed incremental production release — 24 October 2026

Status: deployed and verified. This is an incremental release, not acceptance of all V1 launch gates.

## Release identity

- Site: https://diagrams.madebetter.dev/
- Reviewed source: `d25e64d` with frozen-lockfile installation and generated reference/gallery/web assets.
- Worker: `diagrams`, production environment.
- Active version: `ee52bf40-823d-44ce-ba44-d507ac4e333c`, 100% traffic.
- Deployment: `979f1c6e-3262-43dc-9b71-f6017b799f85`, created 2026-10-24 at 17:46:32 UTC (23:16 IST).
- Previous version: `8f802d26-8534-4d37-a594-1210c54625f2`.

Deployment used a separate detached checkout of the reviewed commit. Uncommitted managed-delivery work was excluded. GitHub pushes do not currently trigger a Cloudflare deployment; release publication is an explicit step.

## Database and exposure

Reviewed additive migrations `0006_audit_log` through `0010_dependency_manifest` were applied successfully before uploading the Worker. The production schema was checked using metadata-only queries: audit/snapshot tables and the capture dependency manifest column exist; the unfinished managed registry table does not. Migration `0011_managed_deliveries` was not applied.

A pre-migration D1 Time Travel bookmark was recorded in the controller's local deployment log. No user data was exported, and no production restore was performed.

Live anonymous `/api/me` confirms `v1: false` and `layoutOptimizer: false`. Production optimizer and unfinished publishing features remain disabled. Reviewed tree rendering, documentation, and capture/crypto foundations are included; deploying unused foundation helpers does not create public deliveries or provision delivery encryption keys. Existing Google authentication secrets were retained without reading their values.

## Verification

- Exact isolated release checkout: 107 test files passed; 1,379 tests passed and 23 skipped. Root, web and Cloud type checks passed.
- Reference/web builds and pinned Wrangler 4.148.0 production dry-run passed before release.
- Home, Docs and Agents returned HTML with CSP; referenced entry assets returned their expected JavaScript/CSS types.
- Health returned success and Google configuration enabled; anonymous account/diagram APIs returned 401; direct editor access redirected to sign-in.
- Disabled optimizer API returned 404.
- Google sign-in initiation returned a redirect to `accounts.google.com` with the production callback and Secure/HttpOnly state cookie. This checks initiation, not a completed Google sign-in or signed-in production edits.
- Fresh browser checks at 360, 390 and 1,440 CSS pixels passed: no horizontal overflow or page errors; SPA navigation retained the same document; header height stayed stable across Home/Docs/Agents; the two hero buttons were both 46px high.
- Each fresh browser context made one `/api/me` request across navigation and synthetic focus/visibility events, confirming cached signed-out state.
- Cloudflare control-plane read confirmed the new version receives 100% traffic.

These checks do not replace outstanding destination validation, launch-quality, authenticated user-flow, CPU/peak-memory, accessibility/security or restore acceptance gates. Production optimization remains disabled pending its specific compute/quality evidence.

## Rollback and subsequent releases

The pinned CLI's rollback interface was checked. If this release needs a Worker rollback, restore the previous version from `apps/cloud`:

```sh
pnpm exec wrangler rollback 8f802d26-8534-4d37-a594-1210c54625f2 --env production --message "Rollback reviewed incremental release"
```

Keep the additive database schema in place for a Worker rollback. A D1 restore overwrites live data and is a separate recovery action; it is not an automatic part of code rollback. No rollback was needed or executed for this release.

Continue with focused reviewed commits, apply only their reviewed migrations, build from a clean source revision, deploy, and verify the live site. Use `pnpm --filter @dg/cloud run deploy` explicitly: plain `pnpm ... deploy` selects pnpm's unrelated workspace deployment command.

Primary operational references: [Workers deployment](https://developers.cloudflare.com/workers/wrangler/commands/#deploy), [D1 migrations](https://developers.cloudflare.com/d1/wrangler-commands/#migrations-apply), [D1 recovery](https://developers.cloudflare.com/d1/reference/time-travel/).
