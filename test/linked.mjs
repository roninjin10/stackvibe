import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, rmSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { spawnSync } from "node:child_process"

const dir = mkdtempSync(join(tmpdir(),"stackvibe-linked-"))
const cli = resolve("bin/stackvibe.mjs")
function run(args) {
  const p = spawnSync(process.execPath,args,{cwd:dir,encoding:"utf8"})
  assert.equal(p.status,0,p.stdout+p.stderr)
}
try {
  const modules = join(dir,"node_modules")
  mkdirSync(modules)
  symlinkSync(resolve("."),join(modules,"stackvibe"),"dir")
  for (const dep of ["effect","vibelang-runtime"]) symlinkSync(resolve("node_modules",dep),join(modules,dep),"dir")
  writeFileSync(join(dir,"package.json"),'{"type":"module"}')
  writeFileSync(join(dir,"feature.stack"),"id IssueId\n")
  run(["--input-type=module","-e",'import { lower } from "stackvibe/lower"; if(lower({fileName:"x",source:"id A"}).code !== "export schema A = brand string") process.exit(1)'])
  run([cli,"check","feature.stack"])
  run([cli,"build","feature.stack"])
  assert.equal(existsSync(join(dir,"feature.stack.vibe")),false)
  const map = JSON.parse(readFileSync(join(dir,".stackvibe/build/feature.stack.js.map"),"utf8"))
  assert.deepEqual(map.sources,["../../feature.stack"])
  run(["--input-type=module","-e",'import {IssueId} from "./.stackvibe/build/feature.stack.js"; if(IssueId.make("a") !== "a") process.exit(1)'])
  console.log("Linked consumer imported the lowerer, checked a slice and ran its emitted ESM module")
} finally { rmSync(dir,{recursive:true,force:true}) }
