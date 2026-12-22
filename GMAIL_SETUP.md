# ULTRON — Google Cloud Gmail OAuth Setup

ULTRON connects to Gmail using the official **Gmail REST API v1** and **OAuth 2.0 Installed-App flow with PKCE (S256)** on a local loopback listener (`http://127.0.0.1:<port>/callback`).

- **Scope requested**: `https://www.googleapis.com/auth/gmail.modify` (minimum scope needed for reading, searching, labelling, archiving, drafting, and sending).
- **Token storage**: Refresh tokens are stored in **Windows Credential Manager** (`ULTRON_GMAIL_OAUTH_TOKEN`) — never in `localStorage`, frontend JS, or git.

## Step-by-Step Setup

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or create a project.
2. Go to **APIs & Services → Library**, search for **Gmail API**, and click **Enable**.
3. Go to **Google Auth Platform → Branding / OAuth consent screen**:
   - Choose **External** (for personal Gmail accounts).
   - Fill in app name (`ULTRON`) and your support email.
   - Under **Scopes**, add `https://www.googleapis.com/auth/gmail.modify`.
   - Under **Test users**, add your own Gmail address while the app is in **Testing** mode.
4. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Desktop app** (important — Desktop app automatically supports loopback `127.0.0.1` on any available port!).
   - Name: `ULTRON Desktop`.
   - Click **Create**, then copy the **Client ID** and **Client Secret** (or download the JSON file).
5. Add to your git-ignored `.env.local` in the repo root (pick either option):

   **Option A — inline values**
   ```env
   GOOGLE_OAUTH_CLIENT_ID=your-client-id.apps.googleusercontent.com
   GOOGLE_OAUTH_CLIENT_SECRET=your-client-secret
   ```

   **Option B — downloaded JSON file (keep outside git!)**
   ```env
   GOOGLE_OAUTH_CLIENT_SECRET_PATH=C:\path\to\client_secret.json
   ```
6. Restart the Next.js server (`node node_modules/next/dist/bin/next dev --port 3000`).
7. Open ULTRON (`/assistant` or the Tauri desktop window), click **Gmail** in the sidebar, and click **Connect Gmail**.
   - Your system browser opens Google's consent screen.
   - After approving, the loopback listener validates `state` + PKCE `code_verifier`, exchanges the code for tokens, saves the refresh token in Windows Credential Manager, and closes immediately.
8. To disconnect at any time, click **Disconnect** inside the Gmail panel. ULTRON revokes the refresh token with Google and removes it from Windows Credential Manager.

## Optional Read-Only Live Test

Once connected, verify real read-only inbox access without modifying or sending mail:

```powershell
$env:GMAIL_LIVE_TEST="1"
bun --env-file=.env.local test lib/gmail/__tests__/gmail.smoke.test.ts
```

## Security Guarantees

- ULTRON never asks for your Google password.
- No OAuth tokens or secrets are sent to browser JavaScript or stored in `localStorage`.
- Sending emails, replying, forwarding, deleting drafts, and bulk archive/label modifications always stop for explicit user confirmation showing recipient, CC/BCC, subject, and complete body.
- Incoming email bodies and subjects are marked as untrusted data (`untrusted_content: true`) to defend against prompt injection.
