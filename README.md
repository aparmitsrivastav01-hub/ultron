# ULTRON

A personal assistant prototype. The current working slice is a conversation loop:

1. **Speech in** — the assistant page captures microphone audio in the browser and streams PCM to the app's own voice routes, which hold the Gnani Prisma v3.0 connection and the API key on the server.
2. **Thinking** — the finished transcript or a typed request goes to the Mayson Router (OpenAI-compatible chat completions) through a server route.
3. **Speech out** — the completed reply is sent to Gnani voice cloning (Timbre) and played back in the configured cloned voice.

Nothing runs on your devices yet, and no tools are connected. The assistant says so rather than implying otherwise.

## Run locally

```powershell
Copy-Item .env.local.example .env.local
npm install
npm run dev
```

Open http://localhost:3000/assistant. Fill in `.env.local` first:

- `GNANI_API_KEY` — used for both speech recognition and voice output.
- `GNANI_TTS_SPEAKER_EMBEDDING` — the speaker embedding of your cloned voice. The provider addresses a cloned voice by this embedding, not by its profile name; there is no API that lists saved dashboard voices.
- `MAYSON_ROUTER_BASE_URL`, `MAYSON_ROUTER_API_KEY`, `MAYSON_ROUTER_DEFAULT_MODEL` — the model provider.

If `GNANI_TTS_SPEAKER_EMBEDDING` is missing, replies still appear as text and the page says plainly that voice replies are not configured.

### Connecting your cloned voice

A voice saved in the Gnani dashboard (for example `ultron`) is not addressable by name: the Voice Cloning API only accepts a speaker embedding. Two ways to supply it:

```powershell
bun scripts/create-speaker-embedding.ts path\to\reference.wav
```

That uploads the reference clip to the documented Voice Clone Embeddings endpoint and saves the embedding to `.env.speaker.local` (git-ignored), which the server picks up automatically. Use the same recording you used for the `ultron` profile so the voice matches — no new profile is created in the dashboard.

Or paste the `data.voice_clone_embedding` object into `GNANI_TTS_SPEAKER_EMBEDDING`, or set `GNANI_TTS_SPEAKER_EMBEDDING_PATH` to a JSON file.

The `ultron` embedding is now saved at `.env.speaker.local` (git-ignored, never committed), shape `[1, 768]`, dtype `torch.bfloat16`. It is sent to the provider exactly as exported — the API accepts the `bfloat16` tensor unchanged, so no dtype conversion is applied.

`GET /api/voice/synthesize` reports `configured` plus the reason when it is not (`disabled`, `missing_api_key`, `missing_speaker_embedding`) and never returns the key or the embedding.

## Voice output

`POST /api/voice/synthesize` with `{ "text": "…" }` returns audio (`audio/wav` by default). `GET` on the same path reports whether voice output is configured, without revealing any secret.

- One reply at a time. A new reply stops the previous one.
- Speech is generated only from a finished reply, never from partial text.
- Long replies are split on sentence boundaries so every part stays inside the provider's 2,048-character limit, and played in order.
- Nothing is stored: audio lives only in the page while it plays, and is released when playback ends, is stopped, or the page is left.

## Current scope

- Implemented: browser microphone capture, Gnani Prisma v3.0 streaming ASR, Mayson Router replies, Gnani cloned-voice output with play, stop and replay controls.
- Not yet implemented: tools, memory, desktop automation, mobile and wearable clients.

See [`backend/README.md`](backend/README.md) for the optional local FastAPI gateway and [`AGENTS.md`](AGENTS.md) for repository notes.
