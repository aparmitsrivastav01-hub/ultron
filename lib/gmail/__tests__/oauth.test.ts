import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";

import {
  buildAuthorizationUrl,
  disconnectGmail,
  exchangeCodeForTokens,
  generateOAuthState,
  generatePkcePair,
  getValidAccessToken,
  refreshAccessToken,
  verifyOAuthState,
} from "../oauth";
import {
  clearCachedAccessToken,
  MemoryTokenStore,
  setTokenStoreForTesting,
} from "../token-store";
import { GMAIL_SCOPE } from "../types";

const originalFetch = globalThis.fetch;
const originalClientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
const originalClientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;

beforeEach(() => {
  process.env.GOOGLE_OAUTH_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = "test-client-secret";
  setTokenStoreForTesting(new MemoryTokenStore());
  clearCachedAccessToken();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  setTokenStoreForTesting(null);
  clearCachedAccessToken();
  if (originalClientId === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_ID;
  else process.env.GOOGLE_OAUTH_CLIENT_ID = originalClientId;
  if (originalClientSecret === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  else process.env.GOOGLE_OAUTH_CLIENT_SECRET = originalClientSecret;
});

describe("Gmail OAuth PKCE & state", () => {
  it("generates valid S256 PKCE verifier/challenge pairs", () => {
    const { verifier, challenge } = generatePkcePair();
    const expected = createHash("sha256").update(verifier).digest("base64url");
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(challenge).toBe(expected);
  });

  it("validates state strictly with constant-time comparison", () => {
    const state = generateOAuthState();
    expect(verifyOAuthState(state, state)).toBe(true);
    expect(verifyOAuthState(state, `${state}x`)).toBe(false);
    expect(verifyOAuthState(state, "different")).toBe(false);
    expect(verifyOAuthState(state, null)).toBe(false);
  });

  it("builds authorization URL with minimal gmail.modify scope and offline PKCE", () => {
    const url = new URL(
      buildAuthorizationUrl({
        clientId: "cid",
        redirectUri: "http://127.0.0.1:4321/callback",
        state: "st123",
        codeChallenge: "ch123",
      }),
    );
    expect(url.searchParams.get("scope")).toBe(GMAIL_SCOPE);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("state")).toBe("st123");
    expect(url.searchParams.get("prompt")).toBe("consent");
  });

  it("exchanges authorization code using PKCE verifier", async () => {
    let capturedBody = "";
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = String(init?.body ?? "");
      return new Response(
        JSON.stringify({
          access_token: "acc-1",
          refresh_token: "ref-1",
          expires_in: 3600,
          scope: GMAIL_SCOPE,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const result = await exchangeCodeForTokens({
      config: { clientId: "cid", clientSecret: "sec" },
      code: "code-1",
      codeVerifier: "verifier-1",
      redirectUri: "http://127.0.0.1:5000/callback",
    });

    expect(result.accessToken).toBe("acc-1");
    expect(result.refreshToken).toBe("ref-1");
    expect(capturedBody).toContain("code_verifier=verifier-1");
    expect(capturedBody).toContain("grant_type=authorization_code");
  });

  it("refreshes access tokens and surfaces invalid_grant cleanly", async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "invalid_grant" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })) as unknown as typeof fetch;

    await expect(
      refreshAccessToken({ clientId: "cid" }, "revoked-token"),
    ).rejects.toMatchObject({ code: "GMAIL_AUTH_FAILED" });
  });

  it("caches refreshed access tokens via getValidAccessToken", async () => {
    const store = new MemoryTokenStore();
    await store.set({
      refreshToken: "ref-ok",
      scope: GMAIL_SCOPE,
      email: "me@example.com",
      connectedAt: Date.now(),
    });
    setTokenStoreForTesting(store);

    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response(JSON.stringify({ access_token: "fresh-1", expires_in: 3600 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const first = await getValidAccessToken();
    const second = await getValidAccessToken();
    expect(first).toBe("fresh-1");
    expect(second).toBe("fresh-1");
    expect(calls).toBe(1);
  });

  it("revokes refresh token and clears store on disconnect", async () => {
    const store = new MemoryTokenStore();
    await store.set({
      refreshToken: "ref-bye",
      scope: GMAIL_SCOPE,
      email: "me@example.com",
      connectedAt: Date.now(),
    });
    setTokenStoreForTesting(store);

    let revokeBody = "";
    globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      revokeBody = String(init?.body ?? "");
      return new Response("", { status: 200 });
    }) as typeof fetch;

    const out = await disconnectGmail();
    expect(out.revoked).toBe(true);
    expect(revokeBody).toContain("token=ref-bye");
    expect(await store.get()).toBeNull();
  });
});
