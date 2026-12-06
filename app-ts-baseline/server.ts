import { serve } from "@hono/node-server"
import { assets, port } from "../shared/assets.js"
import { routes } from "./api.js"

const spec = routes.getOpenAPI31Document({ openapi: "3.1.0", info: { title: "TrackerApi", version: "1.0.0" } })
// Zod strips unrecognized keys. Publish the fields each endpoint can return or consume.
function describeFields(node: unknown): void {
  if (!node || typeof node !== "object") return
  if ("type" in node && node.type === "object" && "properties" in node)
    Object.assign(node, { additionalProperties: false })
  for (const child of Object.values(node)) describeFields(child)
}
describeFields(spec)
routes.get("/openapi.json", c => c.json(spec))
for (const { path, body, contentType } of assets) routes.get(path, c => c.body(body, 200, { "Content-Type": contentType }))
serve({ fetch: routes.fetch, port, hostname: "127.0.0.1" })
