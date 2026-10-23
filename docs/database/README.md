# Current database schema
Derived by applying migrations 0001–0005 to an empty SQLite database. Sources and generated images live in R2. See [current-schema.sql](current-schema.sql) for exact constraints, indexes and atomic quota/security triggers.

## account_daily_usage

| Column | Type | Required | Primary key |
|---|---|---|---|
| `user_id` | `TEXT` | yes | 1 |
| `day` | `TEXT` | yes | 2 |
| `new_diagrams` | `INTEGER` | yes | — |
| `saved_edits` | `INTEGER` | yes | — |

## account_plan_assignments

| Column | Type | Required | Primary key |
|---|---|---|---|
| `user_id` | `TEXT` | yes | 1 |
| `plan_id` | `TEXT` | yes | — |

## account_plans

| Column | Type | Required | Primary key |
|---|---|---|---|
| `id` | `TEXT` | yes | 1 |
| `name` | `TEXT` | yes | — |
| `daily_new_diagrams` | `INTEGER` | yes | — |
| `daily_saved_edits` | `INTEGER` | yes | — |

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

## diagram_versions

| Column | Type | Required | Primary key |
|---|---|---|---|
| `diagram_id` | `TEXT` | yes | 1 |
| `version` | `INTEGER` | yes | 2 |
| `size` | `INTEGER` | yes | — |
| `created_at` | `INTEGER` | yes | — |
| `source_key` | `TEXT` | no | — |

## diagram_write_guards

| Column | Type | Required | Primary key |
|---|---|---|---|
| `id` | `TEXT` | yes | 1 |
| `valid` | `INTEGER` | yes | — |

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
| `source_key` | `TEXT` | no | — |
| `write_actor` | `TEXT` | no | — |
| `write_day` | `TEXT` | no | — |

## sessions

| Column | Type | Required | Primary key |
|---|---|---|---|
| `id` | `TEXT` | yes | 1 |
| `user_id` | `TEXT` | yes | — |
| `created_at` | `INTEGER` | yes | — |
| `expires_at` | `INTEGER` | yes | — |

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

## team_members

| Column | Type | Required | Primary key |
|---|---|---|---|
| `team_id` | `TEXT` | yes | 1 |
| `user_id` | `TEXT` | yes | 2 |
| `role` | `TEXT` | yes | — |
| `joined_at` | `INTEGER` | yes | — |

## teams

| Column | Type | Required | Primary key |
|---|---|---|---|
| `id` | `TEXT` | yes | 1 |
| `name` | `TEXT` | yes | — |
| `created_by` | `TEXT` | yes | — |
| `created_at` | `INTEGER` | yes | — |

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
