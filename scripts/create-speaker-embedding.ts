/**
 * Derives the speaker embedding for a cloned voice from a reference recording.
 *
 *   bun scripts/create-speaker-embedding.ts <reference.wav|reference.mp3>
 *
 * This calls the documented Gnani Voice Clone Embeddings endpoint:
 *   POST https://api.vachana.ai/api/v1/tts/voice-clone/embeddings
 * and saves `data.voice_clone_embedding` to .env.speaker.local (git-ignored).
 *
 * It does not create or replace any voice profile in the Gnani dashboard: the
 * same voice, from the same recording, simply becomes addressable by the API.
 * Use the same recording you used for the `ultron` profile so the voice matches.
 */

import { chmod, readFile, writeFile } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";

const ENDPOINT = "https://api.vachana.ai/api/v1/tts/voice-clone/embeddings";
const OUTPUT_FILE = ".env.speaker.local";

function fail(message: string): never {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

const input = process.argv[2];

if (!input || input === "--help" || input === "-h") {
  console.log(
    [
      "",
      "Usage: bun scripts/create-speaker-embedding.ts <reference.wav|reference.mp3>",
      "",
      "  reference clip  5 to 30 seconds of one person speaking, WAV or MP3",
      "",
      `Writes the speaker embedding to ${OUTPUT_FILE} (git-ignored).`,
      "Requires GNANI_API_KEY in .env.",
      "",
    ].join("\n"),
  );
  process.exit(input ? 0 : 1);
}

const apiKey = process.env.GNANI_API_KEY?.trim();
if (!apiKey) {
  fail("GNANI_API_KEY is missing. Add it to .env and run this again.");
}

const filePath = resolve(process.cwd(), input);
const extension = extname(filePath).toLowerCase();
const mimeType =
  extension === ".wav" ? "audio/wav" : extension === ".mp3" ? "audio/mpeg" : null;

if (!mimeType) {
  fail("Use a .wav or .mp3 recording of 5 to 30 seconds.");
}

let audio: Buffer;
try {
  audio = await readFile(filePath);
} catch {
  fail(`Could not read ${input}.`);
}

if (audio.byteLength === 0) {
  fail("That recording is empty.");
}

console.log(`\nUploading ${basename(filePath)} (${Math.round(audio.byteLength / 1024)} KB)…`);

const form = new FormData();
form.append("audio_file", new Blob([new Uint8Array(audio)], { type: mimeType }), basename(filePath));

let response: Response;
try {
  response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "X-API-Key-ID": apiKey },
    body: form,
  });
} catch {
  fail("The Gnani API could not be reached. Check your connection and try again.");
}

const raw = await response.text();

if (!response.ok) {
  fail(
    `Gnani rejected the recording (${response.status}): ${
      raw.trim() || "no details returned"
    }`,
  );
}

let payload: unknown;
try {
  payload = JSON.parse(raw) as unknown;
} catch {
  fail("Gnani returned an unexpected response.");
}

const embedding = (payload as { data?: { voice_clone_embedding?: unknown } })?.data
  ?.voice_clone_embedding;

if (
  typeof embedding !== "object" ||
  embedding === null ||
  typeof (embedding as { embedding?: unknown }).embedding !== "string" ||
  !Array.isArray((embedding as { shape?: unknown }).shape) ||
  typeof (embedding as { dtype?: unknown }).dtype !== "string"
) {
  fail("Gnani did not return a speaker embedding for that recording.");
}

await writeFile(OUTPUT_FILE, JSON.stringify(embedding), "utf8");
await chmod(OUTPUT_FILE, 0o600).catch(() => undefined);

const shape = (embedding as { shape: number[] }).shape.join(" × ");

console.log(
  [
    `\n✓ Speaker embedding saved to ${OUTPUT_FILE} (git-ignored, readable by you only).`,
    `  Shape ${shape}, dtype ${(embedding as { dtype: string }).dtype}.`,
    "",
    "Voice replies are now connected. Restart the app if it is running, then",
    "check http://localhost:3000/api/voice/synthesize — it should report",
    '  "configured": true.',
    "",
    "Do not commit that file or share it: a speaker embedding is a voice.",
    "",
  ].join("\n"),
);
