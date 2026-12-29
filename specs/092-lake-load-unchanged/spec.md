# Spec 092 — the lake loader does no work for a store that has not changed

Asked for on 29 Dec 2026: "go ahead with the data load fix", after spec 091 found where the database time goes.

**Status: built and tested, NOT LIVE.** `verify-lake-load-092` 42/42, `verify-tick-014` 139/139, and a dry run against production (1 926 340 rows read, 0 to add). Nothing to migrate. It goes live when the Railway tick picks up `main`.

## Why

`tools/lake-load.mjs` runs about every 15 minutes in working hours and did the whole job each time. Measured in production,
22–29 Dec (`pg_stat_statements`):

| Work | Calls | Total |
|---|---|---|
| Count whole tables before and after each source | ~4,300 | 92 min |
| `lake_duplicates` report after any new row | 52 | 73 min |
| `agent_day` refresh after any new row | 53 | 41 min |
| Compare ViciDial days | 318 | 41 min |
| Re-send unchanged rows (the Open Cases store has not changed since 31 Aug) | ~78,000 statements | 21 min |

## Rules

- **R1** A store whose content is the one already loaded today (SHA-256 of its text) is skipped: no query at all.
- **R2** The first run of each SAST day loads every store, whatever was remembered. A row lost from the lake comes back within a day.
- **R3** New rows are counted by the insert: `returning (loaded_at = now())` (`synced_at` for referrals). The stamp defaults to
  `now()` and is never updated, so only a row this statement inserted matches. `xmax = 0` cannot be used: Postgres refuses it on
  a partitioned table.
- **R4** A source is remembered only after every one of its statements succeeded. A failed one is forgotten and tried again.
- **R5** `agent_day` is refreshed when one of the five sources it reads has a new row, not after referrals or deactivations.
  A refresh that fails, or a run killed before it, stays owed (`refreshDue`) until one succeeds.
- **R6** The duplicate report runs once a day, on the first run that adds a row. Every key it counts is enforced by the table, and
  `dedupe_lake()` still runs every night.
- **R7** The memory (`kv:lake-load-state`) is a shortcut. Unreadable, senseless or missing means load everything; not writable is a
  warning. `--source` and `--dry` never use it to skip.

No table, score, sale, target or page changes. Rows in the lake are the same; `verify-lake-load-092` compares the two results.

## Undo

Revert the commit. `kv:lake-load-state` is then an unused row.

## Not part of this

`vt_dialled_leads` is the other large cost (663 calls, 6.7 s each, 74 min). It serves the Vehicle Tracking conversion figure.

## Known limits
- The Ops relay still rewrites the ViciDial store on most ticks, so that one store is often re-read and its days compared (the 41 min
  above). It stops costing when the Ops store stops flipping; that is a separate fault with its own spec.
- A row deleted from the lake by another tool is put back by the first run of the next day, not within 15 minutes.
- Two runs at the same time: the last one to finish writes the record. The worst case is a store sent once more.
