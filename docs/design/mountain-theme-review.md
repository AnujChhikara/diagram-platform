# Alpine theme verification — 25 October 2026

The free OpenCode Beam model implemented the shared palette, header, scenery layers, footer and opaque editor surfaces. Existing Inter Variable / IBM Plex Mono declarations and the complete home LiveExample source were checked unchanged. The same global tokens apply to docs, agents, library, account, teams, dialogs, loading states and viewers. Semantic warning/error colors remain distinct.

| Before | After | Why |
| --- | --- | --- |
| Neutral black/white with orange emphasis | Snow, slate and pine in coordinated light/dark modes | Match the user-selected mountain direction while retaining typography |
| Hero wash | Original 100 KB alpine panorama, bounded and faded | Visible scenery on phones without covering the working diagram |
| Invalid numeric/filter light-dark expressions in first draft | Theme-specific numeric variables and static image filters | Correct opacity and exposure for explicit and automatic themes |
| Transparent workbench framing | Opaque workbench and code surfaces | Keep diagram work clear of decorative scenery |

Verification: all 1463 tests passed (23 existing skips), all three TypeScript checks passed, web production build passed. A production-built preview passed 79 browser checks across 360, 390 and 1440 widths and both color schemes. Checks include matched 46 px CTAs, 64/56 px mobile/desktop header geometry, SPA navigation, one cached signed-out session request after focus/visibility changes, keyboard mobile navigation, valid CSS, decoded WebP scenery, real home SVG rendering and switching to the Flow example. Screenshots were visually reviewed on desktop in both modes and mobile dark mode.

Browser-only authenticated fixtures covered initial library, account, teams and editor presentation at 390/1440 in both themes; they are not evidence of a real OAuth login or save operation. The editor onboarding dialog was reviewed; a complete editing/export flow was not rerun for this CSS change. Publishing remains behind its existing v1 gate and was not exercised with authenticated data. No feature gates or diagram-rendering themes were changed.
