# AGENTS.md

This file is maintained by coding agents. Keep it concise, current, and secret-free.

## Workspace
- Collection: coll_1e88d842c64241129293c9bc15f299cd
- Root: /workspace/project
- Rules:
  - Work only in the root above and use the existing project there.
  - Never use /workspace/repo, create a nested collection folder, or access another collection folder.
  - Read this file before broad exploration and update it when durable project context changes.

## Architecture
- Root Next.js 16 (App Router, Turbopack, Tailwind v4, React 19) frontend + server API routes (`app/`, `components/`, `lib/`, `hooks/`).
- `app/page.tsx`: ULTRON landing page (light theme); `app/assistant/page.tsx`: redesigned monochrome black-and-white desktop AI assistant (`#FFFFFF`, `#F7F7F5`, `#EFEFED`, `#0B0B0C`, `#2B2B2F`, `#6C6C72`, `#E5E5E2`) wrapped in `.assistant-theme` (`app/globals.css`).
- `components/assistant/`: `AssistantExperience.tsx` (two-pane layout, keyboard shortcuts `Ctrl+K`/`Ctrl+B`/`Ctrl+Shift+M`, smart auto-scroll, real state derivation), `AssistantSidebar.tsx` (new chat, grouped history, projects, settings, live system status), `AssistantModals.tsx`, `CoreStage.tsx` + `CoreScene.tsx` (dark 3D particle core with 8 state profiles), `Waveform.tsx` (real mic-amplitude + speaking pulse), `ConversationThread.tsx` + `MarkdownContent.tsx` (safe markdown + syntax-highlighted code blocks), `VoiceInputPanel.tsx` (unified voice/text composer), `ApprovalCard.tsx`, `LatencyReadout.tsx`.
- `lib/assistant/history.ts`: client-side `localStorage` persistence for conversations, projects, and settings + `SystemStatusSnapshot` type.
- `app/api/assistant/messages/route.ts` & `app/api/assistant/stream/route.ts`: Mayson Router LLM endpoints (NDJSON streaming with sentence buffering, TinyFish tool loop, approval gating, per-sentence TTS).
- `app/api/voice/sessions/**`: Next.js-hosted Gnani Prisma v3.0 WebSocket proxy using SSE (`events`) + HTTP chunk POST (`messages`) with `public/pcm-capture.worklet.js` (16 kHz mono PCM16, 1,024-byte frames).
- `app/api/voice/synthesize/route.ts` & `lib/voice/tts.ts`: Gnani Timbre / Voice Cloning REST TTS (`vachana-vc-v1`, speaker embedding from env or `.env.speaker.local`).
- `lib/assistant/tools.ts` & `lib/assistant/tinyfish.ts`: TinyFish search, fetch, and risk-classified web automation tools.
- `lib/computer/tools.ts`: Bridge from the single active Next.js agent (`lib/assistant/agent.ts`) to the local FastAPI computer-use companion (`http://127.0.0.1:8000/api/v1/computer/*`, `x-jarvis-tool-token`), exposing 19 `computer_*` tools (including `computer_get_vscode_workspace`, `computer_list_workspace_files`, and approval-gated `computer_create_file`, `computer_close_application`, `computer_right_click`, `computer_drag_and_drop`), action-status grounding, screenshot base64 stripping, and approval previews.
- `lib/observer/`: Read-only Phase 1 Live Screen Observer (`types.ts`, `service.ts`) capturing 1 FPS in-memory JPEG frames via FastAPI `GET /api/v1/observer/frame` (reusing `capture_screen` + sensitive-window blocking), single latest-frame-only buffer (zero backlog), single-flight multimodal `image_url` requests to `alibaba/qwen3.5-flash` via Mayson Router (`app/api/observer/{state,control}/route.ts`, `components/assistant/ScreenObserverPanel.tsx`).
- `backend/`: Optional FastAPI WebSocket/tool gateway (`app/main.py`, `app/tools.py`, `app/gmail_tools.py`, `app/computer_routes.py`, `app/observer_routes.py`) using `gnani-vachana==0.12.0`, `langchain-tinyfish`, and the Phase 1–2 Windows computer-use package (`app/computer/`: `policy.py`, `screen.py`, `windows_api.py`, `ui_automation.py`, `input_control.py`, `workspace_files.py`, `tools.py`, `agent.py`).
- `lib/hud/`: Shared lightweight state/command/metrics bus (`types.ts`, `state.ts`) for the Iron Man JARVIS-inspired transparent always-on-top Tauri **ULTRON HUD** overlay (`app/hud/page.tsx`, `components/hud/UltronHud.tsx`, `app/api/hud/{state,stop,command}/route.ts`, `backend/app/hud_routes.py`, `src-tauri/capabilities/hud.json`, `src-tauri/src/lib.rs`). Reuses existing `getScreenObserver()` and `/api/v1/computer/stop` (zero duplicate services).
- `src-tauri/`: Minimal Tauri v2 desktop wrapper (`com.ultron.desktop`, `devUrl: http://localhost:3000`, `main` window `url: /assistant` 1440×900, transparent always-on-top `hud` overlay window `url: /hud` 96×96 ↔ 372×536 with narrowly scoped window commands only). Architecture notes & production sidecar recommendation live in `TAURI.md`.
- `lib/gmail/`: Official Gmail REST API v1 + OAuth 2.0 Installed-App PKCE (`S256`) loopback integration (`types.ts`, `token-store.ts` with Windows Credential Manager `advapi32` storage, `oauth.ts`, `mime.ts`, `client.ts` with all 24 operations, `intelligence.ts` Mayson Router briefing, `tools.ts` approval-gated tool registry). Docs in `GMAIL_SETUP.md`.
- `app/api/gmail/**`: Server routes (`status`, `connect`, `disconnect`, `inbox`, `briefing`, `messages/[id]`, `threads/[id]`, `drafts`, `actions`).
- `backend/app/gmail_tools.py`: Optional LangChain `StructuredTool` wrappers mirroring the Gmail REST tools & approval rules.
- `components/assistant/GmailPanel.tsx`: Monochrome slide-over Gmail panel (connect/disconnect, unread count, search, inbox preview, AI briefing, drafts, send confirmation).
- Package manager: `bun` (`bun.lock`, `bun install`, `bun test`); Next.js dev/build run via `node`; Tauri CLI (`@tauri-apps/cli@2.13.1`) via `bun run tauri:dev`.

## Current Work
- Status: ULTRON HUD transparent always-on-top Tauri overlay built & verified live
- Goal: Floating circular ULTRON orb + expandable monochrome dark glass HUD panel (with subtle `#38BDF8` cyan highlights) reusing existing backend APIs and state.
- Decisions:
  - Implemented `hud` window in `src-tauri/tauri.conf.json` (`transparent: true`, `decorations: false`, `alwaysOnTop: true`, `skipTaskbar: true`, `focus: false`, `96×96` compact orb ↔ `372×536` expanded panel) with 5 narrowly scoped window commands (`hud_resize`, `hud_set_position`, `hud_get_position`, `hud_set_ignore_cursor`, `hud_focus_main`) and `capabilities/hud.json` scoped strictly to `windows: ["hud"]`.
  - Closing `main` cleanly closes `hud`.
  - Added read-only on-demand `GET /api/v1/hud/metrics` (`backend/app/hud_routes.py`, reusing `psutil` + optional cached `nvidia-smi` GPU probe + `get_active_window`).
  - Added shared state/command bus (`lib/hud/state.ts`, `/api/hud/{state,command,stop}`) merging main-window assistant state, existing `getScreenObserver().getSnapshot()`, and cached metrics. `POST /api/hud/stop` halts Screen Observer, calls `/api/v1/computer/stop`, and increments `stopSeq` so `AssistantExperience.tsx` aborts active streams & audio.
- Changed Paths:
  - `backend/app/hud_routes.py` (new), `backend/app/main.py`, `backend/tests/test_hud.py` (new)
  - `lib/hud/{types,state}.ts` (new), `lib/hud/__tests__/state.test.ts` (new)
  - `app/api/hud/{state,stop,command}/route.ts` (new), `app/hud/page.tsx` (new), `components/hud/UltronHud.tsx` (new), `app/globals.css`
  - `components/assistant/AssistantExperience.tsx` (lightweight state publisher + remote command/stop listener)
  - `src-tauri/tauri.conf.json`, `src-tauri/capabilities/hud.json` (new), `src-tauri/src/lib.rs`
- Next: Re-run live `"Type Hello from ULTRON"` through `/api/assistant/stream` while desktop is unlocked; then Phase 3–5 (voice steering/hotkey, FinSight dev agent, Computer Use UI mode).
- Blocker: Desktop entered Windows Lock Screen during E2E 2 (causing `SetForegroundWindow: Access is denied` & PyAutoGUI FAILSAFE as expected); `FinSight` folder path still needed from user.
- Risks:
  - `.env.local.example` and `backend/.env.example` still contain invalid Gnani SDK values (`auto`, `text`).
  - `backend/app/tools.py` still checks risk before tool existence (`test_execute_tool_rejects_an_unknown_tool` fails).
  - `lib/assistant/tools.ts` `MUTATING_ACTION` still includes `report|reporting`, which triggers approval on read-only goals containing "report".
  - `JARVIS_TOOL_TOKEN` and `MAYSON_ROUTER_API_KEY` must be set in `backend/.env` when running the FastAPI companion standalone.

## Verification
- `cargo check` (with `CARGO_TARGET_DIR=%USERPROFILE%\.cargo\target\ultron` to avoid Windows `MAX_PATH` `LNK1104` on the 96-char repo folder): exit 0 (2m 10s, 0 errors, 0 warnings).
- `bun run tauri:dev`: compiled `ultron.exe` (12,650,496 bytes, 2m 34s) and launched native Windows window (`MainWindowTitle: "ULTRON"`, `Responding: True`), which loaded `GET /assistant` (200), `GET /api/assistant/messages` (200), and `GET /api/voice/synthesize` (200).
- Prerequisites installed on Windows: `Rustlang.Rustup` `1.29.3` (`rustc`/`cargo 1.100.1`, `stable-x86_64-pc-windows-msvc`), `Microsoft.VisualStudio.2022.BuildTools` `17.14.47` (`MSVC 14.44.35207` / `cl.exe` `19.44.35230`), `WebView2 159.0.4402.72`.
- `backend/.venv` + `pip install -r requirements.txt pytest httpx`: exit 0 (Python 3.13.17, `gnani-vachana==0.12.0`).
- `bun test`: 41 pass, 2 skip (`tinyfish.smoke.test.ts`, `gmail.smoke.test.ts`), 0 fail.
- `backend/.venv/Scripts/python.exe -m pytest backend/tests -v`: 35 pass, 1 pre-existing fail (`test_execute_tool_rejects_an_unknown_tool`). `test_computer_agent.py`: 17 pass, 0 fail, 0 warnings (after switching `mss.mss` -> `mss.MSS`).
- Real Windows desktop acceptance tests (Phase 1–2):
  - TEST 1 (Notepad): `open_application` + `focus_application` (fixed via `AttachThreadInput`) + `type_text("Hello from ULTRON")` verified in window title (`*Hello from ULTRON - Notepad`) and UIA tree (35 elements); cleared & closed cleanly.
  - TEST 2 (VS Code): detected active `Code.exe` window with current repo workspace.
  - TEST 3 (Live Mayson Vision): `alibaba/qwen3.5-flash` ran UIA step 1 -> `capture_screen` -> vision step 2 accurately describing Chrome; `2784` tokens, `$0.000695`, `persisted: False`.
  - TEST 4 (Scroll): `scroll(amount=-3)` ok (`250.3 ms`).
  - TEST 5 (Cancel): `cancel_event.set()` stopped `run_computer_task` with `status: "cancelled"`.
  - TEST 6 (FinSight): skipped (`FinSight` directory not found).
- `node node_modules/typescript/bin/tsc --noEmit`: exit 0 (0 errors).
- `node node_modules/next/dist/bin/next build`: exit 0 (Turbopack compiled in 6.3s, TypeScript passed in 11.6s, all 6 static pages generated; 1 dynamic `resolve(process.cwd(), value)` warning in `lib/voice/tts.ts:154`).
- `node node_modules/eslint/bin/eslint.js`: exit 0 (0 errors, 0 warnings).
- Live endpoint smoke checks (configured `.env.local` + `.env.speaker.local`, Next.js `localhost:3000`): `GET /api/assistant/messages` 200 (`configured: true`, `toolsConnected: true`, `alibaba/qwen3.5-flash`); `POST /api/assistant/messages` 200 (3.35s); `POST /api/assistant/stream` 200 (1.74s plain, 6.25s with live `tinyfish_search` tool loop + 5 sources, 5.74s with `voice: true` returning 2 `audio/wav` chunks / ~212 KB, 0 errors); `bun --env-file=.env.local test lib/assistant/__tests__/tinyfish.smoke.test.ts` 1 pass (3.71s); `POST /api/voice/sessions` 201 (0.51s live Gnani Prisma v3.0 WS handshake) + stop 200; `GET /api/voice/synthesize` 200 (`configured: true`, `reason: "ready"`, `[1, 768]` `torch.bfloat16`); `POST /api/voice/synthesize` 200 (2.19s, valid RIFF `audio/wav`, 110,630 bytes).

## Recent History
- 2026-12-22: Implemented and verified Phase 0–2 Windows computer-use agent (`backend/app/computer/`, `computer_routes.py`, `test_computer_agent.py`); fixed `AttachThreadInput` foreground focus, `asyncio.to_thread` on `/run`, and `mss.MSS` deprecation.
- 2026-12-22: Set up frontend (Bun) and backend (Python 3.13 venv), ran tests/lint/tsc/build, probed all live endpoints, documented 3 real bugs + `.env` mismatches + lint findings.

## Notes
- Add durable human or agent guidance here.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
