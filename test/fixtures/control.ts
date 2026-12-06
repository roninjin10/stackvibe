import { eq } from "drizzle-orm"
import { db, issues } from "../../app-ts-baseline/db.js"
export const check = (id: typeof issues.$inferSelect.id) => db.select({ title: issues.title }).from(issues).where(eq(issues.id,id))
