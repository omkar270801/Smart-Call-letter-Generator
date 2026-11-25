# Microsoft 365 Email Management

The mailbox dashboard uses Microsoft Graph delegated OAuth. It is separate from the existing Nodemailer call-letter sender: SMTP deliveries are recorded as SMTP metadata but are never given fabricated Graph IDs and cannot be replied to as a Graph conversation. Replies, Reply All, and forwards for Graph messages use Graph-created drafts and the original message's conversation.

## Entra ID app registration

1. In Microsoft Entra admin center, create a single-tenant app registration for the organization.
2. Add a **Web** redirect URI that exactly matches `MS_REDIRECT_URI`, for example `http://localhost:5000/api/mailbox/oauth/callback` during local development. Use the deployed HTTPS callback URL in production.
3. Create a client secret and store its value only in the backend environment. Set `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, and `MS_REDIRECT_URI` in `server/.env`.
4. Under **API permissions > Microsoft Graph > Delegated permissions**, add `User.Read`, `Mail.ReadWrite`, and `Mail.Send`. `Mail.ReadWrite` covers reading and modifying mail, so the broader `Mail.Read` permission is not also requested. `offline_access` is requested as an OAuth scope for refresh tokens; it is not a Microsoft Graph API permission to add in this blade. The app does not request application permissions.
5. An Entra administrator must grant tenant-wide admin consent for these delegated permissions if organizational consent policy requires it. Do not grant `Mail.ReadWrite` or `Mail.Send` as application permissions.
6. Configure `MAILBOX_EXPECTED_ADDRESS=career.support@iimmumbai.ac.in`. The OAuth callback rejects a different signed-in mailbox.
7. Generate a dedicated encryption key with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` and set it as `MAIL_TOKEN_ENCRYPTION_KEY`. Back it up in the organization's secret manager. Losing or changing this key requires reconnecting the mailbox; do not reuse `JWT_SECRET`.
8. Set `CLIENT_URL` to the frontend origin. Restrict production callback and frontend URLs to HTTPS and the exact registered origins.

The backend stores only encrypted access and refresh tokens. OAuth state is single-use, expires after ten minutes, and is bound to the initiating administrator. The dashboard/API is restricted to users with the existing `admin` role. No access or refresh token is returned to the browser or written to audit logs.

## Database and startup

The Prisma schema includes mailbox, sync cursor, conversation, message, attachment metadata, and audit-log models. Existing SMTP behavior and records are retained.

From `server`:

```powershell
npx prisma migrate deploy
npx prisma generate
npm run build
npm run dev
```

In another terminal, from `client`:

```powershell
npm run dev
```

The server synchronizes Inbox, Sent, Drafts, and Archive using Microsoft Graph delta cursors; a five-minute scheduled fallback is enabled by default. Change the interval with `MAILBOX_SYNC_INTERVAL_MS` (minimum one minute). Synchronization can also be requested in the dashboard.

No new npm dependencies are required; the backend uses Node's built-in `fetch` and `crypto` modules. Existing SMTP variables remain necessary for call-letter email delivery.

## Manual verification

1. Sign in as an existing administrator; open **Email Management** and connect the institutional mailbox. Verify a non-institutional account is rejected.
2. Run **Sync now** and check Inbox, Sent, Drafts, Archived, unread filtering, search, attachments, and starred messages against Outlook.
3. Send a call letter through the existing SMTP flow. Verify its recipient, subject, delivery time, candidate/call-letter link when unambiguous, and `SMTP` source are visible in Sent. It must not be offered as a threaded Graph reply.
4. Have a candidate reply to a Graph-delivered message. Sync, open the received message, and verify exact-email candidate linking. Ambiguous or missing matches must remain unlinked until selected manually.
5. Reply, Reply All (including editable To/CC), and forward. Verify in Outlook that each sent response remains in the original conversation; confirm the institutional address and duplicate recipients are excluded from Reply All.
6. Download an attachment and send an allowed attachment no larger than 3 MB. Verify oversized and unsupported attachment inputs are rejected.
7. Mark read/unread, star/unstar, archive, and delete messages. Confirm the actions appear in Outlook after sync.
8. Test token refresh after access-token expiry, disconnect/reconnect, and a non-admin API request (which must return `403`).
