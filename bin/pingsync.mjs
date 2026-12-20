#!/usr/bin/env node

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

function valueAfter(args, flag) {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

function help() {
  process.stdout.write(`PingSync CLI

Usage:
  pingsync connect claude --code PS-XXXX-XXXX-XXXX [--base-url URL]
  pingsync connect codex  --code PS-XXXX-XXXX-XXXX [--base-url URL]
  pingsync connect cursor --code PS-XXXX-XXXX-XXXX [--base-url URL]

Options:
  --code       Ten-minute setup code from PingSync
  --base-url   PingSync origin (defaults to https://app.pingsync.com)
  --settings   Override the agent settings path
  --data-dir   Override the PingSync private data directory
  --help       Show this help
`);
}

function mergeClaudeHook(settings, hookUrl, token) {
  settings.hooks ||= {};
  settings.hooks.PreToolUse ||= [];
  const groups = settings.hooks.PreToolUse;
  let group = groups.find((entry) => entry?.matcher === "AskUserQuestion");
  if (!group) {
    group = { matcher: "AskUserQuestion", hooks: [] };
    groups.push(group);
  }
  group.hooks = (Array.isArray(group.hooks) ? group.hooks : []).filter((hook) => {
    if (hook?.type !== "http" || typeof hook.url !== "string") return true;
    try { return new URL(hook.url).pathname !== "/api/hooks/claude/question"; }
    catch { return true; }
  });
  group.hooks.push({
    type: "http",
    url: hookUrl,
    timeout: 600,
    onFailure: "block",
    headers: { Authorization: `Bearer ${token}` },
  });
  return settings;
}

function mergeCodexHook(settings, hookPath, configPath) {
  settings.hooks ||= {};
  settings.hooks.PreToolUse ||= [];
  const groups = settings.hooks.PreToolUse;
  let group = groups.find((entry) => entry?.matcher === "^request_user_input$");
  if (!group) {
    group = { matcher: "^request_user_input$", hooks: [] };
    groups.push(group);
  }
  group.hooks = (Array.isArray(group.hooks) ? group.hooks : []).filter((hook) =>
    !(hook?.type === "command" && typeof hook.command === "string" && hook.command.includes("codex-question.mjs")),
  );
  const command = `node '${hookPath.replaceAll("'", "'\\''")}' --config '${configPath.replaceAll("'", "'\\''")}'`;
  const commandWindows = `node "${hookPath.replaceAll('"', '\\"')}" --config "${configPath.replaceAll('"', '\\"')}"`;
  group.hooks.push({
    type: "command",
    command,
    commandWindows,
    timeout: 600,
    statusMessage: "Calling you through PingSync",
  });
  return settings;
}

function mergeCursorMcp(settings, proxyPath, configPath) {
  settings.mcpServers ||= {};
  settings.mcpServers.pingsync = {
    command: process.execPath,
    args: [proxyPath, "--config", configPath],
  };
  return settings;
}

async function readSettings(settingsPath) {
  await fs.mkdir(path.dirname(settingsPath), { recursive: true, mode: 0o700 });
  try {
    const settings = JSON.parse(await fs.readFile(settingsPath, "utf8"));
    await fs.copyFile(settingsPath, `${settingsPath}.pingsync-backup`);
    return settings;
  } catch (error) {
    if (error?.code === "ENOENT") return {};
    throw new Error(`Could not read ${settingsPath}: ${error.message}`);
  }
}

async function writePrivateJson(filePath, value) {
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await fs.chmod(filePath, 0o600).catch(() => undefined);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return help();
  const agent = args[1];
  if (args[0] !== "connect" || !["claude", "codex", "cursor"].includes(agent)) {
    help();
    throw new Error("Use 'connect claude', 'connect codex', or 'connect cursor'.");
  }
  const code = valueAfter(args, "--code");
  const agentName = agent === "claude" ? "Claude Code" : agent === "codex" ? "Codex" : "Cursor";
  if (!code) throw new Error(`Missing --code. Generate one from Connections → ${agentName} in PingSync.`);
  const baseUrl = (valueAfter(args, "--base-url") || process.env.PINGSYNC_URL || "https://app.pingsync.com").replace(/\/$/, "");
  const provider = agent === "claude" ? "claude-code" : agent;
  const settingsPath = valueAfter(args, "--settings") || path.join(
    agent === "cursor" ? process.cwd() : os.homedir(),
    agent === "codex" ? ".codex" : agent === "cursor" ? ".cursor" : ".claude",
    agent === "codex" ? "hooks.json" : agent === "cursor" ? "mcp.json" : "settings.json",
  );

  process.stdout.write("Pairing this device with PingSync…\n");
  const response = await fetch(`${baseUrl}/api/device/pair`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, provider }),
    signal: AbortSignal.timeout(20_000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `PingSync returned HTTP ${response.status}`);

  const settings = await readSettings(settingsPath);
  if (agent === "claude") {
    mergeClaudeHook(settings, result.hookUrl, result.token);
    await writePrivateJson(settingsPath, settings);
    process.stdout.write(`Connected Claude Code to PingSync.\nSettings: ${settingsPath}\nRestart Claude Code to load the connection.\n`);
    return;
  }

  if (agent === "cursor") {
    if (!result.mcpUrl) throw new Error("PingSync did not return a Cursor MCP URL.");
    const mcpUrl = new URL(result.mcpUrl);
    if (mcpUrl.pathname !== "/api/mcp/cursor" || !["https:", "http:"].includes(mcpUrl.protocol)) {
      throw new Error("PingSync returned an invalid Cursor MCP URL.");
    }
    if (mcpUrl.protocol === "http:" && !["localhost", "127.0.0.1", "::1"].includes(mcpUrl.hostname)) {
      throw new Error("PingSync returned an insecure Cursor MCP URL.");
    }
    const pingsyncDir = valueAfter(args, "--data-dir") || path.join(os.homedir(), ".pingsync");
    const mcpDir = path.join(pingsyncDir, "mcp");
    const configPath = path.join(pingsyncDir, "cursor.json");
    const proxyPath = path.join(mcpDir, "cursor-mcp-proxy.mjs");
    await fs.mkdir(mcpDir, { recursive: true, mode: 0o700 });
    await writePrivateJson(configPath, { mcpUrl: mcpUrl.toString(), token: result.token });
    await fs.copyFile(new URL("../lib/cursor-mcp-proxy.mjs", import.meta.url), proxyPath);
    await fs.chmod(proxyPath, 0o700).catch(() => undefined);
    mergeCursorMcp(settings, proxyPath, configPath);
    await writePrivateJson(settingsPath, settings);
    process.stdout.write(`Connected Cursor to PingSync for this project.\nProject MCP config: ${settingsPath}\nPrivate credential: ${configPath}\nRestart Cursor, open Settings → MCP, and approve the project-level PingSync server.\n`);
    return;
  }

  const pingsyncDir = valueAfter(args, "--data-dir") || path.join(os.homedir(), ".pingsync");
  const hooksDir = path.join(pingsyncDir, "hooks");
  const configPath = path.join(pingsyncDir, "codex.json");
  const hookPath = path.join(hooksDir, "codex-question.mjs");
  await fs.mkdir(hooksDir, { recursive: true, mode: 0o700 });
  await writePrivateJson(configPath, { hookUrl: result.hookUrl, token: result.token });
  await fs.copyFile(new URL("../lib/codex-question.mjs", import.meta.url), hookPath);
  await fs.chmod(hookPath, 0o700).catch(() => undefined);
  mergeCodexHook(settings, hookPath, configPath);
  await writePrivateJson(settingsPath, settings);

  process.stdout.write(`Connected Codex to PingSync.\nHooks: ${settingsPath}\nRestart Codex. In the desktop app, open Settings → Hooks; in the CLI, open /hooks. Trust the PingSync hook.\n`);
}

main().catch((error) => {
  process.stderr.write(`PingSync setup failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
