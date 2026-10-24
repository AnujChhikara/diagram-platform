# Saved continuation — 25 October 2026

## Current result

The mountain theme is live at https://diagrams.madebetter.dev/ from `70c4c5b`. Worker version `74dc157c-74b5-4202-8e9c-73ebc6e25bd3` serves 100% of traffic. Migration 0012 is applied. Existing Inter/IBM Plex Mono and the complete home LiveExample component were preserved. The original panorama is in `apps/web/public/images/alpine-panorama.webp`. See the design/release review files for details.

Live HTTP, navigation/auth-cache and light/dark asset checks passed. Built-preview UI passed 79 browser checks. Authenticated screenshots use browser-only fixtures, not a real OAuth/save test; publishing was not exercised. V1 and layout optimizer production gates remain off.

Latest implemented backend: `16378e5`, managed public URL recovery and authorized token-hash reads. These are internal functions without HTTP/viewer/dashboard wiring and are not part of the deployed UI revision. Public creation was previously accepted in `b3371e7`. Final code verification: 112 files, 1476 passing tests, 23 existing skips, all three typechecks passing. Earlier private/create bodies were mechanically verified unchanged. All reviewed code, asset and documentation changes were committed and pushed; unrelated user `.agents/` and `.codex/` directories were left untouched.

## Next work, in order

1. Implement explicit managed refresh/reissue in a narrow backend slice: expected-generation/source CAS, original creator and actor permissions, retention/storage accounting, live parent binding, encrypted token rotation and metadata-only idempotency receipts. Never silently reactivate/rebind or refresh public content.
2. Add separately reviewed authenticated managed-delivery routes, public source-free viewer/image routes and dashboard controls. Apply feature gates, rate/origin/body limits, no-store/security headers and authorization before 304 handling. Provision required keys through the approved secret mechanism only when the complete implementation is reviewable.
3. Validate real destination output and add the first actual host integration; existing exports/publishing foundations do not constitute a completed third-party integration.
4. Finish release gates: accessibility, security, performance/operations and restore rehearsal. Optimizer quality still has unresolved severe/warning cases; previous local wall-time/RSS measurements are not Worker CPU/peak-memory proof. Keep its production gate off.
5. Only after P0 gates, continue the approved AI/VS Code/visual-editing expansion. Keep docs and production releases incremental and truthful about exposed functionality.

## Delegation and budget preference

The user asks to conserve Codex allowance and delegate implementation to free models. GLM/DeepSeek free quotas were exhausted at the last attempt; `opencode-go/beam-free` was the working free fallback. No paid Go model was used for this increment. Antigravity CLI `agy` was already authenticated; available Gemini 3.8 Flash models were confirmed, with 99% weekly Gemini quota at the initial check. It completed independent source reviews. Check current quota with `agy -p /usage` before substantial work; do not enable credit overages or Remote Control.

OpenCode task briefs/reports and hardened per-task permissions remain under `/tmp/dg-*`; detailed working checkpoint is `.superpowers/sdd/v1-release-execution/progress.md`. For new workers, preserve scoped edit ownership, deny broad shell/file access and credential/config reads, use native reads/edits and exact targeted test commands, and independently review before committing. Do not reuse the rejected broad public-delivery rewrite. Keep work on main and commit only owned, reviewed paths.

## Local/release state

Isolated release checkout `/tmp/dg-reviewed-production-oct24` is at `70c4c5b`; its reference build generates an expected change to `docs/gallery/project-tree.svg`. Main was clean apart from unrelated untracked user directories at save time. QA previews owned by this run use ports 5191 and 5192. Do not stop/restart user servers on 5173, 5180 or 8787. Do not deploy unfinished working-directory changes. Rollback target for the alpine release is `48185f94-4779-4d45-8094-e89509bbd8f5`; observe the registry rollback caveat in the release log.

Strict global constraints: no Artifact tools even for listing, no publishing Artifacts, no Remote Control or remote-triggered sessions, no credential/environment value inspection. Deliver repository files and terminal results. All bounded worker tasks from this increment finished; no further implementation is being claimed as running by this checkpoint.
