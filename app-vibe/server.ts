import { createServer } from "node:http"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServer, HttpServerResponse } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { SqlClient } from "effect/sql"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { NodeCrypto, NodeHttpServer, NodeRuntime } from "@effect/platform-node"
import { TrackerApi, handlers, openapi } from "./tracker.vibe"
import { assets, filename, migration, port } from "../shared/assets.js"

const database = SqliteClient.layer({ filename })
const migrate = Layer.effectDiscard(Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql.unsafe("PRAGMA foreign_keys = ON")
  yield* sql.withTransaction(Effect.forEach(
    migration.split(";").map(s => s.trim()).filter(Boolean),
    statement => sql.unsafe(statement), { discard: true }
  ))
}))
const ready = Layer.provideMerge(migrate, database)
const api = HttpApiBuilder.layer(TrackerApi).pipe(
  Layer.provide(handlers), Layer.provide(HttpServer.layerServices)
)
const routes = Layer.mergeAll(api,
  HttpRouter.add("GET", "/openapi.json", HttpServerResponse.jsonUnsafe(openapi)),
  ...assets.map(({ path, body, contentType }) =>
    HttpRouter.add("GET", path, HttpServerResponse.text(body, { contentType })))
)
NodeRuntime.runMain(Layer.launch(HttpRouter.serve(routes).pipe(
  Layer.provide(ready), Layer.provide(NodeCrypto.layer),
  Layer.provide(NodeHttpServer.layer(createServer, { port, host: "127.0.0.1" }))
)))
