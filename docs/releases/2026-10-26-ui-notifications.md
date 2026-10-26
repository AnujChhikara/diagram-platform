# Shared UI and Sonner notifications — 26 October 2026

## Scope

- Shared 8/12/16px radius scale, 44px standard form controls, 48px large actions, 24px dialog padding and 8px field spacing. Compact editor toolbar controls retain their intentional density.
- Reusable shadcn inputs for agent token forms; consistent prompt/share dialog fields and buttons.
- One theme-aware top-right Sonner host for existing success/error/status notifications. It follows the native-modal top layer without mounting duplicate toasters. The remaining browser sign-out alert is replaced; persistent inline errors and destructive confirmations are retained.
- Consolidated [V1 status](../../v1/16_CURRENT_STATUS.md), [UI conventions](../ui-system.md), and web-local contributor instructions.

## Verification

- Combined root/web/Worker typechecks passed.
- Full suite: **1,505 tests passed, 23 existing skips; 117 files passed**.
- Web build and whitespace checks passed.
- Browser checks at 390px and 1440px in light/dark modes verified typed top-right notifications, dismissal, a single host across SPA routes, interaction inside a native modal, and host restoration after close.
- Account/Teams/Home layout checks and New Diagram create/kind/reset/Cancel/Escape checks passed on desktop/mobile in both themes, using synthetic/local test data. No real Google account or third-party host publication was used.
- No database migration or feature-flag enablement is part of this release.

## Deployment

Application source `ae0fcf4` is deployed at https://diagrams.madebetter.dev/. Worker version: `9e7665ad-0b83-41ce-b29d-649f5427e307`. Live 390px/1440px checks verified actual Agents copy success/error callbacks through top-right Sonner and the shared 12px control radius, using an isolated clipboard stub. The production session endpoint still reports `v1: false` and `layoutOptimizer: false`. No real account mutation, clipboard change, third-party publication or database migration was performed.

Rollback target: application source `6eb29fd`, Worker version `c9535c18-dcd9-4c81-a23f-c1576ca67e03`. Subsequent documentation-only commits do not change the deployed application bundle.
