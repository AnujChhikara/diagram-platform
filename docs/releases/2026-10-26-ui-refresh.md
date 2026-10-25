# UI and paid-team release

Live: https://diagrams.madebetter.dev/

- Source: `1644120`
- Worker version: `7f107706-8a57-40de-9b86-c24219d5fca2`
- Deployment: `03177be9-3e88-4e09-97e2-e26289655fca` (100% traffic)
- Previous Worker: `3e4c8285-1f06-4461-84fa-63e9c49f7275`
- Remote migration: `0013_team_plan_entitlements.sql`, applied before code rollout.

## Changes

Shared navigation replaces duplicate workspace chrome. Account allowances/storage/settings and team management layouts are refined, including mobile controls and member wrapping. Public section alignment, authentic tool logos, homepage pricing, homepage-only footer and the mountain composition are deployed. Docs and appearance controls show one state icon. Team creation/joining and private collaboration require the server-side plan entitlement; personal diagrams and sharing remain Free. Existing records are preserved and no real accounts were upgraded automatically.

## Verification

All 1,499 tests passed (23 skipped), type checks passed, and the production bundle dry run passed. Mobile and desktop account/team/hero views were checked in both themes with synthetic test accounts. Live anonymous checks confirmed the Home renderer, five tool logos, integration spacing, single Docs sound icon, pricing redirect, private API 401 responses and protected-page sign-in redirect. Cloudflare API confirmed 100% traffic on the new version. Real-user OAuth login and paid-account writes were not exercised in live production.

Publishing and layout-optimizer production flags remain off; Google sign-in is enabled. Wrangler deployed with existing runtime variables preserved.

## Recovery

The prior Worker version above can be restored through Cloudflare deployment rollback if necessary. Migration 0013 only adds an entitlement column and Contact plan record; the old Worker can run against this additive schema. Do not drop the new column or delete plans during rollback. See `docs/paid-team-access.md` for controlled account activation after agreed terms.
