# Homepage actions and motion

The homepage editor and documentation actions share the large button size and equal-width grid columns. At the tested desktop viewport, both measured 184 × 46px with 15.5px text. At 320px, they stack into equal 277 × 46px buttons inside the 309px available document width, without horizontal overflow.

Following the Emil design engineering and animate skills, motion serves pointer feedback rather than decoration: a 1px CTA hover lift, a 0.97 press scale, and a 3px destination-arrow cue. Transitions reuse the existing 160ms `--press` and `--ease-out` tokens. CSS transitions retarget on interruption; no additional motion library is needed. Hover movement requires a fine pointer and hover support. Keyboard focus is immediate, and reduced-motion preferences remove button movement while retaining gentle color feedback. The homepage live diagram component is unchanged.

Browser checks confirmed matching desktop/mobile geometry and keyboard focus with `transform: none` and a 0s transition. Type checks, web build, 866 tests and the Worker deployment dry run passed. Touch hardware and reduced-motion OS settings were not changed during verification; their behavior is enforced by the CSS conditions.

![Matching homepage actions](references/homepage-actions.png)

Deployed 2026-10-23 as Worker version `e41c5e38-6165-42d0-a00d-5cc3501980f9`. Production browser measurements confirmed both homepage actions at 184 × 46px; the screenshot above is from the deployed homepage.

The documentation action now has a stronger 2px `--text-muted` outline, increasing to the text color on hover/focus. Production browser checks confirmed both outer boxes remain 184 × 46px. This follow-up was built, deployment-checked, pushed and deployed as Worker version `f57e5db0-c109-40a0-964c-a64dca7e6577`; the screenshot is a close-up of the live actions.
