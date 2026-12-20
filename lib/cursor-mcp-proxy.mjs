#!/usr/bin/env node

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

function valueAfter(args, flag) {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

async function main() {
  const configPath = valueAfter(process.argv, "--config")
    || process.env.PINGSYNC_CURSOR_CONFIG
    || path.join(os.homedir(), ".pingsync", "cursor.json");
  const config = JSON.parse(await fs.readFile(configPath, "utf8"));
  if (!config.mcpUrl || !config.token) throw new Error("the Cursor credential is incomplete");

  let sessionId;
  const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of input) {
    if (!line.trim()) continue;
    let message;
    try {
      message = JSON.parse(line);
      const response = await fetch(config.mcpUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.token}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
        },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(590_000),
      });
      const nextSessionId = response.headers.get("mcp-session-id");
      if (nextSessionId) sessionId = nextSessionId;
      if (response.status === 202 || response.status === 204) continue;
      const body = await response.text();
      if (!response.ok) throw new Error(`PingSync returned HTTP ${response.status}${body ? `: ${body}` : ""}`);
      if (body) process.stdout.write(`${body.trim()}\n`);
    } catch (error) {
      process.stdout.write(`${JSON.stringify({
        jsonrpc: "2.0",
        id: message?.id ?? null,
        error: { code: -32000, message: `PingSync MCP adapter failed: ${error instanceof Error ? error.message : String(error)}` },
      })}\n`);
    }
  }
}

main().catch((error) => {
  process.stderr.write(`PingSync Cursor adapter failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
