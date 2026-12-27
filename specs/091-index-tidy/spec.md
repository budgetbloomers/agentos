# Spec 091 — index tidy (Phase B of the Supabase clean-up)

Asked for on 28 Dec 2026: "go ahead with Phase B", after spec 090. The plan was: add three foreign-key indexes, drop the unused
indexes, put `lake_pre_request` in a migration. Checking each one against production changed all three.

**Status: LIVE since 28 Dec 2026, 01:13 SAST.** The database went from 2443 MB to 2337 MB. Six queries gave identical results before
and after, and five took the same time. The sixth, the loader's ViciDial day comparison, swings between 3 s and 17 s from run to run
(before 8–17 s, after 3–13 s), so no speed change is claimed for it. Undo: `rollback.sql`.

## What changes

| Change | Where |
|---|---|
| Drop `vici_group_idx` (~67 MB) and `sfopen_status_idx` (~39 MB) | `supabase/migration-079-index-tidy.sql`; undo in `rollback.sql` |
| Migrations 056 and 057 join main, byte for byte | live in production since 9 Oct, but only on `feat/017-intake-lake` until now. Nothing to run |

Both dropped indexes start with the day, and other indexes on the same table do too. No query, function, view or tool filters on
their second column (`user_group`, `status`). Proved by `verify-index-tidy`.

## What was in the plan and is not done, and why

- **The 28 MB of "unused" indexes** (18 Dec audit) was judged on counters. The counters restarted with the server on 22 Dec, so
  they cover five quiet days. The rest are small, young (usage report, VT), or serve a rare but real job: deleting a batch,
  the money views, uniqueness. They stay.
- **The three foreign-key indexes** would not help:
  - `vt_cases.last_upload`: left out on purpose in migration-071 (review D-H1). Every upload rewrites that column, so an index
    on it slows each upload. The table has 3,658 rows.
  - `app_login_challenges.user_id`: holds only sign-ins in progress; pruned every ten minutes. Empty when checked.
  - `ask_topics.merged_into`: empty table.
- **`lake_pre_request`** needed no new migration: it is in migration-057. Spec 090 said it was in no file; that was wrong.

## Where the database time really goes (production, 22–28 Dec, `pg_stat_statements`)

| Work | Calls | Average | Total |
|---|---|---|---|
| Loader counts whole tables before and after each load (`tools/lake-load.mjs`; the six largest) | 430 per table | 0.1–3.9 s | about 1 h |
| `vt_dialled_leads` | 473 | 8.2 s (1.2 s when the server is idle) | 65 min |
| `lake_duplicates` report after a load that added rows | 27 | 83 s | 37 min |
| Loader compares ViciDial days | 215 | 7.2 s | 26 min |
| `agent_day` refresh | 28 | 48 s | 23 min |

An index does not fix these. The loader could take the inserted-row count from the upsert itself, and `agent_day` has no reader in
the repo. Proposed as the next step, not part of this spec.
