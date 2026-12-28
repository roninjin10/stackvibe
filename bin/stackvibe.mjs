#!/usr/bin/env node
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, unlinkSync } from "node:fs"
import { join, resolve, dirname, relative, sep, basename, extname } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { decode, encode } from "@jridgewell/sourcemap-codec"

let compiler
const root = fileURLToPath(new URL("../", import.meta.url))
const [command, input, ...extra] = process.argv.slice(2)
const tool = name => join(root, "node_modules/.bin", name)
function run(bin, args, options = {}) {
  const result = spawnSync(bin, args, { stdio: "inherit", cwd: root, ...options })
  if (result.error) throw result.error
  if (result.status !== 0) throw Object.assign(new Error("Command failed: " + basename(bin)), { exitCode: result.status || 1 })
}
function read(file) {
  if (!file || extname(file) !== ".stack") throw Error("Expected a .stack file")
  const result = compiler.lower({ fileName: file, source: readFileSync(file, "utf8") })
  if (result.diagnostics.length) throw Error(result.diagnostics.map(d => `${file}(${d.line},${d.column}): ${d.code} ${d.message}`).join("\n"))
  return result
}
function mapSlice(path, lowered, source, segments) {
  if (!existsSync(path)) return
  const map = JSON.parse(readFileSync(path, "utf8"))
  const index = map.sources.findIndex(name => resolve(dirname(path), map.sourceRoot || ".", name) === lowered)
  if (index < 0) return
  const lines = decode(map.mappings)
  for (const line of lines) for (const segment of line) {
    if (segment.length >= 4 && segment[1] === index)
      segment[3] = compiler.sourceColumn(segments, segment[2]+1, segment[3]+1)-1
  }
  map.sources[index] = relative(resolve(dirname(path), map.sourceRoot || "."), source).split(sep).join("/")
  if (map.sourcesContent) map.sourcesContent[index] = readFileSync(source, "utf8")
  map.mappings = encode(lines)
  writeFileSync(path, JSON.stringify(map))
}
function compile(file, emit) {
  const name = resolve(file), result = read(name)
  const dir = resolve(".stackvibe")
  mkdirSync(dir, { recursive: true })
  // Ctrl-C also stops the compiler in our process group. Outlive it so that finally
  // can remove the generated files.
  const onInterrupt = () => {}
  process.on("SIGINT", onInterrupt)
  const tmp = mkdtempSync(join(dir, "check-"))
  const lowered = name + ".vibe"
  let created = false
  try {
    // A sibling keeps relative imports and node module resolution in their source context.
    writeFileSync(lowered, result.code, { flag: "wx" }); created = true
    const out = join(dir, "build")
    const cfg = join(tmp, "tsconfig.json")
    const project = resolve("tsconfig.json")
    const localConfig = existsSync(project)
    writeFileSync(cfg, JSON.stringify({ extends: localConfig ? project : join(root, "tsconfig.json"),
      compilerOptions: { ...(localConfig ? {} : { types: [] }), noEmit: !emit, rootDir: process.cwd(), outDir: out }, include: [], files: [lowered],
      vibe: { sidecarDir: join(tmp, "decl") } }))
    const check = spawnSync(tool("vibe"), ["-p",cfg], { encoding: "utf8" })
    if (check.error) throw check.error
    if (check.signal === "SIGINT") throw Object.assign(Error("Interrupted"), { exitCode: 130 })
    const outText = (check.stdout + check.stderr).replace(/^(.+?)\((\d+),(\d+)\)/gm, (all, path, l, c) =>
      resolve(path) === lowered ? `${file}(${l},${compiler.sourceColumn(result.segments, Number(l), Number(c))})` : all)
    if (outText) process.stderr.write(outText)
    if (check.status !== 0) throw Error("Slice did not compile")
    if (emit) {
      const file = join(out, relative(process.cwd(),name))
      for (const suffix of [".js.map",".d.ts.map"]) mapSlice(file+suffix,lowered,name,result.segments)
      console.log(relative(process.cwd(), out))
    }
  } finally {
    if (created) unlinkSync(lowered)
    rmSync(tmp, { recursive: true, force: true })
    process.off("SIGINT", onInterrupt)
  }
}
function build() {
  run(tool("vibe"), ["-p","."])
  run(tool("tsc"), ["-p","app-ts-baseline"])
  for (const file of ["milestones","tracker"]) compile(join(root, "examples/"+file+".stack"), true)
}
try {
  if (extra.length || (input && !["lower","check","build"].includes(command))) throw Error("Unexpected arguments")
  if (["check", "build", "lower"].includes(command)) {
    // Refresh the checkout before importing ESM. Linked consumers use the
    // prepared toolkit without writing back to the install directory.
    const checkout = !input || process.cwd() === resolve(root)
    if (checkout && command !== "lower" && existsSync(join(root, "src/tsconfig.json")))
      run(tool("tsc"), ["-p", "src"])
    compiler = await import("../dist/toolkit/compiler.js")
  }
  switch (command) {
    case "lower": process.stdout.write(read(input).code); break
    case "check":
      if (input) compile(input, false)
      else {
        run(tool("vibe"), ["--noEmit","-p","."])
        run(tool("tsc"), ["--noEmit","-p","app-ts-baseline"])
        for (const file of ["milestones","tracker"]) compile(join(root, "examples/"+file+".stack"), false)
      }
      break
    case "build": if (input) compile(input,true); else build(); break
    case "openapi": {
      run(tool("vibe"), ["-p","."])
      const { openapi } = await import(pathToFileURL(join(root,"dist/app-vibe/tracker.js")))
      console.log(JSON.stringify(openapi,null,2)); break
    }
    case "dev": run(tool("vibe"), ["-p","."]); run(process.execPath,["dist/app-vibe/server.js"]); break
    case "bench": run(process.execPath, ["scripts/bench.mjs"]); break
    case "prompt": process.stdout.write(readFileSync(join(root,"SKILL.md"))); break
    default: throw Error("Usage: stackvibe lower FILE | check [FILE] | build [FILE] | openapi | dev | bench | prompt")
  }
} catch (err) { console.error(err.message); process.exitCode = err.exitCode ?? 1 }
