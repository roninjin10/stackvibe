import assert from "node:assert/strict"
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { join } from "node:path"
import { lower, sourceColumn } from "../src/compiler.ts"
const source = readFileSync("examples/milestones.stack","utf8").replaceAll("\n","\r\n")
const out = lower({ fileName: "slice.stack", source })
assert.deepEqual(out.diagnostics,[])
assert.equal(out.code.split("\r\n").length,source.split("\r\n").length)
for (const s of out.segments) {
  const take = (text,p) => text.split("\n")[p.line-1].slice(p.column-1,p.column-1+p.length)
  assert.equal(take(source,s.source),take(out.code,s.lowered))
  assert.equal(sourceColumn(out.segments,s.lowered.line,s.lowered.column),s.source.column)
}
const untouched = "/*\nid Fake\n*/\nconst s = `\nrecord Text {\n${1}\nid StillText\n`\nconst id = 3"
assert.equal(lower({fileName:"a",source:untouched}).code,untouched)
assert.equal(lower({fileName:"a",source:"id Bad = number"}).diagnostics[0].code,"STACK1001")
assert.equal(sourceColumn(lower({fileName:"a",source:"const x = 1"}).segments,1,12),12)
const record = "  record A { readonly x: string }"
const declared = lower({fileName:"a",source:record})
assert.equal(sourceColumn(declared.segments,1,declared.code.length+1),record.length+1)
assert.equal(sourceColumn(declared.segments,1,3),1)
const id = lower({fileName:"a",source:"id Key"})
assert.equal(sourceColumn(id.segments,1,id.code.indexOf(" =")+1),1)
assert.equal(sourceColumn(id.segments,1,id.code.length+1),7)

// The generated brand suffix sits between the identifier and its trailing comment.
const commented = lower({fileName:"a",source:"id A //x"})
assert.deepEqual(commented.diagnostics,[])
assert.equal(commented.code,"export schema A = brand string //x")
for (const [column,expected] of [
  [14,1], // generated prefix, just before the identifier
  [15,4], // identifier
  [16,1], // first column of the generated suffix
  [30,1], // last column of the generated suffix
  [31,5], // space before the comment
  [32,6], // comment start
  [34,8], // last comment character
  [35,9]  // end of line
]) assert.equal(sourceColumn(commented.segments,1,column),expected,"lowered column " + column)

// Declaration-like lines inside nested braces are not top-level declarations.
const nested = "function scope() {\n  if (true) {\n    id Inner\n    record Row { x: string }\n  }\n}\n"
const nestedOut = lower({fileName:"a",source:nested + "id Outer"})
assert.deepEqual(nestedOut.diagnostics,[])
assert.equal(nestedOut.code,nested + "export schema Outer = brand string")
assert.equal(sourceColumn(nestedOut.segments,3,5),5)
assert.equal(sourceColumn(nestedOut.segments,7,15),4)
const dir = mkdtempSync("./.stack-test-")
try {
  const file = join(dir,"broken.stack")
  writeFileSync(file,"id ProjectId\nquery read(id: ProjectId) { return id.missing() }\n")
  const proc = spawnSync(process.execPath,["bin/stackvibe.mjs","check",file],{ encoding:"utf8" })
  assert.notEqual(proc.status,0)
  assert.match(proc.stderr,/broken\.stack\(2,\d+\): error TS2339/)
} finally { rmSync(dir,{recursive:true,force:true}) }
console.log("Dialect lowering, segments, CRLF, template trivia and mapped compiler diagnostics passed")

const tracker = readFileSync("examples/tracker.stack","utf8")
const core = readFileSync("app-vibe/tracker.vibe","utf8")
assert.equal(lower({fileName:"examples/tracker.stack",source:tracker}).code,core)

for (const expression of ["query instanceof (Function)", "query in (table)", "query as (X)", "query satisfies (X)"]) {
  const source = "const query = () => 1;\n" + expression
  const result = lower({fileName:"expression.stack",source})
  assert.deepEqual(result.diagnostics, [])
  assert.equal(result.code, source)
}

for (const first of [
  'const s = "prefix" + /[}]/.source',
  'const negated = typeof /[}]/',
  'const ok = n * /[}]/.source.length',
  'if (ready) /[}]/.test(text)',
  'export schema KeyText = brand string where /[}]/'
]) {
  const result = lower({fileName:"regex.stack",source:first + "\nid Key"})
  assert.deepEqual(result.diagnostics, [])
  assert.equal(result.code, first + "\nexport schema Key = brand string")
  assert.equal(sourceColumn(result.segments, 2, 15), 4)
}

const withRegex = "const brace = /[}]/\nid StillTopLevel\n"
assert.equal(lower({fileName:"regex.stack",source:withRegex}).code,"const brace = /[}]/\nexport schema StillTopLevel = brand string\n")

// A regex beginning with '=' starts as a slash-equals token. Delimiters inside
// the pattern must not hide the next declaration or change its source map.
for (const bracket of "()[]{}") {
  for (const newline of ["\n","\r\n"]) {
    const pattern = "/=\\" + bracket + "/"
    const declaration = "id StillVisible"
    const first = "const pattern = " + pattern
    const input = first + newline + declaration
    const result = lower({fileName:"pattern.stack",source:input})
    assert.deepEqual(result.diagnostics,[])
    const lowered = "export schema StillVisible = brand string"
    assert.equal(result.code,first + newline + lowered,input)
    assert.equal(sourceColumn(result.segments,2,lowered.indexOf("StillVisible")+1),4)
  }
}
const division = "let n = 12\nn /= (6 / 2)\nid Next"
assert.equal(lower({fileName:"division.stack",source:division}).code,
  "let n = 12\nn /= (6 / 2)\nexport schema Next = brand string")

// Check every generated column against the proved id layout.
await import("./columns.mjs")
