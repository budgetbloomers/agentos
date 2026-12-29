# Spec 094 — a store is handed over whole

**Status:** built 29 Dec 2026, not released. Worker only; no page, database or rule-book change.

## What was wrong

`GET /api/kv?key=…` answered 200 with the end of the store missing. Measured on 29 Dec 2026 against the stored objects:
nearly every store over about 1.5 MB arrived cut most of the time, `vas-state` in some reads (30 %). The stored copies
were whole. Cloudflare's log for a cut read: outcome `exceededCpu`, "Worker exceeded CPU time limit".

The hand-over looked at the first bytes (is it gzip? spec 013) and then read and re-queued every chunk in JavaScript.
The free plan allows about 10 ms of CPU a request, so a large store ran out part-way. It got worse as the stores grew.

Effect: VAS refuses a cut copy and reads again every 30 s (spec 086), so it opened late and warned. Ops took the version
but not the rows, which is one way its call store lost days (spec 093).

## Rules

- **R1** The Worker reads only as far as the first two bytes of a stored object; the runtime joins the rest
  (`openStored`, `worker/src/index.mjs`). No per-chunk JavaScript on this path.
- **R2** Bytes, headers and `Content-Encoding` are unchanged.
- **R3** If storage drops the line, the reader gets an error, never a short 200.

## Measured (workerd on a laptop, whole-process CPU per read, 15 reads each)

| Store | Before | After |
|---|---|---|
| 10 MB plain | 359 ms | 31 ms |
| 8.4 MB gzip | 238 ms | 24 ms |

These are engine totals including network work, not the figure Cloudflare bills; the ratio is the point.

## Guard

`verify-kv-large-store` H (7 checks): whole in 1,680 pieces, the Worker's own reads do not grow with the store, one-byte
first piece, dropped line, empty object.

## Release and check

`cd worker && npx wrangler deploy`, then `verify-cors-headers --live`, `verify-live-save --live`, and read every store
through the Worker several times against its stored size: all whole, no `exceededCpu` in `wrangler tail`.
Going back: `npx wrangler rollback`.

## Not changed

The daily snapshot (`health.mjs`) copies chunk by chunk as well, on the cron's own budget. A stopped copy is not stored.
