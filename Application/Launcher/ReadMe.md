# Bedform Launcher

`@bedform/application` is the Bedform desktop launcher, a private workspace. It is a Tauri 2 application with a React frontend. A C++23 native core sits behind a CXX bridge, and the headless management agent links the same core. The plan is in [Plan/Bedform_Launcher_Plan.md](../../Plan/Bedform_Launcher_Plan.md), and Beads tracks implementation status under `Bedform-2zw`.

This workspace currently provides the foundation: the request and event path from the frontend to the native core, the typed operation contract, and versioned SQLite state. Client discovery, add-ons, servers, pairing and the full interface build on it.

## Layout

| Directory | Contents |
| --- | --- |
| `Contract/` | `Protocol.json`, the language-neutral manifest of protocol version, operations, event types, error codes and databases. `Fixture/Messages.json` holds wire fixtures that the TypeScript, Rust and C++ tests all check. |
| `Source/` | React/TypeScript frontend, built from [`@bedform/ui`](../../Package/BedformUI) components. `Contract/` holds the typed protocol and strict codecs, `Bridge.ts` handles typed queries and tasks, `TauriTransport.ts` adapts Tauri IPC, and `SelfTest.ts` runs the end-to-end check. |
| `Host/` | Thin Tauri 2 Rust host: commands, event republishing, the CXX bridge (`src/bridge.rs`, `Bridge/`) and `build.rs`, which builds the native core with CMake. |
| `Native/` | Reusable CMake C++23 core (`bedform_launcher_core`), the `bedform-agent` executable, pinned third-party sources and native tests. |
| `Test/` | Frontend contract and bridge tests (`node --test`). |
| `Tool/` | `Native.mts` (CMake configure, build and test) and `SelfTest.mts` (end-to-end check in a real webview). |

Build output goes to `Intermediate/` (CMake in `Intermediate/Native`, Cargo in `Intermediate/Cargo`) and to `Distribution/` for the frontend. All three are ignored by Git.

## Request and event path

1. The frontend calls `LauncherBridge.query` or `LauncherBridge.start`. The request `{ protocol: 1, operation, input }` goes out through the Tauri command `operation_request`.
2. The Rust host forwards the JSON text through CXX to `bedform::launcher::Core::Handle` and returns the core's response unchanged.
3. The core strictly validates the envelope and the operation's input, rejecting unknown fields.
   - A query returns `{ ok: true, result }`.
   - A task is persisted and returns `{ ok: true, operationId }`, then runs on a worker thread.
   - A rejected request returns `{ ok: false, error: { code, message, retryable, details } }`.
4. Task events (`started`, `progress`, `completed`, `failed`) carry the operation ID and a per-operation sequence number. They cross back through CXX to the host, which republishes them as the Tauri event `bedform:operation-event`.
5. The bridge buffers events that arrive before the response naming their operation. It drops duplicates and malformed events, and resolves or rejects the task promise when the task finishes.

Operations with fixed contracts whose implementation belongs to later work answer `unsupported`. These are `registry.search`, `installations.plan`, `installations.apply`, `backups.create`, `backups.restore`, `pairing.begin` and `pairing.confirm`. To change the protocol, update `Contract/Protocol.json`, the fixtures, and the TypeScript, Rust and C++ declarations together; each layer's contract tests compare its declarations with the manifest.

## State

The application database is `launcher.sqlite3` and the agent database is `agent.sqlite3`. Each has its own forward-only migration list, recorded in `schema_migrations` and `PRAGMA user_version`, and a distinct `PRAGMA application_id`, so neither can be opened as the other.

On open, the core:

- applies pending migrations, one transaction each;
- refuses a newer schema version or a divergent migration history;
- marks operations left `queued` or `running` as `interrupted`, so a reconnecting client can recover them with `operations.list` and `operations.get`.

User state lives in per-user directories, never beside the installed binaries:

| Platform | Application state | Agent state |
| --- | --- | --- |
| Windows | `%LOCALAPPDATA%\Bedform\Launcher` | `%LOCALAPPDATA%\Bedform\Agent` |
| macOS | `~/Library/Application Support/Bedform/Launcher` | `~/Library/Application Support/Bedform/Agent` |
| Linux | `${XDG_DATA_HOME:-~/.local/share}/bedform/launcher` | `${XDG_DATA_HOME:-~/.local/share}/bedform/agent` |

`BEDFORM_LAUNCHER_STATE_DIR` and `BEDFORM_AGENT_STATE_DIR` override these locations. Overrides must be absolute paths. The core refuses any state directory inside the running executable's directory.

## Toolchains and pinned dependencies

- **Node:** 24.19.0. npm dependencies are pinned exactly in `package.json`. This workspace uses TypeScript 6.0.3, because Vite 8's plugin types need a newer compiler than the root's.
- **`@bedform/ui`:** the workspace package in `Package/BedformUI`, consumed from its built `Distribution/` like other workspace packages. `npm run ui:build` builds it; `dev`, `build:frontend` and `typecheck` run that first. Its components import their own stylesheet and fonts, so the launcher imports no library CSS. `Source/Style.css` only lays out the view.
- **Rust:** 1.99.1, set in `Host/rust-toolchain.toml` and `rust-version`. Crates are pinned exactly in `Host/Cargo.toml` and `Host/Cargo.lock`: Tauri 2.13.0, CXX 1.0.205, cmake 0.1.58.
- **CMake:** 3.28 or newer.
- **C++23:** `Native/Cmake/CompilerCheck.cmake` stops configuration unless the compiler provides `std::expected`, `std::to_underlying` and `std::string::contains` in C++23 mode, and `Native/Include/Bedform/Launcher/Requirements.hpp` repeats the check at compile time. Supported compilers are MSVC 19.40+, GCC 14+, Clang 18+ and Apple Clang 16+.
- **Third-party sources:** SQLite 3.54.1 (amalgamation, SHA3-256 checked) and nlohmann/json 3.12.0 (SHA-256 checked), fetched by CMake. To build offline, set `FETCHCONTENT_SOURCE_DIR_SQLITE` or `FETCHCONTENT_SOURCE_DIR_NLOHMANN_JSON` to an extracted copy of the same release.
- **Linux:** the host also needs the WebKitGTK 4.1 development packages that Tauri lists (`libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `librsvg2-dev`, `libayatana-appindicator3-dev`, `libssl-dev`, `libxdo-dev`).

## Commands

Run these from this directory, or from the repository root with `--workspace @bedform/application`.

| Command | Purpose |
| --- | --- |
| `npm run typecheck`, `npm run typecheck:tools` | TypeScript checks for the frontend, tests and tools |
| `npm run lint` | ESLint with the repository's TSDoc and naming rules |
| `npm test` | Frontend contract and bridge tests |
| `npm run native:test` | Configure, build (warnings as errors) and run the native and agent tests through CTest |
| `npm run host:lint`, `npm run host:test` | Clippy and rustfmt; Rust contract tests and the mock-IPC test of the Tauri → CXX → C++ → event path |
| `npm run self-test` | Builds the app in `Intermediate/Test` and runs it in a real webview with an isolated state directory. It can run alongside `app:dev`. The frontend drives a query, a task with progress events, a structured error and persistence, then reports back through the host. `CARGO_TARGET_DIR` overrides the build directory. Use a short path on Windows to stay within MSBuild's path limits. |
| `npm run verify` | All of the above |
| `npm run ui:build` | Build `@bedform/ui` into `Package/BedformUI/Distribution` |
| `npm run icon` | Regenerate the Bedform logo (`Host/icons/Source.svg`), its dark-mode variant (`Host/icons/SourceDark.svg` and `Host/icons/icon-dark.ico`, shown in the title bar and taskbar while Windows is dark) and the Tauri icon set from the 9×9 texture and 6×6 creeper face defined in `Tool/Icon.mts` |
| `npm run app:dev`, `npm run app:build` | Run with the Vite dev server; build an unbundled release binary. Rerun `ui:build` after changing `@bedform/ui`, and the dev server reloads it. |

The agent runs on its own:

```sh
Intermediate/Native/bin/Release/bedform-agent describe
Intermediate/Native/bin/Release/bedform-agent request '{"protocol":1,"operation":"diagnostics.probe","input":{"steps":2}}'
```

Single-configuration generators, such as Ninja on Linux, write to `Intermediate/Native/bin/`.
