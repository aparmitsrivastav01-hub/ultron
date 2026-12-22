import { describe, expect, it } from "bun:test";

import { tinyFishFetch, tinyFishSearch } from "../tinyfish";

/**
 * Optional live check. It only runs when TINYFISH_API_KEY is present in the
 * environment, so the normal test run never touches the network or costs
 * anything. Run it on purpose with:
 *
 *   TINYFISH_API_KEY=... bun test lib/assistant/__tests__/tinyfish.smoke.test.ts
 */
const liveIt = process.env.TINYFISH_API_KEY?.trim() ? it : it.skip;

describe("TinyFish live smoke test", () => {
  liveIt(
    "searches the web and reads the first result",
    async () => {
      const search = await tinyFishSearch({
        query: "TinyFish web search API for AI agents",
        purpose: "Smoke test from the JARVIS test suite",
      });

      expect(search.ok).toBe(true);
      expect(search.sources.length).toBeGreaterThan(0);
      expect(search.sources[0].url).toStartWith("http");

      const page = await tinyFishFetch({ urls: [search.sources[0].url] });
      expect(page.ok).toBe(true);
      expect(page.content.length).toBeGreaterThan(50);
    },
    60_000,
  );
});
