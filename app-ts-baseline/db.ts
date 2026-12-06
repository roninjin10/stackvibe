import Database from "better-sqlite3"
import { drizzle } from "drizzle-orm/better-sqlite3"
import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core"
import { z } from "zod"
import { filename, migration } from "../shared/assets.js"
import { ProjectId, IssueTitle, IssueId, CommentId, UserId, Status } from "./domain.js"

export const projects = sqliteTable("projects", {
  id: text().primaryKey().$type<z.infer<typeof ProjectId>>(),
  name: text().notNull().$type<z.infer<typeof IssueTitle>>(),
  slug: text().notNull().unique()
})
export const users = sqliteTable("users", {
  id: text().primaryKey().$type<z.infer<typeof UserId>>(),
  name: text().notNull()
})
export const issues = sqliteTable("issues", {
  id: text().primaryKey().$type<z.infer<typeof IssueId>>(),
  projectId: text().notNull().references(() => projects.id, { onDelete: "cascade" }).$type<z.infer<typeof ProjectId>>(),
  title: text().notNull().$type<z.infer<typeof IssueTitle>>(),
  priority: integer().notNull(),
  status: text().notNull().$type<z.infer<typeof Status>>()
})
export const comments = sqliteTable("comments", {
  id: text().primaryKey().$type<z.infer<typeof CommentId>>(),
  issueId: text().notNull().references(() => issues.id, { onDelete: "cascade" }).$type<z.infer<typeof IssueId>>(),
  userId: text().notNull().references(() => users.id).$type<z.infer<typeof UserId>>(),
  body: text().notNull()
})

const sqlite = new Database(filename)
sqlite.pragma("foreign_keys = ON")
sqlite.transaction(() => sqlite.exec(migration))()
export const db = drizzle(sqlite)
