# ULTRON — Tauri v2 Desktop Integration

This document records the project audit, local Tauri v2 setup, Windows prerequisites, security posture, and the recommended production packaging architecture.

## 1. Project Audit

All active UI functionality in `/assistant` talks **exclusively** to Next.js App Router server routes via `appURL(...)` (`lib/voice/url.ts`), which resolves relative to `window.location.origin` (`http://localhost:3000`):

| Route | Runtime | Responsibility | Secrets Kept Server-Side |
| --- | --- | --- | --- |
| `GET /api/assistant/messages` | Next.js Node | Mayson Router & TinyFish status check | `MAYSON_ROUTER_API_KEY`, `TINYFISH_API_KEY` |
| `POST /api/assistant/messages` | Next.js Node | Non-streaming Mayson Router completion | `MAYSON_ROUTER_API_KEY`, `TINYFISH_API_KEY` |
| `POST /api/assistant/stream` | Next.js Node | NDJSON streaming LLM + TinyFish tool loop + approval gating + per-sentence TTS | `MAYSON_ROUTER_API_KEY`, `TINYFISH_API_KEY`, `GNANI_API_KEY`, speaker embedding |
| `POST /api/voice/sessions` | Next.js Node | Opens Gnani Prisma v3.0 WebSocket session | `GNANI_API_KEY` |
| `GET /api/voice/sessions/[id]/events` | Next.js Node | SSE event stream relaying Prisma transcript events | — |
| `POST /api/voice/sessions/[id]/messages` | Next.js Node | Relays 1,024-byte PCM16 audio frames & `stop` control | — |
| `GET /api/voice/synthesize` | Next.js Node | Gnani Timbre TTS readiness (non-secret metadata) | — |
| `POST /api/voice/synthesize` | Next.js Node | Calls Gnani Timbre REST TTS and streams binary `audio/wav` | `GNANI_API_KEY`, speaker embedding |

- **FastAPI (`backend/app/main.py`)** is an optional standalone gateway (`http://127.0.0.1:8000`) offering `GET /health`, `GET /api/v1/tools`, `POST /api/v1/tools/execute` (guarded by `JARVIS_TOOL_TOKEN`), and `WS /api/v1/voice/stream`. The current frontend does **not** call it directly, and `CORS_ORIGINS` already includes `tauri://localhost`.
- **Static export (`output: "export"`) is NOT viable** because all 8 routes above require a server runtime to hold API keys, manage outbound WebSockets, run the TinyFish tool loop, and read `.env.speaker.local`.

## 2. Current Phase (Development Window)

- `src-tauri/` holds a minimal Tauri v2 Rust shell (`productName: "ULTRON"`, `identifier: "com.ultron.desktop"`).
- Main window: **1440 × 900** (minimum **1000 × 650**), resizable, centered on launch, pointing at `http://localhost:3000/assistant` via `build.devUrl: "http://localhost:3000"` and `url: "/assistant"`.
- Security: `src-tauri/capabilities/default.json` grants **only `core:default`** (no shell, filesystem, HTTP, or desktop automation plugins/permissions). The Rust IPC surface is intentionally empty.

### Windows Prerequisites

Building or launching the native Tauri window requires:

1. **WebView2 Runtime** (already installed on this machine)
2. **Microsoft C++ Build Tools** (MSVC linker):
   ```powershell
   winget install --id Microsoft.VisualStudio.2022.BuildTools -e --override "--quiet --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
   ```
3. **Rust toolchain (`rustup` / `rustc` / `cargo`)**:
   ```powershell
   winget install --id Rustlang.Rustup -e
   ```
Restart your terminal after installing, then verify:
```powershell
rustc --version
cargo --version
```

### Launching in Development

Keep the existing Next.js server running (Terminal 1):
```powershell
node node_modules/next/dist/bin/next dev --port 3000
```
Then launch the ULTRON desktop window (Terminal 2):
```powershell
# Note: if your repo sits in a deeply nested folder (>260 char MSVC MAX_PATH limit),
# point Cargo's build cache at a short directory first:
$env:CARGO_TARGET_DIR = "$env:USERPROFILE\.cargo\target\ultron"
bun run tauri:dev
```
(Or `npm run tauri:dev` if PowerShell script execution policy allows `npm.ps1`.)

## 3. Recommended Production Packaging Architecture

Two options were evaluated:

| Option | Pros | Cons |
| --- | --- | --- |
| **A. Migrate Next.js API routes into FastAPI** | Single Python backend for voice, LLM, tools, and future local OS actions; no Node runtime needed at runtime | High rewrite effort right now; duplicates `lib/assistant/agent.ts`, `sentence-buffer.ts`, `approvals.ts`, `lib/voice/sessions.ts`, and `lib/voice/tts.ts`; risk of regressions in live streaming/TTS |
| **B. Package Next.js (`output: "standalone"`) as a Node.js sidecar** | **Zero rewrite** of working LLM streaming, Gnani Prisma WS proxy, Timbre TTS cache, TinyFish tool loop, and approval gating; single source of truth; keeps all secrets server-side | Larger bundle size (includes Node runtime + standalone server) |

### Recommendation: **Option B (Next.js standalone sidecar)** for v1, with FastAPI optional

1. **Phase 2 (Production Installer)**:
   - Configure `next.config.ts` with `output: "standalone"` (keeping `serverExternalPackages: ["ws"]`).
   - Bundle the standalone server + minimal Node runtime binary as a Tauri `externalBin` / resource sidecar bound strictly to `127.0.0.1` on an ephemeral free port.
   - Generate a per-launch random session token in Rust, pass it via environment variable to the sidecar, and inject it on requests so no other local process can abuse the assistant endpoints.
   - Load API keys and `.env.speaker.local` from OS user config storage (e.g. Windows Credential Manager / app data dir outside the bundle) rather than baking secrets into the installer.
   - Set a strict production CSP in `tauri.conf.json` allowing only the local sidecar origin, `blob:` (for WAV playback), and `data:`.
   - Cleanly terminate the sidecar process on window close / app exit.
2. **Future Phase (Optional Desktop Automation)**:
   - Keep any approved Windows OS control in a separate, narrow-allowlist companion or Rust command layer (or FastAPI) with explicit user consent — never expose unrestricted shell access to model output.
3. **Do not claim a production installer is ready** until the standalone sidecar lifecycle, secret loading, CSP, and clean Windows NSIS/MSI install-uninstall flow are built and tested end-to-end.
