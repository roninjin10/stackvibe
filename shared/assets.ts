import { readFileSync } from "node:fs"
import { resolve } from "node:path"

// Both servers start at the repository root. The whitelist also bounds file access.
export const assets = ([
  ["/", "index.html", "text/html"],
  ["/app.js", "app.js", "text/javascript"],
  ["/style.css", "style.css", "text/css"]
] as const).map(([path, file, contentType]) => ({
  path, contentType, body: readFileSync(resolve("public", file), "utf8")
}))

export const migration = readFileSync(resolve("shared/schema.sql"), "utf8")
export const filename = process.env.STACKVIBE_DB ?? "tracker.sqlite"
export const port = Number(process.env.PORT ?? 3400)
