import { eq } from "drizzle-orm"
import { db, projects, issues } from "../../app-ts-baseline/db.js"
const rows = db.select({ issueTitle: issues.title }).from(projects).leftJoin(issues,eq(issues.projectId,projects.id)).all()
export const check = rows.map(row => row.issueTitle.toUpperCase())
