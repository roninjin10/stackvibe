import { DatabaseSync } from "node:sqlite"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { contractOf } from "./openapi.mjs"
import { start } from "./server.mjs"

await import("./harness.mjs")

async function exercise(kind) {
  const dir = await mkdtemp(join(tmpdir(), "stackvibe-"))
  const filename = join(dir, "tracker.sqlite")
  let server = await start(kind, filename), requests = 0
  async function req(method, path, status, body) {
    const res = await fetch(server.url + path, { method, headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined })
    const raw = await res.text()
    assert.equal(res.status, status, `${kind} ${method} ${path}: ${raw}\n${server.logs()}`)
    requests++
    if (status === 204 || status === 400) { assert.equal(raw, ""); return }
    if (res.headers.get("content-type")?.includes("json")) return JSON.parse(raw)
    return raw
  }
  try {
    const spec = await req("GET", "/openapi.json", 200)
    assert.equal(spec.openapi, "3.1.0")
    const signature = contractOf(spec)
    for (const op of signature) {
      if (op.required || op.params.some(p => p.in === "query"))
        assert.deepEqual(op.responses[400], {}, op.id + " must describe its empty 400 response")
    }
    function pattern(operation, key) {
      const op = signature.find(o => o.id === "TrackerApi." + operation)
      const field = op.body["application/json"].properties[key]
      assert.equal(typeof field.pattern, "string", operation + "." + key)
      return new RegExp(field.pattern)
    }
    const slug = pattern("createProject", "slug")
    assert.ok(slug.test("release-engineering") && !slug.test("Bad Slug"))
    const name = pattern("createProject", "name")
    assert.ok(name.test("Release") && !name.test("   ") && !name.test("x".repeat(121)))
    const body = pattern("comment", "body")
    assert.ok(body.test("a\nb") && !body.test(" ") && !body.test("x".repeat(1001)))
    assert.equal(signature.length, 14)
    assert.deepEqual(await req("GET","/api/health",200), { total: 0 })
    const draft = { name:"Release engineering", slug:"release-engineering" }
    const p = await req("POST","/api/projects",201,draft)
    assert.deepEqual(p, { ...draft, id:p.id }); assert.ok(p.id)
    assert.deepEqual(await req("GET","/api/projects",200),[p])
    assert.deepEqual(await req("POST","/api/projects",409,draft),{ _tag:"DuplicateSlug", slug:draft.slug })
    await req("POST","/api/projects",400,{ name:"  ",slug:"Bad Slug" })
    await req("POST","/api/projects",400,{ name:"Valid",slug:"Bad Slug" })
    const malformed = await fetch(server.url+"/api/projects",{method:"POST",headers:{"content-type":"application/json"},body:"{"})
    assert.equal(malformed.status,400); assert.equal(await malformed.text(),""); requests++
    const other = await req("POST","/api/projects",201,{name:"Mobile",slug:"mobile"})
    const projectPath = "/api/projects/" + p.id
    assert.equal((await req("PATCH",projectPath,200,{name:"Release train"})).name,"Release train")
    const list = projectPath + "/issues"
    const data = { title:"Publish release notes", priority:4 }
    await req("POST",list,400,{ ...data, priority:6 })
    await req("POST",list,400,{ ...data, title:" " })
    const i = await req("POST",list,201,data)
    assert.deepEqual(i, { ...data, id:i.id, projectId:p.id, status:"open" })
    const issuePath = "/api/issues/" + i.id
    assert.deepEqual(await req("GET",list,200),[i])
    assert.deepEqual(await req("GET","/api/projects/" + other.id + "/issues",200),[])
    assert.deepEqual(await req("GET",issuePath,200),i)
    assert.deepEqual(await req("PATCH",issuePath,422,{status:"done"}),{ _tag:"InvalidTransition",current:"open",next:"done" })
    assert.equal((await req("PATCH",issuePath,200,{status:"in_progress"})).status,"in_progress")
    assert.deepEqual(await req("GET",list+"?status=open",200),[])
    assert.equal((await req("GET",list+"?status=in_progress",200))[0].id,i.id)
    await req("GET",list+"?status=closed",400)
    const thread = issuePath + "/comments"
    const c = await req("POST",thread,201,{body:"Review scheduled"})
    assert.deepEqual(c,{id:c.id,issueId:i.id,userId:"local",body:"Review scheduled"})
    const commentPath = "/api/comments/" + c.id
    assert.deepEqual(await req("GET",thread,200),[{...c,author:"Local maintainer"}])
    assert.equal((await req("PATCH",commentPath,200,{body:"Approved"})).body,"Approved")
    await server.close(); server = await start(kind, filename)
    // Seed IDs in deliberately non-lexical order, independent of the UUID generator.
    const db = new DatabaseSync(filename)
    try {
      const insert = db.prepare("INSERT INTO comments (id, issueId, userId, body) VALUES (?, ?, 'local', ?)")
      for (const id of ["c", "a", "b"]) insert.run(id, i.id, id)
    } finally { db.close() }
    assert.deepEqual((await req("GET",thread,200)).map(c => c.body), ["Approved","c","a","b"])
    assert.equal((await req("GET",issuePath,200)).status,"in_progress")
    assert.deepEqual(await req("GET","/api/health",200),{total:1})
    for (const status of ["done","done","open"]) assert.equal((await req("PATCH",issuePath,200,{status})).status,status)
    await req("DELETE",commentPath,204)
    assert.deepEqual(await req("DELETE",commentPath,404),{_tag:"CommentNotFound",id:c.id})
    assert.deepEqual(await req("PATCH",commentPath,404,{body:"Edit"}),{_tag:"CommentNotFound",id:c.id})
    await req("DELETE",issuePath,204)
    for (const [method,path,body] of [["GET",issuePath],["DELETE",issuePath],["PATCH",issuePath,{status:"open"}],["GET",thread],["POST",thread,{body:"Gone"}]])
      assert.deepEqual(await req(method,path,404,body),{_tag:"IssueNotFound",id:i.id})
    const cascade = await req("POST",list,201,data)
    const child = await req("POST","/api/issues/"+cascade.id+"/comments",201,{body:"Cascade"})
    await req("DELETE",projectPath,204)
    await req("GET","/api/issues/"+cascade.id,404)
    await req("DELETE","/api/comments/"+child.id,404)
    for (const [method,path,body] of [["GET",list],["POST",list,data],["DELETE",projectPath],["PATCH",projectPath,{name:"Gone"}]])
      assert.deepEqual(await req(method,path,404,body),{_tag:"ProjectNotFound",id:p.id})
    console.log(`${kind}: ${requests} HTTP requests passed, including process restart`)
    return signature
  } finally { await server.close(); await rm(dir,{recursive:true,force:true}) }
}
const results = []
for (const kind of process.argv.slice(2).length ? process.argv.slice(2) : ["vibe","ts"]) results.push(await exercise(kind))
if (results.length === 2) assert.deepEqual(...results)

await import("./history.mjs")
