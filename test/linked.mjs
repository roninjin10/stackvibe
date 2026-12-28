import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, rmSync, existsSync, copyFileSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import { setTimeout as delay } from "node:timers/promises"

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

// Interrupt the whole process group, as a terminal does for Ctrl-C, while a stub compiler runs.
const stubbed = mkdtempSync(join(tmpdir(),"stackvibe-interrupt-"))
let child
try {
  for (const folder of ["bin","dist/toolkit","node_modules/.bin","node_modules/@jridgewell"]) mkdirSync(join(stubbed,folder),{recursive:true})
  for (const file of ["package.json","bin/stackvibe.mjs","dist/toolkit/compiler.js"]) copyFileSync(file,join(stubbed,file))
  for (const dep of ["typescript","@jridgewell/sourcemap-codec"]) symlinkSync(resolve("node_modules",dep),join(stubbed,"node_modules",dep),"dir")
  writeFileSync(join(stubbed,"node_modules/.bin/vibe"),"#!/bin/sh\n[ -f slow ] || exit 0\n: > ready\nexec sleep 30\n",{mode:0o755})
  writeFileSync(join(stubbed,"slow"),"")
  writeFileSync(join(stubbed,"feature.stack"),"id IssueId\n")
  const args = [join(stubbed,"bin/stackvibe.mjs"),"check","feature.stack"]
  child = spawn(process.execPath,args,{cwd:stubbed,detached:true,stdio:"ignore"})
  const exited = once(child,"exit")
  for (let i = 0; i < 100 && !existsSync(join(stubbed,"ready")); i++) await delay(100)
  assert.equal(existsSync(join(stubbed,"ready")),true,"stub compiler did not start")
  process.kill(-child.pid,"SIGINT")
  const [code] = await exited
  assert.equal(existsSync(join(stubbed,"feature.stack.vibe")),false)
  assert.deepEqual(readdirSync(join(stubbed,".stackvibe")),[])
  assert.equal(code,130)
  rmSync(join(stubbed,"slow"))
  const retry = spawnSync(process.execPath,args,{cwd:stubbed,encoding:"utf8"})
  assert.equal(retry.status,0,retry.stdout+retry.stderr)
  const sibling = join(stubbed,"feature.stack.vibe")
  writeFileSync(sibling,"existing source")
  const protectedFile = spawnSync(process.execPath,args,{cwd:stubbed,encoding:"utf8"})
  assert.match(protectedFile.stderr,/EEXIST/)
  assert.equal(readFileSync(sibling,"utf8"),"existing source")
  assert.deepEqual(readdirSync(join(stubbed,".stackvibe")),[])
  console.log("Interrupted check cleaned up, a second check succeeded and an existing sibling was preserved")
} finally {
  if (child && child.exitCode === null && child.signalCode === null) process.kill(-child.pid,"SIGKILL")
  rmSync(stubbed,{recursive:true,force:true})
}

// Simulate editing a checkout after prepare without touching the actual build.
const checkout = mkdtempSync(join(tmpdir(), "stackvibe-rebuild-"))
try {
  for (const folder of ["bin", "src", "dist/toolkit"])
    mkdirSync(join(checkout, folder), { recursive: true })
  for (const file of ["package.json", "tsconfig.json", "src/tsconfig.json", "bin/stackvibe.mjs", "dist/toolkit/compiler.js"])
    copyFileSync(file, join(checkout, file))
  symlinkSync(resolve("node_modules"), join(checkout,"node_modules"), "dir")
  writeFileSync(join(checkout, "bad.stack"), "id Bad = number")
  const source = readFileSync("src/compiler.ts", "utf8")
  for (const command of ["check", "build"]) {
    const diagnostic = "EDITED_" + command
    writeFileSync(join(checkout,"src/compiler.ts"), source.replace("STACK1001", diagnostic))
    const result = spawnSync(process.execPath, ["bin/stackvibe.mjs", command, "bad.stack"], {cwd:checkout, encoding:"utf8"})
    assert.equal(result.status, 1, result.stdout + result.stderr)
    assert.ok(result.stderr.includes(diagnostic), result.stdout + result.stderr)
  }
} finally { rmSync(checkout, {recursive:true, force:true}) }
