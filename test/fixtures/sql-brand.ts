import { sql } from "drizzle-orm"
import type { projects } from "../../app-ts-baseline/db.js"
export const check = (id: typeof projects.$inferSelect.id) => sql`SELECT title FROM issues WHERE id = ${id}`
