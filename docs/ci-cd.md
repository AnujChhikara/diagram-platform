# CI/CD

Two workflows under [`.github/workflows`](../.github/workflows/) cover checks and
production deployment.

## CI (`ci.yml`)

Runs on every pull request and on pushes to `main`: `pnpm install --frozen-lockfile`,
`pnpm typecheck`, `pnpm test`. It needs no secrets and runs with
`permissions: contents: read` only; no untrusted pull-request code touches
repository secrets (GitHub blocks secrets in `pull_request` events from forks by
default, and these workflows never opt out).

Concurrent pushes to `main` share one CI run; pull requests are cancelled on new
pushes.

## Production deploy (`deploy.yml`)

Runs only on pushes to `main`. Manual `workflow_dispatch` is offered for
redeploys but is fenced in-job (see the tip guard below): a run dispatched from
any other branch fails its first step with an error instead of deploying.

One job, in order:

1. **Fail-closed configuration gate** — the run stops immediately if
   `VITE_POSTHOG_PROJECT_TOKEN`, `VITE_POSTHOG_HOST` or `CLOUDFLARE_API_TOKEN`
   are unset. Fail closed means: no checks, no migration, no deploy.
2. **Tip-of-main guard #1 (fail fast)** — `.github/workflows/require-main-tip.sh`
   fails the run unless `GITHUB_REF` is `refs/heads/main` **and** the run's
   commit is still the tip of the remote `main`. Read-only: it calls the
   GitHub REST API (`commits/main`) with the ephemeral `github.token` — the
   workflow's only permission is `contents: read`.
3. `pnpm typecheck` and `pnpm test` must pass.
4. `pnpm build:reference` and the web build. PostHog values are compiled into
   the bundle at this point.
5. **Tip-of-main guard #2** — re-verified before the first mutation; checks
   and builds take minutes, and main may have moved meanwhile.
6. **D1 migrations** — `wrangler d1 migrations apply diagrams --env production --remote`
   from `apps/cloud` (repository configuration via `wrangler.jsonc`).
7. **Tip-of-main guard #3** — the final safe point, immediately before the
   Worker deploy.
8. **Worker deploy** — `wrangler deploy --env production`.

Every mutation (migrations, deploy) is preceded by the same guard, so a run
can only touch production while its commit is verified to be the tip of
`main`. The guard fails closed: if the tip cannot be verified (network error,
API failure, rate limiting, malformed response), the run aborts rather than
deploying unverified.

### Serialization and GitHub concurrency behavior

`concurrency: production-deploy` with `cancel-in-progress: false` gives these
guarantees, and no more:

- At most one deployment run is active at a time; queued runs wait for it.
- An in-flight deployment — including its migrations — is never cancelled,
  restarted or interleaved with another run's.

It explicitly does **not** guarantee:

- **Queue order** — GitHub does not contractually promise first-in-first-out
  execution of queued runs, so "the queued run is always the newest one" is an
  assumption, never a fact.
- **Queue eviction** — a queued run is never auto-cancelled when a newer
  commit lands; it stays queued and will eventually execute.
- **Run lifetime** — "Re-run jobs" on an old failed run re-executes it with
  its original, possibly long-superseded commit, at any later time.

That is why serialization alone cannot prevent an out-of-date `main` SHA from
migrating or deploying over a newer release, and why the tip guard runs before
every mutation instead: an old queued run, or a re-run of a historical run,
reaches its guard, sees that `main` has moved, and aborts with
`::error::main has moved; a newer release must own production.`

`cancel-in-progress: false` is deliberate. With `true`, a new run joining the
queue cancels the *currently running* job — which would abort
`wrangler d1 migrations apply` mid-run. D1 applies migration files one by one
outside any cross-file transaction, so a cancelled run could leave the
database with a half-failed migration file (the next run re-runs it, but
repairing a partial multi-statement file is manual work). The
"only-the-newest-run-survives" freshness property is provided by the tip
guard without ever touching running migrations.

### Why migration/deploy ordering cannot race a newer release

The invariant this workflow maintains: **a run may mutate production only
while its commit is the verified tip of `main`; any commit newer than the one
a run last verified always has its own push-triggered run queued behind it,
which deploys afterwards.** Consequences:

- Between guard #3 passing and `wrangler deploy` finishing, a newer commit can
  always land — the window is the deploy itself. Production can therefore lag
  `main` by at most that in-flight deploy, and can never move *backwards*:
  the newer commit's queued run executes after this one and deploys the newer
  SHA under its own guard.
- Between guard #2 passing and migrations running, a newer commit can only
  queue behind. Migrations remain safe because they are append-only and
  convergent (see below): this run applies its own files, and the next run
  applies the remaining ones — `wrangler d1 migrations apply` re-runs cleanly
  and applies only what is still unapplied.
- The end state after the queue drains is the newest commit that triggered a
  run, not merely the newest one that started first.

### Fail fast on migration errors

`wrangler d1 migrations apply` exits non-zero on any failed statement, and the
deploy step only runs after it succeeds, so a bad migration blocks the
deployment.

## Repository configuration to add

| Where | Name | Used for |
|---|---|---|
| Secret | `CLOUDFLARE_API_TOKEN` | `d1 migrations apply --remote` and `wrangler deploy` |
| Secret | `VITE_POSTHOG_PROJECT_TOKEN` | PostHog project token, baked into the web bundle |
| Variable | `VITE_POSTHOG_HOST` | PostHog ingestion host, e.g. `https://us.i.posthog.com` |

PostHog values are not secret-sensitive credentials (the project token is the
public, client-side token), but keeping the token as a GitHub secret and the
host as a variable keeps them out of the bundle's source and lets analytics be
rotated without a code change. The web code itself requires an explicit HTTPS
host — an unset host silently disables the SDK, which is why both are validated
in CI rather than left to runtime.

`CLOUDFLARE_ACCOUNT_ID` is not needed in CI: the `production` environment in
`apps/cloud/wrangler.jsonc` pins the account.

### Cloudflare token

Create an API token (Cloudflare dashboard → My Profile → API Tokens) scoped to
the account that owns the Worker `diagrams`, D1 database `diagrams`, queue
`diagrams-jobs`, R2 bucket `diagrams-madebetter`, rate-limit namespaces and the
zone `madebetter.dev` (custom domain route). Least-privilege template:

- Account: Workers Scripts **Edit** (deploy/rollback), Queues **Edit**,
  D1 **Edit**, Workers KV/R2 **Edit**, Account Settings **Read**
- Zone (madebetter.dev): Workers Routes **Edit**

Store it as the `CLOUDFLARE_API_TOKEN` secret, ideally on the `production`
GitHub environment so it is only readable by the deploy job.

## Migration compatibility and rollback

### Writing compatible migrations

- One migration file per change, sequential numbering in `apps/cloud/migrations`.
- Never rename or edit an already-applied migration; add a new file instead.
- Prefer additive changes (new tables/columns); when a column must change shape,
  add the new column, backfill, then drop the old one in a later migration.
- Each migration must be safe to apply against any database state that already
  contains every earlier-numbered migration, and re-running
  `wrangler d1 migrations apply` must be safe. This is what makes the deploy
  queue race-free: a guarded older run may apply its migrations while a newer
  run waits, and the newer run then applies the remainder — the sequence
  converges on the newest `main`'s migration set. D1 applies migration files
  one at a time outside a cross-file transaction, so a migration that fails
  part-way is retried whole by the next run; keep every file small enough
  that retrying it is acceptable, and make statements inside it idempotent
  where the SQL allows (`CREATE TABLE IF NOT EXISTS`, guarded backfills).
- Test locally first: `pnpm --filter @dg/cloud dev:cloud` applies migrations to
  the local D1 database.

### Rollback

Cloudflare does not reverse D1 migrations automatically. To roll back a bad
deploy:

1. Revert the code: `wrangler rollback` (or redeploy by re-running the deploy
   workflow on the previous commit — the tip guard will refuse it if that
   commit is no longer `main`'s tip, so forward-fix deploys are the
   automated path) brings the Worker back to the previous bundle.
2. For database changes, write a new migration that undoes the previous one
   (D1 migrates forward only), and test it against the local database first.
3. If a released migration breaks the current Worker bundle, the Worker is not
   rolled back until a compatible migration exists; serialized deploys and
   the tip guard prevent other migrations from landing in between.

## Required operational safeguards

- Never run `wrangler` production commands against `production` from a pull
  request checkout; the deploy workflow is the only automated path.
- Redeploys go through `workflow_dispatch` on `main`, which the tip guard
  fences to that branch; dispatching from another branch produces a failed
  run, never a deploy. Re-running an old run is safe for the same reason: it
  aborts at the guard if `main` has moved, instead of rolling production back.
- The `production` environment may optionally have required reviewers enabled
  (Settings → Environments) as a second gate beyond checks; the workflow does
  not depend on it.
- Treat new migrations as part of code review: check that a migration works both
  against the then-current database and the local copy.
- Rotating the Cloudflare token or PostHog values only requires updating the
  GitHub secrets/variables; no code change is needed.
