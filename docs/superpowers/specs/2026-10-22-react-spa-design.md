# React SPA, shared authentication, and landing-page refinements

2026-10-22. Originally delegated to OpenCode free models. After quotas and failed reviews, the user explicitly authorized Codex to finish the implementation.

## Outcome

Replace the multipage Vite/TypeScript website with a real React + TypeScript SPA. Internal navigation must retain the document and shared header, preserve browser history and deep links, and stop authentication-driven navbar shifts. Use TanStack Query for shared server state, sensible caching, typed query keys, and mutation invalidation. Keep the existing Cloudflare backend and tested diagram/rendering engines.

## Visual requirements

- Keep the existing homepage live source/diagram component, twelve tabs, animation, keyboard behavior, source, metadata, and editor action. Preserve diagram engine and palette behavior; engine code is outside this migration.
- Keep the recently approved monochrome theme, branded footer, real maker socials, and orange `paste anywhere` text AND underline.
- Make `Read the docs` a genuine outlined secondary button.
- Add only a subtle, restrained gradient to the hero; no animated glows, beams, busy grids, or decorative backgrounds behind the live diagram.
- Replace the `Where it goes` table with responsive destination cards inspired by the supplied image. Adapt the concept to actual destinations: Google Docs, GitHub/GitLab, slides/team tools, Mermaid, and print/PDF. Preserve accurate export details. Use own simple symbols/icons and real existing actions/links, not the reference's branding, claims, or illustrations.
- Keep functional light/dark themes, responsive navigation/footer, keyboard focus, reduced-motion support and a full-height editor without a large footer.

## Architecture and organization

- One Vite HTML entry and React root. React Router owns client navigation and route components; normal internal links, imperative editor-opening actions, footer links, account menu links, back/forward, and legacy `.html` links must avoid document reloads. Google OAuth remains a real external navigation.
- Use app/providers/router/layout, shared UI, typed API/query helpers, and feature folders for home, editor, docs, agents, diagrams, teams, and shared diagrams. Keep files focused; no huge App component or loose `any` types.
- Real React route/page components and shared header/footer. Imperative CodeMirror, canvas and SVG rendering may remain behind bounded ref/effect adapters with explicit mount/dispose lifecycles. No iframe, fetched-page HTML swapping, cache-busting imports, forced page reloads, or fake React wrapper around seven old HTML documents.
- TanStack Query owns authentication and meaningful reusable server state (diagram lists, teams, versions/tokens where used). Stable QueryClient, user/workspace-scoped keys, bounded stale times, mutation invalidation, cancellation and appropriate retry behavior. Do not retry 401/403 writes or automatically replay non-idempotent creates.
- Preserve all existing editor features, imports/exports, cloud saves and history, shared views/copy, team/member/invite operations and agent token operations. Unsaved drafts must survive navigation and failed saves.
- Dispose route subscriptions, document/window handlers, timers, observers, object URLs, CodeMirror views, canvas adapters, and cloud-sync retry callbacks. Prevent late async initialization from attaching effects to a different route or showing stale account data.

## Authentication and stable layout

- Persistent shared auth query; initial pending/error states reserve the same header geometry as authenticated/anonymous states. Keep nav links in stable positions, reserve the account slot and avatar dimensions, and keep scrollbar gutters stable across editor/scrolling pages.
- Loading or failed `/api/me` must not be interpreted as a signed-out local-only server. Explicit `{cloud:false}` is the local Node mode; cloud auth errors fail closed with retry UI.
- Require authentication for cloud editor, diagrams and teams, while home/docs/agents and explicitly shared read-only diagrams remain public. Preserve the local Node editor mode. Agents token management remains authenticated.
- Sign out without reloading the document; cancel and remove private query data, update auth state, and leave protected routes. Prevent cross-account cached data/drafts from showing after account changes. Account-scoped draft persistence must preserve unsaved work.
- Enforce page-entry protection for canonical and `.html` protected URLs in the Cloudflare Worker as well as client routing. Existing API authorization/CSRF/session controls stay enforced.
- Preserve Google return paths, query/hash navigation, shared URLs and Open Graph rendering. Keep `/api`, `/auth`, `/s/*.png`, `/s/*.svg`, `/mcp` server behavior intact and never route an unknown API call to index HTML.

## Scope

This work implements navigation, React/query structure, shared auth behavior, and the requested landing refinements. The separately discussed daily quotas/dashboard/billing remain future work; do not invent credit balances, paid plans, or legal pages. Production deployment is a separate step after local review.

## References

- https://react.dev/reference/react/useEffect
- https://reactrouter.com/start/declarative/navigating
- https://tanstack.com/query/latest/docs/framework/react/reference/functions/QueryClientProvider
- https://tanstack.com/query/latest/docs/framework/react/reference/classes/QueryClient
- https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/
