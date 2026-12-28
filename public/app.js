const $ = selector => document.querySelector(selector)
const el = (tag, text, cls) => Object.assign(document.createElement(tag),
  { textContent: text ?? "", className: cls ?? "" })
const labels = { open: "Open", in_progress: "In progress", done: "Done" }
const next = { open: "in_progress", in_progress: "done", done: "open" }
let selected, revision = 0, issues = [], boardFilter = ""
const error = err => { $("#notice").textContent = err.message }
const refreshFailed = err => error(new Error("Saved, but the board could not refresh: " + err.message))
async function api(path, method = "GET", data) {
  const res = await fetch(path, { method, headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined })
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}))
    throw new Error(detail._tag || `Request failed (${res.status})`)
  }
  if (res.status !== 204) return res.json()
}
function renderProjects(projects) {
  $("#projects").replaceChildren(...projects.map(project => {
    const active = project.id === selected?.id
    const b = el("button", project.name, "project-link" + (active ? " active" : ""))
    if (active) b.setAttribute("aria-current", "true")
    b.onclick = () => refreshBoard(project.id).catch(error)
    return b
  }))
}
function card(issue) {
  const tile = el("article", "", "card")
  const priority = el("span", "P" + issue.priority, "priority" + (issue.priority >= 4 ? " high" : ""))
  const move = el("select")
  move.setAttribute("aria-label", "Status for " + issue.title)
  for (const s of [issue.status, next[issue.status]]) move.add(new Option(labels[s], s))
  move.onchange = async () => {
    const status = move.value
    move.disabled = true
    try { await api("/api/issues/" + issue.id, "PATCH", { status }) }
    catch (err) { error(err); move.value = issue.status; move.disabled = false; return }
    issue.status = status
    await refreshBoard().catch(err => {
      renderBoard(issues.filter(row => !boardFilter || row.status === boardFilter), boardFilter)
      refreshFailed(err)
    })
  }
  const remove = el("button", "×", "delete-issue")
  remove.setAttribute("aria-label", "Delete " + issue.title)
  remove.onclick = async () => {
    if (!confirm("Delete this issue and its comments?")) return
    remove.disabled = true
    try { await api("/api/issues/" + issue.id, "DELETE") }
    catch (err) { remove.disabled = false; error(err); return }
    if (!issues.some(row => row.id === issue.id)) return
    renderBoard(issues.filter(row => row.id !== issue.id), boardFilter)
    await refreshBoard().catch(refreshFailed)
  }
  const foot = el("div", "", "card-foot")
  foot.append(priority, move, remove)
  tile.append(el("span", "ISS / " + issue.id.slice(0, 6).toUpperCase(), "ticket"), el("h4", issue.title), foot)
  return tile
}
async function refreshBoard(preferred) {
  const version = ++revision
  let projects, project = selected
  try {
    if (preferred !== undefined) {
      projects = await api("/api/projects")
      if (version !== revision) return
      project = projects.find(p => p.id === preferred) ?? projects[0]
    }
    const filter = $("#filter").value
    const rows = project ? await api("/api/projects/" + project.id + "/issues" + (filter ? "?status=" + filter : "")) : []
    if (version !== revision) return
    if (projects) {
      if (project) localStorage.setItem("stackvibe.project", project.id)
      selected = project
      renderProjects(projects)
      $("#connection").textContent = "SQLite connected"
    }
    renderBoard(rows, filter)
  } catch (err) {
    if (version !== revision) return
    if (projects) {
      renderProjects(projects)
      throw new Error(`Could not load ${project.name}. Select the project again to retry. ${err.message}`)
    }
    throw err
  }
}
function renderBoard(rows, filter) {
  issues = rows
  boardFilter = filter
  $("#notice").textContent = ""
  $("#new-issue").disabled = !selected
  $("#project-title").textContent = selected?.name ?? "Your workspace"
  $("#slug").textContent = selected?.slug ?? "Overview"
  $("#summary").textContent = selected ? `${rows.length} ${filter ? labels[filter].toLowerCase() + " " : ""}issue${rows.length === 1 ? "" : "s"}` : "Create a project to start tracking issues"
  $("#board").replaceChildren(...Object.entries(labels).filter(([s]) => !filter || filter === s).map(([s, label]) => {
    const lane = el("section", "", "lane " + s)
    const head = el("div", "", "lane-head"), items = rows.filter(i => i.status === s)
    head.append(el("span", "", "indicator"), el("h3", label), el("b", String(items.length)))
    lane.append(head, ...items.map(card))
    if (!items.length) lane.append(el("div", "No issues", "empty"))
    return lane
  }))
}
function editor(kind) {
  const projectMode = kind === "project", project = selected
  $("#form-title").textContent = projectMode ? "Create project" : "Create issue"
  $("#fields").replaceChildren()
  $(".form-error").textContent = ""
  const addField = (name, label, attributes) => {
    const wrap = el("label", label), field = document.createElement("input")
    Object.assign(field, { name, required: true, ...attributes })
    wrap.append(field); $("#fields").append(wrap); return field
  }
  const first = addField(projectMode ? "name" : "title", projectMode ? "Project name" : "Issue title", { maxLength: 120 })
  if (projectMode) addField("slug", "Project slug", { pattern: "[a-z0-9]+(-[a-z0-9]+)*", placeholder: "release-engineering" })
  else addField("priority", "Priority (1–5)", { type: "number", min: 1, max: 5, value: 3 })
  $("#form").onsubmit = async e => {
    e.preventDefault()
    const submit = e.submitter
    submit.disabled = true
    let refresh
    try {
      const values = Object.fromEntries(new FormData(e.target))
      if (projectMode) {
        const p = await api("/api/projects", "POST", values)
        refresh = () => refreshBoard(p.id)
      } else {
        if (project.id !== selected?.id) throw new Error("Project changed. Reopen New issue to continue.")
        await api("/api/projects/" + project.id + "/issues", "POST", { title: values.title, priority: Number(values.priority) })
        refresh = refreshBoard
      }
    } catch (err) { $(".form-error").textContent = err.message; return }
    finally { submit.disabled = false }
    $("#editor").close()
    $("#filter").value = ""
    await refresh().catch(refreshFailed)
  }
  $("#editor").showModal(); first.focus()
}
$("#new-project").onclick = () => editor("project")
$("#new-issue").onclick = () => editor("issue")
$("#filter").onchange = () => refreshBoard().catch(error)
for (const close of document.querySelectorAll("[data-close]")) close.onclick = () => close.closest("dialog").close()
$("#inspector").onclick = async () => {
  try {
    const spec = await api("/openapi.json")
    const ops = Object.entries(spec.paths).flatMap(([path, methods]) => Object.entries(methods).map(([verb, op]) => {
      const row = el("details"), summary = el("summary")
      summary.append(el("strong", verb.toUpperCase()), document.createTextNode(path))
      row.append(summary, el("pre", JSON.stringify(op, null, 2)))
      return row
    }))
    $("#notice").textContent = ""
    $("#operations").replaceChildren(...ops); $("#spec").showModal()
  } catch (err) { error(err) }
}
try { await refreshBoard(localStorage.getItem("stackvibe.project")) }
catch (err) { $("#connection").textContent = "Offline"; error(err) }
