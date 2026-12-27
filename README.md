# opencode-discord

[![npm version](https://img.shields.io/npm/v/@yushi_61/opencode-discord-presence.svg)](https://www.npmjs.com/package/@yushi_61/opencode-discord-presence)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Codeberg](https://img.shields.io/badge/Codeberg-source-2185D0?logo=codeberg&logoColor=white)](https://codeberg.org/yushi_61/opencode-discord)

Display your current OpenCode session status in Discord Rich Presence. Show which AI agent you're using, the current model, prompt/file activity, and more.

**opencode-discord** is a dual V1/V2 plugin maintained independently at
[Codeberg](https://codeberg.org/yushi_61/opencode-discord). GitHub
([Yushi5058/opencode-discord](https://github.com/Yushi5058/opencode-discord)) is a
push mirror used for CI and npm releases. It is published as
[`@yushi_61/opencode-discord-presence`](https://www.npmjs.com/package/@yushi_61/opencode-discord-presence)
(package name kept for install compatibility). Previous work is credited in
[Credits](#credits).

<img width="293" height="119" alt="image" src="https://github.com/user-attachments/assets/879207e0-4759-477d-ba34-f79f927737bd" />


## Features

- **Real-time agent display** - Shows which AI agent (Claude, Prometheus, etc.) you're currently using
- **Model information** - Displays the active model (Claude Sonnet, GPT-4, etc.)
- **Project & branch context** - Shows the repository name and current git branch (detected from `.git`, no `git` binary needed)
- **Template engine** - Customize `details`, `state`, and image text with `{agent}`, `{file}`, `{project}`, `{branch}`, `{prompts}`, and more, including per-card overrides
- **Custom buttons & assets** - Up to two link buttons, custom file-type icons, and per-card artwork overrides
- **Explicit IPC path** - Override Discord IPC auto-discovery (native / Snap / Flatpak)
- **Discord elapsed timer** - Presence includes a Discord start timestamp so elapsed coding time appears in the client timer UI
- **Localization** - English (default) and Korean (`language: "ko"`), with correct particle selection for agent names
- **Idle detection** - Automatically shows when you're taking a break
- **Live File Spotlight** - Shows the file currently being edited, read, or diagnosed by the agent, with language-specific Discord icons
- **Task Mission Board** - Displays active todo progress with task labels and completion counts (e.g., "Implementing dark mode (2/5)") — **V1 only**: OpenCode V2 removed the `todowrite` tool this card is driven by
- **Diagnostics placeholder support** - Keeps the diagnostics display surface reserved for future/external integrations; current OpenCode plugin API v1 logs diagnostics events but does not expose counts (see [limitations](#limitations))
- **Smart rotation** - Critical states (errors, idle, all-done) pin; informational cards (file spotlight, mission board, session stats) rotate every 20 seconds by default
- **Session recap** - When a session ends, a recap card shows total prompts and files touched for 30 seconds
- **Auto-clear on exit (TUI / web / Desktop)** - Presence disappears within ~10 seconds of closing every OpenCode client, including OpenCode Desktop; tunable via `richPresence.autoClearSeconds` (0 disables)
- **Idle grace period** - Optionally wait `richPresence.idleAfterSeconds` before showing the idle card; new activity cancels it
- **Rate-limit aware** - Coalesces bursts and spaces updates to Discord's 5-per-20-seconds limit, so updates are not silently dropped

## Installation

One package supports both generations: **OpenCode V2** and **OpenCode V1**.

```bash
# Using bun
bun add @yushi_61/opencode-discord-presence

# Using npm
npm install @yushi_61/opencode-discord-presence

# Using pnpm
pnpm add @yushi_61/opencode-discord-presence
```

### OpenCode V2

V2 manages plugins itself:

```bash
opencode plugin add @yushi_61/opencode-discord-presence
```

Or pin it in `opencode.json(c)` — V2 uses the plural `plugins` key:

```jsonc
{
  "plugins": ["@yushi_61/opencode-discord-presence"]
}
```

### OpenCode V1

V1 uses the singular `plugin` key:

```json
{
  "plugin": ["@yushi_61/opencode-discord-presence"]
}
```

### How V2 support works

OpenCode V2 changed the plugin contract: the default export must be an
`{ id, setup }` definition and V1 hook objects are not executed at all. This
package ships a dual V1/V2 build from one source tree — `src/v2.ts` maps the V2
context, hooks, and events onto the existing presence engine, so the exact same
build works on both generations.

V2 differences worth knowing:

- V2 exposes no `client.app.log` equivalent; plugin diagnostics only appear with
  `OPENCODE_DISCORD_DEBUG=true`.
- V2 removed the `todowrite` tool, so the mission board / todo summary stays
  empty. Agent, model, file spotlight, idle, and recap rotation are unchanged.
- V2 renamed tool arguments (`path` instead of `filePath`) and tools
  (`shell`, `subagent`, `patch`); both naming schemes are handled.
- V2 loads a plugin once per project directory inside one server process. The
  adapter keeps a single shared presence engine with one Discord connection and
  exactly-once event handling, so parallel projects do not fight over the
  activity shown in Discord.
- V2 runs plugins inside the background *service*, which outlives the TUI.
  The plugin therefore auto-clears presence ~`autoClearSeconds` (default 8)
  after the last attached OpenCode client disconnects — i.e. within ~10s of
  quitting with Ctrl+C / Q — and restores it when you attach a client again.
  Detection uses procfs on Linux, `lsof` on macOS, and `netstat` on Windows;
  when the plugin does not run inside the server process (e.g. the V1 CLI), the
  watchdog is inert and presence persists until the service stops (the
  pre-0.8.2 behavior).
- **OpenCode Desktop** closes its window while the V2 background service
  (`opencode-cli serve --service`) keeps running if Desktop's **Keep running in
  the background** setting is enabled (Settings → General; enabled by default).
  The watchdog now counts only connections to the service's registered API port
  (from `service.json` / `service-local.json` / `serverUrl`) and excludes
  self-connections, so closing Desktop clears presence even when other plugins
  own auxiliary listeners. To make Desktop stop the background service on quit,
  turn off **Keep running in the background** in Desktop settings. The plugin
  does not terminate the OpenCode host process.

## Quick Start

Register the plugin in your `opencode.json`:

```json
{
  "plugin": ["@yushi_61/opencode-discord-presence"]
}
```

That's it! The plugin will automatically connect to Discord and display your session status.

> `opencode.json` only **registers** the plugin. All plugin settings live in `.discord-presence.json` or environment variables — see [Configuration](#configuration) below.
>
> On OpenCode V2 the key is `plugins` (plural) and package installs are managed with `opencode plugin add`.

## Configuration

Create a `.discord-presence.json` file in your project root (preferred) or home directory:

```json
{
  "enabled": true,
  "applicationId": "YOUR_DISCORD_APP_ID",
  "language": "ko",
  "richPresence": {
    "enableFileSpotlight": false,
    "enableMissionBoard": true,
    "rotationIntervalSeconds": 20,
    "mainAgentOnly": false,
    "autoClearSeconds": 8,
    "diagnostics": {
      "errorsOnly": true
    }
  }
}
```

> ⚠️ `enableFileSpotlight` is **off by default**: turning it on broadcasts the path of the file you're currently editing to anyone viewing your Discord profile. Only enable it if you're working on a public repo or don't mind that exposure.

Or use environment variables:

```bash
OPENCODE_DISCORD_ENABLED=true
OPENCODE_DISCORD_CLIENT_ID=YOUR_APP_ID
OPENCODE_DISCORD_LANGUAGE=ko
OPENCODE_DISCORD_DEBUG=true
```

### Configuration Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `enabled` | `boolean` | `true` | Enable or disable the plugin |
| `applicationId` | `string` | (built-in) | Custom Discord Application ID for your own branding |
| `language` | `string` | `"en"` | Display language (`"en"` or `"ko"`) |
| `debug` | `boolean` | `false` | Emit `[discord-presence]` lifecycle logs (connect / disconnect / failures). Off by default so nothing prints in your OpenCode console. |
| `richPresence.enableFileSpotlight` | `boolean` | `false` | Show the path of the file currently being edited/read. **Off by default for privacy** — Discord broadcasts your activity to anyone viewing your profile, so leaking working file paths can expose private repo internals. Enable explicitly if you're OK with that. |
| `richPresence.enableMissionBoard` | `boolean` | `true` | Show task mission board card |
| `richPresence.rotationIntervalSeconds` | `number` | `20` | How often informational cards rotate (10–60 seconds) |
| `richPresence.mainAgentOnly` | `boolean` | `false` | When `true`, only `chat.message` events from the **main** session (root, no `parentID`) update Discord presence; sub-agent / task sessions are filtered out so a background planner or explore agent does not flicker the user's profile. When `false`, every chat.message overwrites presence — last writer wins, but the orchestrator still tracks busy/idle across all sessions so the "idle" text appears only when every tracked session reports idle. |
| `richPresence.autoClearSeconds` | `number` | `8` | Seconds with **zero attached OpenCode clients** (TUI / web / desktop) before the Discord activity is cleared. Quitting the TUI closes its event-stream connection to the background service; this watchdog notices and clears presence ~this-many seconds later (plus a ≤2s poll interval) instead of leaving it stale forever. `0` disables. Uses procfs (Linux), `lsof` (macOS), or `netstat` (Windows); inert when the plugin does not run inside the server process. |
| `richPresence.idleAfterSeconds` | `number` | `0` | Delay before the idle card is shown after the last session goes idle. `0` shows it immediately; activity cancels a pending idle card. |
| `richPresence.templates` | `object` | `{}` | Field templates with `{variable}` placeholders and per-card `overrides` — see [Templates, buttons, assets, and IPC path](#templates-buttons-assets-and-ipc-path). |
| `richPresence.buttons` | `array` | Codeberg link | Up to two link buttons (`{ label, url }`). Empty array disables buttons. |
| `richPresence.assets.fileIcons` | `object` | `{}` | Extension/language → Discord asset key map. |
| `richPresence.assets.overrides` | `object` | `{}` | Card → large image key override. |
| `richPresence.ipcPath` | `string` | auto | Explicit Discord IPC path; auto-discovery covers native, Snap, and Flatpak. |
| `richPresence.diagnostics.errorsOnly` | `boolean` | `true` | Reserved for future/external diagnostics integrations; inactive with current OpenCode plugin API v1 |

For backward compatibility, the parser also accepts `discordPresence.applicationId`, but new configs should use the top-level `applicationId` shown above.

### Templates, buttons, assets, and IPC path

Every activity field can be rendered from a template. Unknown variables render
as an empty string, and dangling `•` separators are dropped, so templates stay
clean outside a git repository:

```json
{
  "richPresence": {
    "templates": {
      "details": "{agent} on {project}",
      "state": "{branch} • {file}",
      "overrides": {
        "idle": { "details": "{agent} is away", "state": "{status}" }
      }
    }
  }
}
```

Available variables: `{agent}`, `{model}`, `{file}`, `{lang}`, `{project}`,
`{repo}`, `{branch}`, `{prompts}`, `{files}`, `{todos}`, `{task}`, `{status}`.
`overrides` accepts a card key: `recap`, `error`, `idle`, `complete`, `file`,
`task`, `warn`, `stats`.

```json
{
  "richPresence": {
    "buttons": [
      { "label": "My site", "url": "https://example.com" }
    ],
    "assets": {
      "fileIcons": { "py": "python-custom", "rs": "rust-custom" },
      "overrides": { "idle": "my-idle-art", "stats": "my-stats-art" }
    },
    "ipcPath": "/run/user/1000/discord-ipc-0"
  }
}
```

- `buttons` — max two, `http(s)` URLs, label ≤ 32 chars. An empty array
  disables buttons; omit the key to keep the default Codeberg button.
- `assets.fileIcons` — maps a language name or file extension (lowercase) to a
  Discord application asset key. Upload those assets to your own app first.
- `assets.overrides` — replaces the large image for a card.
- `ipcPath` — explicit Discord IPC socket/named pipe. By default the client
  auto-discovers Discord's path (native, Snap, and Flatpak layouts).

Project and branch detection reads `.git` directly — no `git` binary or
subprocess is required. Worktrees (`.git` file) and detached HEAD (short hash)
are supported.

### Where the plugin reads from

Each setting is resolved in this order — the first defined value wins:

1. **`<projectRoot>/.discord-presence.json`** — per-project config, lives next to your `opencode.json`. Recommended for project-specific tweaks (e.g. a Korean idle string for a Korean codebase).
2. **`~/.discord-presence.json`** — your global default, used by every OpenCode project.
3. **Environment variables** — `OPENCODE_DISCORD_ENABLED`, `OPENCODE_DISCORD_CLIENT_ID`, `OPENCODE_DISCORD_LANGUAGE`, `OPENCODE_DISCORD_DEBUG`. Convenient for one-off overrides (`OPENCODE_DISCORD_DEBUG=true opencode …`).
4. **Built-in defaults** — silent (`debug: false`), English, shared Discord App ID.

> `opencode.json` itself is **not** a config source for this plugin. Putting `discordPresence: { … }` inside `opencode.json` will not be picked up; use `.discord-presence.json` instead. (The shared OpenCode schema does not allow plugin-specific fields, so this keeps your `opencode.json` valid.)

### Per-project example

```bash
# In any OpenCode project, alongside opencode.json:
cat > .discord-presence.json <<'JSON'
{
  "language": "ko",
  "debug": false,
  "richPresence": {
    "rotationIntervalSeconds": 15
  }
}
JSON
```

Restart OpenCode and the new settings take effect on the next chat message.

## Custom Discord Application

For custom branding (your own images and app name):

1. Go to [Discord Developer Portal](https://discord.com/developers/applications)
2. Click "New Application" and give it a name
3. Go to "Rich Presence" → "Art Assets"
4. Upload your images (at least one named `opencode-logo`)
5. Copy the Application ID from "General Information"
6. Add it to your config:

```json
{
  "applicationId": "YOUR_APPLICATION_ID"
}
```

## How It Works

The plugin hooks into OpenCode's event system:

- **chat.message** - Updates presence when you send/receive messages, tracking the current agent and model
- **tool.execute.before** / **tool.execute.after** - Captures file context and tool operation labels (edit, read, search, build, test, etc.)
- **file.edited** - Updates the live file spotlight with the edited file path and language icon
- **todo.updated** - Drives mission board progress with active task labels and completion counts
- **session.idle** - Triggers idle state with the last active task shown in the state line
- **session.deleted** - Triggers session recap showing total prompts and files touched for 30 seconds

> On OpenCode V2 the adapter subscribes to the equivalent V2 surfaces —
> `session.hook("prompt")`, `tool.hook("execute.before" / "execute.after")` and
> `ctx.event` — and translates them into the V1 event shapes above. V2 has no
> `todo.updated` event, so the mission board stays empty there.

### Limitations

- **lsp.client.diagnostics** is listened for, but error/warning counts are not available through the OpenCode plugin API v1. Diagnostic counts shown in presence require external LSP configuration. The plugin logs diagnostics events but does not fabricate counts.
- **Auto-clear on exit needs an OS socket table.** The plugin counts the TCP connections accepted by the OpenCode service on its registered API port — procfs on Linux (`/proc/self/fd` + `/proc/net/tcp{,6}`), `lsof -p` on macOS, and `netstat -ano` on Windows — each sampled every ~2s and limited to this process. Connections to auxiliary listeners owned by other plugins (for example a browser plugin's WebSocket bridge) and connections the service opens to itself are ignored. On other platforms `autoClearSeconds` is inert and presence persists until the service stops. "Zero listening sockets in this process" is treated as *unknown*, never as *zero clients*, so setups where the plugin does not run inside the server process (e.g. the V1 CLI) can never have their presence suppressed by mistake.
- **Background service lifetime is controlled by OpenCode.** Closing OpenCode Desktop or the TUI stops the client, but OpenCode V2's `opencode-cli serve --service` process stays alive while Desktop's **Keep running in the background** setting is enabled (Settings → General; default on). Turn that setting off if you want Desktop to stop the service when it quits. This plugin clears the Discord presence after `autoClearSeconds`; it intentionally does not kill the OpenCode host process.

### Presence States

| State | English | Description |
|-------|---------|-------------|
| Active editing | `Working with {agent}` | File being edited |
| Active reading | `Working with {agent}` | File being read |
| Task active | `Working with {agent}` | With mission progress |
| Diagnostics error | `Working with {agent}` | Errors detected |
| Idle | `{agent} is idle` | No activity |
| Session complete | `Session Complete!` | Session ended (30s) |
| All tasks done | `All tasks complete!` | No pending tasks |

With `language: "ko"` the same states are rendered in Korean; the plugin picks the
correct particle for the agent name automatically based on whether it ends with a
consonant.

## Visual Sample Matrix

The following states are fully supported in v1 (runtime-backed):

| Condition | Headline | State line | Large image |
|-----------|----------|------------|-------------|
| Editing file | `Working with Claude` | `src/plugin.ts` | language icon |
| Reading file | `Working with Claude` | `src/services/discord-rpc.ts` | action-reading |
| Task active | `Working with Claude` | `Implementing dark mode (2/5)` | task |
| Diagnostics error | `Working with Claude` | `5 errors, 2 warnings` | state-error |
| Idle | `Claude is idle` | `Last task: Add theme toggle` | state-idle |
| Session recap | `Session Complete!` | `27 prompts • 3 files` | state-recap |
| All tasks complete | `All tasks complete!` | `5/5 finished` | state-complete |

Illustrative-only states (not implemented in v1):

| Condition | Headline | State line | Notes |
|-----------|----------|------------|-------|
| Night mode | `Burning the midnight oil` | `src/index.ts` | Not in v1 unless time-based config added |

## Development

```bash
# Install dependencies
bun install

# Run tests
bun test

# Run tests in watch mode
bun test --watch

# Type check
bun run typecheck

# Lint
bun run lint

# Format
bun run format

# Build
bun run build
```

### Releases

Releases are published from CI with [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers)
(OIDC — no `NPM_TOKEN` secret, and npm generates a provenance attestation automatically):

1. Bump `version` in `package.json` and add a `CHANGELOG.md` entry.
2. Commit, then tag and create a GitHub release on the mirror
   (`github.com/Yushi5058/opencode-discord/releases/new`).
   That triggers `.github/workflows/publish.yml`, or run it manually with
   `gh workflow run publish.yml`.
3. The workflow type-checks, lints, tests, builds, and publishes the tarball to
   [`@yushi_61/opencode-discord-presence`](https://www.npmjs.com/package/@yushi_61/opencode-discord-presence).

> The npm Trusted Publisher must point at the GitHub mirror repo `opencode-discord`
> (npmjs.com → package → Settings → Trusted Publishing).

## Architecture

```
src/
├── index.ts              # Main entry point & exports
├── plugin.ts             # OpenCode hook registration + presence engine
├── config.ts             # Configuration management
├── types/
│   └── index.ts          # TypeScript type definitions
├── services/
│   └── discord-rpc.ts    # Discord RPC service (hardened lifecycle)
├── state/
│   └── presence-state.ts # Instance-scoped presence snapshot + reducer
└── utils/
    ├── activity-rotation.ts # Precedence + rotation engine
    ├── file-label.ts        # Path sanitization + truncation
    ├── file-icons.ts        # Language → icon mapping
    ├── session-metrics.ts   # Session counters + recap
    ├── tool-label.ts        # Tool → operation label mapping
    └── particle.ts          # Korean particle handling
```

## Contributing

Contributions are welcome! Please read our [Contributing Guide](CONTRIBUTING.md) for details.

### Quick Contribution Guide

1. Start from an up-to-date `main` and create a branch:
   `git checkout main && git pull && git checkout -b feat/short-desc`
   (use `fix/…`, `docs/…`, or `chore/…` prefixes as appropriate).
2. Run the checks (`bun test`, `bun run typecheck`, `bun run lint`, `bun run build`).
3. Commit with a Conventional Commit message.
4. Push the branch and open a Pull Request on Codeberg with the same branch pushed
   to the GitHub mirror. One logical change per branch.
5. After the squash merge, delete the branch on both hosts. Only `main` stays
   permanent — every fix, chore, or feature branch is short-lived.

## Credits

This project builds on
**[Puri12/opencode-discord-presence](https://github.com/Puri12/opencode-discord-presence)**,
the original Discord Rich Presence plugin for OpenCode. The presence engine,
configuration system, localization, Discord RPC service, tests, and most of the
original documentation were written by [Puri12](https://github.com/Puri12) and the
contributors to that project, and are reused here under the MIT license.

- **Original project and source code:** [Puri12/opencode-discord-presence](https://github.com/Puri12/opencode-discord-presence) (MIT), including all its contributors
- **V2 adapter:** adapted from the OpenCode V2 port contributed by
  [Muhammad Rheza Alfin (vheins)](https://github.com/vheins) in
  [Puri12/opencode-discord-presence#14](https://github.com/Puri12/opencode-discord-presence/pull/14)

If you only use OpenCode V1, the [original plugin](https://github.com/Puri12/opencode-discord-presence)
still works and remains the upstream source of most of this code.

## License

MIT License - see [LICENSE](LICENSE) for details.

## Related Projects

- [OpenCode](https://github.com/opencode-ai/opencode) - The AI coding assistant this plugin extends
- [Puri12/opencode-discord-presence](https://github.com/Puri12/opencode-discord-presence) - The original V1 plugin this project grew from
- [cord.nvim](https://github.com/vyfor/cord.nvim) - Neovim Rich Presence plugin whose feature set inspires this one
- [@xhayper/discord-rpc](https://github.com/xhayper/discord-rpc) - Discord RPC library used by this plugin

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for release history.
