import assert from "node:assert/strict"
import { start } from "./server.mjs"
import { exercise } from "./consumer.ts"
const server = await start("vibe",":memory:")
try { assert.deepEqual(await exercise(server.url),{projects:[],total:0}); console.log("Stock TypeScript consumer called the compiled API") }
finally { await server.close() }
