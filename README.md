# StackVibe

[![CI](https://github.com/roninjin10/stackvibe/actions/workflows/ci.yml/badge.svg)](https://github.com/roninjin10/stackvibe/actions/workflows/ci.yml)

StackVibe is a runnable SQLite issue tracker and a small language for writing full-stack vertical slices. The VibeLang 0.0.16 implementation gets its HTTP server, typed client and OpenAPI 3.1 document from the same `api` declaration. A second implementation uses Zod, Drizzle, better-sqlite3 and Hono. Both serve the same browser board and pass the same HTTP tests.

[![Project board with open, in-progress and completed issues](docs/evidence/board.png)](docs/evidence/board.png)

## Run the tracker

Use Node 26.15.1 or later in the checkout.

```sh
npm ci
npm run build
npm run dev
```

Open **http://127.0.0.1:3400**. Use **+** beside Projects to create a project, then **New issue**. Move an issue from Open to In progress to Done. A completed issue can reopen. The API inspector reads the live schema at `/openapi.json`. SQLite persists to `tracker.sqlite`. Set `STACKVIBE_DB` and `PORT` to choose another database and port. The demo runs on loopback with one local maintainer.

Start the baseline with `PORT=3401 STACKVIBE_DB=baseline.sqlite node dist/baseline/app-ts-baseline/server.js` after building.

## One operation, two implementations

The Vibe server looks up an issue with a branded parameter. An empty SQL result becomes the API's typed 404.

```vibe
export effect function issue(id: IssueId) {
  return Db.sql.oneOrFail`SELECT * FROM issues WHERE id = ${id}` catch {
    when Cause.NoSuchElementError: throw new IssueNotFound({ id });
  }
}
// Inside TrackerApi
GET "/issues/:id" as issue (path: { id: IssueId }) -> Issue ! IssueNotFound @ 404
```

The Hono implementation registers a Zod path parameter and response schemas, then selects a Drizzle row. Its TypeScript client infers the response union from this route.

```ts
.openapi(createRoute({ method: "get", path: "/api/issues/{id}", request: issue,
  responses: { 200: json(D.Issue), 404: missingIssue } }), c => {
  const { id } = c.req.valid("param")
  const row = db.select().from(issues).where(iid(id)).get()
  return row ? c.json(row, 200) : c.json({ _tag: "IssueNotFound" as const, id }, 404)
})
```

Comment threads follow SQLite insertion order. Both OpenAPI documents describe the string validation patterns and the empty 400 response for invalid bodies and query parameters.

Four tables back 14 operations across projects, issues, comments and health. Both servers enforce the same unique slug, foreign-key cascades, priority range and status transitions. The Vibe implementation also compiles its SQL identifiers, parameters, row types and LEFT JOIN nullability against its database declaration. [Vibe implementation](app-vibe/tracker.vibe) · [TypeScript implementation](app-ts-baseline/api.ts) · [Shared HTTP contract](test/contract.mjs)

## Write a slice

```stack
id MilestoneId
value MilestoneTitle = brand string where /^(?=.*\S).{1,80}$/
record Milestone { readonly id: MilestoneId; readonly title: MilestoneTitle }
fault MilestoneMissing { readonly id: MilestoneId }
store ReleaseDb (dialect: "sqlite") {
  table milestones: Milestone { primary key (id) }
}
contract ReleaseApi {
  GET "/milestones/:id" as get (path: { id: MilestoneId }) -> Milestone ! MilestoneMissing @ 404
}
```

```sh
node bin/stackvibe.mjs lower examples/milestones.stack
node bin/stackvibe.mjs check examples/milestones.stack
node bin/stackvibe.mjs build examples/milestones.stack
node bin/stackvibe.mjs openapi > tracker.openapi.json
```

The complete slice includes query, creation and HTTP handlers. Ordinary Vibe remains available in each body. The full tracker slice lowers byte-for-byte to the core implementation. [Milestones slice](examples/milestones.stack) · [Full tracker slice](examples/tracker.stack) · [Language reference](docs/language.md) · [Agent skill](SKILL.md)

## Measured comparison

<!-- measure -->

| Backend source | Files | Lines | o200k_base tokens | Direct runtime deps |
|---|---:|---:|---:|---:|
| Vibe · human | 2 | 243 | 3,160 | 4 |
| Vibe · machine | 2 | 243 | 2,937 | 4 |
| Full tracker .stack | 2 | 243 | 3,111 | 4 |
| TypeScript | 5 | 189 | 3,582 | 6 |

| Checker | Cold median | Warm median |
|---|---:|---:|
| vibe --noEmit | 1954 ms | 1869 ms |
| tsc --noEmit | 5630 ms | 2288 ms |

<!-- /measure -->

Each row covers the backend implementation of the same API. The shared browser UI and SQL migration are counted separately. Times are medians of five fresh-process pairs in a four-vCPU Cloudflare Sandbox. Cold and warm refer to compiler incremental build information. [Method and results](docs/evidence/benchmark.md) · [Per-file counts, hashes and timing samples](docs/evidence/benchmark.json)

## Which bugs reach runtime?

<!-- safety -->

| Broken fixture | Vibe | TypeScript |
|---|---|---|
| Column typo in SQL text | EK8003 | passes |
| Dynamic table identifier | EK8005 | passes |
| Wrong ID in bound SQL | EK8006 | passes |
| Wrong ID in query builder | EK8006 | TS2769 |
| Dereference optional join column | TS18047 | TS18047 |
| Type-only API output | EK7806 | TS2693 |
| Unaccounted failure channel | EK9201 | passes |
| Throw from a plain function | EK0401 | passes |
| Missing inferred match arm | EK4701 | passes |
| Out-of-range literal | EK7704 | passes |

<!-- /safety -->

These results come from separate compilations of small broken programs. “passes” means that compiler accepted that specific fixture. Drizzle's typed builder and raw SQL interface have different guarantees. A stricter return annotation can also change the TypeScript switch result. [Paired fixtures](test/fixtures) · [Compiler harness](scripts/diagnostics.mjs)

## Verify locally or in CI

```sh
npm run check
npm run build
node test/lower.mjs
node test/linked.mjs
node scripts/diagnostics.mjs
node test/contract.mjs
npx tsc -p test/tsconfig.consumer.json && node test/consumer.mjs
npx playwright install chromium
node test/browser.mjs
node scripts/bench.mjs --check
```

The HTTP suite restarts each server against the same SQLite file and checks persisted rows. The standalone consumer compiles with stock TypeScript and calls the generated Vibe API over HTTP. The Chromium test creates and moves issues through the UI, filters by status, reloads, opens the inspector and deletes an issue. Pass `--capture` to refresh both screenshots.

[![Live API inspector listing the tracker endpoints](docs/evidence/openapi.png)](docs/evidence/openapi.png)

## Tested examples

<!-- smithers:examples -->
- Running `stackvibe prompt` prints the agent guide from SKILL.md. [Test](test/docs.test.mjs#L9)
- Lowering the milestones slice exports a branded string ID and both operations as Effect functions. [Test](test/docs.test.mjs#L13)
<!-- tests 3e1b597ec3e4984bd1ba6fc8cf9a5fbd79f15de3776f49b444f6af572d83139c -->
<!-- /smithers:examples -->

[Refresh these examples](https://github.com/smithersai/action/blob/40d0826e9f0fab38e189aa64ab8fa6a25af23303/docs/README.md) after changing the tests.
