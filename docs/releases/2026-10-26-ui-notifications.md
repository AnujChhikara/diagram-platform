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

Deployment verification will be recorded here after the committed UI build is published. The previous application source is `6eb29fd`; its Worker version `c9535c18-dcd9-4c81-a23f-c1576ca67e03` is the rollback target. Publishing and layout-optimiser flags must remain disabled.
