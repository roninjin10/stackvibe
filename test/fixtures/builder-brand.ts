import { eq } from "drizzle-orm"
import { issues, projects } from "../../app-ts-baseline/db.js"
export const check = (id: typeof projects.$inferSelect.id) => eq(issues.id,id)
