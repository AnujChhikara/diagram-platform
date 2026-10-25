# Complete mockup implementation

The user supplied five complete desktop/mobile references and explicitly requests their content and layout, beyond the prior palette-only change. Keep current Inter Variable / IBM Plex Mono fonts and the entire working Home/LiveExample.tsx component. Other UI components may change. Implement actual responsive React pages, not images of pages or phone frames. Reuse the original alpine WebP. Keep dark mode, cached auth, SPA navigation, access rules and matched controls. Delegate implementation to free OpenCode; use Antigravity for independent visual/source checks. No paid Go models, Artifacts or Remote Control.

## Visual contract

Ivory/white paper, pine-black primary buttons, quiet grey-blue borders, snow and mist behind generous heroes; mountain ridges must be genuinely visible. Use the existing fonts with reference-like sizes: desktop headings around 48–58 px, phones around 34–40 px, compact 13–16 px descriptions. Desktop navigation: dg by Tranquil Flow, Product, Solutions, Templates, Integrations, Pricing, Docs, Sign in/Get started. Retain theme toggle and account-slot behavior. Product/secondary menus or footer expose Editor, Agents and Workspace; all links work. Desktop side-by-side hero copy and a real demo/visual; mobile copy, CTAs, visual, then stacked cards. Buttons use consistent 46 px geometry. Fine shadows, subtle 8–12 px radii, genuine SVG icons/soft dimensional illustrations; no emoji icons or fake screenshots. Ignore the references' outer presentation matte and phone hardware. Keep keyboard/escape/outside dismissal, focus, reduced motion and no horizontal body overflow.

## Reference 4: homepage

Eyebrow: Diagrams for a clearer world. Main heading, with deliberate line breaks: “Create once. Keep every diagram in sync.” Description: “Design, publish, and maintain beautiful diagrams from a single source of truth — across docs, wikis, AI agents, and your workflows.” CTA Get started → editor; See how it works → working demo. Place the EXISTING LiveExample on the right at a usable width on desktop, stacked below on phones; its source, SVG renderer and all example tabs stay intact. At intermediate widths stack rather than squeeze the actual component.

Below: compact tool/logo strip, then four feature cards: Reusable models; AI workflows; Crisp exports; Team collaboration. Then a two-column “Turn ideas into diagrams / AI that diagrams with you.” section with agent-workflow illustration, Get started / See how it works actions. Keep existing functionality accessible through real links. Do not claim OpenAI/Linear/Vercel/Notion/Figma/Microsoft are actual customers: use a workflow/compatibility strip label rather than “Trusted by”. Shared workspaces/history are available; live comments/presence are planned. Do not imply destination auto-sync is shipped.

## Reference 2: agents

Split hero: “AI diagramming agents / AI that diagrams with you.” Description uses the supplied natural-language, codebase-context and reusable-model wording. Large right panel: Chat / Agents / History tabs, sample prompt, a six-step checked workflow, a small architecture diagram. Clearly an illustrative external-agent workflow, not a fake built-in AI chat endpoint. Controls lead to real client setup or change preview tabs; no fake generation success. Existing access-token creation/revoke, setup/copy config and authenticated query logic MUST remain intact below this marketing introduction.

Next: Works with your tools, five tiles: Claude Code, Cursor, VS Code, OpenCode, Gemini CLI. Then Built for real workflows: Natural language editing, Code-aware workflows, Safe and reviewable changes, Local or remote MCP access. Finally From prompt to validated diagram: Describe → Analyze → Generate → Validate → Keep in sync. Mobile stacks the hero/demo, uses a small tool grid and vertical feature rows. Existing setup is reachable as #agent-setup.

## Reference 3: integrations

New /integrations page. Hero “Connect dg to your stack.”, supplied docs/design/code-repository/AI-workflow lead; Browse all integrations and View docs actions. Right-side hub with dg center and recognisable tool tiles connected by subtle lines, alpine backdrop. Then three feature cards: Import and export; Embed diagrams anywhere; Keep docs in sync. Then Popular integrations grid: GitHub, Notion, Slack, Figma, Linear, Jira, Confluence, Google Drive. More integrations: Google Docs, Microsoft Teams, VS Code, ClickUp. Mobile hero/visual stack; integration cards become vertical rows.

Distinguish actual export/share/MCP guides from planned direct connectors and auto-sync. Cards must open real guides/details/links, not fake OAuth connection buttons. Keep the requested labels/order/geometry, with quiet availability metadata where needed.

## Reference 5: templates

New /templates page. Hero “Start faster with beautiful templates.” with supplied architecture/workflow/cloud/database/documentation copy and mountains on right. Search below lead; filter chips All, Architecture, Data, Infrastructure, Application, Security, Product, Team. Four-column desktop / two-column tablet / one-column phone card grid. Eight starters: System architecture, Microservices, Data pipeline, AI application, Infrastructure (IaC), Org chart, Sequence flow, Kubernetes deployment. Each has a real diagram thumbnail, title, description, tag chips and open arrow. Thumbnails must come from valid actual DG source and real renderer, not unrelated stock imagery. Search/filters work; selecting a template stages valid files in the existing editor handoff. Cache previews and lazy-load below-fold work. Footer section “Why use templates / Build better diagrams, faster.” with Reusable starting points, Consistent diagram standards, Faster team onboarding.

No new dependency needed. A new typed catalog exports DIAGRAM_TEMPLATES from features/templates/catalog.ts with id,title,description,category,tags,entry,files. Prefer tested valid DG starters, ideally matching mock diagram concepts. Source/render validity tests are meaningful here.

## Reference 1: workspace

Restyle authenticated diagram workspace around a persistent left sidebar, compact top search/account bar, alpine hero “Work together, from idea to impact.”, Diagrams/Members/Settings tabs, New diagram control, filter chips, sort and list/grid toggle. Main desktop area is a real diagram table/list next to a Recent activity / Team activity rail. Rows include actual thumbnail/name/type/updated timestamp and existing actions. Keep create/rename/share/delete/space switching, roles and session reconciliation intact. Use actual current account/team/diagram values; never hard-code Acme Labs, sample people, 24/8/12 stats, comments or fabricated activity. Activity can derive explicitly from actual last-save timestamps; empty accounts get a useful empty state. Preserve actual credits/settings access.

On phones replace the sidebar with a functioning drawer and compact bottom navigation; stack rows, move activity lower, maintain safe-area padding and working menu/tabs. Existing account/teams pages can use the same persistent workspace shell. Avoid extra /api/me requests and layout shifts due to auth; the shell stays mounted across workspace route changes. Place lazy content Suspense inside the stable shell. No auth bypass, query-key changes, mutation protocol changes or new backend APIs.

## Parallel ownership / integration

A: Header/Footer/HomePage, base.css/home.css/app.css, new marketing.css and MockupArt.tsx; no LiveExample edits, no auth code, no app route edits.
B: AgentsPage presentation only (existing token/setup logic preserved), agents.css; new templates/integrations/pricing feature folders and local styles; template-catalog test. Export pages named TemplatesPage, IntegrationsPage, PricingPage. Pricing keeps a real free allowance explanation and clearly planned paid tiers, no invented prices/checkout.
C: WorkspaceLayout.tsx/workspace.css, DiagramsPage presentation/diagrams.css; app/App.tsx and paths.ts route wiring; Cloudflare src/spa.ts exact public-page allowlist plus narrowly scoped route tests. Add /templates,/integrations,/pricing. Never loosen reserved /api,/auth,/mcp,/s routes or turn on v1/optimizer. No new backend behavior. Do not edit main.tsx/MSW/session/auth implementation.

All workers: read only normal source, never env/credentials/OAuth/session files. Scoped native edit permissions; no broad shell traversal. No commits/deploy/subagents. No full suite/build while others write. Controller integrates, runs typechecks/tests and actual mobile/desktop/browser checks, reviews a Before/After/Why table, commits focused changes and deploys only the reviewed committed checkout. Keep existing user .agents/.codex untouched and user ports5173/5180/8787 running.
