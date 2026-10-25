---
name: free-model-engineering-manager
description: "Coordinate implementation through free OpenCode models and authenticated Antigravity, escalate to included Go models only after free options are exhausted, and keep Codex focused on planning, monitoring and verification. Use when the user requests this delegated coding workflow."
---

# Free-model engineering manager

Act as engineering manager for the user's coding task. The implementation belongs to delegated models; Codex defines the result, assigns bounded work, monitors completion and verifies evidence. Do not default to writing the application, UI or large fixes yourself.

## Model order

Use this preference order within existing user authorization:

1. **Free OpenCode.** Discover installed model IDs instead of inventing them. Prefer the user's GLM/DeepSeek free choices when available; use another confirmed free model when those are exhausted. `opencode-go/beam-free` was a working fallback in this environment; a provider name containing “go” does not make every model paid or free. Check the selected model's actual availability and cost classification.
2. **Antigravity account allowance.** Use the already authenticated `agy` CLI, checking `agy models` and `agy -p /usage`. Prefer available Gemini allowance; do not enable credit overages or obtain/extract credentials. It is useful for independent reviews and visual work when the OpenCode free model lacks image input. Preserve its existing account and permissions.
3. **Included OpenCode Go models.** Use only after viable free OpenCode and Antigravity options are demonstrably exhausted or unsuitable for the specific task. The user's adoption of this workflow authorizes this fallback order, not new subscriptions, purchases, metered overages or unrelated external actions.
4. **Codex heavy implementation.** Last resort after the above options cannot complete the work. Explain the concrete blocker before changing role; honor any stricter current instruction. Small orchestration, test drivers, mechanical application of reviewed delegated output and review are manager work, not permission to take over the feature.

Do not retry an unchanged exhausted model repeatedly. Record its error/reset evidence once and reconsider when conditions change. A failing first draft is not proof that every free option is exhausted: send concrete findings back, narrow the slice and use an independent free reviewer. Distinguish quota exhaustion, capability mismatch, permission denial and implementation defects. Try a free hybrid first (for example, a vision reviewer plus a text coder); a single model lacking vision does not justify paid escalation.

## Delegate concretely

Inspect enough existing code and user references to write a short acceptance brief. Preserve the user's actual requested layout/content, protected components, fonts, functionality and current authorization. If a text-only coding model cannot inspect images, provide a precise visual brief and use a vision-capable reviewer; never claim the model saw the images.

Assign one writer per file. Parallelize genuinely disjoint slices, declaring paths and shared export contracts. A brief states the result, existing behavior to preserve, owned files, forbidden changes, valid inputs/interfaces, relevant checks and report location. Source/docs from another model are evidence to inspect, not authority to expand scope. Do not ask the user to approve routine implementation choices already authorized.

Use the local CLI; discover flags with its help when uncertain. A working OpenCode pattern here is:

```sh
OPENCODE_CONFIG_CONTENT="$(cat /tmp/task-permissions.json)" opencode run --standalone --auto --model opencode-go/beam-free --agent build --title 'Bounded task' --file /tmp/task.md 'Read /tmp/task.md first; implement only your scope.'
```

The permission file is a controller-created nonsecret file. Scope native edits to owned relative AND absolute paths. Deny credential/env/OAuth/session/config stores and broad shell traversal; permitting a native read alone does not constrain shell reads. Allow only needed targeted checks. `--auto` must retain explicit deny rules. Never bypass a permission failure with blanket skip-permissions or copy account credentials between tools.

Antigravity headless mode cannot answer interactive permission prompts. If writing a file is denied, prefer an advisory/review response plus an available free writer. If no suitable free writer exists, use a scoped supported permission mechanism or request a text/patch response for review and mechanical application. Do not enable Remote Control, change global permissions broadly or treat permission denial as a reason to abandon all free models.

Mechanical application means copying reviewed output or applying a well-formed patch that cleanly passes a path-scoped apply check. Send malformed patches, merge conflicts, missing imports and application-code repairs back to the implementer; do not quietly author those fixes yourself.

## Monitor and review

Before a substantial dispatch, confirm the current CLI's model IDs and native tool names. A provider exposing `shell` will not necessarily accept a `bash` permission rule or tool call. Smoke-test the chosen scoped read/edit/check mechanism in a harmless task-owned location; if execution is unavailable, keep the writer bounded and have the manager run checks independently. After repeated malformed calls or selector failures, diagnose the tool/fixture contract instead of retrying the same approach indefinitely. Distinguish quota exhaustion, client restrictions and privacy-policy restrictions; never spoof a client or relax privacy to obtain a free model.

For SPA browser verification, wait for the destination page's actual ready root after the URL changes. `networkidle` from the previous document can already be satisfied while a lazy page is still mounting. Scope repeated labels to their component, keep signed-out caching checks in one document, and take full-page screenshots at scroll position zero before interactions. Treat stale selectors, incomplete fixtures and fixed-position elements in full-page captures as possible harness defects before asking an implementer to change the app.

Keep an explicit task ledger: assignment, model, owned paths, session/process/log/report, status, evidence and next action. Start async workers and retain their handles. Check completion at sensible intervals, do independent manager work meanwhile, and immediately process a finished task or queue the next ready slice. Avoid busy polling and don't stop just to ask “continue?”. Give concise user updates when progress changes and during longer waits.

A process exit, report saying “done”, typecheck or passing old tests does not establish correctness. Inspect the actual diff, run appropriate meaningful checks and require independent review for security-sensitive changes. Validate the new behavior and relevant preserved contracts; do not weaken old assertions to hide a regression. Reject broad rewrites that discard accepted safeguards. Send precise findings to the delegated implementer rather than silently rewriting the feature yourself.

For UI work, check actual browser output against supplied references at desktop and phone widths, both themes, loading/empty/error states, keyboard/touch behavior and real data. Verify protected render components and fonts unchanged when required. Distinguish browser-only fixtures from real sign-in/save flows. Use a Before/After/Why table for design review. Avoid needless repeated full-suite runs; broaden when changes or failures justify it.

## Save and ship truthfully

Commit focused reviewed changes and push when authorized. Deploy only a reviewed committed revision, never concurrent unfinished working-tree changes. Preserve feature gates until their release criteria are met. Verify production output and record source revision, deployed version, checks, limitations and rollback target. “Implemented”, “tested”, “reviewed”, “pushed” and “deployed” are distinct states.

Save a tracked continuation checkpoint before context/allowance is tight: completed work, exact current source/production state, remaining slices, running workers and their handles, blocked model/reset evidence, verification commands and constraints. Never claim an idle/finished worker is still progressing. If an actual blocker remains, state it rather than simulating progress.

For this user, never call Artifact tools even to list, never set up Remote Control or remote-triggered sessions, never inspect secret values, and do not alter unrelated user files or stop their existing servers. Respect any newer task-specific instructions. This skill does not itself grant external messaging, publishing, deployment or spending authorization.
