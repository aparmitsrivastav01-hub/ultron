from __future__ import annotations

import asyncio
import sys
import types
from dataclasses import dataclass
from types import SimpleNamespace

from fastapi.testclient import TestClient

from app.main import app


@dataclass
class FakeTranscriptEvent:
    text: str = "Ultron, open VS Code."
    segment_index: int = 1
    detected_language_code: str = "en-IN"
    latency: int = 280


@dataclass
class FakeProcessingEvent:
    pass


@dataclass
class FakeErrorEvent:
    message: str = "fake provider error"


class FakeGnaniStream:
    def __init__(self) -> None:
        self.connected_config = SimpleNamespace(sample_rate=16000)
        self.events: asyncio.Queue[object] = asyncio.Queue()
        self._has_transcribed = False

    def __aiter__(self):
        return self

    async def __anext__(self):
        event = await self.events.get()
        return event

    async def send_audio(self, audio: bytes) -> None:
        assert len(audio) == 1024
        if not self._has_transcribed:
            self._has_transcribed = True
            await self.events.put(FakeProcessingEvent())

            async def send_final_transcript() -> None:
                # Simulate provider latency: the final result arrives after the
                # browser has already sent its stop control frame.
                await asyncio.sleep(0.12)
                await self.events.put(FakeTranscriptEvent())

            asyncio.create_task(send_final_transcript())


class FakeGnaniClient:
    last_kwargs: dict[str, object] | None = None
    stream: FakeGnaniStream

    def __init__(self, **kwargs) -> None:
        type(self).last_kwargs = kwargs
        type(self).stream = FakeGnaniStream()

    async def __aenter__(self):
        return type(self).stream

    async def __aexit__(self, exc_type, exc, tb):
        return False


def install_fake_gnani(monkeypatch) -> None:
    package = types.ModuleType("gnani")
    stt = types.ModuleType("gnani.stt")
    stt.GnaniSTTStreamClient = FakeGnaniClient
    stt.StreamErrorEvent = FakeErrorEvent
    stt.StreamProcessingEvent = FakeProcessingEvent
    stt.StreamTranscriptEvent = FakeTranscriptEvent
    package.stt = stt
    monkeypatch.setitem(sys.modules, "gnani", package)
    monkeypatch.setitem(sys.modules, "gnani.stt", stt)


def test_voice_socket_streams_audio_and_drains_final_transcript(monkeypatch) -> None:
    install_fake_gnani(monkeypatch)
    monkeypatch.setenv("GNANI_API_KEY", "test-api-key")

    with TestClient(app) as client:
        with client.websocket_connect("/api/v1/voice/stream") as websocket:
            ready = websocket.receive_json()
            assert ready["type"] == "ready"
            assert ready["provider"] == "Gnani Prisma v3.0"

            websocket.send_bytes(b"\x00" * 1024)
            websocket.send_json({"type": "stop"})

            events = []
            for _ in range(3):
                event = websocket.receive_json()
                events.append(event)
                if event["type"] == "stopped":
                    break

            transcript = next(event for event in events if event["type"] == "transcript")
            assert transcript["text"] == "Ultron, open VS Code."
            assert transcript["is_final"] is True
            assert events[-1]["type"] == "stopped"

    assert FakeGnaniClient.last_kwargs is not None
    assert FakeGnaniClient.last_kwargs["model"] == "prisma-v3.0"
    assert FakeGnaniClient.last_kwargs["language_code"] == "indic-auto"
    assert FakeGnaniClient.last_kwargs["format"] == "transcribe"
    assert FakeGnaniClient.last_kwargs["sample_rate"] == 16000
