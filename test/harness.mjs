import assert from "node:assert/strict"
import { contractOf } from "./openapi.mjs"
import { start } from "./server.mjs"

function signature(schema) {
  const content = { "application/json": { schema } }
  return contractOf({ paths: { "/test": { get: { responses: { 200: { content } } } } } })
}
const nullable = { type: ["string", "null"] }
assert.deepEqual(signature(nullable), signature({ anyOf: [{type:"null"}, {type:"string"}] }))
assert.notDeepEqual(signature({ ...nullable, pattern: "^a" }), signature({ ...nullable, pattern: "^b" }))
const overlapping = [{type:"integer"}, {type:"number"}]
assert.notDeepEqual(signature({ oneOf: overlapping }), signature({ anyOf: overlapping }))

// The child accepts health requests but never responds, even to SIGTERM.
// A separate watchdog prevents a broken startup deadline from hanging CI.
const stalled = `
  process.on("SIGTERM", () => {})
  setTimeout(() => process.exit(1), 10000)
  require("node:http").createServer(() => console.log("health stalled"))
    .listen(Number(process.env.PORT), "127.0.0.1")
`
const before = performance.now()
await assert.rejects(start("stalled", ":memory:", {
  args: ["--input-type=commonjs", "-e", stalled], startupMs: 1500, shutdownMs: 500
}), /stalled failed to start\nhealth stalled/)
assert.ok(performance.now() - before < 8000, "startup and teardown must beat the child's watchdog")
