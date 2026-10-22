# Current database schema

Derived by applying migrations 0001–0003 to an empty SQLite database. This describes the existing app; it contains no production user data. Diagram sources, rendered SVGs, and thumbnails live in R2, not these tables.

## api_tokens

| Column | Type | Required | Primary key |
|---|---|---|---|
| `id` | `TEXT` | yes | 1 |
| `user_id` | `TEXT` | yes | — |
| `name` | `TEXT` | yes | — |
| `token_hash` | `TEXT` | yes | — |
| `prefix` | `TEXT` | yes | — |
| `created_at` | `INTEGER` | yes | — |
| `last_used_at` | `INTEGER` | no | — |

References: `user_id` → `users.id`.

## diagram_versions

| Column | Type | Required | Primary key |
|---|---|---|---|
| `diagram_id` | `TEXT` | yes | 1 |
| `version` | `INTEGER` | yes | 2 |
| `size` | `INTEGER` | yes | — |
| `created_at` | `INTEGER` | yes | — |

References: `diagram_id` → `diagrams.id`.

## diagrams

| Column | Type | Required | Primary key |
|---|---|---|---|
| `id` | `TEXT` | yes | 1 |
| `user_id` | `TEXT` | yes | — |
| `name` | `TEXT` | yes | — |
| `kind` | `TEXT` | yes | — |
| `title` | `TEXT` | no | — |
| `version` | `INTEGER` | yes | — |
| `size` | `INTEGER` | yes | — |
| `share_token` | `TEXT` | no | — |
| `created_at` | `INTEGER` | yes | — |
| `updated_at` | `INTEGER` | yes | — |
| `space` | `TEXT` | yes | — |

References: `user_id` → `users.id`.

## sessions

| Column | Type | Required | Primary key |
|---|---|---|---|
| `id` | `TEXT` | yes | 1 |
| `user_id` | `TEXT` | yes | — |
| `created_at` | `INTEGER` | yes | — |
| `expires_at` | `INTEGER` | yes | — |

References: `user_id` → `users.id`.

## team_invites

| Column | Type | Required | Primary key |
|---|---|---|---|
| `id` | `TEXT` | yes | 1 |
| `team_id` | `TEXT` | yes | — |
| `token_hash` | `TEXT` | yes | — |
| `role` | `TEXT` | yes | — |
| `created_by` | `TEXT` | yes | — |
| `created_at` | `INTEGER` | yes | — |
| `expires_at` | `INTEGER` | yes | — |

References: `created_by` → `users.id`, `team_id` → `teams.id`.

## team_members

| Column | Type | Required | Primary key |
|---|---|---|---|
| `team_id` | `TEXT` | yes | 1 |
| `user_id` | `TEXT` | yes | 2 |
| `role` | `TEXT` | yes | — |
| `joined_at` | `INTEGER` | yes | — |

References: `user_id` → `users.id`, `team_id` → `teams.id`.

## teams

| Column | Type | Required | Primary key |
|---|---|---|---|
| `id` | `TEXT` | yes | 1 |
| `name` | `TEXT` | yes | — |
| `created_by` | `TEXT` | yes | — |
| `created_at` | `INTEGER` | yes | — |

References: `created_by` → `users.id`.

## users

| Column | Type | Required | Primary key |
|---|---|---|---|
| `id` | `TEXT` | yes | 1 |
| `google_sub` | `TEXT` | yes | — |
| `email` | `TEXT` | yes | — |
| `name` | `TEXT` | no | — |
| `avatar_url` | `TEXT` | no | — |
| `created_at` | `INTEGER` | yes | — |
| `last_login_at` | `INTEGER` | yes | — |

## Important current conventions

- `sessions.id` stores a hash of the session token, not the raw cookie.
- `api_tokens.token_hash` and `team_invites.token_hash` store hashes of their respective bearer secrets.
- `diagrams.space` is `u:<user-id>` for a personal workspace or `t:<team-id>` for a team. It is a text convention checked by application permissions, not a database foreign key.
- Diagram names are unique per workspace (`space`, `name`).
- `diagram_versions` and `team_members` use composite primary keys.
- `size` records source bytes; the schema does not currently track all R2 render/thumbnail storage.
- There are no plans, billing, credit, or daily usage tables yet.

The SQL definition and indexes are in [current-schema.sql](current-schema.sql).
