import assert from "node:assert/strict"
import { Effect } from "effect"
import { run, spec } from "../dist/probe/probes/published.js"
assert.equal(spec.openapi, "3.1.0")
assert.deepEqual({ ...await Effect.runPromise(run) }, { id: "project-a", priority: 3 })
console.log("SQLite returned branded id and priority. OpenAPI", spec.openapi)
