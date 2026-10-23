# dg — Product Positioning, Messaging and Copy Library

**Status:** Marketing strategy + copy proposals. **Date:** 23 October 2026. **Brand:** `dg` working name; potential `Tranquil Flow` rename not yet decided. **Critical:** See launch-claim matrix; most copy below is **future/V1 vision** and must be feature-flagged or rewritten for today's site.

## 1. Category, thesis and narrative

**Category:** Agent-native diagramming and publishing workspace (diagram-as-code + visual editing + portable documentation).

**Enemy/problem:** Diagrams are disconnected screenshots that go stale, blur when inserted into documents, require manual layout repair and are difficult for collaborators or AI tools to update safely.

**Desired change:** Diagrams should behave like maintainable source assets: one canonical model, many polished views, safe human/agent changes, clear provenance, sharing and supported refresh into the workspaces people use.

**Positioning statement (internal):** For developers, technical writers and collaborative product teams who need diagrams across tools, dg is the agent-native diagram workspace that transforms structured ideas into clean, portable diagrams and helps keep them maintainable. Unlike conventional drawing canvases or one-off text-to-image generation, dg combines validated semantic source, deterministic rendering, agent editing and destination-aware publishing.

**Brand attributes:** dependable, crisp, calm, technical-but-accessible, cross-tool, open-source-friendly, precise, collaborative, respectful of user ownership. **Voice:** clear, concrete, not hype-driven. Avoid claiming “works everywhere” or “automatically stays current everywhere” without qualifications.

## 2. Brand and headline decision

### Preferred overarching slogan (V1 vision)

**Create once. Embed anywhere. Keep it current.**

This captures the core ambition but “keep it current” must be explained as managed refresh **where supported**, not implicit Docs live image updates.

### Other options

- **Diagrams that belong in your workflow.** (safest today)
- **Diagram as code. Beautiful by default.** (current engine focus)
- **From idea to diagram. From diagram to everywhere.** (creation/distribution)
- **The diagram workspace for people and AI agents.** (agent focus)
- **One diagram. Every conversation.** (collaboration/storytelling)
- **Make diagrams, not outdated screenshots.** (differentiation; aspirational)
- **Architecture diagrams your whole team can maintain.** (developer ICP)
- **Draw less. Explain more.** (broad/creative; avoid implying no editing work)

**Recommendation:** Today use **“Diagrams that belong in your workflow.”** Once managed publishing is released and tested, graduate to **“Create once. Embed anywhere. Keep it current.”**

## 3. Audience and purchase triggers

| Primary buyer/user | Trigger | Promise | Proof required |
|---|---|---|---|
| Developer/architect | Documentation and PR drift | diagrams code and agents can maintain | MCP/CLI demo, revisions, validated edits |
| Tech lead / engineering manager | Review architectures across teams | readable diagrams + safe collaboration | workspace roles, quality preview, diff |
| Technical writer | Unreadable pasted screenshots | page-ready output and refreshable assets | Docs preset, real Docs/Confluence insertion demo |
| Product manager/ops | Need flows, user journeys and charts | many diagram kinds, simple creation | templates, visual editing and AI demo |
| Enterprise evaluator | Private data exposure/auth | governed diagrams and auditability | access controls, review, tenant isolation, security docs |

**Initial ICP:** small-to-mid engineering teams already using Git, AI coding assistants and documentation tools. **Expansion:** technical writing, PM/ops, enterprises needing governance. Do not try to market to every diagram user on day one.

## 4. Ready-to-use landing page copy — TODAY / existing functionality

### Hero

**Eyebrow:** DIAGRAM-AS-CODE, BUILT FOR DEVELOPERS AND AGENTS

**H1:** Turn structured ideas into crisp diagrams.

**Subhead:** Create and maintain architecture maps, sequences, flows, ER diagrams, timelines and more in a text-first workspace. Preview instantly, export for your documents and let your coding agent work with diagrams through MCP and the CLI.

**Primary CTA:** Open the editor

**Secondary CTA:** Explore examples

**Trust strip:** 26 diagram kinds · SVG and PNG export · MCP + CLI · Team workspaces

### Feature sections (current-safe)

**Diagrams that are more than pictures.**
Create diagrams from a small, readable source language. Keep definitions in Git, reuse models across supported views and retain the source behind your work.

**Present clearly, even when the system is complex.**
Use automatic layout, technology icons, scalable SVG and a Google Docs-oriented PNG export preset. Catch common readability issues before you share.

**Your agent can work with diagrams too.**
Connect compatible coding agents through local or remote MCP. Discover diagram types, validate source, render previews and work with saved diagrams without manually copying every update.

**Work together without losing ownership.**
Organize personal and team diagrams, share unlisted links, recover earlier versions and control who can view or edit within team workspaces.

**One source, many useful formats.**
Import supported subsets of Mermaid, PlantUML, D2 and draw.io. Export SVG, PNG and source; local Node tooling can also produce PDF. Conversion fidelity varies by kind and feature.

### Closing CTA

**Have a diagram in mind? Start with the source.**
Try an example, customize it and export a result you can put to work.

CTA: **Create a diagram** · Secondary: **Set up MCP**

## 5. Ready-to-use landing page copy — FUTURE V1 VISION (do not publish as live)

### Hero

**Eyebrow:** THE AGENT-NATIVE DIAGRAM WORKSPACE

**H1:** Create once. Embed anywhere. Keep it current.

**Subhead:** Turn a prompt, source code or a simple diagram language into beautiful, editable visuals. Keep one source of truth, collaborate with your team and publish into the documents and tools where work happens—with managed refresh wherever the platform supports it.

**Primary CTA:** Start diagramming

**Secondary CTA:** See how it works

**Support line:** Diagram as code · Visual editing · AI agents · Document-ready publishing

### Three-act homepage structure

**Act I — Create the way you think.**
Start with a prompt, structured source, reusable model, template or visual editor. Diagramming should match the problem, not force a single authoring style.

**Act II — Make it look right everywhere.**
Preview the real destination size, fix readability issues and choose the right export or interactive viewer for each platform. No blurry screenshots, no guesswork about margins.

**Act III — Keep the diagram alive.**
Edit source in Git, ask an agent for a safe revision or update it with your team. Track where each diagram is published and refresh supported destinations without losing ownership of the original.

### Feature tiles

**A single home for diagrams.** All the essential engineering, process and planning diagram types, together with a searchable library, versions and reusable models.

**An agent that edits with precision.** Describe a change; inspect the exact entities modified, preview the result and save only after validation.

**Publish for the destination.** From a clean slide deck to a detailed technical document, create output designed for where it will be read.

**Collaboration without ambiguity.** Share, review and comment around a stable diagram history, with team permissions and visible changes.

**Bring your existing diagrams.** Start from supported imports instead of redrawing every system from scratch. See fidelity warnings rather than silent conversion loss.

**Your diagrams remain yours.** Keep source in a portable file, work locally, export and use CLI tools without relying on a hosted AI model.

## 6. Dedicated AI / agent page copy

### Safe for existing functionality

**Headline:** Give your coding agent a diagramming toolkit.

**Intro:** dg exposes diagram references, validation, rendering and file workflows through MCP and the CLI. Your agent can use a structured language instead of guessing where boxes and arrows belong.

**Bullets for page:** Discover supported kinds; generate source using your chosen model; validate before saving; export SVG/PNG; work with local files or authenticated cloud diagrams. The remote tool capabilities differ from local MCP today.

**CTA:** Connect your agent · Read MCP docs

### Planned after E1/E2 + B1/B2

**Headline:** Describe the change. Keep the structure.

**Intro:** Generate a diagram from a prompt, then refine it through safe, reviewable changes. dg validates diagram meaning, checks layout and protects concurrent edits—so an AI-created diagram remains maintainable long after generation.

**Demo script:** “Show the checkout path” → validated flow/sequence → “Add Redis between gateway and payments service” → semantic changes preview → accept → publish.

**Caveat:** Do not imply the product independently detects what is true about a live system without connected evidence. If reading a repository, cite source files/lines and mark inferences.

## 7. Integrations page copy

**Headline:** Your diagram should fit the document—not the other way around.

**Current-safe copy:** Export crisp SVG and high-resolution PNG, including a preset designed for Google Docs page width. Copy images, source or Markdown, and use share links to keep collaborators close to the original diagram.

**After integrations ship:** Insert diagrams into Google Docs and refresh managed images through the add-on. Add interactive viewers in supported Confluence pages. Use embeddable viewers on websites and static assets in Git documentation. Each destination shows what is live, what requires refresh and what is a snapshot.

**Callout:** Google Docs embeds are **managed images, not live iframes**. Refresh replaces the inserted image via Google APIs after authorization. Interactive zoom requires a supported viewer/host or opening the diagram separately.

**CTA:** Explore destinations · View integration status

## 8. Collaboration page copy

**Today:** **Share diagrams with clear boundaries.** Save work in personal and team spaces, choose owner/editor/viewer roles, share an unlisted view link and recover prior versions.

**Future:** **Review the diagram, not just the file.** Discuss specific components, compare semantic changes and approve updates before they reach published documentation. Real-time co-editing is a distinct future capability; do not imply it exists today.

**Security footnote:** Unlisted sharing means anyone with the link can view the published content and source; it is not recipient-bound access. Do not market public links as private encryption or enterprise access control.

## 9. Use-case page copy and content titles

- **Architecture diagrams:** “Show the system behind the software.” Describe services, boundaries and dependencies with a reusable model and clear views.
- **Sequence diagrams:** “Make interactions understandable.” Show requests, responses, alternatives, loops and failure cases.
- **ER diagrams:** “Make the data model visible.” Diagram schema tables, columns, keys and relationships.
- **Network diagrams:** “Explain how infrastructure connects.” Show subnets, devices, interfaces and labeled protocols without pretending to test connectivity.
- **Process and flowcharts:** “Turn decisions into shared understanding.” Map steps, roles and branches in diagrams collaborators can inspect.
- **Charts and planning:** “A clearer picture of priorities and progress.” Generate charts, timelines, journeys, Gantt and Kanban-like visualizations from source; no claim of live PM synchronization.

## 10. Copy for pricing / plans

**Current-safe heading:** Start creating without paying for every render.

**Explanation:** The current hosted free allowance covers 20 newly saved diagram/model files and 1,000 changed saved edits per UTC day. Reading, validating, preview rendering and exporting do not consume these daily file/edit balances, though request/size/rate limits still apply. No self-serve checkout, paid subscription or hosted AI credit plan currently exists.

**Future pricing principles (not an offer):** generous free local CLI and open formats; hosted team storage, managed publishing integrations, governance and AI inference priced according to real operating cost; show separate line items for AI usage and hosted diagrams. Avoid a confusing “per diagram view” charge.

**Never publish invented tiers, amounts or SLA commitments.** A/B test plan framing only when actual price model and checkout exist.

## 11. SEO and information architecture

**Recommended homepage title:** dg — Diagram as Code, MCP Tools & Crisp Diagram Exports

**Homepage meta description:** Create architecture diagrams, flows, ER diagrams and more from structured text. Edit and validate with MCP and CLI tools, then export crisp SVG and PNG.

**Future homepage title once shipped:** dg — AI Diagramming, Visual Editing & Document Integrations

**Future meta description:** Generate and maintain diagrams with AI agents, refine them visually and publish clean diagrams into your docs and team workflows.

**Suggested landing pages:** `/diagram-as-code`, `/mcp-diagram-tools`, `/mermaid-alternative`, `/d2-alternative`, `/architecture-diagram`, `/sequence-diagram`, `/er-diagram`, `/google-docs-diagrams`, `/confluence-diagrams`, `/diagram-export-svg`, `/docs`, `/agents`, `/integrations`.

**Editorial themes:** “Why diagrams go stale,” “SVG vs PNG for Google Docs,” “Diagram-as-code in CI,” “Validated architecture diagrams with coding agents,” “Mermaid conversion limitations,” “Readable diagrams at page width,” “What AI should and shouldn't infer from code.” Use factual demonstrations and real test output; avoid aggressive unsupported superiority claims.

## 12. Product launch assets

### Short Product Hunt / social description (today)

**dg makes diagram-as-code useful beyond a README.** Create 26 kinds of diagrams from a readable DSL, preview with automatic layout, export crisp SVG/PNG and connect coding agents through MCP. Keep your diagram source in Git or save it in team workspaces.

### Future V1 launch description (conditional)

**Meet dg: one place to create, refine and publish diagrams.** Go from a prompt, code or source file to a clean, maintainable visual. Let AI agents propose validated edits, work with teammates and publish into supported docs with a clear refresh workflow.

### Elevator pitch

“dg is a diagram-as-code workspace built for engineers and AI agents. It creates readable diagrams that are easy to version, export and maintain—and we're building native publishing tools so diagrams stay useful inside the documents teams work in.”

### Founder/demo narrative

1. Show cluttered architecture sketch and an out-of-date Docs screenshot.
2. Build same architecture as `.dg` model with automatic layout.
3. Export at Docs page size; compare actual legibility.
4. Ask an agent to add a service using structured edits; show validation and visual diff.
5. Refresh a managed document embed using an actually tested add-on/macro—not a simulated auto-sync.
6. Return to source/history to demonstrate ownership.

## 13. Message hierarchy and objection handling

**Top message:** One maintainable diagram, many useful contexts.

**Pillar 1 (quality):** clear output for the place it will be read.

**Pillar 2 (agency):** humans and agents can modify meaningful structures, with validation.

**Pillar 3 (portability):** text source, CLI and open common exports.

**Pillar 4 (continuity):** versioned source, team roles and managed refresh paths.

**Objection: “Why not Mermaid?”** Mermaid is widely available and useful. dg adds a broader structured workspace, richer source-aware workflows and a focus on page-ready publishing; import/export fidelity depends on kind.

**Objection: “Eraser already has AI/MCP.”** Correct. The differentiation must be measured reliability, source control, precise semantic edits, destination-specific quality and transparent publishing status—not the fact that MCP exists.

**Objection: “Why not draw.io/Excalidraw?”** Use those for freeform sketching if appropriate. Choose dg for diagrams you want to validate, version, render consistently and maintain as structured sources.

**Objection: “Is it private?”** Personal/team workspaces use permissions. Public unlisted shared links are accessible to link holders and expose source, including loaded dependencies. Private embed controls are proposed and require separate security review.

## 14. Truth-in-advertising claim matrix

| Claim | Today | When allowed |
|---|---|---|
| “26 diagram kinds” | YES | shipped reference, ensure registry remains accurate |
| “MCP for agents” | YES | qualify local vs remote tool difference |
| “AI prompt-to-diagram built in” | NO | after E1 verified |
| “Google Docs optimized PNG” | YES | preset, not connection |
| “Google Docs one-click insert/refresh” | NO | after D1 production verification |
| “Live interactive Docs diagrams” | NO | do not claim without actual host support; generally use separate viewer |
| “Confluence interactive macro” | NO | after D2 production verification |
| “Notion native auto-sync” | NO | separate implementation/verification required |
| “All diagrams editable visually” | NO | limited dragging/pinning today; broader editor P1 |
| “Remote agents can precisely patch source” | IMPLEMENTED IN REPO | revision-safe structured edits, preview/diff/quality; verify deployed version before marketing |
| “Interactive viewer and frozen captures” | LOCALLY VERIFIED / FLAGGED | public iframe and private viewing implemented; production publishing remains off pending release gates |
| “Managed publication dashboard / private embeds” | NO | capture primitives are not a registry or host connector |
| “Source-bearing exports” | YES with caveats | metadata must survive host transformation |
| “Realtime multiplayer” | NO | COL-04/P2 verified |
| “Cloud PDF” | NO | Node local PDF exists; Worker returns 501 |
| “Enterprise-grade SSO” | NO | future explicit implementation |
| “Automatic codebase sync” | NO | research P2 only |
| “All imports lossless” | NO | never claim; expose conversion warnings |
| “Update everywhere automatically” | NO | host-by-host only, likely never universally true |

## 15. Writing system for docs, UI and outbound copy

**Buttons:** “Open editor”, “Try an example”, “Connect agent”, “Copy SVG”, “Export for Google Docs”, “Open source”, “Refresh document image”, “View changes”, “Publish diagram”. Favor verbs + object.

**Status language:** “Current”, “Update available”, “Refresh required”, “Connection expired”, “Source unavailable”, “Access denied”, “Converted with warnings”, “Not supported in this destination”. Avoid ambiguous “Synced” unless source revision matches confirmed destination revision.

**Feature badges:** Available / Beta / Planned, with last verified release date. No invented numbers about accuracy, users, renders or productivity.

**Style guide:** short concrete sentences; show before/after outputs; name target platforms precisely; explain feature limitations beside CTAs; do not call a hosted account requirement “fully offline”; no claim of private public-links; no claim that AI understands actual systems without evidence.

## 16. Suggested navigation

Product · Diagram types · Integrations · Agents · Templates · Pricing (when real) · Docs · Blog | **Open editor**

Future product page information architecture: Intro / Live examples / Creation modes / Visual polish / Embedding destinations / AI agents / Collaboration / Security and ownership / FAQ / CTA.
