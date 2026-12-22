import { spawn } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { isAbsolute, resolve } from "node:path";

import {
  clearCachedAccessToken,
  getCachedAccessToken,
  getTokenStore,
  setCachedAccessToken,
} from "./token-store";
import { GMAIL_SCOPE, GmailError, type GmailStatus } from "./types";

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";
const GMAIL_PROFILE_ENDPOINT = "https://gmail.googleapis.com/gmail/v1/users/me/profile";
const OAUTH_TIMEOUT_MS = 3 * 60_000;

export interface GoogleOAuthClientConfig {
  clientId: string;
  clientSecret?: string;
}

/**
 * Reads Desktop-app OAuth 2.0 client settings from environment variables or a
 * local Google Cloud `client_secret_*.json` file (git-ignored). Never returned
 * to the browser.
 */
export function readGoogleOAuthConfig(): GoogleOAuthClientConfig | null {
  const directId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const directSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  if (directId) {
    return {
      clientId: directId,
      ...(directSecret ? { clientSecret: directSecret } : {}),
    };
  }

  const secretPath = process.env.GOOGLE_OAUTH_CLIENT_SECRET_PATH?.trim();
  if (!secretPath) return null;

  try {
    const resolved = isAbsolute(secretPath)
      ? secretPath
      : resolve(/*turbopackIgnore: true*/ process.cwd(), secretPath);
    const parsed = JSON.parse(readFileSync(resolved, "utf8")) as {
      installed?: { client_id?: string; client_secret?: string };
      web?: { client_id?: string; client_secret?: string };
    };
    const block = parsed.installed ?? parsed.web;
    if (!block?.client_id) return null;
    return {
      clientId: block.client_id.trim(),
      ...(block.client_secret ? { clientSecret: block.client_secret.trim() } : {}),
    };
  } catch {
    return null;
  }
}

export function generatePkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function generateOAuthState(): string {
  return randomBytes(32).toString("base64url");
}

export function verifyOAuthState(expected: string, received: string | null): boolean {
  if (!expected || !received) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(received, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function buildAuthorizationUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const query = new URLSearchParams({
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    response_type: "code",
    scope: GMAIL_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state: params.state,
    code_challenge: params.codeChallenge,
    code_challenge_method: "S256",
  });
  return `${GOOGLE_AUTH_ENDPOINT}?${query.toString()}`;
}

export async function exchangeCodeForTokens(params: {
  config: GoogleOAuthClientConfig;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<{ accessToken: string; refreshToken?: string; expiresIn: number; scope: string }> {
  const body = new URLSearchParams({
    client_id: params.config.clientId,
    code: params.code,
    code_verifier: params.codeVerifier,
    grant_type: "authorization_code",
    redirect_uri: params.redirectUri,
  });
  if (params.config.clientSecret) {
    body.set("client_secret", params.config.clientSecret);
  }

  const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  });

  const payload = (await response.json().catch(() => null)) as
    | {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        scope?: string;
        error?: string;
        error_description?: string;
      }
    | null;

  if (!response.ok || !payload?.access_token) {
    throw new GmailError(
      "GMAIL_OAUTH_FAILED",
      payload?.error_description || payload?.error || "Google rejected the authorization code.",
      response.status,
    );
  }

  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresIn: typeof payload.expires_in === "number" ? payload.expires_in : 3600,
    scope: typeof payload.scope === "string" ? payload.scope : GMAIL_SCOPE,
  };
}

let refreshInFlight: Promise<string> | null = null;

export async function refreshAccessToken(
  config: GoogleOAuthClientConfig,
  refreshToken: string,
): Promise<{ accessToken: string; expiresIn: number }> {
  const body = new URLSearchParams({
    client_id: config.clientId,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  if (config.clientSecret) {
    body.set("client_secret", config.clientSecret);
  }

  const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  });

  const payload = (await response.json().catch(() => null)) as
    | { access_token?: string; expires_in?: number; error?: string; error_description?: string }
    | null;

  if (!response.ok || !payload?.access_token) {
    if (payload?.error === "invalid_grant") {
      throw new GmailError(
        "GMAIL_AUTH_FAILED",
        "Your Gmail authorization expired or was revoked. Reconnect Gmail in ULTRON.",
        response.status,
      );
    }
    throw new GmailError(
      "GMAIL_AUTH_FAILED",
      payload?.error_description || "Could not refresh your Gmail access token.",
      response.status,
    );
  }

  return {
    accessToken: payload.access_token,
    expiresIn: typeof payload.expires_in === "number" ? payload.expires_in : 3600,
  };
}

/** Returns a valid Gmail access token, refreshing automatically when needed. */
export async function getValidAccessToken(forceRefresh = false): Promise<string> {
  const config = readGoogleOAuthConfig();
  if (!config) {
    throw new GmailError(
      "GMAIL_NOT_CONFIGURED",
      "Gmail OAuth client is not configured. Add GOOGLE_OAUTH_CLIENT_ID (or GOOGLE_OAUTH_CLIENT_SECRET_PATH) to .env.local.",
    );
  }

  if (!forceRefresh) {
    const cached = getCachedAccessToken();
    if (cached) return cached.token;
  }

  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const record = await getTokenStore().get();
    if (!record?.refreshToken) {
      throw new GmailError(
        "GMAIL_NOT_CONNECTED",
        "Gmail is not connected yet. Connect your Google account first.",
      );
    }
    const refreshed = await refreshAccessToken(config, record.refreshToken);
    setCachedAccessToken(refreshed.accessToken, refreshed.expiresIn);
    return refreshed.accessToken;
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

/** Fast non-throwing check used by the agent loop to decide whether to offer Gmail tools. */
export async function gmailConnected(): Promise<boolean> {
  if (!readGoogleOAuthConfig()) return false;
  try {
    const record = await getTokenStore().get();
    return Boolean(record?.refreshToken);
  } catch {
    return false;
  }
}

export async function readGmailStatus(): Promise<GmailStatus> {
  const config = readGoogleOAuthConfig();
  if (!config) {
    return {
      configured: false,
      connected: false,
      email: null,
      scope: GMAIL_SCOPE,
      reason: "missing_oauth_client",
      setupHint:
        "Create a Desktop App OAuth Client ID in Google Cloud Console, enable Gmail API, and set GOOGLE_OAUTH_CLIENT_ID (and GOOGLE_OAUTH_CLIENT_SECRET if provided) in .env.local. See GMAIL_SETUP.md.",
    };
  }

  try {
    const record = await getTokenStore().get();
    if (!record?.refreshToken) {
      return {
        configured: true,
        connected: false,
        email: null,
        scope: GMAIL_SCOPE,
        reason: "not_connected",
      };
    }

    return {
      configured: true,
      connected: true,
      email: record.email,
      scope: record.scope || GMAIL_SCOPE,
      reason: "ready",
    };
  } catch {
    return {
      configured: true,
      connected: false,
      email: null,
      scope: GMAIL_SCOPE,
      reason: "storage_unavailable",
      setupHint: "Could not access OS credential storage.",
    };
  }
}

function openSystemBrowser(url: string): boolean {
  try {
    if (process.platform === "win32") {
      // Safe argument array, no shell evaluation.
      const child = spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.unref();
      return true;
    }
    if (process.platform === "darwin") {
      const child = spawn("open", [url], { detached: true, stdio: "ignore" });
      child.unref();
      return true;
    }
    const child = spawn("xdg-open", [url], { detached: true, stdio: "ignore" });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function callbackHtml(title: string, detail: string): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;background:#fff;color:#0b0b0c;display:grid;place-items:center;min-height:100vh;margin:0}
main{max-width:420px;padding:32px;border:1px solid #e5e5e2;border-radius:16px;text-align:center}
h1{font-size:18px;margin:0 0 8px}p{font-size:14px;color:#6c6c72;margin:0;line-height:1.5}</style></head>
<body><main><h1>${esc(title)}</h1><p>${esc(detail)}</p></main></body></html>`;
}

let activeOAuthServer: Server | null = null;
let pendingOAuthState: {
  authUrl: string;
  redirectUri: string;
  status: "waiting" | "connected" | "error";
  error?: string;
} | null = null;

export function getActiveOAuthStatus() {
  return pendingOAuthState ? { ...pendingOAuthState } : null;
}

/**
 * Starts the installed-app OAuth 2.0 loopback listener on 127.0.0.1 with an
 * OS-assigned available port, generates PKCE S256 + state, and opens Google's
 * authorization page in the system browser.
 */
export async function startGmailOAuthFlow(): Promise<{
  authUrl: string;
  redirectUri: string;
  browserOpened: boolean;
}> {
  const config = readGoogleOAuthConfig();
  if (!config) {
    throw new GmailError(
      "GMAIL_NOT_CONFIGURED",
      "Gmail OAuth client is not configured. See GMAIL_SETUP.md to add GOOGLE_OAUTH_CLIENT_ID to .env.local.",
    );
  }

  // Close any previous abandoned listener before starting a new one.
  if (activeOAuthServer) {
    activeOAuthServer.close();
    activeOAuthServer = null;
  }

  const { verifier, challenge } = generatePkcePair();
  const state = generateOAuthState();

  const preferredPort = Number.parseInt(process.env.GOOGLE_OAUTH_REDIRECT_PORT ?? "", 10);
  const listenPort = Number.isFinite(preferredPort) && preferredPort > 0 ? preferredPort : 0;

  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;

  const server = createServer(async (req, res) => {
    const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
    if (reqUrl.pathname !== "/callback") {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }

    const closeServer = () => {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      timeoutHandle = null;
      if (activeOAuthServer === server) activeOAuthServer = null;
      server.close();
    };

    const oauthError = reqUrl.searchParams.get("error");
    if (oauthError) {
      pendingOAuthState = {
        authUrl: pendingOAuthState?.authUrl ?? "",
        redirectUri: pendingOAuthState?.redirectUri ?? "",
        status: "error",
        error: oauthError === "access_denied" ? "Authorization cancelled." : oauthError,
      };
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      res.end(callbackHtml("Gmail connection cancelled", "You can close this tab and return to ULTRON."));
      closeServer();
      return;
    }

    const receivedState = reqUrl.searchParams.get("state");
    if (!verifyOAuthState(state, receivedState)) {
      pendingOAuthState = {
        authUrl: pendingOAuthState?.authUrl ?? "",
        redirectUri: pendingOAuthState?.redirectUri ?? "",
        status: "error",
        error: "OAuth state verification failed.",
      };
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      res.end(callbackHtml("Security check failed", "OAuth state mismatch. Close this tab and try again from ULTRON."));
      closeServer();
      return;
    }

    const code = reqUrl.searchParams.get("code");
    if (!code) {
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      res.end(callbackHtml("Missing authorization code", "Please try connecting Gmail again from ULTRON."));
      closeServer();
      return;
    }

    try {
      const tokens = await exchangeCodeForTokens({
        config,
        code,
        codeVerifier: verifier,
        redirectUri,
      });

      if (!tokens.refreshToken) {
        throw new GmailError(
          "GMAIL_OAUTH_FAILED",
          "Google did not return a refresh token. Remove ULTRON in your Google Account permissions and reconnect.",
        );
      }

      // Fetch connected email address with the fresh access token.
      let email: string | null = null;
      const profileRes = await fetch(GMAIL_PROFILE_ENDPOINT, {
        headers: { Authorization: `Bearer ${tokens.accessToken}` },
        cache: "no-store",
      }).catch(() => null);
      if (profileRes?.ok) {
        const profile = (await profileRes.json().catch(() => null)) as
          | { emailAddress?: string }
          | null;
        if (typeof profile?.emailAddress === "string") email = profile.emailAddress;
      }

      await getTokenStore().set({
        refreshToken: tokens.refreshToken,
        scope: tokens.scope,
        email,
        connectedAt: Date.now(),
      });
      setCachedAccessToken(tokens.accessToken, tokens.expiresIn);

      pendingOAuthState = {
        authUrl: "",
        redirectUri,
        status: "connected",
      };

      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        callbackHtml(
          "Gmail connected",
          email
            ? `Connected ${email} to ULTRON. You can close this tab.`
            : "Your Google account is connected to ULTRON. You can close this tab.",
        ),
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not complete Gmail sign-in.";
      pendingOAuthState = {
        authUrl: "",
        redirectUri,
        status: "error",
        error: message,
      };
      res.writeHead(500, { "Content-Type": "text/html; charset=utf-8" });
      res.end(callbackHtml("Connection failed", message));
    } finally {
      closeServer();
    }
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(listenPort, "127.0.0.1", () => {
      server.removeListener("error", rejectListen);
      resolveListen();
    });
  });

  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : listenPort;
  const redirectUri = `http://127.0.0.1:${actualPort}/callback`;
  const authUrl = buildAuthorizationUrl({
    clientId: config.clientId,
    redirectUri,
    state,
    codeChallenge: challenge,
  });

  activeOAuthServer = server;
  pendingOAuthState = { authUrl, redirectUri, status: "waiting" };

  timeoutHandle = setTimeout(() => {
    if (activeOAuthServer === server) {
      activeOAuthServer = null;
      pendingOAuthState = {
        authUrl: "",
        redirectUri,
        status: "error",
        error: "OAuth sign-in timed out.",
      };
      server.close();
    }
  }, OAUTH_TIMEOUT_MS);
  timeoutHandle.unref?.();

  const browserOpened = openSystemBrowser(authUrl);
  return { authUrl, redirectUri, browserOpened };
}

/** Revokes the refresh token with Google and clears local OS credential storage. */
export async function disconnectGmail(): Promise<{ revoked: boolean }> {
  const store = getTokenStore();
  const record = await store.get();
  let revoked = false;

  if (record?.refreshToken) {
    try {
      const response = await fetch(GOOGLE_REVOKE_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: record.refreshToken }).toString(),
        cache: "no-store",
      });
      revoked = response.ok;
    } catch {
      revoked = false;
    }
  }

  clearCachedAccessToken();
  await store.clear();
  pendingOAuthState = null;

  return { revoked };
}
