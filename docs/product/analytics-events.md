# Product analytics events

dg ships opt-in product analytics through PostHog. Nothing is captured until a person chooses **Allow** — either in the banner on first visit, or any time later from the settings on the [privacy page](../../apps/web/src/features/help/HelpPages.tsx). Declining is the default and matches what dg did before analytics existed: no captures, no SDK traffic.

The choice lives in this browser only (`dg:analytics:consent` in local storage). It is not part of the account, does not follow sign-in, and can be changed on the privacy page at any time. Switching to **Decline** stops the SDK immediately.

## The core contract

All events flow through `apps/web/src/shared/analytics.ts`, which owns the PostHog SDK. It enforces the rules below before anything leaves the browser, so no caller can accidentally widen them.

| Function | Purpose |
|---|---|
| `getAnalyticsConsent(): boolean \| null` | `true`/`false` once saved, `null` while undecided. |
| `setAnalyticsConsent(value: boolean)` | Save the choice; starts or stops the SDK. |
| `captureAnalytics(event, props?)` | Capture a catalogued event with approved props. |
| `syncAnalyticsUser(id: string \| null)` | Follow the signed-in account id, or reset on sign-out. |

Configuration comes from `VITE_POSTHOG_PROJECT_TOKEN` and `VITE_POSTHOG_HOST`. The host must be an explicit HTTPS URL; autocompletion, autocapture, pageview/pageleave/dead-click/exception capture, session recording, surveys, heatmaps and feature flags are all disabled in the SDK config. `before_send` rebuilds every outgoing event from the catalogue and drops anything uncatalogued.

## What is captured

Only these twelve events exist. Each property value is a closed enum: unknown values are dropped, free-form text is never a property.

| Event | Props | When |
|---|---|---|
| `dg_page_view` | `route` | Once per history entry, when the route resolves to a named static page. An entry seen before **Allow** was stored has no event yet; it is sent once, the moment Allow is stored in this or any other tab. |
| `dg_editor_opened` | — | The editor workbench finished starting. |
| `dg_sign_in_started` | — | A person clicked a sign-in affordance. |
| `dg_sign_in_succeeded` | — | The signed-in account was first confirmed in this tab, after a click or the OAuth redirect. |
| `dg_diagram_created` | `kind` | A new diagram came into being: the New dialog, an import, a duplicate or a share copy. |
| `dg_diagram_saved` | `kind` | A save to the cloud was confirmed by the server — never the initiation of one. |
| `dg_diagram_save_failed` | `reason` | A confirmed save attempt failed, once per attempt. |
| `dg_export_started` | `format` | An export was requested from the editor's export paths. |
| `dg_export_succeeded` | `format` | The export produced its artifact. |
| `dg_export_failed` | `format` | The export failed. |
| `dg_agent_setup` | `action` | An agent-integration affordance was used from the Agents page. |

### Routes (`dg_page_view.route`)

Static pages only; dynamic, token-bearing, legacy-alias and unknown paths produce **no** page view at all (never a raw URL, query string, file name or id):

`home`, `editor`, `docs`, `agents`, `diagrams`, `teams`, `account`, `templates`, `integrations`, `pricing`, `privacy`, `support`

### Diagram kinds (`kind`)

Exactly the kinds the language supports (`DIAGRAM_KINDS` in `shared/dg-language.ts`); anything else is not a valid prop value:

`model`, `flow`, `sequence`, `architecture`, `er`, `class`, `mindmap`, `gantt`, `state`, `swimlane`, `timeline`, `orgchart`, `c4`, `quadrant`, `sankey`, `venn`, `usecase`, `deployment`, `network`, `dfd`, `tree`, `wbs`, `git`, `chart`, `kanban`, `journey`

The kind is read from the diagram's own header line, so saved diagrams count under their declared kind even when the file name does not match.

### Export formats (`format`)

`png`, `png-dark`, `jpeg`, `pdf`, `svg`, `copy-svg`, `mermaid`, `mermaid-file`, `source`, `docs`, `markdown`

Aborted, disposed or cancelled exports capture no outcome event. Un/sharing a diagram is not an export and is not captured.

### Save failure reasons (`reason`)

Certainty about the cause is not claimed — only which guards fired:

| Reason | Meaning |
|---|---|
| `auth` | No usable credentials (401/403). |
| `allowance` | Daily save allowance exhausted (402). |
| `conflict` | Someone saved a newer revision (409). |
| `rate_limited` | Server asked to slow down (429). |
| `rejected` | The server refused the request or the file (4xx, otherwise). |
| `server` | The server failed (5xx). |
| `network` | No error object, or the request did not round-trip. |

### Agent setup actions (`action`)

`token_created` (an access token was created), `instructions_copied` (setup instructions were copied), `server_url_copied` (the MCP server URL was copied).

## What is never captured

Every rule here is structural — enforced in `analytics.ts` before an event leaves the browser — not courtesy:

- Diagram text and any derived content.
- Raw URLs, query strings, hash fragments, file names, file ids or share tokens. Page views are generic page names only.
- Deliveries-viewer, editor-file and publish paths, including 43-character and UUID tokens: they get no `route` value at all.
- Emails, names, or account data. The only identifiers an event can carry are pseudonymous: the SDK-generated random browser id that distinguishes this browser, and — while a person is signed in — the opaque account id via `syncAnalyticsUser`, which links the two. Invalid id shapes are ignored, not sent.
- Error messages, stack traces or free-form failure text. Failures are the `reason` enum above.
- The consent decision itself: choosing Allow or Decline is not an analytics event.
- Environment variables, fonts, screen metrics or any other SDK side intel; the SDK is configured without them.

## Where it lives

| File | Role |
|---|---|
| `apps/web/src/shared/analytics.ts` | Core: SDK lifecycle, consent record, allowlist, `before_send` scrubbing. |
| `apps/web/src/shared/journey.ts` | Pure catalogue for callers: bounded trackers, route sanitiser, enums, sign-in marker. |
| `apps/web/src/app/journey.ts` | React wiring: page views, sign-in/identity sync, the consent store the UI reads. |
| `apps/web/src/components/ConsentBanner.tsx` | The first-visit opt-in prompt (hidden on `/privacy` and embeds). |
| `apps/web/src/components/AnalyticsChoice.tsx` | The change-later control on the privacy page. |
| `docs/product/analytics-events.md` | This dictionary. |

## Tests

- `apps/web/test/analytics.test.ts` — the core's storage, allowlist and scrubbing behaviour.
- `apps/web/test/journey.test.ts` — route parity with `app/paths.ts`, event shaping, reason/fact enums, sign-in marker.
- `apps/web/test/analytics-consent.test.tsx` — banner and privacy-page controls, and that consent choices themselves never capture.
