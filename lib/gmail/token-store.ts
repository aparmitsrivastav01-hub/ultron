import { spawnSync } from "node:child_process";

import { GmailError, type GmailTokenRecord } from "./types";

const CREDENTIAL_TARGET = "ULTRON_GMAIL_OAUTH_TOKEN";

export interface TokenStore {
  get(): Promise<GmailTokenRecord | null>;
  set(record: GmailTokenRecord): Promise<void>;
  clear(): Promise<void>;
}

/**
 * In-memory token store used strictly for unit tests (and short-lived access
 * token caching within the running Node server process).
 */
export class MemoryTokenStore implements TokenStore {
  private record: GmailTokenRecord | null = null;

  async get(): Promise<GmailTokenRecord | null> {
    return this.record ? { ...this.record } : null;
  }

  async set(record: GmailTokenRecord): Promise<void> {
    this.record = { ...record };
  }

  async clear(): Promise<void> {
    this.record = null;
  }
}

const WIN_CRED_CSHARP = `
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class UltronCredMan {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL {
    public uint Flags;
    public uint Type;
    public string TargetName;
    public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint CredentialBlobSize;
    public IntPtr CredentialBlob;
    public uint Persist;
    public uint AttributeCount;
    public IntPtr Attributes;
    public string TargetAlias;
    public string UserName;
  }

  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredWriteW(ref CREDENTIAL userCredential, uint flags);

  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredReadW(string target, uint type, uint reservedFlag, out IntPtr credentialPtr);

  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredDeleteW(string target, uint type, uint flags);

  [DllImport("advapi32.dll", SetLastError = true)]
  public static extern void CredFree(IntPtr buffer);

  public static void Write(string target, string userName, string secret) {
    byte[] bytes = Encoding.UTF8.GetBytes(secret);
    IntPtr blob = Marshal.AllocCoTaskMem(bytes.Length);
    try {
      Marshal.Copy(bytes, 0, blob, bytes.Length);
      CREDENTIAL cred = new CREDENTIAL();
      cred.Type = 1; // CRED_TYPE_GENERIC
      cred.TargetName = target;
      cred.UserName = userName;
      cred.CredentialBlobSize = (uint)bytes.Length;
      cred.CredentialBlob = blob;
      cred.Persist = 2; // CRED_PERSIST_LOCAL_MACHINE (encrypted for current user via DPAPI)
      if (!CredWriteW(ref cred, 0)) {
        throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
      }
    } finally {
      byte[] zeros = new byte[bytes.Length];
      Marshal.Copy(zeros, 0, blob, zeros.Length);
      Marshal.FreeCoTaskMem(blob);
    }
  }

  public static string Read(string target) {
    IntPtr ptr;
    if (!CredReadW(target, 1, 0, out ptr)) {
      int err = Marshal.GetLastWin32Error();
      if (err == 1168) return null; // ERROR_NOT_FOUND
      throw new System.ComponentModel.Win32Exception(err);
    }
    try {
      CREDENTIAL cred = (CREDENTIAL)Marshal.PtrToStructure(ptr, typeof(CREDENTIAL));
      if (cred.CredentialBlob == IntPtr.Zero || cred.CredentialBlobSize == 0) return null;
      byte[] bytes = new byte[cred.CredentialBlobSize];
      Marshal.Copy(cred.CredentialBlob, bytes, 0, bytes.Length);
      return Encoding.UTF8.GetString(bytes);
    } finally {
      CredFree(ptr);
    }
  }

  public static void Delete(string target) {
    if (!CredDeleteW(target, 1, 0)) {
      int err = Marshal.GetLastWin32Error();
      if (err != 1168) throw new System.ComponentModel.Win32Exception(err);
    }
  }
}
`;

function runPowerShell(script: string, stdin?: string): string {
  if (process.platform !== "win32") {
    throw new GmailError(
      "GMAIL_STORAGE_UNAVAILABLE",
      "Windows Credential Manager is only available on Windows.",
    );
  }

  const result = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", script],
    {
      input: stdin,
      encoding: "utf8",
      windowsHide: true,
      timeout: 15_000,
    },
  );

  if (result.error || result.status !== 0) {
    throw new GmailError(
      "GMAIL_STORAGE_UNAVAILABLE",
      "Could not access Windows Credential Manager.",
    );
  }

  return (result.stdout ?? "").trim();
}

/**
 * OS-protected token store backed by Windows Credential Manager (advapi32).
 *
 * Only the compact refresh token metadata (~300-500 bytes, well inside
 * CRED_MAX_CREDENTIAL_BLOB_SIZE = 2560 bytes) is persisted. Secrets are passed
 * strictly over stdin — never on the command line, in env vars, in files, or
 * in browser storage.
 */
export class WindowsCredentialStore implements TokenStore {
  private readonly target: string;

  constructor(target: string = CREDENTIAL_TARGET) {
    this.target = target;
  }

  async get(): Promise<GmailTokenRecord | null> {
    const script = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
${WIN_CRED_CSHARP}
'@
$val = [UltronCredMan]::Read('${this.target}')
if ($null -ne $val) { [Console]::Out.Write($val) }
`;
    const raw = runPowerShell(script);
    if (!raw) return null;

    try {
      const parsed = JSON.parse(raw) as Partial<GmailTokenRecord>;
      if (!parsed.refreshToken || typeof parsed.refreshToken !== "string") {
        return null;
      }
      return {
        refreshToken: parsed.refreshToken,
        scope: typeof parsed.scope === "string" ? parsed.scope : "",
        email: typeof parsed.email === "string" ? parsed.email : null,
        connectedAt:
          typeof parsed.connectedAt === "number" ? parsed.connectedAt : Date.now(),
      };
    } catch {
      return null;
    }
  }

  async set(record: GmailTokenRecord): Promise<void> {
    // Persist only the refresh token + non-sensitive metadata so the blob
    // stays tiny and short-lived access tokens remain strictly in memory.
    const persisted = JSON.stringify({
      refreshToken: record.refreshToken,
      scope: record.scope,
      email: record.email,
      connectedAt: record.connectedAt,
    });

    const userName = record.email || "ultron-gmail";
    const safeUser = userName.replace(/'/g, "''");

    const script = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
${WIN_CRED_CSHARP}
'@
$secret = [Console]::In.ReadToEnd()
[UltronCredMan]::Write('${this.target}', '${safeUser}', $secret)
`;
    runPowerShell(script, persisted);
  }

  async clear(): Promise<void> {
    const script = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
${WIN_CRED_CSHARP}
'@
[UltronCredMan]::Delete('${this.target}')
`;
    runPowerShell(script);
  }
}

let activeStore: TokenStore | null = null;
let cachedAccessToken: { token: string; expiresAt: number } | null = null;

export function getTokenStore(): TokenStore {
  if (!activeStore) {
    activeStore =
      process.platform === "win32"
        ? new WindowsCredentialStore()
        : new MemoryTokenStore();
  }
  return activeStore;
}

/** Test hook to swap in an isolated store cleanly. */
export function setTokenStoreForTesting(store: TokenStore | null): void {
  activeStore = store;
  cachedAccessToken = null;
}

export function getCachedAccessToken(): { token: string; expiresAt: number } | null {
  if (!cachedAccessToken) return null;
  // Refresh 60s before actual expiry to avoid mid-request 401s.
  if (Date.now() >= cachedAccessToken.expiresAt - 60_000) {
    cachedAccessToken = null;
    return null;
  }
  return cachedAccessToken;
}

export function setCachedAccessToken(token: string, expiresInSeconds: number): void {
  cachedAccessToken = {
    token,
    expiresAt: Date.now() + Math.max(60, expiresInSeconds) * 1000,
  };
}

export function clearCachedAccessToken(): void {
  cachedAccessToken = null;
}
