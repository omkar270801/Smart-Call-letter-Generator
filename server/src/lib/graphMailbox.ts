import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { prisma } from './prisma';

const GRAPH_ROOT = 'https://graph.microsoft.com/v1.0';
const EXPECTED_MAILBOX = (process.env.MAILBOX_EXPECTED_ADDRESS || 'career.support@iimmumbai.ac.in').trim().toLowerCase();
const OAUTH_SCOPE = ['offline_access', 'User.Read', 'Mail.ReadWrite', 'Mail.Send'].join(' ');

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
};

type GraphRecipient = { emailAddress?: { name?: string; address?: string } };
type GraphMessage = {
  id: string;
  conversationId?: string;
  internetMessageId?: string;
  internetMessageHeaders?: { name: string; value: string }[];
  from?: GraphRecipient;
  sender?: GraphRecipient;
  toRecipients?: GraphRecipient[];
  ccRecipients?: GraphRecipient[];
  subject?: string;
  bodyPreview?: string;
  receivedDateTime?: string;
  sentDateTime?: string;
  isRead?: boolean;
  flag?: { flagStatus?: string };
  hasAttachments?: boolean;
  '@removed'?: { reason?: string };
};

export class GraphMailboxError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
    this.name = 'GraphMailboxError';
  }
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new GraphMailboxError(`Mailbox integration is not configured: set ${name}.`, 503);
  return value;
}

function encryptionKey(): Buffer {
  const value = requiredEnv('MAIL_TOKEN_ENCRYPTION_KEY');
  const key = /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, 'hex') : Buffer.from(value, 'base64');
  if (key.length !== 32) throw new GraphMailboxError('MAIL_TOKEN_ENCRYPTION_KEY must encode exactly 32 bytes.', 503);
  return key;
}

function encrypt(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('base64')}.${cipher.getAuthTag().toString('base64')}.${encrypted.toString('base64')}`;
}

function decrypt(value: string): string {
  try {
    const [iv, tag, body] = value.split('.').map((part) => Buffer.from(part, 'base64'));
    if (!iv || !tag || !body) throw new Error('Invalid encrypted token');
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  } catch {
    throw new GraphMailboxError('Stored mailbox credentials cannot be decrypted. Check MAIL_TOKEN_ENCRYPTION_KEY.', 503);
  }
}

function oauthConfig() {
  const tenant = requiredEnv('MS_TENANT_ID');
  return {
    tenant,
    clientId: requiredEnv('MS_CLIENT_ID'),
    clientSecret: requiredEnv('MS_CLIENT_SECRET'),
    redirectUri: requiredEnv('MS_REDIRECT_URI'),
    endpoint: `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0`,
  };
}

const pendingOAuthStates = new Map<string, { userId: string; expiresAt: number }>();

export function createOAuthAuthorizationUrl(userId: string): string {
  const config = oauthConfig();
  const state = randomBytes(32).toString('base64url');
  pendingOAuthStates.set(state, { userId, expiresAt: Date.now() + 10 * 60 * 1000 });
  for (const [key, pending] of pendingOAuthStates) {
    if (pending.expiresAt < Date.now()) pendingOAuthStates.delete(key);
  }
  const url = new URL(`${config.endpoint}/authorize`);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    response_type: 'code',
    redirect_uri: config.redirectUri,
    response_mode: 'query',
    scope: OAUTH_SCOPE,
    state,
    prompt: 'select_account',
  }).toString();
  return url.toString();
}

async function exchangeToken(params: URLSearchParams): Promise<TokenResponse> {
  const config = oauthConfig();
  const response = await fetch(`${config.endpoint}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      ...Object.fromEntries(params),
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      scope: OAUTH_SCOPE,
    }),
  });
  const data = await response.json() as TokenResponse & { error_description?: string };
  if (!response.ok || !data.access_token) {
    throw new GraphMailboxError(`Microsoft OAuth failed${data.error_description ? `: ${data.error_description}` : '.'}`, 502);
  }
  return data;
}

export async function completeOAuthCallback(state: string, code: string): Promise<string> {
  const pending = pendingOAuthStates.get(state);
  pendingOAuthStates.delete(state);
  if (!pending || pending.expiresAt < Date.now()) throw new GraphMailboxError('OAuth state is invalid or expired. Restart mailbox connection.', 400);
  const tokens = await exchangeToken(new URLSearchParams({ grant_type: 'authorization_code', code }));
  const profile = await graphFetchWithToken(tokens.access_token, `${GRAPH_ROOT}/me?$select=id,displayName,mail,userPrincipalName`);
  const accountAddresses = [profile.mail, profile.userPrincipalName]
    .map((value) => String(value || '').trim().toLowerCase());
  if (!accountAddresses.includes(EXPECTED_MAILBOX)) {
    throw new GraphMailboxError(`Connect the institutional mailbox ${EXPECTED_MAILBOX}; the selected account did not match.`, 403);
  }
  const address = EXPECTED_MAILBOX;
  if (!tokens.refresh_token) throw new GraphMailboxError('Microsoft did not return a refresh token. Verify the offline_access permission and consent.', 502);
  const tenantId = oauthConfig().tenant;
  await prisma.connectedMailbox.upsert({
    where: { address },
    update: {
      displayName: String(profile.displayName || ''),
      tenantId,
      connectedBy: pending.userId,
      encryptedAccessToken: encrypt(tokens.access_token),
      encryptedRefreshToken: encrypt(tokens.refresh_token),
      accessTokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000),
    },
    create: {
      address,
      displayName: String(profile.displayName || ''),
      tenantId,
      connectedBy: pending.userId,
      encryptedAccessToken: encrypt(tokens.access_token),
      encryptedRefreshToken: encrypt(tokens.refresh_token),
      accessTokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000),
    },
  });
  return pending.userId;
}

async function graphFetchWithToken(accessToken: string, url: string, init?: RequestInit): Promise<any> {
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, ...(init?.headers || {}) },
  });
  if (response.status === 204) return null;
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data?.error?.message === 'string' ? data.error.message : 'Microsoft Graph request failed.';
    throw new GraphMailboxError(message, response.status >= 400 && response.status < 500 ? response.status : 502);
  }
  return data;
}

async function refreshedAccessToken(mailboxId: string, forceRefresh = false): Promise<string> {
  const mailbox = await prisma.connectedMailbox.findUnique({ where: { id: mailboxId } });
  if (!mailbox) throw new GraphMailboxError('Mailbox is not connected.', 404);
  if (!forceRefresh && mailbox.accessTokenExpiresAt.getTime() > Date.now() + 120_000) {
    return decrypt(mailbox.encryptedAccessToken);
  }
  const refreshToken = decrypt(mailbox.encryptedRefreshToken);
  const config = oauthConfig();
  const tokens = await exchangeToken(new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }));
  await prisma.connectedMailbox.update({
    where: { id: mailboxId },
    data: {
      encryptedAccessToken: encrypt(tokens.access_token),
      encryptedRefreshToken: encrypt(tokens.refresh_token || refreshToken),
      accessTokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000),
    },
  });
  return tokens.access_token;
}

export async function graphRequest<T = any>(
  mailboxId: string,
  pathOrUrl: string,
  method = 'GET',
  body?: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<T> {
  const url = pathOrUrl.startsWith('https://') ? pathOrUrl : `${GRAPH_ROOT}${pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`}`;
  if (new URL(url).origin !== GRAPH_ROOT) throw new GraphMailboxError('Invalid Microsoft Graph URL.', 400);
  const headers = { ...extraHeaders, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) };
  const init: RequestInit = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  try {
    return await graphFetchWithToken(await refreshedAccessToken(mailboxId), url, init) as T;
  } catch (error) {
    if (!(error instanceof GraphMailboxError) || error.status !== 401) throw error;
    try {
      return await graphFetchWithToken(await refreshedAccessToken(mailboxId, true), url, init) as T;
    } catch (refreshError) {
      if (refreshError instanceof GraphMailboxError && refreshError.status === 401) {
        throw new GraphMailboxError('Microsoft Graph authorization failed after token refresh. Reconnect the mailbox.', 502);
      }
      throw refreshError;
    }
  }
}

function recipients(values: GraphRecipient[] | undefined) {
  return (values || []).map((value) => ({
    name: value.emailAddress?.name || '',
    address: (value.emailAddress?.address || '').toLowerCase(),
  })).filter((value) => value.address);
}

async function candidateLinkFor(senderEmail?: string) {
  const address = senderEmail?.trim().toLowerCase();
  if (!address) return { candidateId: null, callLetterId: null };
  const candidates = await prisma.candidate.findMany({
    where: { email: { equals: address, mode: 'insensitive' } },
    select: { id: true, applicationNumber: true },
    take: 2,
  });
  if (candidates.length !== 1) return { candidateId: null, callLetterId: null };
  const candidate = candidates[0];
  const letters = await prisma.callLetter.findMany({
    where: {
      email: { equals: address, mode: 'insensitive' },
      OR: [{ candidateId: candidate.id }, { applicationNumber: candidate.applicationNumber }],
    },
    select: { id: true },
    take: 2,
  });
  return { candidateId: candidate.id, callLetterId: letters.length === 1 ? letters[0].id : null };
}

export async function upsertGraphMessage(mailboxId: string, folder: string, message: GraphMessage) {
  if (!message.id) return;
  const sender = message.from?.emailAddress || message.sender?.emailAddress;
  const links = await candidateLinkFor(sender?.address);
  const smtpMatch = message.internetMessageId
    ? await prisma.emailMessage.findFirst({
      where: { mailboxId: null, source: 'SMTP', internetMessageId: message.internetMessageId },
    })
    : null;
  const candidateId = links.candidateId || smtpMatch?.candidateId || null;
  const callLetterId = links.callLetterId || smtpMatch?.callLetterId || null;
  const conversation = message.conversationId
    ? await prisma.emailConversation.upsert({
      where: { mailboxId_graphConversationId: { mailboxId, graphConversationId: message.conversationId } },
      update: {
        subject: String(message.subject || '(no subject)'),
        lastMessageAt: new Date(message.receivedDateTime || message.sentDateTime || Date.now()),
        ...(candidateId ? { candidateId } : {}),
        ...(callLetterId ? { callLetterId } : {}),
      },
      create: {
        mailboxId,
        graphConversationId: message.conversationId,
        subject: String(message.subject || '(no subject)'),
        lastMessageAt: new Date(message.receivedDateTime || message.sentDateTime || Date.now()),
        candidateId,
        callLetterId,
      },
    })
    : null;
  const headers = message.internetMessageHeaders || [];
  const header = (name: string) => headers.find((item) => item.name.toLowerCase() === name.toLowerCase())?.value || null;
  const messageData = {
    folder,
    conversationRecordId: conversation?.id || null,
    graphConversationId: message.conversationId || null,
    internetMessageId: message.internetMessageId || null,
    inReplyTo: header('In-Reply-To'),
    references: header('References'),
    senderName: sender?.name || null,
    senderEmail: sender?.address?.toLowerCase() || null,
    toRecipients: recipients(message.toRecipients),
    ccRecipients: recipients(message.ccRecipients),
    subject: String(message.subject || '(no subject)'),
    bodyPreview: String(message.bodyPreview || '').slice(0, 1000),
    receivedDateTime: message.receivedDateTime ? new Date(message.receivedDateTime) : null,
    sentDateTime: message.sentDateTime ? new Date(message.sentDateTime) : null,
    isRead: Boolean(message.isRead),
    isStarred: message.flag?.flagStatus === 'flagged',
    hasAttachments: Boolean(message.hasAttachments),
    candidateId: candidateId || conversation?.candidateId || null,
    callLetterId: callLetterId || conversation?.callLetterId || null,
  };
  if (smtpMatch) {
    const previousConversationId = smtpMatch.conversationRecordId;
    await prisma.emailMessage.update({
      where: { id: smtpMatch.id },
      data: { ...messageData, mailboxId, graphMessageId: message.id, source: 'GRAPH' },
    });
    if (previousConversationId && previousConversationId !== conversation?.id) {
      const previousCount = await prisma.emailMessage.count({ where: { conversationRecordId: previousConversationId } });
      if (previousCount === 0) await prisma.emailConversation.deleteMany({ where: { id: previousConversationId } });
    }
    return;
  }
  await prisma.emailMessage.upsert({
    where: { graphMessageId: message.id },
    update: messageData,
    create: { ...messageData, mailboxId, graphMessageId: message.id, source: 'GRAPH' },
  });
}

const SYNC_SELECT = 'id,conversationId,internetMessageId,internetMessageHeaders,from,sender,toRecipients,ccRecipients,subject,bodyPreview,receivedDateTime,sentDateTime,isRead,flag,hasAttachments';

const activeMailboxSyncs = new Set<string>();

export async function syncMailbox(mailboxId: string) {
  if (activeMailboxSyncs.has(mailboxId)) throw new GraphMailboxError('Mailbox synchronization is already running.', 409);
  activeMailboxSyncs.add(mailboxId);
  try {
    await performMailboxSync(mailboxId);
  } finally {
    activeMailboxSyncs.delete(mailboxId);
  }
}

async function performMailboxSync(mailboxId: string) {
  const folders = ['inbox', 'sentitems', 'drafts', 'archive'];
  for (const folder of folders) {
    const state = await prisma.emailSyncState.findUnique({
      where: { mailboxId_folder: { mailboxId, folder } },
    });
    const fullSyncUrl = `/me/mailFolders/${folder}/messages/delta?$select=${SYNC_SELECT}&$top=100`;
    const firstUrl = state?.deltaLink || fullSyncUrl;
    let url = firstUrl;
    let deltaLink: string | null = null;
    let pages = 0;
    let cursorReset = false;
    while (url && pages < 250) {
      let page: { value?: GraphMessage[]; '@odata.nextLink'?: string; '@odata.deltaLink'?: string };
      try {
        page = await graphRequest(mailboxId, url);
      } catch (error) {
        if (error instanceof GraphMailboxError && error.status === 410 && state?.deltaLink && !cursorReset) {
          await prisma.emailSyncState.update({ where: { id: state.id }, data: { deltaLink: null } });
          url = fullSyncUrl;
          cursorReset = true;
          pages = 0;
          continue;
        }
        throw error;
      }
      for (const message of page.value || []) {
        if (message['@removed'] && message.id) {
          await prisma.emailMessage.deleteMany({ where: { mailboxId, graphMessageId: message.id } });
        } else {
          await upsertGraphMessage(mailboxId, folder, message);
        }
      }
      url = page['@odata.nextLink'] || '';
      deltaLink = page['@odata.deltaLink'] || deltaLink;
      pages += 1;
    }
    if (url) throw new GraphMailboxError('Mailbox synchronization exceeded its page safety limit.', 502);
    if (deltaLink) {
      await prisma.emailSyncState.upsert({
        where: { mailboxId_folder: { mailboxId, folder } },
        update: { deltaLink, lastSyncedAt: new Date() },
        create: { mailboxId, folder, deltaLink, lastSyncedAt: new Date() },
      });
    }
  }
}

export async function recordSmtpCallLetter(input: {
  recipient: string;
  subject: string;
  messageId: string;
  sentAt: Date;
  candidateId?: string | null;
  callLetterId?: string | null;
}) {
  const candidateId = input.candidateId || null;
  let callLetterId = input.callLetterId || null;
  if (!callLetterId && candidateId) {
    const matchingLetters = await prisma.callLetter.findMany({
      where: {
        candidateId,
        email: { equals: input.recipient.trim(), mode: 'insensitive' },
      },
      select: { id: true },
      take: 2,
    });
    if (matchingLetters.length === 1) callLetterId = matchingLetters[0].id;
  }
  if (input.messageId) {
    const graphMatch = await prisma.emailMessage.findFirst({
      where: { source: 'GRAPH', internetMessageId: input.messageId, graphMessageId: { not: null } },
      select: { id: true, conversationRecordId: true },
    });
    if (graphMatch) {
      await prisma.$transaction(async (transaction) => {
        await transaction.emailMessage.update({
          where: { id: graphMatch.id },
          data: {
            candidateId: candidateId || undefined,
            callLetterId: callLetterId || undefined,
          },
        });
        if (graphMatch.conversationRecordId) {
          await transaction.emailConversation.update({
            where: { id: graphMatch.conversationRecordId },
            data: {
              candidateId: candidateId || undefined,
              callLetterId: callLetterId || undefined,
            },
          });
        }
      });
      return;
    }
  }
  const conversation = await prisma.emailConversation.create({
    data: {
      subject: input.subject,
      candidateId,
      callLetterId,
      lastMessageAt: input.sentAt,
    },
  });
  await prisma.emailMessage.create({
    data: {
      conversationRecordId: conversation.id,
      folder: 'sentitems',
      source: 'SMTP',
      internetMessageId: input.messageId || null,
      senderEmail: process.env.SMTP_USER?.toLowerCase() || null,
      toRecipients: [{ address: input.recipient.toLowerCase(), name: '' }],
      subject: input.subject,
      bodyPreview: 'Call letter sent by SMTP. This delivery does not have a Microsoft Graph message ID.',
      sentDateTime: input.sentAt,
      isRead: true,
      hasAttachments: true,
      candidateId,
      callLetterId,
    },
  });
}

export async function writeEmailAudit(userId: string, action: string, messageId?: string) {
  await prisma.emailAuditLog.create({ data: { userId, action, messageId } });
}

export function startMailboxSyncScheduler() {
  let running = false;
  const intervalMs = Math.max(60_000, Number(process.env.MAILBOX_SYNC_INTERVAL_MS) || 5 * 60_000);
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const mailbox = await prisma.connectedMailbox.findFirst({ select: { id: true } });
      if (mailbox) await syncMailbox(mailbox.id);
    } catch {
      console.error('Scheduled Microsoft mailbox synchronization failed.');
    } finally {
      running = false;
    }
  }, intervalMs);
  timer.unref();
}

export function mailboxScope() {
  return { address: EXPECTED_MAILBOX };
}
