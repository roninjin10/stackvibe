import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync, mkdirSync, rmSync, mkdtempSync, readdirSync, statSync } from "node:fs"
import { cpus, availableParallelism, arch, platform } from "node:os"
import { join, resolve } from "node:path"
import { getEncoding } from "js-tiktoken"
import { diagnostics } from "./diagnostics.mjs"

const check = process.argv.includes("--check")
const read = path => readFileSync(path,"utf8")
const minimum = JSON.parse(read("package.json")).engines.node.replace(/^>=/, "")
function requireSupportedNode(version) {
  assert.ok(/^v\d+\.\d+\.\d+$/.test(version) &&
    version.slice(1).localeCompare(minimum, "en", { numeric: true }) >= 0,
    `Benchmark requires Node ${minimum} or later, got ${version}. Regenerate with npm run bench.`)
}
requireSupportedNode(process.version)
if (check) requireSupportedNode(JSON.parse(read("docs/evidence/benchmark.json")).environment.node)
const encoding = getEncoding("o200k_base")
const hash = text => createHash("sha256").update(text).digest("hex")
const tool = (name,args) => {
  const result = spawnSync(resolve("node_modules/.bin",name),args,{encoding:"utf8",maxBuffer:8e6})
  if (result.error) throw result.error
  assert.equal(result.status,0,result.stderr + result.stdout)
  return result.stdout
}
function sourceFile(path, text=read(path)) {
  return { path, lines:text.replace(/\n$/,"").split("\n").length,tokens:encoding.encode(text).length,sha256:hash(text) }
}
function group(files, runtimeDependencies=[]) {
  return { files, fileCount:files.length, lines:files.reduce((s,f)=>s+f.lines,0),
    tokens:files.reduce((s,f)=>s+f.tokens,0),runtimeDependencies,directDependencies:runtimeDependencies.length }
}
const deps = folder => Object.keys(JSON.parse(read(folder+"/package.json")).dependencies).sort()
const sources = dir => readdirSync(dir).filter(f=>/\.(ts|vibe)$/.test(f) && !f.endsWith(".d.vibe.ts") && !f.endsWith(".d.ts")).sort().map(f=>dir+"/"+f)
const vibe = sources("app-vibe"), baseline = sources("app-ts-baseline")
const rows = {
  human:group(vibe.map(f=>sourceFile(f)),deps("app-vibe")),
  machine:group(vibe.map(f=>sourceFile(f,f.endsWith(".vibe") ? tool("vibe",["convert","--to=machine",f]) : read(f))),deps("app-vibe")),
  stack:group(vibe.map(f=>sourceFile(f.endsWith(".vibe")?"examples/tracker.stack":f)),deps("app-vibe")),
  ts:group(baseline.map(f=>sourceFile(f)),deps("app-ts-baseline")),
  shared:group(["shared/assets.ts","shared/schema.sql","public/index.html","public/style.css","public/app.js"].map(f=>sourceFile(f))),
  slice:group([sourceFile("examples/milestones.stack")])
}
const matrix = diagnostics()
const versions = {vibe:tool("vibe",["--version"]).trim(),tsc:tool("tsc",["--version"]).trim(),
  tokenizer:JSON.parse(read("node_modules/js-tiktoken/package.json")).version}
mkdirSync(".stackvibe",{recursive:true})
const scratch = mkdtempSync(resolve(".stackvibe/bench-"))
const samples = {vibe:{cold:[],warm:[]},ts:{cold:[],warm:[]}}
try {
  for (let i=0;i<5;i++) {
    for (const side of i%2 ? ["ts","vibe"] : ["vibe","ts"]) {
      const info = join(scratch,side+"-"+i+".tsbuildinfo")
      const cfg = join(scratch,side+"-"+i+".json")
      writeFileSync(cfg,JSON.stringify({extends:resolve(side==="ts"?"app-ts-baseline/tsconfig.json":"tsconfig.json"),
        ...(side==="vibe" ? {vibe:{sidecarDir:join(scratch,"declarations-"+i)}} : {})}))
      const args = ["--noEmit","--declaration","false","--sourceMap","false","--incremental",
        "--tsBuildInfoFile",info,"-p",cfg]
      for (const mode of ["cold","warm"]) {
        const start = performance.now()
        tool(side==="ts"?"tsc":"vibe",args)
        const elapsed = Math.round(performance.now()-start)
        assert.ok(elapsed>0 && statSync(info).size>0)
        samples[side][mode].push(elapsed)
      }
    }
  }
} finally { rmSync(scratch,{recursive:true,force:true}) }
const median = ns => [...ns].sort((a,b)=>a-b)[Math.floor(ns.length/2)]
const medianMs = Object.fromEntries(Object.entries(samples).map(([side,t])=>[side,{cold:median(t.cold),warm:median(t.warm)}]))
const report = { encoding:"o200k_base",versions,rows,matrix,samplesMs:samples,medianMs,
  environment:{node:process.version,platform:platform(),arch:arch(),cpus:availableParallelism(),cpu:cpus()[0]?.model} }
const file = "docs/evidence/benchmark.json"
const table = [
  "| Backend source | Files | Lines | o200k_base tokens | Direct runtime deps |",
  "|---|---:|---:|---:|---:|",
  ...Object.entries({human:"Vibe · human",machine:"Vibe · machine",stack:"Full tracker .stack",ts:"TypeScript"}).map(([k,label])=>{
    const r=rows[k];return `| ${label} | ${r.fileCount} | ${r.lines} | ${r.tokens.toLocaleString("en-US")} | ${r.directDependencies} |`
  }),
  "", "| Checker | Cold median | Warm median |","|---|---:|---:|",
  ...Object.entries(medianMs).map(([side,t])=>`| ${side==="ts"?"tsc":"vibe"} --noEmit | ${t.cold} ms | ${t.warm} ms |`)
].join("\n")
const bugTable = ["| Broken fixture | Vibe | TypeScript |","|---|---|---|",...matrix.filter(r=>r.id!=="control")
  .map(r=>`| ${r.case} | ${r.vibe} | ${r.ts} |`)].join("\n")
const md = `# Tracker benchmark

${table}

Both backends implement 14 operations. The backend comparison counts all authored server, domain, persistence, validation, OpenAPI and typed-client source in each implementation directory, including TypeScript adapters in the Vibe variants. Every physical line counts, including blank and comment lines. The tokenizer encodes each UTF-8 file independently. Machine mode runs the published converter on the Vibe module. The full tracker slice replaces that same module and its lowering is checked for drift. The separate milestones example is ${rows.slice.tokens} tokens.

Both applications also use the same ${rows.shared.fileCount} UI, asset and migration files (${rows.shared.lines} lines, ${rows.shared.tokens} tokens). Including those files gives ${rows.human.tokens+rows.shared.tokens} human Vibe tokens and ${rows.ts.tokens+rows.shared.tokens} TypeScript tokens. Dependency counts come from direct runtime package declarations. Compiler, test tools, generated declarations, install trees, toolkit and fixtures are outside the application totals. The JSON includes file-level counts, hashes, package names and samples.

Each timing starts a fresh compiler process with strict checking, skipLibCheck, no emit and incremental checking. Cold starts with a new build-info path and a fresh Vibe sidecar directory. Warm immediately reuses it with identical inputs. OS disk caches are unmanaged. Five pairs per compiler alternate order. Startup, checking the shared TS adapter and cache I/O are included. Vibe's compiler uses native TypeScript 7.1-dev. The baseline uses stock tsc 6.0.3. Compiler architecture, dependencies and declarations all affect this comparison.

## Broken programs

${bugTable}

Each pair is compiled in isolation. “passes” means the compiler accepted the fixture. No unsafe SQL executes. The raw SQL fixtures exercise Drizzle's text escape hatch. Its typed builder catches the wrong branded ID and its inferred left-join row catches the nullable dereference. Both schema-based HTTP builders reject a type-only output. The TS switch has an inferred return type. A stricter explicit return annotation can catch its missing branch.

Run \`npm run bench\` to refresh timings and source evidence, or \`node scripts/bench.mjs --check\` to remeasure and verify the deterministic fields against the checked-in snapshot. Timing values vary by host and are never a CI threshold.
`
if (check) {
  const previous=JSON.parse(read(file))
  for (const key of ["encoding","versions","rows","matrix"]) assert.deepEqual(report[key],previous[key],key+" drift")
  console.log("Benchmark source hashes, tokens, versions and compiler diagnostics reproduced.",medianMs)
} else {
  mkdirSync("docs/evidence",{recursive:true})
  writeFileSync(file,JSON.stringify(report,null,2)+"\n")
  writeFileSync("docs/evidence/benchmark.md",md)
  const readme = read("README.md")
  const insert = (text,id,value) => {
    const start="<!-- "+id+" -->", end="<!-- /"+id+" -->"
    assert.ok(text.includes(start)&&text.includes(end))
    return text.slice(0,text.indexOf(start)+start.length)+"\n\n"+value+"\n\n"+text.slice(text.indexOf(end))
  }
  writeFileSync("README.md",insert(insert(readme,"measure",table),"safety",bugTable))
  console.log(table)
}
