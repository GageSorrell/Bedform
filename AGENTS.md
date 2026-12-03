# Agent Instructions

## Code style

**Before writing, editing or reviewing any code in this repository, read [CodeStyle.md](CodeStyle.md) and follow it.** This applies to TypeScript, JavaScript, TSX, declarations, tools, tests, generators, generated output, Rust and C++. CodeStyle.md is the single source of truth for formatting, naming, types, imports, module headers, TSDoc (including `@since` and `@category`), nested object types, identifier constants and script-owned keys, `.Generated` modules and file layout. Do not restate or change style rules in this file: edit CodeStyle.md instead.

## Windows test servers

Run BDS tests through the package runners. Windows Firewall approval is tied to the executable path: use each runner's fixed `dist/bds-runtime/bedrock_server.exe`, never a fresh executable path per test run. `Package/Bedform`, `Package/Effect` and `Addon/BedformCanvas` are covered by `npm run firewall:configure` at the repository root. This explicit one-time setup installs program-specific allow rules and requires Windows administrator approval; ordinary tests must not elevate. Repeat setup after moving the repository. See [test firewall setup](Script/TestFirewall.md). Preserve this fixed-path design when adding or changing test runners.

## Demonstration servers

Demonstration servers (the `Addon/*Demo` worlds prepared with `Script/Deprecated/Demonstration/Source/create.mts`) listen on IPv4 port `19133` and IPv6 port `19134`, so they run alongside the main server on `19132`. The helper still defaults to `19132`/`19133`, so always pass `port: 19133` and `portV6: 19134` explicitly in a demo's `Tool/Demonstration.mts`, and give the same ports in its ReadMe and connection instructions. Port `19133` is shared by every demo, so stop one demonstration server before starting another.

## Text rendering in the world

Before writing code that places, measures or styles `TextPrimitive` text (Bedform's terminal and Diagetic displays included), read [Rendering text with `TextPrimitive`](Documentation/TextPrimitive.md): fonts and widths, line layout, limits, yaw, depth, custom glyph pages and the two-layer fine-pixel overlay. Add new client findings there.

## Repository layout

- `Package/Bedform` is `bedform`, the framework and CLI. `Package/Effect` is `@bedform/effect`, the self-contained Effect port that every Bedform package builds on.
- `Package/Cinnabar` is the vendored Cinnabar Rust/Go native client fork, not an npm mirror. Its source, licenses, build conventions and checked compatibility manifest live together there. Native outputs, downloaded game assets, authentication data and captures stay untracked; native support requires the exact loader/SDK compatibility gate to pass.
- `Package/BedformUI` is `@bedform/ui`, the React-only component library the Launcher uses. Its Ore UI components are adapted from `katorlys/OreUI` under MPL-2.0. The documentation workspace is configured at `Documentation`.
- Every other directory directly under `Package/` (except `Deprecated/`) is a `@bedform/<name>` mirror of an `@minecraft/<name>` npm package. A mirror re-exports its first-party counterpart, and Bedform's extensions to that module live in the mirror. For example, `@bedform/server` exports everything from `@minecraft/server`, with Bedform's extended `world` and `InputButton` shadowing the native ones.
- `Application/Launcher` is `@bedform/application`, the private desktop launcher: a Tauri 2 host in `Host/`, a React frontend in `Source/`, and the C++23 core and headless agent in `Native/`, joined by a CXX bridge. `Contract/Protocol.json` defines the operation protocol shared by all three layers. See its [ReadMe](Application/Launcher/ReadMe.md).
- `Addon/BedformCommon` and `Addon/BedformCanvas` are the packs that `bedform` ships as `Asset/*.mcaddon`. Their builders and `Package/Bedform` import each other through relative paths, so keep `Package/Bedform` and `Addon/Bedform*` side by side. The other add-ons are demonstrations and probes of Bedform features.
- `Package/Deprecated/*` and `Script/Deprecated/*` are kept for reference and for existing consumers, such as the MineCraft monorepo's install pipeline, which uses the published `bedrock-server-manager`. Do not build new features on them.

## Build & Test

Use Node 24.19.0 and run `npm install` at the repository root. Then:

- `npm run verify --workspace bedform`, `npm run verify --workspace @bedform/effect` and `npm run verify --workspace @bedform/server` run each package's typecheck, tests and lint.
- `npm run typecheck:tools` typechecks the root `Script/` tools and every workspace's tools.
- `npm run mirrors:sync` creates any missing mirror and rewrites existing mirrors' versions, their exact first-party pins and the workspace pins that depend on them. It never touches mirror sources, so hand-written extensions survive. `npm run mirrors:sync -- --check` fails if anything is out of date.
- `node --import tsx ../../Script/bump-version.mts` (from an add-on directory) bumps the add-on's `package.json` and pack manifests together, because clients reuse a cached pack whose UUID and version are unchanged. Validators read the expected version from `package.json`, so never hard-code a pack version in tooling.

### Branches, versions and publishing

- `Master` is the default branch. Its mirrors are versioned `<first-party version>-dev.N` and publish under the npm `dev` tag.
- `Beta` carries the same code with mirrors versioned `<first-party version>-beta.N`, published under the npm `beta` tag. Merge `Master` into `Beta`, then run `npm run mirrors:sync` on `Beta` to restore its suffixes.
- Native Script API mirrors follow the exact pins in `Script/bedrock-target.json`, currently selecting BDS `1.26.60.6`. Other mirrors use their first-party package's stable `latest` release, or its `beta` release otherwise. Append the branch suffix to the full version (for example `1.0.0-beta.1.26.60-stable-dev.1`). Change the shared target and validate its compatibility before upgrading native pins.
- Publish with `npm run publish:packages` from a clean `Master` checkout, then again from `Beta`. It publishes `@bedform/effect`, the mirrors, `@bedform/ui`, `bedform`, and `bedrock-server-manager` in that order. It skips versions already on npm so an interrupted run can be repeated. Mirrors use the branch channel. Other packages use their prerelease identifier, such as `alpha`, or `latest` for stable releases. Add `-- --dry-run` to preview.

This project uses **bd** (beads) for issue tracking. Run `bd prime` for full workflow context.

> **Architecture in one line:** Issues live in a local Dolt database
> (`.beads/dolt/`); cross-machine sync uses `bd dolt push/pull` (a
> git-compatible protocol), stored under `refs/dolt/data` on your git
> remote — separate from `refs/heads/*` where your code lives.
> `.beads/issues.jsonl` is a passive export, not the wire protocol.
>
> See [sync-concepts](https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md)
> for the one-screen overview and anti-patterns (don't treat JSONL as the
> source of truth; don't `bd import` during normal operation; don't
> reach for third-party Dolt hosting before trying the default).

## Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work atomically
bd close <id>         # Complete work
bd dolt push          # Push beads data to remote
```

## Non-Interactive Shell Commands

**ALWAYS use non-interactive flags** with file operations to avoid hanging on confirmation prompts.

Shell commands like `cp`, `mv`, and `rm` may be aliased to include `-i` (interactive) mode on some systems, causing the agent to hang indefinitely waiting for y/n input.

**Use these forms instead:**
```bash
# Force overwrite without prompting
cp -f source dest           # NOT: cp source dest
mv -f source dest           # NOT: mv source dest
rm -f file                  # NOT: rm file

# For recursive operations
rm -rf directory            # NOT: rm -r directory
cp -rf source dest          # NOT: cp -r source dest
```

**Other commands that may prompt:**
- `scp` - use `-o BatchMode=yes` for non-interactive
- `ssh` - use `-o BatchMode=yes` to fail instead of prompting
- `apt-get` - use `-y` flag
- `brew` - use `HOMEBREW_NO_AUTO_UPDATE=1` env var

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:1105d646 -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.

## Agent Context Profiles

The managed Beads block is task-tracking guidance, not permission to override repository, user, or orchestrator instructions.

- **Conservative (default)**: Use `bd` for task tracking. Do not run git commits, git pushes, or Dolt remote sync unless explicitly asked. At handoff, report changed files, validation, and suggested next commands.
- **Minimal**: Keep tool instruction files as pointers to `bd prime`; use the same conservative git policy unless active instructions say otherwise.
- **Team-maintainer**: Only when the repository explicitly opts in, agents may close beads, run quality gates, commit, and push as part of session close. A current "do not commit" or "do not push" instruction still wins.

## Session Completion

This protocol applies when ending a Beads implementation workflow. It is subordinate to explicit user, repository, and orchestrator instructions.

1. **File issues for remaining work** - Create beads for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **Handle git/sync by active profile**:
   ```bash
   # Conservative/minimal/default: report status and proposed commands; wait for approval.
   git status

   # Team-maintainer opt-in only, unless current instructions forbid it:
   git pull --rebase
   git push
   git status
   ```
5. **Hand off** - Summarize changes, validation, issue status, and any blocked sync/commit/push step

**Critical rules:**
- Explicit user or orchestrator instructions override this Beads block.
- Do not commit or push without clear authority from the active profile or the current user request.
- If a required sync or push is blocked, stop and report the exact command and error.
<!-- END BEADS INTEGRATION -->

<!-- BEGIN BEADS CODEX SETUP: generated by bd setup codex -->
## Beads Issue Tracker

Use Beads (`bd`) for durable task tracking in repositories that include it. Use the `beads` skill at `.agents/skills/beads/SKILL.md` (project install) or `~/.agents/skills/beads/SKILL.md` (global install) for Beads workflow guidance, then use the `bd` CLI for issue operations.

### Quick Reference

```bash
bd ready                # Find available work
bd show <id>            # View issue details
bd update <id> --claim  # Claim work
bd close <id>           # Complete work
bd prime                # Refresh Beads context
```

### Rules

- Use `bd` for all task tracking; do not create markdown TODO lists.
- Run `bd prime` when Beads context is missing or stale. Codex 0.129.0+ can load Beads context automatically through native hooks; use `/hooks` to inspect or toggle them.
- Keep persistent project memory in Beads via `bd remember`; do not create ad hoc memory files.

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.
<!-- END BEADS CODEX SETUP -->
