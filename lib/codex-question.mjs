#!/usr/bin/env node

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

async function readStdin() {
  let value = "";
  for await (const chunk of process.stdin) value += chunk;
  return JSON.parse(value);
}

function fallback(reason) {
  process.stdout.write(`${JSON.stringify({
    systemMessage: `PingSync could not complete the phone decision (${reason}). Showing the local Codex question instead.`,
  })}\n`);
}

async function main() {
  const configFlag = process.argv.indexOf("--config");
  const configPath = (configFlag >= 0 ? process.argv[configFlag + 1] : undefined)
    || process.env.PINGSYNC_CODEX_CONFIG
    || path.join(os.homedir(), ".pingsync", "codex.json");
  const [input, configText] = await Promise.all([
    readStdin(),
    fs.readFile(configPath, "utf8"),
  ]);
  const config = JSON.parse(configText);
  if (!config.hookUrl || !config.token) throw new Error("the Codex credential is incomplete");

  const response = await fetch(config.hookUrl, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(590_000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error || `PingSync returned HTTP ${response.status}`);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

main().catch((error) => {
  fallback(error instanceof Error ? error.message : String(error));
});
