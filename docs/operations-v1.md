# V1 operations evidence — 26 October 2026

Managed publishing remains feature-gated. Migration `0014_delivery_cleanup.sql` must be applied before deploying the Worker revision that schedules delivery cleanup. Keep the existing production variables and feature flags unchanged during that deployment. Current production Worker: `d5f9fcc6-51ee-4a8e-96dc-73b9113bbea9`; deployed source commit is `ba27787`; previous active version before this deploy was source deploy `0f516c3c-5c79-451f-80c6-34286917b63c` (source `42e7562`), and the Secret Change `2ed57196-b293-4827-912b-d8690d051629` (code `f0e099d`) and older source deploy `4531813f-60e3-4aaf-a7eb-31083946ccf6` (source `f0e099d`) predate it. Rollback Worker `dfb3cafa-b56b-44a9-9f59-b1e4d7c7ded8` (source `9327126`) remains available. The Free-plan rendering redesign (browser-local web render, revision-bound scenes in R2 for saves over 40 nodes, scene-backed viewer/snapshot, Queue skip over 40, bounded stale-scene cleanup, public render limit of 40 nodes or 48 edges) ships with this revision; managed publishing itself remains off. Cloud viewer cache identity now includes the current client-scene digest via R2 HEAD, preventing stale SVG when a same-revision scene is replaced; no-head legacy/test binding fallback uses get metadata; HEAD errors fail closed.

## Production smoke (2026-10-26)

- `/api/health` returned 200 using a browser user agent.
- `/api/me` reported `cloud:true`, `google:true`, `user:null`, `v1:false`, `layoutOptimizer:false`.
- A public 100-node `/api/render` request returned 422 on the second bounded probe after one connection reset.
- The five-minute cleanup trigger is present.
- Large saved render/view/snapshot was not exercised on production; the redesign is locally integration-tested only.

## Free-plan rendering redesign

- Web rendering is browser-local.
- Saves over 40 nodes upload a revision-bound, validated scene to R2 by an authorized writer.
- Cloud viewer and snapshot read from the stored scene.
- Cloud viewer cache identity includes the current client-scene digest via R2 HEAD; no-head legacy/test binding fallback uses get metadata; HEAD errors fail closed.
- Queue processing skips diagrams over 40 nodes.
- Stale-scene cleanup is bounded and runs after a successful scene upload, not on the five-minute cron.
- Public `/api/render` rejects requests over 40 nodes or 48 edges with 422.
- Production CPU for an authenticated 100-node save, view, snapshot and viewer cache hit has not been measured; do not claim large saved render proven on production.

## Render budget probe

`node scripts/profile-worker-render.mjs --dry-run` prepared three anonymous synthetic inputs. `node scripts/profile-worker-render.mjs --url https://diagrams.madebetter.dev --repeat 1` sent each input once, sequentially, with a short gap, a 10-second timeout and 429 stop. It sent no cookies or saved diagrams. The live responses were:

| Input | HTTP | Client wall time | Response | Matched Worker CPU |
| --- | ---: | ---: | ---: | ---: |
| Two-node model | 200 | 1,153 ms | 3,281 bytes | 438 ms |
| 100 nodes / 120 relations | 200 | 1,809 ms | 101,197 bytes | 1,508 ms |
| 24-field/long-label case | 200 | 119 ms | 9,827 bytes | 23 ms |

Cloudflare Observability was queried read-only by each request's unique `probe` URL. Each CPU aggregate contained exactly one matching Worker invocation. The matching tags are `probe-mvp32h60-77vy3k60`, `probe-mvp32i93-o9bhldgw`, and `probe-mvp32jud-30uvtu1v`. These are single samples, not throughput or tail-latency proof.

**Release blocker found on repeat:** the improved probe now validates `ok`, SVG content and diagnostic count as well as HTTP status. A repeated 100-node/120-relation render returned a Cloudflare 503 page titled “Worker exceeded resource limits” twice. Matching Cloudflare Observability reported outcome `exceededCpu` and “Worker exceeded CPU time limit” for `probe-mvp3d5mp-3tuahq1f`; a separate 24-field case and tiny render returned 200 with zero diagnostics. A local direct render of the same 100-node source used roughly 282–620 ms of process CPU across three runs. [Cloudflare's Worker limits](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) identify `exceededCpu` as a CPU-limit failure. The effective account limit and peak Worker memory were not available from the current read-only access; do not infer either from client timing or a single successful response. No paid limit or overage setting was changed. Complex cloud rendering needs an accepted CPU budget or a different bounded rendering path before V1 activation.

Current public boundary: the Free-plan redesign rejects public `/api/render` requests over 40 nodes or 48 edges with 422 before rendering, so the historical 100-node probe is no longer a supported public path. It remains evidence of the Cloudflare CPU ceiling and of why the redesign was needed. Authenticated saved render/view/snapshot CPU on Cloudflare Free is still unmeasured.

The optimiser flag remains off pending its own controlled budget and readability acceptance.

## Disposable restore rehearsal

`node scripts/rehearse-backup-restore.ts` passed using all 14 current migrations in disposable Miniflare D1/R2 stores. It copied one synthetic diagram, one managed-delivery row, its pending candidate cleanup intent and one synthetic object to a separate fresh store. D1 row checksums, R2 object checksum, diagram/owner relationships and the pending cleanup intent all matched. It touched no production data, credentials or sessions. This proves the fixture's restore ordering, including cleanup intent before managed-delivery insertion, not a production backup or recovery-time objective.

## Production runbook

Before a release, record the Git source revision, Worker version, feature flags, D1 migration state, R2 bucket and Queue binding, scheduled trigger, and rollback Worker version. Create a production D1 backup using the account's approved backup mechanism and an independently inventoried R2 object backup or versioning process. D1 history alone does not restore R2 objects. Preserve the delivery token keyring and version under the account's normal secret custody process; do not place keys in Git, logs or this document.

Apply additive migration `0014` before deploying the cleanup Worker. Deploy the committed revision while retaining production variables. Confirm the scheduled cleanup trigger is present, Worker health is 200, `/api/me` still reports the intended flags, and gated managed endpoints remain closed until explicit release acceptance. Run scoped synthetic create/view/refresh/revoke checks only after the publishing flag and keyring are deliberately activated. For the Free-plan redesign, also confirm browser-UA health, `/api/me` flags, public render 422 behaviour and stale-scene cleanup after deploy.

For rollback, switch to the recorded previous Worker revision and keep the additive D1 table/indexes. Reversing this migration while a newer Worker may write cleanup intents risks losing reconciliation records. If restoration is required, use an isolated environment first: restore D1 and R2 to matching points, verify row/object checksums and references, then plan a controlled production cutover. The real account restore and token-key recovery have not been rehearsed; obtain an approved maintenance window before touching production data.

Cleanup rechecks completed candidate tombstones every five minutes for at most 48 hours and prunes old completed ledger rows in bounded batches. This closes the observed delayed-upload window, but an upload that appears after the finite retention window can still orphan an object. Monitor cleanup failures/backlog and investigate repeated delete errors before enabling the publishing gate. Stale-scene cleanup runs after a successful scene upload and is not part of the five-minute reconciliation cadence.