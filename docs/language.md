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

Import `lower` from `src/compiler.ts` to use the pure synchronous lowerer. Its input is `{ fileName, source }`. Its output contains `code`, `diagnostics` and `segments`. Lines and columns are one-based UTF-16 offsets, matching TypeScript. A segment describes a copied run with `line`, `column` and `length` on both sides. Added keywords fall back to column one of their original line. CRLF and final-newline presence are preserved.

VIP-84 describes a proposed project-file integration. StackVibe implements its lowering interface and provides the file orchestration itself. The CLI checks a temporary sibling `.stack.vibe` module, keeps relative imports working, remaps compiler locations and removes generated check files. An existing sibling is protected by exclusive creation. Build artifacts go under `.stackvibe/build`. For custom slices invoke the CLI from the source project's root with its dependencies installed. Use explicit `.vibe` imports for other Vibe modules.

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
