export interface SentenceChunk {
  /** Position of this sentence in the reply, starting at 0. */
  index: number;
  /** Raw model text, still carrying any markdown the model wrote. */
  raw: string;
}

const TERMINATORS = new Set([".", "!", "?", "…", "।", "؟", "!", "?"]);
const CLOSERS = new Set(['"', "'", "”", "’", ")", "]", "»"]);

const ABBREVIATIONS = new Set([
  "mr",
  "mrs",
  "ms",
  "dr",
  "prof",
  "sr",
  "jr",
  "st",
  "vs",
  "etc",
  "e.g",
  "i.e",
  "fig",
  "approx",
  "inc",
  "ltd",
  "co",
]);

export interface SentenceBufferOptions {
  /**
   * A sentence longer than this is cut at a word boundary so speech can start
   * instead of waiting for a terminator that may never arrive.
   */
  maxChars?: number;
}

/**
 * Turns a stream of model tokens into complete sentences the moment each one
 * ends. Nothing waits for the full reply: the first finished sentence is
 * returned on the same tick its final character arrives.
 */
export class SentenceBuffer {
  private pending = "";
  private index = 0;
  private readonly maxChars: number;

  constructor(options: SentenceBufferOptions = {}) {
    this.maxChars = options.maxChars ?? 200;
  }

  /** Adds a token delta and returns every sentence it completed. */
  push(delta: string): SentenceChunk[] {
    if (!delta) return [];
    this.pending += delta;
    return this.drain();
  }

  /** Returns whatever is left when the model stops. */
  flush(): SentenceChunk[] {
    const chunks: SentenceChunk[] = [];
    const rest = this.pending.trim();
    this.pending = "";
    if (rest) chunks.push({ index: this.index++, raw: rest });
    return chunks;
  }

  private drain(): SentenceChunk[] {
    const chunks: SentenceChunk[] = [];

    for (;;) {
      const cut = this.findBoundary();
      if (cut === -1) break;
      const raw = this.pending.slice(0, cut).trim();
      this.pending = this.pending.slice(cut);
      if (raw) chunks.push({ index: this.index++, raw });
    }

    if (this.pending.length > this.maxChars) {
      const window = this.pending.slice(0, this.maxChars);
      const space = window.lastIndexOf(" ");
      const cut = space > this.maxChars * 0.5 ? space + 1 : this.maxChars;
      const raw = this.pending.slice(0, cut).trim();
      this.pending = this.pending.slice(cut);
      if (raw) chunks.push({ index: this.index++, raw });
    }

    return chunks;
  }

  /** Index just past the first confirmed sentence boundary, or -1. */
  private findBoundary(): number {
    for (let i = 0; i < this.pending.length; i += 1) {
      if (!TERMINATORS.has(this.pending[i])) continue;

      let end = i + 1;
      while (end < this.pending.length && CLOSERS.has(this.pending[end])) {
        end += 1;
      }

      // The next character has not arrived yet, so this boundary cannot be
      // confirmed without guessing. Wait for more text.
      if (end >= this.pending.length) return -1;

      if (!/\s/.test(this.pending[end])) continue;
      if (this.pending[i] === "." && this.isAbbreviation(i)) continue;

      return end;
    }

    return -1;
  }

  private isAbbreviation(index: number): boolean {
    const previous = this.pending[index - 1];
    const next = this.pending[index + 1];
    // A decimal number such as 3.14 is not the end of a sentence.
    if (previous && /\d/.test(previous) && next && /\d/.test(next)) return true;

    let start = index;
    while (start > 0 && /[A-Za-z.]/.test(this.pending[start - 1])) start -= 1;

    const token = this.pending.slice(start, index).toLowerCase();
    return token.length > 0 && ABBREVIATIONS.has(token);
  }
}
