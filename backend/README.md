# ULTRON voice backend

FastAPI WebSocket gateway for browser microphone audio and Gnani Prisma v3.0 streaming speech-to-text.

## Requirements

- Python 3.10+
- A Gnani API key with Prisma STT access
- Node.js app running separately on port 3000

## Setup (Windows PowerShell)

The quickest route is the helper script. It creates the virtual environment, installs the
requirements, and asks for your Gnani API key the first time:

```powershell
cd backend
.\run.ps1
```

Your key is hidden while you type and is written to `backend/.env`, which is excluded from
version control. Run `.\run.ps1` again later to start the API; it will not ask again.

### Manual setup

```powershell
cd backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Add your key to `backend/.env`:

```env
GNANI_API_KEY=your_real_key_here
```

Then start the API:

```powershell
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Health check: http://127.0.0.1:8000/health

## Voice WebSocket

`ws://127.0.0.1:8000/api/v1/voice/stream`

The browser captures mono PCM16 audio, resamples it to 16 kHz in an AudioWorklet, and sends exact 1,024-byte frames. The FastAPI process forwards each frame to the official `gnani-vachana` SDK. Transcript segments are emitted as JSON WebSocket events. The API key is never exposed to the browser.

Default Prisma settings:

- Model: `prisma-v3.0`
- Language: `indic-auto` (automatic language identification)
- Format: `transcribe` (supported streaming transcription format)
- Sample rate: 16,000 Hz

The streaming endpoint returns the text format supplied by Prisma for the selected language. Keep this value aligned with the streaming API contract; batch-only output formats should not be assumed to work for live WebSocket sessions.

## Frontend configuration

In the repository root, create `.env.local`:

```env
NEXT_PUBLIC_ULTRON_WS_URL=ws://127.0.0.1:8000/api/v1/voice/stream
```

## Notes

- This milestone performs speech-to-text only. It does not call an LLM or execute tools.
- Prisma emits completed transcript segments after voice activity detection; it does not provide a word-by-word interim transcript in this integration.
- Use `localhost` or HTTPS for browser microphone permission. A remote HTTPS frontend must connect to a secure `wss://` backend URL.
- Never commit `.env` or share the API key.
