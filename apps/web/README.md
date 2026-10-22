# Web application

React + TypeScript, React Router, TanStack Query, Vite, and the existing CodeMirror/SVG diagram tools. See [architecture](../../docs/architecture.md#web-application) for module ownership and authentication/draft behavior.

## Development

From the repository root:

```sh
pnpm install
pnpm dev
```

Open `http://127.0.0.1:5173/` or `/editor`. Node mode keeps drafts in browser storage. For cloud authentication, D1/R2 saves and team features, run `pnpm dev:cloud`; the Worker serves built assets on `http://127.0.0.1:8787` and Vite proxies the API during development. Run `pnpm --filter @dg/web build` after frontend changes when checking the Worker-served preview. An occupied Vite port can be changed with `pnpm --filter @dg/web dev --port 5174`.

Legacy `/editor.html`, `/docs.html`, `/agents.html`, `/diagrams.html` and `/teams.html` remain accepted aliases. Use clean paths for new links. Cloud editor, library and teams require sign-in; Agents documentation and explicitly shared diagrams remain public. Token management requires sign-in.

## Checks

```sh
pnpm typecheck
pnpm test
pnpm --filter @dg/web build
pnpm --filter @dg/cloud deploy:check
```

The final command is a deployment dry run. React regressions cover persistent navigation, session errors/account switches, unsaved editor lifecycle, cloud sync disposal/retry policy, library permissions/menus, team membership/invites, and delayed shared-copy responses. Cloud tests also exercise the pinned Wrangler asset router and streaming metadata.

## Scope

The React migration is prepared and verified locally; production deployment is a separate step. Daily quotas, the credits/profile dashboard and billing are tracked in [TODO](../../docs/TODO.md). They are not represented by placeholder balances or unenforced client limits.
