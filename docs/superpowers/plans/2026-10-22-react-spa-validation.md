# React SPA validation

2026-10-22. Final checks ran in the working repository after integrating reviewed isolated changes.

- `pnpm install --frozen-lockfile`: passed.
- `pnpm typecheck`: passed (root, web and Cloudflare).
- `pnpm test`: **44 files passed; 595 tests passed, 8 skipped**. The existing skips remain unchanged.
- `pnpm --filter @dg/web build`: passed; single HTML entry with lazy feature chunks.
- `pnpm --filter @dg/cloud deploy:check`: production dry run passed. No production upload/deployment performed.
- `git diff --check`: passed.

## Browser verification

Checked the combined app on an isolated local Worker, then the real working checkout at `http://127.0.0.1:8787/`.

- Shared header remained one DOM instance while navigating; home/docs/editor header and navigation rectangles matched exactly at desktop size (header height 56px).
- Protected editor remained gated on client navigation; direct reload redirected through server sign-in. Development account sign-in returned to the editor.
- Full CodeMirror editor mounted with file/workspace controls, preview, history and exports. Text entered through keyboard input survived a trip to Docs and back, rendered correctly, and saved with two history versions. Previous-version preview and return to current worked. PNG export triggered without browser errors.
- Library showed the saved test diagram, action menu opened its rename dialog, and sharing produced a working view with source/image links and a workspace-aware editor return.
- Homepage retained 12 keyboard-controlled tabs, source/metadata/live SVG and complete model dependency handoff to the editor. The handoff repaired the earlier sample's missing `system.dg` dependency.
- Outlined docs button, restrained hero gradient, five destination cards, existing maker/social footer and orange text/underline were inspected. Light/dark orange values matched their underline. Final working-home browser console had no warnings/errors.
- At a 390px viewport override, home/editor had no horizontal page overflow; the editor stacked correctly. Override was reset after checking.

A fresh independent review found an aborted shared-query race on StrictMode remount. The editor now synchronously cancels its exact owned queries before teardown; an actual StrictMode regression failed before the correction and passes afterward. Additional regressions cover prior-account cache clearing, journals, readonly workspaces, team invite access, uncertain create/auth write retries, concurrent flushes and late share-copy responses.

## Pending separately

Production deployment, real production Google sign-in/account-save validation, free allowances (20 newly saved diagrams/day and 1,000 saved edits/day), account dashboard, configurable credit accounting/billing and the broader product security review remain separate work. Existing cloud PDF limitation remains documented in TODO.
