import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const execFileAsync = promisify(execFile);

test("prints CLI help without contacting PingSync", async () => {
  const { stdout, stderr } = await execFileAsync(
    process.execPath,
    [fileURLToPath(new URL("../bin/pingsync.mjs", import.meta.url)), "--help"],
  );

  assert.equal(stderr, "");
  assert.match(stdout, /pingsync connect claude/);
  assert.match(stdout, /--code/);
});
