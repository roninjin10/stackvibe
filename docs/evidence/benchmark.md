# Tracker benchmark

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

Both backends implement 14 operations. The backend comparison counts all authored server, domain, persistence, validation, OpenAPI and typed-client source in each implementation directory, including TypeScript adapters in the Vibe variants. Every physical line counts, including blank and comment lines. The tokenizer encodes each UTF-8 file independently. Machine mode runs the published converter on the Vibe module. The full tracker slice replaces that same module and its lowering is checked for drift. The separate milestones example is 310 tokens.

Both applications also use the same 5 UI, asset and migration files (821 lines, 6532 tokens). Including those files gives 9692 human Vibe tokens and 10114 TypeScript tokens. Dependency counts come from direct runtime package declarations. Compiler, test tools, generated declarations, install trees, toolkit and fixtures are outside the application totals. The JSON includes file-level counts, hashes, package names and samples.

Each timing starts a fresh compiler process with strict checking, skipLibCheck, no emit and incremental checking. Cold starts with a new build-info path and a fresh Vibe sidecar directory. Warm immediately reuses it with identical inputs. OS disk caches are unmanaged. Five pairs per compiler alternate order. Startup, checking the shared TS adapter and cache I/O are included. Vibe's compiler uses native TypeScript 7.1-dev. The baseline uses stock tsc 6.0.3. Compiler architecture, dependencies and declarations all affect this comparison.

## Broken programs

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

Each pair is compiled in isolation. “passes” means the compiler accepted the fixture. No unsafe SQL executes. The raw SQL fixtures exercise Drizzle's text escape hatch. Its typed builder catches the wrong branded ID and its inferred left-join row catches the nullable dereference. Both schema-based HTTP builders reject a type-only output. The TS switch has an inferred return type. A stricter explicit return annotation can catch its missing branch.

Run `npm run bench` to refresh timings and source evidence, or `node scripts/bench.mjs --check` to remeasure and verify the deterministic fields against the checked-in snapshot. Timing values vary by host and are never a CI threshold.
