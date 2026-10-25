# Tailwind application migration

Requested scope: the whole React application's first-party UI, preserving current appearance and behavior. Implementation was delegated to free OpenCode workers; the user will perform visual acceptance. This local iteration is not a production release.

## Structure

- Tailwind CSS 4.3.3 and its matching official Vite plugin are exact-pinned development dependencies of `@dg/web`.
- `src/styles/tailwind.css` is the application CSS entry. It imports Tailwind, then the existing theme/reset in the base layer, and defines a small set of reusable custom utilities.
- `src/styles/theme.css` retains root color/theme variables, fonts and global base styles. Inter Variable and IBM Plex Mono remain the fonts.
- First-party React components and imperative UI templates carry static utility strings. Semantic class names, IDs and data attributes remain where behavior or integrations use them.
- Eighteen old page/component stylesheets were retired and removed along with their imports.
- Runtime syntax-highlight classes use explicit Tailwind utilities and a small safelist. Renderer-generated diagram styles, SVG shadow-root styles and third-party editor styles are outside ordinary application styling and remain necessary exceptions.

## Ownership

| Slice | Migrated surfaces |
| --- | --- |
| Shared foundation | Vite/main entry, theme, buttons, header/footer, account controls, auth/loading/error states |
| Public pages | Home/live demo, agents/setup panels, templates, integrations, pricing, documentation |
| Editor and viewers | Editor/export panels, sharing/private/embed views, imperative canvas/file UI, dialogs, toasts and workspace selector |
| Private pages | Workspace shell, compact library rows/grid, teams, account/allowance and publishing UI |

The user's uncommitted HomePage content at dispatch was preserved as migration input. No backend, authentication protocol, API schema or production feature flag was intentionally changed.

## Local acceptance

Use port 5191 for development hot reload and 5192 for the built preview. A build is required to refresh the latter. After the initial migration, the user requested verification of reported layout regressions. Corrected legacy container assumptions with explicit centered widths and responsive gutters; the wider hero remains intentional. Verified public layouts at390/768/1440/2221px in both themes, diagram-switch width stability and mobile navigation; reviewed screenshots and signed-in workspace fixtures. Build/type checking and the full suite pass (1,503 passed,23 skipped). Page-by-page design acceptance remains with the user. Do not assume Tailwind's native `container` reproduces project-specific margins, gutters or maximum widths.

Delegated reports and the immutable original CSS snapshot are retained under `/tmp/dg-tailwind-*` and `/tmp/dg-tailwind-inputs/` for this session. Those temporary files are not durable product dependencies.

The supplied mountain photograph is restricted to the homepage hero and shared footer. Do not add it to global body backgrounds, other page heroes, template artwork, workspace banners or sidebar promotions. Footer image/position/size/repeat use separate valid Tailwind utilities.
