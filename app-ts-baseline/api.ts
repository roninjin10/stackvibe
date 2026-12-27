import { HTTPException } from "hono/http-exception"
import { randomUUID } from "node:crypto"
import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi"
import { and, count, desc, eq, sql, getTableColumns } from "drizzle-orm"
import { db, projects, issues, comments, users } from "./db.js"
import * as D from "./domain.js"

const json = <S extends z.ZodType>(schema: S, description = "Success") => ({
  description, content: { "application/json": { schema } }
})
const body = <S extends z.ZodType>(schema: S) => ({ ...json(schema), required: true })
const project = { params: z.object({ id: D.ProjectId }) }
const issue = { params: z.object({ id: D.IssueId }) }
const comment = { params: z.object({ id: D.CommentId }) }
const missingProject = json(D.ProjectNotFound, "Project not found")
const missingIssue = json(D.IssueNotFound, "Issue not found")
const missingComment = json(D.CommentNotFound, "Comment not found")
const invalid = { description: "Invalid request. The response body is empty." }
const removed = { description: "Deleted" }
const pid = (id: z.infer<typeof D.ProjectId>) => eq(projects.id, id)
const iid = (id: z.infer<typeof D.IssueId>) => eq(issues.id, id)
const cid = (id: z.infer<typeof D.CommentId>) => eq(comments.id, id)
const app = new OpenAPIHono({ defaultHook: (result, c) => {
  if (!result.success) return c.body(null, 400)
} })

app.onError((err, c) => {
  if (err instanceof HTTPException && err.status === 400) return c.body(null, 400)
  throw err
})

export const routes = app
  .openapi(createRoute({ operationId: "TrackerApi.health", method: "get", path: "/api/health", responses: { 200: json(z.object({ total: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) })) } }),
    c => c.json({ total: db.select({ n: count() }).from(issues).get()!.n }, 200))
  .openapi(createRoute({ operationId: "TrackerApi.projects", method: "get", path: "/api/projects", responses: { 200: json(D.Project.array()) } }),
    c => c.json(db.select().from(projects).orderBy(projects.name, projects.id).all(), 200))
  .openapi(createRoute({ operationId: "TrackerApi.createProject", method: "post", path: "/api/projects", request: { body: body(D.ProjectInput) },
    responses: { 400: invalid, 201: json(D.Project), 409: json(D.DuplicateSlug, "Slug already exists") } }), c => {
    const input = c.req.valid("json")
    const row = db.insert(projects).values({ id: D.ProjectId.parse(randomUUID()), ...input })
      .onConflictDoNothing({ target: projects.slug }).returning().get()
    return row ? c.json(row, 201) : c.json({ _tag: "DuplicateSlug" as const, slug: input.slug }, 409)
  })
  .openapi(createRoute({ operationId: "TrackerApi.renameProject", method: "patch", path: "/api/projects/{id}", request: { ...project, body: body(D.ProjectInput.pick({ name: true })) },
    responses: { 400: invalid, 200: json(D.Project), 404: missingProject } }), c => {
    const { id } = c.req.valid("param")
    const row = db.update(projects).set(c.req.valid("json")).where(pid(id)).returning().get()
    return row ? c.json(row, 200) : c.json({ _tag: "ProjectNotFound" as const, id }, 404)
  })
  .openapi(createRoute({ operationId: "TrackerApi.deleteProject", method: "delete", path: "/api/projects/{id}", request: project, responses: { 204: removed, 404: missingProject } }), c => {
    const { id } = c.req.valid("param")
    return db.delete(projects).where(pid(id)).run().changes ? c.body(null, 204) : c.json({ _tag: "ProjectNotFound" as const, id }, 404)
  })
  .openapi(createRoute({ operationId: "TrackerApi.issues", method: "get", path: "/api/projects/{id}/issues", request: { ...project, query: z.object({ status: D.Status.optional() }) },
    responses: { 400: invalid, 200: json(D.Issue.array()), 404: missingProject } }), c => db.transaction(tx => {
    const { id } = c.req.valid("param")
    if (!tx.select().from(projects).where(pid(id)).get()) return c.json({ _tag: "ProjectNotFound" as const, id }, 404)
    const { status } = c.req.valid("query")
    const rows = tx.select().from(issues).where(and(eq(issues.projectId, id), status && eq(issues.status, status)))
      .orderBy(desc(issues.priority), issues.title, issues.id).all()
    return c.json(rows, 200)
  }))
  .openapi(createRoute({ operationId: "TrackerApi.createIssue", method: "post", path: "/api/projects/{id}/issues", request: { ...project, body: body(D.IssueInput) },
    responses: { 400: invalid, 201: json(D.Issue), 404: missingProject } }), c => db.transaction(tx => {
    const { id } = c.req.valid("param")
    if (!tx.select().from(projects).where(pid(id)).get()) return c.json({ _tag: "ProjectNotFound" as const, id }, 404)
    return c.json(tx.insert(issues).values({ ...c.req.valid("json"), id: D.IssueId.parse(randomUUID()), projectId: id, status: "open" })
      .returning().get(), 201)
  }))
  .openapi(createRoute({ operationId: "TrackerApi.issue", method: "get", path: "/api/issues/{id}", request: issue, responses: { 200: json(D.Issue), 404: missingIssue } }), c => {
    const { id } = c.req.valid("param")
    const row = db.select().from(issues).where(iid(id)).get()
    return row ? c.json(row, 200) : c.json({ _tag: "IssueNotFound" as const, id }, 404)
  })
  .openapi(createRoute({ operationId: "TrackerApi.transition", method: "patch", path: "/api/issues/{id}", request: { ...issue, body: body(z.object({ status: D.Status })) },
    responses: { 400: invalid, 200: json(D.Issue), 404: missingIssue, 422: json(D.InvalidTransition, "Invalid transition") } }), c => db.transaction(tx => {
    const { id } = c.req.valid("param")
    const row = tx.select().from(issues).where(iid(id)).get()
    if (!row) return c.json({ _tag: "IssueNotFound" as const, id }, 404)
    const current = row.status, next = c.req.valid("json").status
    if (current !== next && { open: "in_progress", in_progress: "done", done: "open" }[current] !== next)
      return c.json({ _tag: "InvalidTransition" as const, current, next }, 422)
    return c.json(tx.update(issues).set({ status: next }).where(iid(id)).returning().get(), 200)
  }))
  .openapi(createRoute({ operationId: "TrackerApi.deleteIssue", method: "delete", path: "/api/issues/{id}", request: issue, responses: { 204: removed, 404: missingIssue } }), c => {
    const { id } = c.req.valid("param")
    return db.delete(issues).where(iid(id)).run().changes ? c.body(null, 204) : c.json({ _tag: "IssueNotFound" as const, id }, 404)
  })
  .openapi(createRoute({ operationId: "TrackerApi.comments", method: "get", path: "/api/issues/{id}/comments", request: issue,
    responses: { 200: json(D.CommentView.array()), 404: missingIssue } }), c => db.transaction(tx => {
    const { id } = c.req.valid("param")
    if (!tx.select().from(issues).where(iid(id)).get()) return c.json({ _tag: "IssueNotFound" as const, id }, 404)
    return c.json(tx.select({ ...getTableColumns(comments), author: users.name }).from(comments)
      .leftJoin(users, eq(comments.userId, users.id)).where(eq(comments.issueId, id)).orderBy(sql`comments.rowid`).all(), 200)
  }))
  .openapi(createRoute({ operationId: "TrackerApi.comment", method: "post", path: "/api/issues/{id}/comments", request: { ...issue, body: body(D.CommentInput) },
    responses: { 400: invalid, 201: json(D.Comment), 404: missingIssue } }), c => db.transaction(tx => {
    const { id } = c.req.valid("param")
    if (!tx.select().from(issues).where(iid(id)).get()) return c.json({ _tag: "IssueNotFound" as const, id }, 404)
    return c.json(tx.insert(comments).values({ id: D.CommentId.parse(randomUUID()), issueId: id, userId: D.UserId.parse("local"),
      ...c.req.valid("json") }).returning().get(), 201)
  }))
  .openapi(createRoute({ operationId: "TrackerApi.editComment", method: "patch", path: "/api/comments/{id}", request: { ...comment, body: body(D.CommentInput) },
    responses: { 400: invalid, 200: json(D.Comment), 404: missingComment } }), c => {
    const { id } = c.req.valid("param")
    const row = db.update(comments).set(c.req.valid("json")).where(cid(id)).returning().get()
    return row ? c.json(row, 200) : c.json({ _tag: "CommentNotFound" as const, id }, 404)
  })
  .openapi(createRoute({ operationId: "TrackerApi.deleteComment", method: "delete", path: "/api/comments/{id}", request: comment, responses: { 204: removed, 404: missingComment } }), c => {
    const { id } = c.req.valid("param")
    return db.delete(comments).where(cid(id)).run().changes ? c.body(null, 204) : c.json({ _tag: "CommentNotFound" as const, id }, 404)
  })
