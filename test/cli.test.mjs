import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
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
  assert.match(stdout, /pingsync connect cursor/);
  assert.match(stdout, /--code/);
});

test("Cursor setup preserves existing MCP servers and installs PingSync", async (t) => {
  const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "pingsync-cursor-test-"));
  t.after(() => fs.rm(temporaryDirectory, { recursive: true, force: true }));
  const settingsPath = path.join(temporaryDirectory, "mcp.json");
  await fs.writeFile(settingsPath, JSON.stringify({ mcpServers: { existing: { command: "existing-server" } } }));

  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      assert.deepEqual(JSON.parse(body), { code: "PS-TEST-TEST-TEST", provider: "cursor" });
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({
        token: "psd_test_token",
        provider: "cursor",
        mcpUrl: "https://app.pingsync.com/api/mcp/cursor",
      }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  assert.ok(address && typeof address === "object");

  const { stdout } = await execFileAsync(process.execPath, [
    fileURLToPath(new URL("../bin/pingsync.mjs", import.meta.url)),
    "connect", "cursor",
    "--code", "PS-TEST-TEST-TEST",
    "--base-url", `http://127.0.0.1:${address.port}`,
    "--settings", settingsPath,
  ]);

  const settings = JSON.parse(await fs.readFile(settingsPath, "utf8"));
  assert.deepEqual(settings.mcpServers.existing, { command: "existing-server" });
  assert.deepEqual(settings.mcpServers.pingsync, {
    type: "http",
    url: "https://app.pingsync.com/api/mcp/cursor",
    headers: { Authorization: "Bearer psd_test_token" },
  });
  assert.match(stdout, /Connected Cursor to PingSync/);
  assert.equal((await fs.stat(settingsPath)).mode & 0o777, 0o600);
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
