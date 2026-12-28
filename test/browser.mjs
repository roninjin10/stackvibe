import assert from "node:assert/strict"
import { mkdtemp, rm, mkdir, readdir, access } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright"
import { start } from "./server.mjs"

async function imageChromium() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH
  if (!root || root === "0") return
  // cfbox carries a system browser. CI uses Playwright's pinned download.
  for (const folder of (await readdir(root)).filter(n => /^chromium-\d+$/.test(n)).sort().reverse()) {
    for (const binary of ["chrome-linux64/chrome","chrome-linux/chrome"]) {
      const path = join(root,folder,binary)
      try { await access(path); return path } catch {}
    }
  }
}

const dir = await mkdtemp(join(tmpdir(),"stackvibe-ui-"))
const server = await start("vibe", join(dir,"browser.sqlite"))
let browser
try {
  browser = await chromium.launch({ executablePath: await imageChromium(), headless:true })
  const page = await browser.newPage({ viewport:{width:1440,height:900},deviceScaleFactor:1 })
  const errors = []
  page.on("pageerror",e => errors.push(e.message))
  page.on("console",m => { if (m.type()==="error") errors.push(m.text()) })
  await page.goto(server.url)
  await page.getByText("SQLite connected").waitFor()
  await page.getByRole("button",{name:"Create project"}).click()
  await page.getByLabel("Project name").fill("Release engineering")
  await page.getByLabel("Project slug").fill("release-engineering")
  await page.getByRole("button",{name:"Save",exact:true}).click()
  await page.getByRole("heading",{name:"Release engineering"}).waitFor()
  await page.getByRole("button",{name:"New issue"}).click()
  const title = "Verify the migration rollback"
  await page.getByLabel("Issue title").fill(title)
  await page.getByLabel("Priority (1–5)").fill("5")
  await page.getByRole("button",{name:"Save",exact:true}).click()
  await page.getByLabel("Status for " + title).selectOption("in_progress")
  await page.locator(".in_progress").getByText(title).waitFor()
  await page.getByLabel("Filter by status").selectOption("open")
  await page.waitForFunction(() => document.querySelectorAll(".lane").length===1 && !document.querySelector(".card"))
  await page.getByLabel("Filter by status").selectOption("in_progress")
  await page.getByRole("heading",{name:title}).waitFor()
  assert.equal(await page.locator(".lane").evaluate(lane => lane.clientWidth >= lane.parentElement.clientWidth - 2),true)
  assert.equal(await page.locator("#projects [aria-current]").innerText(),"Release engineering")
  await page.reload()
  await page.locator(".in_progress").getByText(title).waitFor()
  const project = (await (await page.request.get(server.url+"/api/projects")).json())[0]
  async function post(path,data) {
    const response = await page.request.post(server.url+path,{data})
    assert.equal(response.status(),201)
    return response.json()
  }
  for (const [name,slug] of [["Design systems","design-systems"],["Platform services","platform-services"]])
    await post("/api/projects",{name,slug})
  for (const [title,priority,state] of [
    ["Review the SQLite backup policy",4,"open"],["Publish the release checklist",3,"open"],
    ["Update the client examples",2,"open"],["Trace slow queries",4,"in_progress"],
    ["Tag the API contract",3,"done"],["Ship the schema migration",2,"done"]]) {
    const issue = await post("/api/projects/"+project.id+"/issues",{title,priority})
    for (const status of (state==="done"?["in_progress","done"]:state==="open"?[]:["in_progress"]))
      assert.equal((await page.request.patch(server.url+"/api/issues/"+issue.id,{data:{status}})).status(),200)
  }
  await page.reload()
  await page.getByRole("heading",{name:"Tag the API contract"}).waitFor()
  const capture = process.argv.includes("--capture")
  if (capture) { await mkdir("docs/evidence",{recursive:true}); await page.screenshot({path:"docs/evidence/board.png"}) }
  await page.getByRole("button",{name:"API inspector"}).click()
  await page.locator("#operations details").first().waitFor()
  assert.equal(await page.locator("#operations details").count(),14)
  const createSpec = JSON.parse(await page.locator("#operations pre").filter({hasText:"TrackerApi.createProject"}).textContent())
  assert.ok(createSpec.responses[400])
  assert.ok(createSpec.requestBody.content["application/json"].schema.properties.slug.pattern)
  if (capture) await page.screenshot({path:"docs/evidence/openapi.png"})
  await page.getByRole("button",{name:"Close inspector"}).click()
  page.once("dialog",dialog=>dialog.accept())
  await page.getByLabel("Delete " + title).click()
  await page.getByRole("heading",{name:title}).waitFor({state:"detached"})
  await page.reload()
  await page.getByText("SQLite connected").waitFor()
  assert.equal(await page.getByRole("heading",{name:title}).count(),0)
  await page.setViewportSize({width:390,height:844})
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth),true)
  await page.setViewportSize({width:320,height:720})
  await page.emulateMedia({reducedMotion:"reduce"})
  await page.getByRole("button",{name:"New issue"}).click()
  const editor = page.getByRole("dialog",{name:"Create issue"})
  await editor.waitFor()
  assert.equal(await editor.evaluate(el=>getComputedStyle(el).animationName),"none")
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true)
  await page.keyboard.press("Escape")
  assert.deepEqual(errors,[])
  // Injected failures log console errors, so exercise them on a page without the listeners above.
  const faulty = await browser.newPage()
  const notice = faulty.locator("#notice")
  const issuesUrl = /\/api\/projects\/[^/]+\/issues/
  async function failOnce(url,method) {
    let pending = true
    await faulty.route(url,route => {
      if (!pending || route.request().method()!==method) return route.fallback()
      pending = false
      return route.fulfill({status:500,json:{}})
    })
  }
  const design = (await (await page.request.get(server.url+"/api/projects")).json()).find(p=>p.slug==="design-systems")
  const saved = async () => (await page.request.get(server.url+"/api/projects/"+design.id+"/issues")).json()
  await faulty.goto(server.url)
  await faulty.getByText("SQLite connected").waitFor()
  if (await faulty.locator("#project-title").textContent() !== "Design systems") {
    await faulty.getByRole("button",{name:"Design systems"}).click()
    await faulty.getByRole("heading",{name:"Design systems"}).waitFor()
  }
  await failOnce("**/api/projects/"+project.id+"/issues","GET")
  const releaseProject = faulty.getByRole("button",{name:"Release engineering"})
  await releaseProject.click()
  await notice.filter({hasText:"Could not load Release engineering"}).waitFor()
  assert.equal(await faulty.locator("#project-title").innerText(),"Design systems")
  assert.equal(await faulty.locator("#projects .active[aria-current]").innerText(),"Design systems")
  assert.equal(await faulty.evaluate(()=>localStorage.getItem("stackvibe.project")),design.id)
  const created = faulty.waitForRequest(r=>r.method()==="POST" && issuesUrl.test(r.url()))
  await failOnce(issuesUrl,"GET")
  await faulty.getByRole("button",{name:"New issue"}).click()
  await faulty.getByLabel("Issue title").fill("Keep one copy")
  await faulty.getByRole("button",{name:"Save",exact:true}).click()
  await faulty.getByRole("dialog",{name:"Create issue"}).waitFor({state:"hidden"})
  await notice.filter({hasText:"could not refresh"}).waitFor()
  assert.equal(new URL((await created).url()).pathname,"/api/projects/"+design.id+"/issues")
  assert.equal((await saved()).length,1)
  await releaseProject.click()
  await faulty.getByRole("heading",{name:"Release engineering"}).waitFor()
  await faulty.getByRole("heading",{name:"Tag the API contract"}).waitFor()
  assert.equal(await faulty.locator("#projects .active[aria-current]").innerText(),"Release engineering")
  assert.equal(await faulty.evaluate(()=>localStorage.getItem("stackvibe.project")),project.id)
  await faulty.getByRole("button",{name:"Design systems"}).click()
  await faulty.getByRole("heading",{name:"Keep one copy"}).waitFor()
  assert.equal(await notice.textContent(),"")
  await failOnce(issuesUrl,"GET")
  const move = faulty.getByLabel("Status for Keep one copy")
  await move.selectOption("in_progress")
  await notice.filter({hasText:"could not refresh"}).waitFor()
  assert.equal(await move.inputValue(),"in_progress")
  assert.equal((await saved())[0].status,"in_progress")
  await move.selectOption("done")
  await faulty.locator(".done").getByText("Keep one copy").waitFor()
  assert.equal(await notice.textContent(),"")
  const remove = faulty.getByLabel("Delete Keep one copy")
  await failOnce("**/api/issues/*","DELETE")
  faulty.once("dialog",dialog=>dialog.accept())
  await remove.click()
  await notice.filter({hasText:"Request failed (500)"}).waitFor()
  assert.ok(await remove.isEnabled())
  assert.equal((await saved()).length,1)
  await failOnce(issuesUrl,"GET")
  faulty.once("dialog",dialog=>dialog.accept())
  await remove.click()
  await notice.filter({hasText:"Saved, but the board could not refresh"}).waitFor()
  assert.equal(await remove.count(),0)
  assert.equal(await faulty.locator("#summary").innerText(),"0 issues")
  assert.equal(await faulty.locator(".done .lane-head b").innerText(),"0")
  assert.equal(await faulty.locator(".done .empty").innerText(),"No issues")
  assert.deepEqual(await saved(),[])
  await faulty.getByRole("button",{name:"Design systems"}).click()
  await notice.waitFor({state:"hidden"})
  assert.equal(await faulty.locator(".card").count(),0)
  let release, held = true
  const gate = new Promise(resolve => { release = resolve })
  await faulty.route("**/api/projects",async route => {
    if (!held) return route.fallback()
    held = false
    const response = await route.fetch()
    await gate
    return route.fulfill({response})
  })
  await faulty.getByRole("button",{name:"Platform services"}).click()
  await faulty.getByRole("button",{name:"Release engineering"}).click()
  await faulty.getByRole("heading",{name:"Release engineering"}).waitFor()
  const late = faulty.waitForResponse(r=>r.url().endsWith("/api/projects"))
  release()
  await (await late).finished()
  await faulty.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  assert.equal(await faulty.locator("#projects [aria-current]").innerText(),"Release engineering")
  assert.equal(await faulty.evaluate(()=>localStorage.getItem("stackvibe.project")),project.id)
  await faulty.close()
  console.log("Saved mutations survived failed refreshes, notices cleared and the latest project selection won")
  console.log("Chromium", browser.version(), "passed project and issue creation, transition, filter, reload, inspector, deletion and mobile width; zero console/page errors")
} finally { await browser?.close(); await server.close(); await rm(dir,{recursive:true,force:true}) }
