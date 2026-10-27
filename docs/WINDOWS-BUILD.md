# Vestige Companion on Windows

Start here if you are the Claude session on the Windows laptop. This page holds everything the Mac session knew on Oct 26, 2026.

## What this is

Vestige Companion is a Tauri 2 desktop app (Svelte 5 front end, Rust back end). You talk to Stara, it remembers the people in your life in a local Vestige store, and Retroactive Salience Backfill brings an older memory back when something new makes it matter. Free tier: 50 messages, 25 memories, 5 moments. Salience Pro is $20 a month through a Polar license key.

The Mac app launched Oct 26, 2026. This branch, `feat/live-store`, adds Windows.

## What was changed for Windows

All of these compile and pass the full test suite on the Mac. They have not yet been compiled on Windows.

| Area | Mac | Windows | File |
|---|---|---|---|
| Saved AI and Pro keys | login Keychain (`security-framework`) | Windows Credential Manager (`keyring` 3.6.3, `windows-native`) | `app/src-tauri/src/runtime.rs`, `app/src-tauri/Cargo.toml` |
| New store's private token | OS random via `getrandom` | same crate, ProcessPrng | `crates/salience-core/src/first_run.rs` |
| Bundled Vestige | `vestige`, `vestige-mcp` | `vestige.exe`, `vestige-mcp.exe`, found with `EXE_SUFFIX` | `first_run.rs` `sidecar()`, `scripts/sidecars.ps1` |
| Background Vestige owner | plain spawn | `CREATE_NO_WINDOW`, so no console window flashes | `runtime.rs` `ensure_dashboard()` |
| Pro checkout, portal, support links | `/usr/bin/open` | `rundll32.exe url.dll,FileProtocolHandler` | `app/src-tauri/src/lib.rs` `open_external()` |
| Home folder | `HOME` | falls back to `USERPROFILE` | `lib.rs` `home()` |
| Greeting first name | `id -F` | skipped, the welcome asks for the name | `lib.rs` `first_name()` |
| Connections: Claude Desktop, VS Code, Cline | `~/Library/Application Support/...` | `%USERPROFILE%\AppData\Roaming\...` | `crates/salience-core/src/connect.rs` `app_support()` |
| Installer | `.app` in a zip | NSIS `-setup.exe`, per-user install, no admin | `app/src-tauri/tauri.windows.conf.json` |

Already Windows-ready before this: the store path (`%APPDATA%\vestige\core\data`, `discovery.rs`), the `.exe` suffix in discovery, the window origin `http://tauri.localhost` (`runtime.rs` `app_home()`, `shell.rs` `allowed_origin()`), Ollama at `127.0.0.1:11434`, Polar over HTTPS, notifications.

## Build it

One time, in PowerShell:

```powershell
winget install --id Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
winget install --id Rustlang.Rustup
winget install --id OpenJS.NodeJS.LTS
winget install --id Git.Git
winget install --id GitHub.cli
```

Close and reopen PowerShell, then:

```powershell
gh auth login
gh repo clone samvallad33/salience-pro
cd salience-pro
git checkout feat/live-store
powershell -ExecutionPolicy Bypass -File .\scripts\build-windows.ps1
```

`build-windows.ps1` downloads Vestige v5.0.1 for Windows, checks its SHA-256, places the sidecars, sets the live Polar ids, and builds. The installer lands in `target\release\bundle\nsis\`.

## Check it on this laptop

Run the installer. Windows shows "Windows protected your PC" because the installer isn't signed yet: click **More info**, then **Run anyway**.

1. **First launch makes a store.** `%APPDATA%\vestige\core\data` appears with `auth_token`, `actor.key` and a `log` folder. No console window opens.
2. **Talk works.** Pick an AI (Ollama, or a Claude key), say "My friend Jake loves peanut butter cookies", then "Jake just found out he's allergic to peanuts". The cookies memory should come back with a receipt and an Undo.
3. **Keys stay saved.** Save an AI key, quit, reopen. Credential Manager (Windows Credentials) shows an item for `com.salience.pro.ai`. Remove key clears it.
4. **The store lasts.** Quit Companion, end any `vestige.exe` in Task Manager, reopen. Every memory is still there.
5. **Pro links open the browser.** Go Pro and Where's my key? open Polar in the default browser. Support opens the mail app.
6. **Connections.** Claude Desktop, Cursor, Claude Code and VS Code show up if they're installed. Connect writes into their config. Claude Desktop installed from the Microsoft Store keeps its config under `%LOCALAPPDATA%\Packages\Claude_*\LocalCache\Roaming\Claude`, so check which install the laptop has.
7. **Came back notifications.** With Companion in the background, a moment shows a Windows notification.

Run the tests too:

```powershell
cargo test -p salience-core
cargo test -p salience-transport-spike --test ai_provider_ipc --test controls_ipc --test menu_ipc --test owner_ipc --test keychain_slot
cd app; npm test
```

`tests/ipc.rs` doesn't build on a Mac because it calls `generate_context!()` three times and each embeds a Mac Info.plist symbol. It may build on Windows. Editing that test needs Sam's OK.

## What comes next

- **Wording.** Some screens say "your Mac" or "this Mac". Windows should read "this PC".
- **Shipping.** Sam uploads the `-setup.exe` to the same Polar benefit as the Mac zip and renames the benefit to say Mac and Windows. Everyone gets the same free link and the same Pro key.
- **Signing.** An OV certificate or Azure Artifact Signing removes the SmartScreen step later.
- **Windows on ARM.** Vestige ships Windows x64 today, which runs on ARM laptops through Windows' x64 emulation.

## Working rules from Sam

- Commit and push only when Sam says so. Never enable live billing or upload to Polar yourself; Sam does that.
- Show Sam proof: test output and screenshots from this laptop.
- Keep messages upbeat and clear: lead with what works and the next step.
