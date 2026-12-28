---
name: stackvibe
description: Build a typed SQLite-backed HTTP vertical slice in VibeLang 0.0.16, lower .stack declarations, and verify the same API against a TypeScript baseline.
---

# StackVibe

Start from `examples/milestones.stack` for one slice or `app-vibe/tracker.vibe` for the complete SQLite service. Use Node 26.15.1+ and `npm ci` in the repository root. Run `node bin/stackvibe.mjs prompt` to recover this guide.

1. Give each entity a branded ID. Put validation at the schema boundary with `value` / `schema … where`. Define serializable faults with `fault` / `schema error`.
2. Declare fields once in a record, then bind a table to that record in `store`. Keep the SQLite DDL in sync in `shared/schema.sql`. Write a bound SQL template and select the cardinality with `sql`, `sql.one` or `sql.oneOrFail`. Alias computed columns. Use `sql.in(ids)` for collections.
3. Declare the HTTP operation inside `contract` with its method, URL, input sections, success schema and tagged failure statuses. Implement it in a query or command. Connect handlers with `HttpApiBuilder.group`. Use `catch { when … }` to map expected failures and `defer` for scoped cleanup.
4. Inspect `lower FILE`, then run `check FILE` and `build FILE` with `node bin/stackvibe.mjs`. Follow errors at the original slice line. Use `npm run dev` for live HTTP and the board. Inspect `/openapi.json` and the typed client example in `test/consumer.ts`.
5. For changes to the tracker, update the Hono / Zod / Drizzle implementation, both full tracker source forms, the shared HTTP suite and relevant UI assertions. Run `npm run check && npm run build`, `node test/contract.mjs`, `node test/browser.mjs` and `npm run bench`. Browser captures use a real server and file-backed SQLite. Compare the deterministic evidence again with `node scripts/bench.mjs --check`.

A dynamic SQL identifier is EK8005, a misspelled column EK8003, a bound value of the wrong brand EK8006 and an interface in an API schema position EK7806. Use the paired fixtures to inspect the actual compiler behavior.

## Tested examples

<!-- smithers:examples -->
- Running `stackvibe prompt` prints the agent guide from SKILL.md. [Test](test/docs.test.mjs#L9)
- Lowering the milestones slice exports a branded string ID and both operations as Effect functions. [Test](test/docs.test.mjs#L13)
<!-- tests 3e1b597ec3e4984bd1ba6fc8cf9a5fbd79f15de3776f49b444f6af572d83139c -->
<!-- /smithers:examples -->
