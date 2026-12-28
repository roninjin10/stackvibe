import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

const bin = "bin/stackvibe.mjs";
const cli = (...args) => execFileSync(process.execPath, [bin, ...args], { encoding: "utf8" });

test("Docs: Running `stackvibe prompt` prints the agent guide from SKILL.md.", () => {
  assert.equal(cli("prompt"), readFileSync("SKILL.md", "utf8"));
});

test("Docs: Lowering the milestones slice exports a branded string ID and both operations as Effect functions.", () => {
  const code = cli("lower", "examples/milestones.stack");
  assert.match(code, /^export schema MilestoneId = brand string$/m);
  assert.match(code, /^export effect function findMilestone\(id: MilestoneId\)/m);
  assert.match(code, /^export effect function createMilestone\(input: Milestone\)/m);
  assert.match(code, /^export api ReleaseApi /m);
});
