# PingSync CLI

The CLI pairs a local Claude Code installation with PingSync using a short-lived, single-use setup code. It exchanges the code for a provider-scoped device token and safely merges the native HTTP hook into the user's Claude settings.

```shell
npx --yes @pingsync/cli@latest connect claude --code PS-XXXX-XXXX-XXXX --base-url https://app.pingsync.com
```

The resulting `~/.claude/settings.json` is restricted to the current user. The permanent token never appears in shell history or CLI output.

## Requirements

- Node.js 20 or newer
- A one-time setup code generated from **Connections → Claude Code** in PingSync

## What it changes

The CLI preserves unrelated Claude hooks, backs up an existing settings file to `settings.json.pingsync-backup`, and installs the PingSync `AskUserQuestion` HTTP hook. The setup code expires after ten minutes and can only be exchanged once.

## Development

```shell
npm test
node bin/pingsync.mjs --help
```

## Security

Please report security issues privately to `security@pingsync.com`. Do not open a public issue for a suspected vulnerability.
