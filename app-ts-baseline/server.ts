import { serve } from "@hono/node-server"
import { assets, port } from "../shared/assets.js"
import { routes } from "./api.js"

routes.doc31("/openapi.json", { openapi: "3.1.0", info: { title: "TrackerApi", version: "1.0.0" } })
for (const { path, body, contentType } of assets) routes.get(path, c => c.body(body, 200, { "Content-Type": contentType }))
serve({ fetch: routes.fetch, port, hostname: "127.0.0.1" })
