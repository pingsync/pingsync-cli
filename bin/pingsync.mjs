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

Options:
  --code       Ten-minute setup code from PingSync
  --base-url   PingSync origin (defaults to https://app.pingsync.com)
  --settings   Override the Claude settings path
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

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return help();
  if (args[0] !== "connect" || args[1] !== "claude") {
    help();
    throw new Error("Only 'connect claude' is currently available.");
  }
  const code = valueAfter(args, "--code");
  if (!code) throw new Error("Missing --code. Generate one from Connections → Claude Code in PingSync.");
  const baseUrl = (valueAfter(args, "--base-url") || process.env.PINGSYNC_URL || "https://app.pingsync.com").replace(/\/$/, "");
  const settingsPath = valueAfter(args, "--settings") || path.join(os.homedir(), ".claude", "settings.json");

  process.stdout.write("Pairing this device with PingSync…\n");
  const response = await fetch(`${baseUrl}/api/device/pair`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, provider: "claude-code" }),
    signal: AbortSignal.timeout(20_000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `PingSync returned HTTP ${response.status}`);

  await fs.mkdir(path.dirname(settingsPath), { recursive: true, mode: 0o700 });
  let settings = {};
  try {
    settings = JSON.parse(await fs.readFile(settingsPath, "utf8"));
    await fs.copyFile(settingsPath, `${settingsPath}.pingsync-backup`);
  } catch (error) {
    if (error?.code !== "ENOENT") throw new Error(`Could not read ${settingsPath}: ${error.message}`);
  }
  mergeClaudeHook(settings, result.hookUrl, result.token);
  await fs.writeFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
  await fs.chmod(settingsPath, 0o600).catch(() => undefined);

  process.stdout.write(`Connected Claude Code to PingSync.\nSettings: ${settingsPath}\nRestart Claude Code to load the connection.\n`);
}

main().catch((error) => {
  process.stderr.write(`PingSync setup failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
