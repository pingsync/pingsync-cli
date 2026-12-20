# PingSync CLI

The CLI pairs local Claude Code, OpenAI Codex, and Cursor installations with PingSync using a short-lived, single-use setup code. It exchanges the code for a provider-scoped device token and safely merges the agent's native configuration.

```shell
npx --yes @pingsync/cli@latest connect claude --code PS-XXXX-XXXX-XXXX --base-url https://app.pingsync.com
npx --yes @pingsync/cli@latest connect codex  --code PS-XXXX-XXXX-XXXX --base-url https://app.pingsync.com
npx --yes @pingsync/cli@latest connect cursor --code PS-XXXX-XXXX-XXXX --base-url https://app.pingsync.com
```

Generated settings and credentials are restricted to the current user. The permanent token never appears in shell history or CLI output.

## Requirements

- Node.js 20 or newer
- A current local Codex release with lifecycle hooks enabled for Codex integration
- A one-time setup code generated from the relevant PingSync connection page

## What it changes

For Claude Code, the CLI preserves unrelated hooks, backs up an existing settings file, and installs the PingSync `AskUserQuestion` HTTP hook.

For Codex, it stores the provider-scoped token in `~/.pingsync/codex.json`, installs a command adapter under `~/.pingsync/hooks`, and merges a `request_user_input` lifecycle hook into `~/.codex/hooks.json`. Codex requires you to review and trust a new or changed non-managed hook through `/hooks` before it runs.

For Cursor, run the command from the project root. It preserves existing project MCP servers, installs an owner-only local stdio adapter and credential under `~/.pingsync`, and adds a command-based entry to `<project>/.cursor/mcp.json`. The project configuration contains neither the PingSync remote domain nor its token, so it works with organization-managed remote-domain allowlists. Cursor exposes the `ask_user_by_phone` tool to ordinary long-running agent sessions.

The setup code expires after ten minutes and can only be exchanged once.

## Development

```shell
npm test
node bin/pingsync.mjs --help
```

## Security

Please report security issues privately to `security@pingsync.com`. Do not open a public issue for a suspected vulnerability.
