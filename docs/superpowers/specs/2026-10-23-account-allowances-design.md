# Free account allowances, dashboard and release

The user authorized continuing the pending product work and deployment, with incremental GitHub commits. Confirmed allowance: 20 newly saved diagrams and 1,000 saved edits per day. Existing React/TypeScript/TanStack Query UI, editor and renderer must remain intact. No Artifact publication or Remote Control.

## Product behavior

Free signed-in accounts have separate daily creation/edit allowances, reset at midnight UTC. This reset convention is an implementation default, displayed with an exact local reset time. Successful changed saves count; unchanged text and reads/render previews do not. New model/dependency files, copies, imports and agent writes each count when persisted. Team actions consume the acting account's allowance, so changing workspaces cannot bypass limits. Deleting files does not refund daily use. Existing diagrams are not charged retroactively. No paid checkout or invented purchasable credits.

D1-backed plan configuration makes the free defaults adjustable without frontend changes, with account plan assignment supporting later paid products. Usage authorization must be atomic with database writes; concurrent requests cannot exceed allowance, and failed writes cannot consume quota. R2 failures must not consume credits. Stored source objects must not be overwritten by a losing concurrent save. Keep source/file/version storage bounded and existing role checks enforced. Compound copies must not leave a partial copied diagram with missing dependencies when quota is insufficient; preflight and reserve the full operation atomically or fail safely.

`GET /api/account` is authenticated and returns the account identity, real plan, daily allowance usage/reset and personal storage totals. No user-id query parameter. Cloud write failures at exhausted allowance return 429 with a useful message and Retry-After until the reset. Editor preserves its unsaved journal and shows the failure without automatic retry loops.

## Dashboard API contract

```
{
 user: { id, email, name, avatarUrl },
 plan: { id: 'free', name: 'Free' },
 usage: {
  day: 'YYYY-MM-DD', resetAt: number, // Unix milliseconds
  newDiagrams: { used: number, limit: number, remaining: number },
  savedEdits: { used: number, limit: number, remaining: number }
 },
 storage: { diagrams: number, sourceBytes: number, diagramLimit: number, sourceBytesPerDiagramLimit: number }
}
```

Authenticated `/account` dashboard (legacy `/account.html` accepted) uses user-scoped TanStack Query. Show profile identity, Free plan, remaining new saves/edits, usage bars and exact reset time with UTC convention, and real storage totals. Explain counted actions. Offer existing theme, teams, API token and sign-out controls. Keep header geometry stable and monochrome/orange style. Treat network errors as errors with retry, no fake zero balance. Refresh after saves, tab focus and reset; dispose all timers. Gate page entry in both router and Worker.

## Security and release

Review auth/OAuth, CSRF, sessions/tokens, team permissions, API/MCP abuse, request size limits, saved source concurrency, exports/shares, secret handling and headers. Fix confirmed practical issues with regression evidence; document material remaining limits honestly. Account/export/delete features and paid billing remain separate unless essential to this scope.

Verify with actual local D1/Worker runtime tests for quotas/concurrency/rollover/failed writes and all write paths, React dashboard/error/account isolation regressions, full typecheck/tests/build, real browser inspection and deployment dry run. Commit/push coherent completed pieces. Apply additive migrations locally and then production after review, deploy the verified build to diagrams.madebetter.dev, and run read-only live health/routing/auth redirect/smoke checks. Do not automate Google credentials or expose secrets.
