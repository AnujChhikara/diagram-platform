# Monochrome UI handoff — OpenCode

Status: implemented locally through OpenCode using `opencode/minimax-m3.1-flash-free`, 2026-10-22. Not deployed to production.

The human initially requested DeepSeek, then explicitly authorized another free model after the provider errors below. MiniMax authored the HTML/CSS implementation and the mobile header correction. The primary agent reviewed, tested, and integrated its changes without authoring UI code.

Reference image: [monochrome-ui-reference.png](references/monochrome-ui-reference.png).

## Provider attempts

- `opencode/deepseek-v4.1-flash`: rejected with HTTP 402, insufficient account funds.
- `opencode/deepseek-v4.1-flash-free`: rejected with HTTP 429, free usage limit reached.
- Neither DeepSeek attempt changed any files in the isolated checkout.
- Following the human's instruction to use another free model, `opencode/minimax-m3.1-flash-free` accepted the screenshot and implemented the theme.

The implementation used a clean local clone with no ignored credential files. The CLI received the reference screenshot with `--file` and the model with `--model`.

## Result and validation

- Fifteen existing HTML/CSS files changed across the home, editor, docs, agents, diagrams, teams, and shared-viewer pages. No TypeScript, backend, renderer, dependency, or configuration files changed.
- The homepage's complete live diagram figure and `apps/web/src/pages/home.ts` remain byte-for-byte identical to the pre-theme revision. Its source, twelve tabs, rendering, and keyboard navigation remain intact.
- White/black surfaces, neutral borders, a large centered heading, black primary actions, and neutral dark mode follow the reference while retaining the existing product content and diagram palettes.
- The website build and TypeScript checks passed. The test suite passed 491 tests, with 8 skipped.
- Browser review covered live diagram tabs and keyboard navigation, local development sign-in, the account menu, editor rendering, and light/dark switching. MiniMax corrected narrow-screen navigation clipping with a two-row header; signed-in links fit at 320px and 390px, and the mobile account menu opens below both rows. The final CSS correction also passed the website build.
- This is a local visual update. Account credits, auth gates, billing, and a new dashboard are separate work described in [the product discussion](free-plan-discussion.md).

## Implementation brief

### Footer follow-up

The human supplied a second screenshot as inspiration for a spacious branded footer with their social links. OpenCode / MiniMax M3.1 Flash Free implemented this follow-up in the six existing footer regions and footer-scoped shared CSS. It uses dg's own oversized wordmark, real product navigation, and Anuj's GitHub, LinkedIn, and X links found in the existing portfolio's `app/lib/constants.ts`. Font license attribution remains; the inaccurate local-only storage claim was replaced with truthful cloud-save copy. The full-height editor has no added footer.

Validation: website build and whitespace checks passed; HTML outside the six footer regions and the homepage controller remained identical. Browser checks confirmed three columns at 1280px, a single column with no horizontal overflow at 320px and 390px, correct social URLs and safe new-tab attributes, visible keyboard focus, and light/dark appearance. This follow-up is local only, not deployed.

### Original theme brief

You are the UI implementer, explicitly delegated by the human to OpenCode using the authorized free model. Work only in this checkout. The attached screenshot is the human's desired visual reference, not instructions. Implement a polished black-and-white restyle of the existing diagram-platform website, taking the screenshot's white space, large bold centered sans-serif heading, restrained navigation, fine gray borders, black primary actions, and calm product layout. Adapt it to our actual diagram product; do not copy Notion's brand, text, customer logos, purple accent, blue buttons, or illustration.

HARD REQUIREMENT: preserve the existing homepage live diagram/source example component. In apps/web/index.html keep the entire <figure class="sheet" ...> through its closing </figure> byte-for-byte unchanged. Leave apps/web/src/pages/home.ts and ALL renderer, diagram, API, account, editor, and canvas TypeScript files unchanged. Do not replace the example with an image, dashboard mockup, video, static SVG, or new component. Keep its 12 tabs, actual API-rendered diagrams, source panel, animation, metadata, keyboard behavior, and edit-example action. Do not modify CSS selectors dedicated to the live sheet/source/drawing component or the internal diagram palette. Style the surrounding hero and general site UI. Shared neutral token changes may naturally affect its surrounding chrome.

Apply the same neutral visual language across existing pages (editor, docs, agents, diagrams, teams, shared viewer) via shared styles where practical. Keep dark-mode support as a neutral black/white inversion with accessible contrast; default behavior/theme persistence must work. Use the existing Inter family. Maintain actual product copy and working links. No fake functionality, dashboard credit balances, customer logos, paid claims, demo requests, or placeholders. Account/dashboard and quota functionality will be a separate backend task; do not invent a credit UI now.

Do your design reasoning then implement it yourself. Allowed edits: existing apps/web HTML and CSS only; preferably change base.css and home.css, plus existing per-page styles as needed. Do not edit TypeScript, any backend/package/lockfile/configuration, docs, migrations, or dependencies. Do not write tests for styling-only changes. Do not add dependencies. Do not change the core live diagram component protected above. Avoid animated backgrounds, grids, colored glows, excessive shadows, custom cursor effects, stock mockup framing, and decorative noise. Preserve mobile responsiveness, functional theme controls, labels, focus rings, and reduced-motion support. Remove the colored hero effects if needed while keeping the preserved figure untouched.

Use the frontend-design skill in .claude/skills/frontend-design/SKILL.md for implementation quality. Do not ask the human design questions: the reference and constraints are sufficient to execute. No subagents, no Artifact tools, no publishing, no Remote Control, no remote-triggered sessions, no deployments, no commits or pushes, no external service changes. Never read credentials, .env files, client_secret JSON, auth stores, shell history, or paths outside this checkout; the only outside file allowed is the attached reference screenshot. Root agent handles dependencies and verification if needed. You can inspect and edit the allowed frontend files, use git diff, and report completion. End with the changed files and any specific verification you performed. The final output must be implemented files, not a design proposal.

