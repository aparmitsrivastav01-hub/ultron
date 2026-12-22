import { afterEach, describe, expect, it } from "bun:test";

import {
  createDraft,
  getEmail,
  getThread,
  listEmails,
  searchBySender,
  updateDraft,
} from "../client";
import { base64UrlEncode, buildRawMimeMessage, sanitizeHeaderValue } from "../mime";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const tokenProvider = async () => "mock-token";

describe("Gmail MIME helpers", () => {
  it("strips CR/LF from headers to block header injection", () => {
    const raw = buildRawMimeMessage({
      to: "alice@example.com\r\nBcc: evil@attacker.com",
      subject: "Hi\r\nX-Injected: true",
      body: "Hello there",
    });
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    expect(sanitizeHeaderValue("a\r\nb")).toBe("a b");
    expect(decoded).not.toContain("\r\nBcc: evil@attacker.com");
    expect(decoded).not.toContain("\r\nX-Injected:");
    expect(decoded).toContain("Hello there");
  });
});

describe("Gmail REST client", () => {
  it("lists inbox emails and parses headers/flags", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/messages?q=")) {
        return json({ messages: [{ id: "m1", threadId: "t1" }], resultSizeEstimate: 1 });
      }
      if (url.includes("/messages/m1?")) {
        return json({
          id: "m1",
          threadId: "t1",
          labelIds: ["INBOX", "UNREAD", "IMPORTANT"],
          snippet: "Internship interview invite",
          payload: {
            headers: [
              { name: "From", value: "Akshansh Bhaiya <akshansh@example.com>" },
              { name: "Subject", value: "Internship update" },
              { name: "Date", value: "Tue, 22 Dec 2026 10:00:00 +0530" },
            ],
          },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const res = await listEmails({ query: "is:unread" }, { tokenProvider });
    expect(res.messages).toHaveLength(1);
    expect(res.messages[0].subject).toBe("Internship update");
    expect(res.messages[0].unread).toBe(true);
    expect(res.messages[0].important).toBe(true);
  });

  it("quotes multi-word sender search queries", async () => {
    let seenUrl = "";
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      seenUrl = String(input);
      return json({ messages: [] });
    }) as typeof fetch;

    await searchBySender("Akshansh Bhaiya", 5, { tokenProvider });
    expect(new URL(seenUrl).searchParams.get("q")).toBe('from:"Akshansh Bhaiya"');
  });

  it("reads full email body and thread messages", async () => {
    const body = base64UrlEncode("Hi! Please find the internship details.");
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/messages/m2")) {
        return json({
          id: "m2",
          threadId: "t2",
          labelIds: ["INBOX"],
          payload: {
            mimeType: "multipart/mixed",
            headers: [
              { name: "From", value: "hr@company.com" },
              { name: "Subject", value: "Next Steps" },
              { name: "Message-ID", value: "<abc@company.com>" },
            ],
            parts: [
              { mimeType: "text/plain", body: { data: body } },
              { filename: "offer.pdf", mimeType: "application/pdf", body: { size: 4200, attachmentId: "att1" } },
            ],
          },
        });
      }
      if (url.includes("/threads/t2")) {
        return json({
          id: "t2",
          messages: [
            { id: "m2", threadId: "t2", payload: { mimeType: "text/plain", body: { data: body } } },
          ],
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const msg = await getEmail("m2", { tokenProvider });
    expect(msg.bodyText).toContain("internship details");
    expect(msg.attachments).toHaveLength(1);
    expect(msg.attachments[0].filename).toBe("offer.pdf");

    const thread = await getThread("t2", { tokenProvider });
    expect(thread.messages).toHaveLength(1);
  });

  it("creates and updates drafts cleanly", async () => {
    let lastMethod = "";
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      lastMethod = init?.method ?? "GET";
      return json({ id: "d1", message: { id: "dm1", threadId: "t1" } });
    }) as typeof fetch;

    const created = await createDraft(
      { to: "team@example.com", subject: "Draft", body: "Hello" },
      { tokenProvider },
    );
    expect(lastMethod).toBe("POST");
    expect(created.id).toBe("d1");

    const updated = await updateDraft(
      { draftId: "d1", to: "team@example.com", subject: "Draft v2", body: "Updated" },
      { tokenProvider },
    );
    expect(lastMethod).toBe("PUT");
    expect(updated.subject).toBe("Draft v2");
  });

  it("retries once on 401 after refreshing token and handles 429 failures", async () => {
    let refreshes = 0;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      if (calls === 1) return json({ error: { message: "Token expired" } }, 401);
      return json({ messages: [] });
    }) as unknown as typeof fetch;

    const res = await listEmails(
      { query: "in:inbox" },
      {
        tokenProvider: async (force) => {
          if (force) refreshes += 1;
          return force ? "new-token" : "old-token";
        },
      },
    );
    expect(refreshes).toBe(1);
    expect(res.messages).toEqual([]);

    globalThis.fetch = (async () =>
      json({ error: { message: "Rate limit" } }, 429)) as unknown as typeof fetch;
    await expect(listEmails({}, { tokenProvider })).rejects.toMatchObject({
      code: "GMAIL_RATE_LIMITED",
    });
  });
});
