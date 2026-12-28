# The .stack language

A file is a Vibe module with eight contextual top-level declarations. Bodies, SQL, refinements, route sections, expressions, imports and failures are ordinary VibeLang 0.0.16. StackVibe adds a declaration vocabulary and source mapping. The compiler and the Effect runtime supply the semantics.

| Slice declaration | Lowered prefix or declaration |
|---|---|
| `id IssueId` | `export schema IssueId = brand string` |
| `value Priority = int where 1..5` | `export schema Priority = int where 1..5` |
| `record Issue { … }` | `export schema Issue { … }` |
| `fault IssueNotFound { … }` | `export schema error IssueNotFound { … }` |
| `store Db (dialect: "sqlite") { … }` | `export schema database Db …` |
| `contract TrackerApi { … }` | `export api TrackerApi …` |
| `query get(id: IssueId) { … }` | `export effect function get …` |
| `command create(input: IssueInput) { … }` | `export effect function create …` |

Each declaration begins on its own line. `query` and `command` name developer intent and have identical Effect semantics. Use ordinary Vibe for private declarations. All eight forms export their names. Native SQL checks come from the declared database. Supply a real Effect SQL client layer and apply a migration before serving requests. The tracker uses parameter binding, runs a transaction for each handler, measures completion with a scoped finalizer and distinguishes expected domain failures from database defects.

## Compiler interface

Import `lower` from `src/compiler.ts` to use the pure synchronous lowerer. Its input is `{ fileName, source }`. Its output contains `code`, `diagnostics` and `segments`. Lines and columns are one-based UTF-16 offsets, matching TypeScript. A segment describes a copied run with `line`, `column` and `length` on both sides. End-of-line positions map to the source line end. An id declaration without a trailing comment or space uses a zero-length end segment after the generated suffix. Added keywords fall back to column one of their original line. CRLF and final-newline presence are preserved.

VIP-84 describes a proposed project-file integration. StackVibe implements its lowering interface and provides the file orchestration itself. The CLI checks a temporary sibling `.stack.vibe` module, keeps relative imports working, remaps compiler locations and removes generated check files. An existing sibling is protected by exclusive creation. Emitted source maps point back to the original slice and translate copied columns through its segments. Build artifacts go under `.stackvibe/build`. For custom slices invoke the CLI from the source project's root with its dependencies installed. Use explicit `.vibe` imports for other Vibe modules.

## CLI

| Command | Result |
|---|---|
| `lower FILE` | Print the lowered module on stdout |
| `check [FILE]` | Typecheck one slice, or both apps, examples and lowerer |
| `build [FILE]` | Emit a slice, or build both apps and examples |
| `openapi` | Print the compiled Vibe tracker's OpenAPI document |
| `dev` | Compile and start the SQLite Vibe server |
| `bench` | Rerun the comparison and refresh evidence and README tables |
| `prompt` | Print the repository skill |

The API serves typed path IDs, JSON bodies and an optional issue status query. Create endpoints return 201, deletion returns an empty 204, missing resources return 404, duplicate slugs return 409 and forbidden transitions return 422. Invalid request data returns 400. Inspect `/openapi.json` for all paths and types. IDs are opaque branded strings. The SQLite migration and server startup adapters live alongside both implementations for inspection.

[API declarations](https://github.com/smithersai/vibelang/blob/vibe/docs/user/src/vibelang-features/135-api-declarations.md) · [Typed SQL](https://github.com/smithersai/vibelang/blob/vibe/docs/user/src/vibelang-features/typed-sql.md) · [Project file types proposal](https://github.com/smithersai/vibelang/blob/vibe/docs/design/vips/0084-project-file-types.md)

## Use the toolkit from another project

Run `npm ci && npm link` in the StackVibe checkout. In a Node ESM project with `effect@4.1.6` and `vibelang-runtime@0.0.16` installed, run `npm link stackvibe`. The linked checkout supplies the compiler. Run `stackvibe check feature.stack` and `stackvibe build feature.stack` from your project root. The emitted module is under your project's `.stackvibe/build`.

```ts
import { lower, type LowerOutput } from "stackvibe/lower"

const result: LowerOutput = lower({ fileName: "issue.stack", source: "id IssueId\n" })
```

The package export points at the ESM module and declarations emitted by the install's prepare step. After editing `src/compiler.ts`, run `npm run check` or `npm run build` in the checkout. Each refreshes the toolkit before loading it. Linked consumers use the prepared files without writing to the checkout. The showcase, benchmark and screenshot commands are run from the StackVibe checkout.

## Source positions across line breaks

Lowering keeps LF, CRLF, CR, U+2028 and U+2029 as written. A CRLF counts as one break. Source columns count UTF-16 code units starting at one. In an `id` declaration, indentation, the name and trailing text keep their original columns. Generated text maps to column one. The point after the generated line maps to the end of the source line, including when the name has no trailing text.

Run `node test/columns.mjs` after `npm ci`. The [Z3 model](../verify/id-columns.smt2) proves bounds, copied-column round trips and the generated gaps for arbitrary valid field lengths. The test checks the production lowerer on 512 mixed-line files, including declarations inside template text and comments with supplementary characters. It compares every column of the generated declaration with the model. Token recognition and line splitting are tested by these examples. Replay an individual failure with `STACKVIBE_SEED=17 node test/columns.mjs`, substituting the reported seed.

## Tested examples

<!-- smithers:examples -->
- Running `stackvibe prompt` prints the agent guide from SKILL.md. [Test](../test/docs.test.mjs#L9)
- Lowering the milestones slice exports a branded string ID and both operations as Effect functions. [Test](../test/docs.test.mjs#L13)
<!-- tests 3e1b597ec3e4984bd1ba6fc8cf9a5fbd79f15de3776f49b444f6af572d83139c -->
<!-- /smithers:examples -->
