# AGENTS.md — CopyIt Browser Extension

This is the single authoritative guide for agents working on **CopyIt Browser Extension** (`quantdale/CopyIt-brwsr-ext`), a Chrome/Edge Manifest V3 popup and Rust native-messaging host that searches and copies prompts from the desktop CopyIt app's SQLite library (`quantdale/CopyIt`). Keep the two repositories strictly separate.

## Development Philosophy: Product First, Engineering Second

1. **Vision over prescription** — Understand how instant, frictionless, and trustworthy prompt access should feel inside the browser popup; exercise independent judgment rather than mechanically following checklists.
2. **Creative autonomy** — Think ambitiously about popup ergonomics, search responsiveness, keyboard flow, visual clarity, and unlock/copy micro-interactions; make bold decisions without waiting for approval on ordinary creative or implementation choices.
3. **Exceptional design** — Reject generic, cramped, vibe-coded browser extension popups. Study great compact utilities, refine typography, spacing, and visual hierarchy, and craft a sharp, distinctive identity.
4. **Experience over metrics** — Judge success by how fast, clear, and dependable the popup feels in real Chrome/Edge use—not by commit counts, test counts, or ledger volume.
5. **Radical transformation** — Nothing about the existing popup UI or internal structure is sacred. Freely rewrite, replace, simplify, or remove inadequate UI or plumbing; preserve security invariants, wire compatibility, and valuable outcomes, not legacy code.
6. **Product discovery before engineering hardening** — Build (`npm run build`), load unpacked, experience, critique, and refine the real popup rapidly. During isolated creative exploration, avoid exhaustive upfront planning, full multi-browser certification campaigns, and excessive documentation. Once a strong product direction is established, harden and certify it without compromising its identity.
7. **Deep independent thinking** — Be relentlessly self-critical. Challenge your own popup layout, focus handling, and visual craft; do not settle for technically passing but mediocre results.
8. **Efficient autonomy** — Use available tools, skills, design references, and subagents opportunistically. Parallelize independent work and keep durable context lightweight to prevent context rot.
9. **Quality over quota conservation** — Do not compromise meaningful product quality to conserve available usage.

> **Scope discipline:** Apply ambition where it elevates the product; keep routine bug fixes and protocol patches focused.

## Experimental Exploration vs. Production Hardening & Certification

- **Experimental product development (isolated branches/prototypes):** Iterate rapidly on the popup (`npm run dev` / `npm run build` + unpacked load) and host without running the full multi-browser certification matrix on every tweak.
- **Production integration & certification (merging to `main` / release):** Run full verification before landing:
  - **Extension:** `npm run build` (runs icon validation + `tsc --noEmit` + Vite + manifest/icon copy), `npm run lint`, `npm test`, `npm run e2e`.
  - **Rust host:** `cargo fmt --manifest-path native-host/Cargo.toml -- --check`, `cargo clippy --manifest-path native-host/Cargo.toml --all-targets --all-features -- -D warnings`, `cargo test --manifest-path native-host/Cargo.toml --all-targets --all-features`, `cd native-host && cargo audit`.
  - **Certification & install (Windows, HKCU, no admin):** `scripts/install.ps1`, `scripts/verify-install.ps1`, `npm run cert:native`, `cert:failure`, `cert:chrome-install`, `cert:chromium` / `cert:edge` / `cert:chrome` (`0` PASS, `1` FAIL, `2` `NOT-RUN / ENVIRONMENT-BLOCKED`), `npm run benchmark:performance`, `npm run mcp:preflight && npm run mcp:validate`.
  - **Honest evidence vocabulary:** `VERIFIED-CODE` · `VERIFIED-CROSS-REPO` · `RUNTIME-VERIFIED` · `HISTORICAL-EVIDENCE` · `FAILED` · `NOT-RUN / ENVIRONMENT-BLOCKED`. Never upgrade a skip, absent browser, or bundled Chromium run into a real-Chrome PASS.

## Architecture & Commands

- **Data flow:** `%APPDATA%\CopyIt\copyit.db` (canonical SQLite WAL, desktop is sole writer) → Rust native host (`native-host/src/`, read-only `db.rs`, host-memory Argon2id + XChaCha20-Poly1305 `vault.rs`, 32-bit native-endian length-prefixed UTF-8 JSON over stdin/stdout) → long-lived `chrome.runtime.connectNative` port (`extension/src/native-client.ts`, `requestId` correlation, 3500 ms default / 10,000 ms `unlockVault` timeout) → MV3 popup (`extension/dist/`) → `navigator.clipboard`.
- **Key paths:** `extension/src/` (`popup.ts`, `native-client.ts`, `protocol.ts`, `state.ts`, `dom.ts`, `clipboard.ts`, `copy-feedback.ts`, `tooltip.ts`), `native-host/src/` (`main.rs`, `framing.rs`, `protocol.rs`, `origin.rs`, `db.rs`, `vault.rs`, `migration.rs`, `legacy.rs`, `logging.rs`, `lib.rs`, `bin/cert_fixture.rs`), `protocol/README.md`, `protocol/test-vectors/vault-vector.json`, `scripts/`, `tests/`.
- **Tooling pins:** Node `24.3.0` (`.node-version`), npm (`npm ci`, never Bun), Rust `1.93.1` (`rust-toolchain.toml`).
- **Adding a protocol method:** Update `extension/src/protocol.ts` → `extension/src/native-client.ts` → `native-host/src/protocol.rs` → `native-host/src/main.rs` → `native-host/src/db.rs` (if storage) → `protocol/README.md` → `native-host/tests/subprocess.rs` together.

## Essential Safeguards (Always Enforce)

### Security, Vault & Privacy Invariants
- **Read-only V1 surface:** No DB writes over the wire protocol, no website injection, no second prompt store, no live JSON/SQLite dual-write.
- **Minimal permissions & exact origin:** Manifest permissions stay `["nativeMessaging", "clipboardWrite"]` (no `tabs`, `activeTab`, `scripting`, or host permissions). Preserve the committed `key` in `extension/manifest.json` (deterministic ID `mmiopnfmhmmlmhcdjklelfcdahmgchfc`). `allowed_origins` holds **exactly one** exact origin (never `*`), enforced at runtime by `origin.rs`.
- **Zero secret leakage:** Derived vault keys live only in host memory and never reach the browser. List results never carry bodies or ciphertext; protected bodies are not searchable. Clear `els.vaultPassword.value` (`autocomplete="off"`) on success, cancel, and dismissal; clear local `body` immediately after `writeText(body)`. Never write prompt bodies, passwords, derived keys, or protected plaintext to browser storage, logs, CI artifacts, or protocol diagnostics.
- **Protocol, storage & DOM hygiene:** Host stdout is protocol-only (diagnostics to stderr/log, active log capped at 256 KiB with rotation). Refuse DB schemas newer than `MAX_SUPPORTED_SCHEMA_VERSION`. Use bound SQL parameters + `escape_like()` (`PAGE_LIMIT_CAP = 200`). Never leak raw internal `Display` errors over the wire. Never use `innerHTML` with data—build DOM via `dom.ts`.
- **Safe uninstall & test isolation:** `scripts/uninstall.ps1` removes only HKCU registrations and `%LOCALAPPDATA%\CopyIt Browser Extension\`—never `copyit.db`, WAL/SHM, or `*.legacy-backup-*`. Real-browser tests must use `tests/helpers/cert-fixture.mjs` (never under `APPDATA`).

### Key Implementation & UX Conventions
- ESM with explicit `.js` specifiers in relative TS imports; `strict: true`.
- Guard superseded async calls with a `generation` counter in both success and catch paths; retry protected copies using the captured button reference (never by label text); a failed `lockVault` must never render as locked; tear down timers and port on `pagehide`.
- Test production modules directly via `NativeClient`'s `Transport` DI seam (do not replicate logic in tests or monkey-patch global `chrome`).
- Cut taglines, helper text, and secondary labels—if a screen needs them to make sense, fix the layout. Elevate UX, DX, and AX together without breaking invariants.
