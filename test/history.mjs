import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { start } from "./server.mjs"

const statuses = ["open", "in_progress", "done"]
const advance = { open: "in_progress", in_progress: "done", done: "open" }
// Small pools force ordering ties and slug collisions. Mixed case pins binary collation.
const names = ["alpha", "Beta", "beta", "Zulu"]
const slugs = ["one", "two", "three", "four"]
const rounds = 6
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0

async function history(kind, seed) {
  let state = Math.imul(seed, 0x9e3779b1) >>> 0
  const int = n => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return Math.floor(state / 2 ** 32 * n)
  }
  const pick = values => values[int(values.length)]
  // Live rows are the model. The id lists also remember every deleted row.
  const projects = new Map(), issues = new Map(), labels = new Map()
  const projectIds = [], issueIds = [], trace = []
  const dir = await mkdtemp(join(tmpdir(), "stackvibe-history-"))
  const filename = join(dir, "tracker.sqlite")
  let server

  async function request(method, path, payload) {
    const res = await fetch(server.url + path, { method, headers: payload ? { "content-type": "application/json" } : {},
      body: payload ? JSON.stringify(payload) : undefined })
    const raw = await res.text()
    return { status: res.status, body: raw && res.headers.get("content-type")?.includes("json") ? JSON.parse(raw) : raw }
  }
  async function read(path, status, body) {
    assert.deepEqual(await request("GET", path), { status, body }, "GET " + path)
  }
  const board = (id, status) => [...issues.values()]
    .filter(i => i.projectId === id && (status === undefined || i.status === status))
    .sort((a, b) => b.priority - a.priority || compare(a.title, b.title) || compare(a.id, b.id))
  async function audit() {
    await read("/api/health", 200, { total: issues.size })
    await read("/api/projects", 200, [...projects.values()].sort((a, b) => compare(a.name, b.name) || compare(a.id, b.id)))
    for (const id of projects.keys()) await read(`/api/projects/${id}/issues`, 200, board(id))
  }
  async function checkpoint() {
    await audit()
    for (const id of projectIds) {
      const path = `/api/projects/${id}/issues`
      if (!projects.has(id)) await read(path, 404, { _tag: "ProjectNotFound", id })
      else for (const status of statuses) await read(`${path}?status=${status}`, 200, board(id, status))
    }
    for (const id of issueIds)
      await read("/api/issues/" + id, issues.has(id) ? 200 : 404, issues.get(id) ?? { _tag: "IssueNotFound", id })
  }
  // Audit all live rows after every mutation, so a rejected or repeated one must leave no trace.
  async function mutate(method, path, payload, status, want, apply = () => {}) {
    const got = await request(method, path, payload)
    trace.push([method, path.split("/"), payload, got])
    if (status === 201) {
      const id = got.body?.id
      assert.deepEqual(got, { status, body: { ...want, id } })
      assert.ok(typeof id === "string" && id && !labels.has(id), "created ids must be fresh")
      labels.set(id, "#" + labels.size)
    } else assert.deepEqual(got, { status, body: want }, method + " " + path)
    apply(got.body)
    await audit()
  }

  async function createProject(slug) {
    const draft = { name: pick(names), slug }
    const taken = [...projects.values()].some(p => p.slug === slug)
    await mutate("POST", "/api/projects", draft, taken ? 409 : 201, taken ? { _tag: "DuplicateSlug", slug } : draft,
      row => { if (!taken) { projects.set(row.id, row); projectIds.push(row.id) } })
  }
  async function createIssue(projectId) {
    const draft = { title: pick(names), priority: 1 + int(5) }
    await mutate("POST", `/api/projects/${projectId}/issues`, draft, 201, { ...draft, projectId, status: "open" },
      row => { issues.set(row.id, row); issueIds.push(row.id) })
    return issueIds.at(-1)
  }
  async function rename(id, name) {
    const row = projects.get(id), next = { ...row, name }
    await mutate("PATCH", "/api/projects/" + id, { name }, row ? 200 : 404, row ? next : { _tag: "ProjectNotFound", id },
      () => { if (row) projects.set(id, next) })
  }
  async function transition(id, status) {
    const row = issues.get(id), next = { ...row, status }
    const path = "/api/issues/" + id
    if (!row) return mutate("PATCH", path, { status }, 404, { _tag: "IssueNotFound", id })
    if (status !== row.status && status !== advance[row.status])
      return mutate("PATCH", path, { status }, 422, { _tag: "InvalidTransition", current: row.status, next: status })
    await mutate("PATCH", path, { status }, 200, next, () => issues.set(id, next))
  }
  async function removeIssue(id) {
    const live = issues.has(id)
    await mutate("DELETE", "/api/issues/" + id, undefined, live ? 204 : 404, live ? "" : { _tag: "IssueNotFound", id },
      () => issues.delete(id))
  }
  async function removeProject(id) {
    const live = projects.has(id)
    await mutate("DELETE", "/api/projects/" + id, undefined, live ? 204 : 404, live ? "" : { _tag: "ProjectNotFound", id }, () => {
      projects.delete(id)
      for (const issue of [...issues.values()]) if (issue.projectId === id) issues.delete(issue.id)
    })
  }

  try {
    server = await start(kind, filename)
    const restart = int(rounds)
    for (let round = 0; round < rounds; round++) {
      const slug = pick(slugs)
      await createProject(slug)
      await createProject(slug)
      await createIssue(pick([...projects.keys()]))
      const walked = await createIssue(pick([...projects.keys()]))
      // Three laps from open try all nine status pairs, whatever the seed.
      for (let lap = 0; lap < round % 4; lap++) {
        const current = issues.get(walked).status
        const stay = statuses.filter(s => s !== advance[current])
        if (int(2)) stay.reverse()
        for (const status of [...stay, advance[current]]) await transition(walked, status)
      }
      const project = pick(projectIds), name = pick(names)
      for (let i = 0; i < 2; i++) await rename(project, name)
      const issue = pick(issueIds)
      for (let i = 0; i < 2; i++) await removeIssue(issue)
      await transition(issue, pick(statuses))
      if (round % 2) {
        // Deleting a populated project frees its slug, but must not revive its issues.
        const victim = pick([...projects.keys()]), freed = projects.get(victim).slug
        await createIssue(victim)
        for (let i = 0; i < 2; i++) await removeProject(victim)
        await rename(victim, pick(names))
        await createProject(freed)
      }
      if (round === restart) {
        await checkpoint()
        await server.close()
        server = await start(kind, filename)
        await checkpoint()
      }
    }
    await checkpoint()
    // Replace generated ids with creation order so both implementations are comparable.
    return JSON.parse(JSON.stringify(trace, (_, value) => labels.get(value) ?? value))
  } catch (cause) {
    throw new Error(`STACKVIBE_SEED=${seed} node test/history.mjs ${kind}\nafter ${trace.length} mutations, latest: ` +
      `${JSON.stringify(trace.slice(-3))}\n${server?.logs() ?? ""}`, { cause })
  } finally {
    await server?.close()
    await rm(dir, { recursive: true, force: true })
  }
}

const replay = process.env.STACKVIBE_SEED
const seeds = replay === undefined ? [1, 2, 3] : [Number(replay)]
const kinds = process.argv.slice(2).length ? process.argv.slice(2) : ["vibe", "ts"]
for (const seed of seeds) {
  assert.ok(Number.isInteger(seed) && seed >= 1 && seed <= 0xffffffff, "STACKVIBE_SEED must be a positive 32-bit integer")
  const traces = []
  for (const kind of kinds) traces.push(await history(kind, seed))
  for (const other of traces.slice(1))
    assert.deepEqual(other, traces[0], `implementations diverged: STACKVIBE_SEED=${seed} node test/history.mjs ${kinds.join(" ")}`)
  console.log(`seed ${seed}: ${traces[0].length} mutations matched the model in ${kinds.join(" and ")}, including process restart`)
}
