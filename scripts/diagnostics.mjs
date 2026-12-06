import { spawnSync } from "node:child_process"
import assert from "node:assert/strict"
import { readFileSync, writeFileSync, mkdtempSync, rmSync, mkdirSync } from "node:fs"
import { join, resolve } from "node:path"

export function diagnostics() {
  const fixtures = resolve("test/fixtures")
  const cases = JSON.parse(readFileSync(join(fixtures,"cases.json"),"utf8"))
  const model = readFileSync(join(fixtures,"model.vibe"),"utf8")
  mkdirSync(".stackvibe",{recursive:true})
  const dir = mkdtempSync(resolve(".stackvibe/diagnostics-"))
  try {
    for (const mode of ["vibe","ts"]) {
      const inputs = cases.map(c => {
        if (mode === "ts") return join(fixtures,c.id+".ts")
        const path = join(dir,c.id+".vibe")
        writeFileSync(path, model + "\n" + readFileSync(join(fixtures,c.id+".vibe"),"utf8")); return path
      })
      for (const [i,c] of cases.entries()) {
        const cfg = join(dir,"tsconfig.json")
        writeFileSync(cfg,JSON.stringify({extends:resolve("tsconfig.json"),compilerOptions:{noEmit:true},
          files:[inputs[i]],include:[],vibe:{sidecarDir:join(dir,"types")}}))
        const bin = mode === "ts" ? "tsc" : "vibe"
        const result = spawnSync(resolve("node_modules/.bin",bin),["--noEmit","--pretty","false","-p",cfg],{encoding:"utf8"})
        if (result.error) throw result.error
        const output = result.stdout+result.stderr
        const messages = [...output.matchAll(/^(.+?)\(\d+,\d+\): error ((?:EK|TS)\d+):/gm)]
        const expected = c[mode]
        if (expected === null) assert.equal(result.status,0,output)
        else {
          assert.ok(result.status > 0,c.id + " unexpectedly passed " + mode)
          assert.ok(messages.some(m => resolve(m[1]) === inputs[i] && m[2] === expected), c.id+" expected "+expected+"\n"+output)
          assert.ok(messages.every(m => resolve(m[1]) === inputs[i]),output)
        }
        c[mode] = [...new Set(messages.map(m=>m[2]))].join(", ") || "passes"
        console.log(c.id,bin,c[mode])
      }
    }
    return cases
  } finally { rmSync(dir,{recursive:true,force:true}) }
}
if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) diagnostics()
