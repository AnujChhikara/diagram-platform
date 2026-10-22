# Working on dg

## Setup

```bash
pnpm install
pnpm dev            # website on :5173 and the render API on :5180
```

TypeScript runs directly on Node.js 24.14 or later (type stripping); there is no build step except the website (`pnpm --filter @dg/web build`).

## Checks

```bash
pnpm typecheck
pnpm test
pnpm build:reference   # after changing kinds, examples or the reference text
```

`pnpm build:reference` regenerates `apps/web/public/llms.txt`, `docs/reference.md`, `docs/gallery.md` and `docs/gallery/*.svg`. A test fails when `llms.txt` is stale.

Snapshot SVGs live in `packages/render/test/__snapshots__`. When a change is meant to alter output, look at the diff, then update them with `pnpm exec vitest run packages/render -u`.

## Style

- No comments in code; say it with names, types and small functions.
- Conventional Commits: `feat(layout): ...`, `fix(dsl): ...`, `docs: ...`, with the `Co-Authored-By` trailer when an agent helped.
- Development runs locally; push source changes to the private GitHub repository.
- Diagrams in this repository are `.dg` files with their `.svg` committed beside them; `dg check` keeps them in sync.

## Where things are

See [how dg works](architecture.md) for the pipeline, the packages and how to add a kind. Plans and progress live in [`docs/specs`](specs/2026-10-22-diagram-platform/) and the [TODO](TODO.md).
