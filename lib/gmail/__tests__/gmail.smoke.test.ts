import { describe, expect, it } from "bun:test";

import { getUnreadCount, listEmails } from "../client";
import { gmailConnected } from "../oauth";

/**
 * Optional read-only real-account test. Never sends or modifies any email.
 * Run explicitly with:
 *   GMAIL_LIVE_TEST=1 bun --env-file=.env.local test lib/gmail/__tests__/gmail.smoke.test.ts
 */
const enabled = process.env.GMAIL_LIVE_TEST === "1";
const liveIt = enabled ? it : it.skip;

describe("Gmail live read-only smoke test", () => {
  liveIt("reads inbox count and latest subjects without modifying mail", async () => {
    expect(await gmailConnected()).toBe(true);
    const [unread, latest] = await Promise.all([
      getUnreadCount(),
      listEmails({ query: "in:inbox", maxResults: 5 }),
    ]);
    expect(unread).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(latest.messages)).toBe(true);
  });
});
