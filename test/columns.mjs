import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { init } from "z3-solver"
import { lower, sourceColumn } from "../src/compiler.ts"

const breaks = ["\n", "\r\n", "\r", "\u2028", "\u2029"]
for (const separator of breaks) {
  const source = ["const x = 1", "id Key", "  id Invalid = 1"].join(separator)
  const result = lower({ fileName: "lines.stack", source })
  assert.equal(result.code, source.replace("id Key", "export schema Key = brand string"))
  assert.deepEqual(result.diagnostics.map(d => [d.code, d.line, d.column]), [["STACK1001", 3, 3]])
}

// Construct the file line by line, independently of the lowerer's tokenizer.
// The first declaration-looking line belongs to a template and must stay intact.
const indentation = new Set()
const tails = new Set()
function sample(seed) {
  let state = Math.imul(seed, 0x9e3779b1) >>> 0
  const pick = values => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return values[Math.floor(state / 2 ** 32 * values.length)]
  }
  const indent = pick(["", " ", "\t", "   ", "\t "])
  const space = pick([" ", "\t", "  ", "\t  "])
  const name = pick(["T", "$Key", "ProjectId", "_issue42"])
  const tail = pick(["", "", " ", " // 🪴", "\t// e\u0301", " // 𐐷"])
  indentation.add(indent.length)
  tails.add(tail.length === 0)
  const prefix = "const text = `" + pick(breaks) + "id Hidden" + pick(breaks) + "`" + pick(breaks)
  const ending = pick(["", ...breaks])
  const source = prefix + indent + "id" + space + name + tail + ending
  const expected = indent + "export schema" + space + name + " = brand string" + tail
  const result = lower({ fileName: "mixed.stack", source })
  assert.deepEqual(result.diagnostics, [])
  assert.equal(result.code, prefix + expected + ending)
  const args = [indent, space, name, tail].map(x => x.length).join(" ")
  const checks = []
  for (let x = 0; x <= expected.length; x++) {
    const actual = sourceColumn(result.segments, 4, x + 1) - 1
    checks.push("(= (project " + args + " " + x + ") " + actual + ")")
  }
  return "(push)\n(assert (and " + checks.join(" ") + "))\n(check-sat)\n(pop)"
}

const replay = process.env.STACKVIBE_SEED
const seeds = replay === undefined ? Array.from({ length: 512 }, (_, i) => i + 1) : [Number(replay)]
const { Z3, em } = await init()
const config = Z3.mk_config()
const context = Z3.mk_context(config)
Z3.del_config(config)
try {
  const run = async input => {
    // The 5.5.0 wrapper passes a transient ccall string to a worker thread.
    // Keep the entire UTF-8 expression alive until the worker resolves.
    const bytes = Buffer.from(input + "\0", "utf8")
    const ptr = em._malloc(bytes.length)
    assert.ok(ptr, "could not allocate the SMT-LIB input")
    try {
      em.HEAPU8.set(bytes, ptr)
      const output = await em.async_call(em._async_Z3_eval_smtlib2_string, context, ptr)
      const code = Z3.get_error_code(context)
      assert.equal(code, 0, Z3.get_error_msg(context, code))
      return output.trim().split(/\r?\n/)
    } finally {
      em._free(ptr)
    }
  }
  const model = readFileSync(new URL("../verify/id-columns.smt2", import.meta.url), "utf8")
  assert.deepEqual(await run(model), ["sat", "unsat"])
  // A seed already groups all of its source columns in a single assertion.
  // Submit one complete expression at a time to the WASM string bridge.
  for (const seed of seeds) {
    assert.ok(Number.isInteger(seed) && seed >= 1 && seed <= 0xffffffff)
    try {
      assert.deepEqual(await run(sample(seed)), ["sat"])
    } catch (cause) {
      throw new Error("STACKVIBE_SEED=" + seed + " node test/columns.mjs", { cause })
    }
  }
} finally {
  Z3.del_context(context)
}
if (replay === undefined) {
  assert.deepEqual(indentation, new Set([0, 1, 2, 3]))
  assert.equal(tails.size, 2, "include both empty and nonempty tails")
}
console.log("Verified id source columns for " + seeds.length + " mixed-line files")
