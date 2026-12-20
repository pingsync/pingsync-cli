import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const execFileAsync = promisify(execFile);

function runWithInput(file, args, input, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [file, ...args], { env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve({ stdout, stderr }) : reject(new Error(`Hook exited ${code}: ${stderr}`)));
    child.stdin.end(input);
  });
}

test("prints setup help for supported agents", async () => {
  const { stdout, stderr } = await execFileAsync(
    process.execPath,
    [fileURLToPath(new URL("../bin/pingsync.mjs", import.meta.url)), "--help"],
  );

  assert.equal(stderr, "");
  assert.match(stdout, /pingsync connect claude/);
  assert.match(stdout, /pingsync connect codex/);
  assert.match(stdout, /--code/);
});

test("Codex hook falls back to the local question when it is not configured", async () => {
  const { stdout, stderr } = await runWithInput(
    fileURLToPath(new URL("../lib/codex-question.mjs", import.meta.url)),
    ["--config", "/path/that/does/not/exist"],
    JSON.stringify({ hook_event_name: "PreToolUse" }),
    process.env,
  );

  assert.equal(stderr, "");
  assert.match(JSON.parse(stdout).systemMessage, /local Codex question/);
});
