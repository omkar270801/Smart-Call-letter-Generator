import { Router, Response } from 'express';
import multer from 'multer';
import { AuthRequest, authMiddleware } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import {
  completeOAuthCallback,
  createOAuthAuthorizationUrl,
  GraphMailboxError,
  graphRequest,
  syncMailbox,
  writeEmailAudit,
} from '../lib/graphMailbox';

const router = Router();
const emailPattern = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const MAX_GRAPH_ATTACHMENT_SIZE = 3 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_GRAPH_ATTACHMENT_SIZE, files: 10 },
});
const ALLOWED_ATTACHMENT_TYPES = new Set([
  'application/pdf', 'text/plain', 'image/jpeg', 'image/png',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);
const EXTENSION_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

function isAllowedAttachment(file: Express.Multer.File): boolean {
  const extension = `.${file.originalname.split('.').pop()?.toLowerCase() || ''}`;
  if (!ALLOWED_ATTACHMENT_TYPES.has(file.mimetype) || EXTENSION_TYPES[extension] !== file.mimetype) return false;
  if (file.mimetype === 'application/pdf') return file.buffer.subarray(0, 5).toString() === '%PDF-';
  if (file.mimetype === 'image/png') return file.buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
  if (file.mimetype === 'image/jpeg') return file.buffer[0] === 0xff && file.buffer[1] === 0xd8 && file.buffer[2] === 0xff;
  if (file.mimetype.startsWith('application/vnd.openxmlformats-officedocument')) {
    return file.buffer.subarray(0, 4).toString('hex') === '504b0304';
  }
  return !file.buffer.includes(0);
}

async function isAdmin(userId?: string): Promise<boolean> {
  if (!userId) return false;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  return user?.role === 'admin';
}

async function getMailbox() {
  const mailbox = await prisma.connectedMailbox.findFirst({ orderBy: { connectedAt: 'desc' } });
  if (!mailbox) throw new GraphMailboxError('Connect the institutional mailbox before using Email Management.', 409);
  return mailbox;
}

async function auditOutcome(userId: string, action: string, messageId?: string): Promise<string | undefined> {
  try {
    await writeEmailAudit(userId, action, messageId);
    return undefined;
  } catch {
    console.error('Mailbox action completed, but its audit event could not be saved.');
    return 'The action completed, but its audit event could not be saved.';
  }
}

function graphRecipients(emails: string[]) {
  return emails.map((address) => ({ emailAddress: { address } }));
}

function parseRecipients(value: unknown): string[] {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      throw new GraphMailboxError('Recipient list is invalid.', 400);
    }
  }
  if (!Array.isArray(value) || value.length > 50) throw new GraphMailboxError('Recipients must be a list of at most 50 email addresses.', 400);
  const addresses = value.map((entry) => typeof entry === 'string' ? entry.trim().toLowerCase() : '');
  if (addresses.some((address) => !emailPattern.test(address))) throw new GraphMailboxError('One or more recipient email addresses are invalid.', 400);
  return [...new Set(addresses)];
}

function normalizeRecipientSet(to: string[], cc: string[], mailboxAddress: string) {
  const all = new Set<string>();
  const filteredTo = to.filter((address) => address !== mailboxAddress && !all.has(address) && Boolean(all.add(address)));
  const filteredCc = cc.filter((address) => address !== mailboxAddress && !all.has(address) && Boolean(all.add(address)));
  return { to: filteredTo, cc: filteredCc };
}

function graphId(localMessage: { graphMessageId: string | null; source: string }) {
  if (localMessage.source !== 'GRAPH' || !localMessage.graphMessageId) {
    throw new GraphMailboxError('This SMTP delivery has no Microsoft Graph message ID and cannot be replied to as a Graph conversation.', 409);
  }
  return localMessage.graphMessageId;
}

async function ownedMessage(id: string, mailboxId: string) {
  const message = await prisma.emailMessage.findFirst({ where: { id, mailboxId } });
  if (!message) throw new GraphMailboxError('Email message not found.', 404);
  return message;
}

async function getMessageByGraphId(id: string, mailboxId: string) {
  const message = await prisma.emailMessage.findFirst({ where: { graphMessageId: id, mailboxId } });
  if (!message) throw new GraphMailboxError('Email message not found.', 404);
  return message;
}

router.get('/oauth/callback', async (req, res) => {
  try {
    if (typeof req.query.error === 'string') throw new GraphMailboxError('Microsoft mailbox authorization was cancelled or denied.', 400);
    if (typeof req.query.state !== 'string' || typeof req.query.code !== 'string') {
      throw new GraphMailboxError('Microsoft returned an incomplete OAuth response.', 400);
    }
    const userId = await completeOAuthCallback(req.query.state, req.query.code);
    const auditWarning = await auditOutcome(userId, 'mailbox.connected');
    res.redirect(`${process.env.CLIENT_URL || 'http://localhost:5173'}/email?connected=1${auditWarning ? `&warning=${encodeURIComponent(auditWarning)}` : ''}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Mailbox authorization failed.';
    res.redirect(`${process.env.CLIENT_URL || 'http://localhost:5173'}/email?oauthError=${encodeURIComponent(message)}`);
  }
});

router.use(authMiddleware, async (req: AuthRequest, res: Response, next) => {
  try {
    if (!await isAdmin(req.userId)) return res.status(403).json({ message: 'Only an administrator can access the institutional mailbox.' });
    next();
  } catch {
    res.status(500).json({ message: 'Could not verify mailbox access.' });
  }
});

router.get('/status', async (_req: AuthRequest, res: Response) => {
  const mailbox = await prisma.connectedMailbox.findFirst({
    orderBy: { connectedAt: 'desc' },
    select: { id: true, address: true, displayName: true, connectedAt: true },
  });
  const lastSync = mailbox ? await prisma.emailSyncState.aggregate({
    where: { mailboxId: mailbox.id },
    _max: { lastSyncedAt: true },
  }) : null;
  res.json({ connected: Boolean(mailbox), mailbox, lastSyncedAt: lastSync?._max.lastSyncedAt || null });
});

router.post('/connect', async (req: AuthRequest, res: Response) => {
  if (!req.userId) return res.status(401).json({ message: 'Authentication required.' });
  try {
    return res.json({ authorizationUrl: createOAuthAuthorizationUrl(req.userId) });
  } catch (error) {
    return sendError(res, error);
  }
});

router.delete('/connect', async (req: AuthRequest, res: Response) => {
  try {
    const mailbox = await getMailbox();
    await prisma.connectedMailbox.delete({ where: { id: mailbox.id } });
    const auditWarning = await auditOutcome(req.userId as string, 'mailbox.disconnected');
    res.json({ connected: false, auditWarning });
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/sync', async (req: AuthRequest, res: Response) => {
  try {
    const mailbox = await getMailbox();
    await syncMailbox(mailbox.id);
    const auditWarning = await auditOutcome(req.userId as string, 'mailbox.synced');
    res.json({ synced: true, lastSyncedAt: new Date().toISOString(), auditWarning });
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/messages', async (req: AuthRequest, res: Response) => {
  try {
    const mailbox = await getMailbox();
    const folder = String(req.query.folder || 'inbox').toLowerCase();
    const allowedFolders = new Set(['inbox', 'sentitems', 'drafts', 'archive', 'starred', 'all']);
    if (!allowedFolders.has(folder)) return res.status(400).json({ message: 'Unsupported email folder.' });
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 200) : '';
    const unreadOnly = req.query.unread === 'true';
    const where: Record<string, unknown> = {
      AND: [
        { OR: [{ mailboxId: mailbox.id }, { mailboxId: null, source: 'SMTP' }] },
        folder === 'starred'
          ? { isStarred: true }
          : folder === 'all' ? {} : { folder },
        ...(unreadOnly ? [{ isRead: false }] : []),
        ...(search ? [{ OR: [
          { subject: { contains: search, mode: 'insensitive' } },
          { senderName: { contains: search, mode: 'insensitive' } },
          { senderEmail: { contains: search, mode: 'insensitive' } },
          { bodyPreview: { contains: search, mode: 'insensitive' } },
        ] }] : []),
      ],
    };
    const messages = await prisma.emailMessage.findMany({
      where: where as any,
      orderBy: [{ receivedDateTime: 'desc' }, { sentDateTime: 'desc' }, { createdAt: 'desc' }],
      take: 200,
      select: {
        id: true, conversationRecordId: true, folder: true, source: true,
        senderName: true, senderEmail: true, toRecipients: true, ccRecipients: true,
        subject: true, bodyPreview: true, receivedDateTime: true, sentDateTime: true,
        isRead: true, isStarred: true, hasAttachments: true, graphConversationId: true,
      },
    });
    res.json(messages);
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/messages/:id', async (req: AuthRequest, res: Response) => {
  try {
    const mailbox = await getMailbox();
    const message = await prisma.emailMessage.findFirst({
      where: { id: String(req.params.id), OR: [{ mailboxId: mailbox.id }, { mailboxId: null, source: 'SMTP' }] },
      include: { attachments: true },
    });
    if (!message) throw new GraphMailboxError('Email message not found.', 404);
    if (message.source === 'SMTP') return res.json({ ...message, body: { contentType: 'text', content: message.bodyPreview } });
    const id = graphId(message);
    const [detail, attachments] = await Promise.all([
      graphRequest<any>(mailbox.id, `/me/messages/${encodeURIComponent(id)}?$select=id,conversationId,from,sender,toRecipients,ccRecipients,subject,body,bodyPreview,receivedDateTime,sentDateTime,isRead,hasAttachments,internetMessageId`),
      message.hasAttachments
        ? graphRequest<any>(mailbox.id, `/me/messages/${encodeURIComponent(id)}/attachments?$select=id,name,contentType,size,isInline`)
        : Promise.resolve({ value: [] }),
    ]);
    await Promise.all((attachments.value || []).map((attachment: any) => prisma.emailAttachment.upsert({
      where: { messageId_graphAttachmentId: { messageId: message.id, graphAttachmentId: String(attachment.id) } },
      update: { name: String(attachment.name || 'attachment'), contentType: String(attachment.contentType || 'application/octet-stream'), size: Number(attachment.size || 0), isInline: Boolean(attachment.isInline) },
      create: { messageId: message.id, graphAttachmentId: String(attachment.id), name: String(attachment.name || 'attachment'), contentType: String(attachment.contentType || 'application/octet-stream'), size: Number(attachment.size || 0), isInline: Boolean(attachment.isInline) },
    })));
    res.json({
      ...message,
      from: detail.from,
      toRecipients: detail.toRecipients,
      ccRecipients: detail.ccRecipients,
      body: detail.body,
      attachments: (attachments.value || []).map((attachment: any) => ({
        id: String(attachment.id), name: String(attachment.name || 'attachment'),
        contentType: String(attachment.contentType || 'application/octet-stream'),
        size: Number(attachment.size || 0), isInline: Boolean(attachment.isInline),
      })),
    });
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/conversations/:id', async (req: AuthRequest, res: Response) => {
  try {
    const mailbox = await getMailbox();
    const conversation = await prisma.emailConversation.findFirst({
      where: { id: String(req.params.id), OR: [{ mailboxId: mailbox.id }, { mailboxId: null }] },
      include: { messages: { orderBy: [{ receivedDateTime: 'asc' }, { sentDateTime: 'asc' }], take: 50 } },
    });
    if (!conversation) throw new GraphMailboxError('Email conversation not found.', 404);
    const messages = [];
    for (const message of conversation.messages) {
      if (message.source === 'GRAPH' && message.graphMessageId) {
        const detail = await graphRequest<any>(
          mailbox.id,
          `/me/messages/${encodeURIComponent(message.graphMessageId)}?$select=id,from,body,bodyPreview,receivedDateTime,sentDateTime`,
        );
        messages.push({ ...message, body: detail.body, from: detail.from });
      } else {
        messages.push(message);
      }
    }
    res.json({ ...conversation, messages });
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/conversations/:id/link', async (req: AuthRequest, res: Response) => {
  try {
    const mailbox = await getMailbox();
    const conversation = await prisma.emailConversation.findFirst({
      where: { id: String(req.params.id), OR: [{ mailboxId: mailbox.id }, { mailboxId: null }] },
    });
    if (!conversation) throw new GraphMailboxError('Email conversation not found.', 404);
    const candidateId = typeof req.body?.candidateId === 'string' && req.body.candidateId ? req.body.candidateId : null;
    const callLetterId = typeof req.body?.callLetterId === 'string' && req.body.callLetterId ? req.body.callLetterId : null;
    if (candidateId && !await prisma.candidate.findUnique({ where: { id: candidateId }, select: { id: true } })) {
      throw new GraphMailboxError('Candidate not found.', 404);
    }
    if (callLetterId && !await prisma.callLetter.findUnique({ where: { id: callLetterId }, select: { id: true } })) {
      throw new GraphMailboxError('Call letter not found.', 404);
    }
    await prisma.$transaction([
      prisma.emailConversation.update({ where: { id: conversation.id }, data: { candidateId, callLetterId } }),
      prisma.emailMessage.updateMany({ where: { conversationRecordId: conversation.id }, data: { candidateId, callLetterId } }),
    ]);
    const auditWarning = await auditOutcome(req.userId as string, 'conversation.linked', conversation.id);
    res.json({ linked: true, auditWarning });
  } catch (error) {
    sendError(res, error);
  }
});

router.patch('/messages/:id/read', async (req: AuthRequest, res: Response) => {
  try {
    const mailbox = await getMailbox();
    const message = await ownedMessage(String(req.params.id), mailbox.id);
    const isRead = req.body?.isRead;
    if (typeof isRead !== 'boolean') throw new GraphMailboxError('isRead must be true or false.', 400);
    await graphRequest(mailbox.id, `/me/messages/${encodeURIComponent(graphId(message))}`, 'PATCH', { isRead });
    await prisma.emailMessage.update({ where: { id: message.id }, data: { isRead } });
    const auditWarning = await auditOutcome(req.userId as string, isRead ? 'message.read' : 'message.unread', message.id);
    res.json({ isRead, auditWarning });
  } catch (error) {
    sendError(res, error);
  }
});

router.patch('/messages/:id/star', async (req: AuthRequest, res: Response) => {
  try {
    const mailbox = await getMailbox();
    const message = await ownedMessage(String(req.params.id), mailbox.id);
    const isStarred = req.body?.isStarred;
    if (typeof isStarred !== 'boolean') throw new GraphMailboxError('isStarred must be true or false.', 400);
    await graphRequest(mailbox.id, `/me/messages/${encodeURIComponent(graphId(message))}`, 'PATCH', { flag: { flagStatus: isStarred ? 'flagged' : 'notFlagged' } });
    await prisma.emailMessage.update({ where: { id: message.id }, data: { isStarred } });
    const auditWarning = await auditOutcome(req.userId as string, isStarred ? 'message.starred' : 'message.unstarred', message.id);
    res.json({ isStarred, auditWarning });
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/messages/:id/archive', async (req: AuthRequest, res: Response) => {
  try {
    const mailbox = await getMailbox();
    const message = await ownedMessage(String(req.params.id), mailbox.id);
    const moved = await graphRequest<any>(mailbox.id, `/me/messages/${encodeURIComponent(graphId(message))}/move`, 'POST', { destinationId: 'archive' });
    await prisma.emailMessage.update({ where: { id: message.id }, data: { folder: 'archive', graphMessageId: moved.id } });
    const auditWarning = await auditOutcome(req.userId as string, 'message.archived', message.id);
    res.json({ archived: true, auditWarning });
  } catch (error) {
    sendError(res, error);
  }
});

router.delete('/messages/:id', async (req: AuthRequest, res: Response) => {
  try {
    const mailbox = await getMailbox();
    const message = await ownedMessage(String(req.params.id), mailbox.id);
    await graphRequest(mailbox.id, `/me/messages/${encodeURIComponent(graphId(message))}`, 'DELETE');
    await prisma.emailMessage.delete({ where: { id: message.id } });
    const auditWarning = await auditOutcome(req.userId as string, 'message.deleted', message.id);
    res.json({ deleted: true, auditWarning });
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/messages/:id/attachments/:attachmentId', async (req: AuthRequest, res: Response) => {
  try {
    const mailbox = await getMailbox();
    const message = await ownedMessage(String(req.params.id), mailbox.id);
    const attachment = await prisma.emailAttachment.findFirst({
      where: { messageId: message.id, graphAttachmentId: String(req.params.attachmentId) },
    });
    if (!attachment) throw new GraphMailboxError('Attachment not found.', 404);
    const result = await graphRequest<any>(mailbox.id, `/me/messages/${encodeURIComponent(graphId(message))}/attachments/${encodeURIComponent(attachment.graphAttachmentId)}`);
    if (typeof result.contentBytes !== 'string') throw new GraphMailboxError('Microsoft Graph did not return this attachment content.', 502);
    const content = Buffer.from(result.contentBytes, 'base64');
    if (content.length > 25 * 1024 * 1024) throw new GraphMailboxError('Attachment exceeds the 25 MB download limit.', 413);
    const auditWarning = await auditOutcome(req.userId as string, 'attachment.downloaded', message.id);
    if (auditWarning) res.setHeader('X-Audit-Warning', auditWarning);
    res.type(attachment.contentType).attachment(attachment.name).send(content);
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/messages/:id/reply', upload.array('attachments', 10), async (req: AuthRequest, res: Response) => {
  await sendThreadedMessage(req, res, 'reply');
});

router.post('/messages/:id/reply-all', upload.array('attachments', 10), async (req: AuthRequest, res: Response) => {
  await sendThreadedMessage(req, res, 'replyAll');
});

router.post('/messages/:id/forward', upload.array('attachments', 10), async (req: AuthRequest, res: Response) => {
  await sendThreadedMessage(req, res, 'forward');
});

async function sendThreadedMessage(req: AuthRequest, res: Response, action: 'reply' | 'replyAll' | 'forward') {
  try {
    const mailbox = await getMailbox();
    const message = await ownedMessage(String(req.params.id), mailbox.id);
    const id = graphId(message);
    const to = parseRecipients(req.body?.to);
    const cc = parseRecipients(req.body?.cc ?? []);
    const unique = normalizeRecipientSet(to, cc, mailbox.address.toLowerCase());
    if (!unique.to.length && !unique.cc.length) throw new GraphMailboxError('Add at least one recipient other than the institutional mailbox.', 400);
    const html = typeof req.body?.html === 'string' ? req.body.html : '';
    if (Buffer.byteLength(html, 'utf8') > 200_000) throw new GraphMailboxError('Email body exceeds the 200 KB limit.', 413);
    const files = (req as any).files as Express.Multer.File[] || [];
    if (files.some((file) => file.size > MAX_GRAPH_ATTACHMENT_SIZE || !isAllowedAttachment(file))) {
      throw new GraphMailboxError('Attachments must be PDF, text, JPEG, PNG, or Office Open XML files no larger than 3 MB each.', 400);
    }
    const draft = await graphRequest<any>(mailbox.id, `/me/messages/${encodeURIComponent(id)}/create${action === 'replyAll' ? 'ReplyAll' : action === 'reply' ? 'Reply' : 'Forward'}`, 'POST', {});
    await graphRequest(mailbox.id, `/me/messages/${encodeURIComponent(draft.id)}`, 'PATCH', {
      body: { contentType: 'HTML', content: html },
      toRecipients: graphRecipients(unique.to),
      ccRecipients: graphRecipients(unique.cc),
    });
    for (const file of files) {
      await graphRequest(mailbox.id, `/me/messages/${encodeURIComponent(draft.id)}/attachments`, 'POST', {
        '@odata.type': '#microsoft.graph.fileAttachment',
        name: file.originalname.replace(/[\\/\r\n]/g, '_').slice(0, 180),
        contentType: file.mimetype,
        contentBytes: file.buffer.toString('base64'),
      });
    }
    await graphRequest(mailbox.id, `/me/messages/${encodeURIComponent(draft.id)}/send`, 'POST');
    const auditWarning = await auditOutcome(req.userId as string, `message.${action}`, message.id);
    res.json({ sent: true, conversationId: message.graphConversationId, auditWarning });
  } catch (error) {
    sendError(res, error);
  }
}

function sendError(res: Response, error: unknown) {
  if (error instanceof GraphMailboxError) {
    return res.status(error.status).json({ message: error.message });
  }
  console.error('Mailbox operation failed.');
  return res.status(500).json({ message: 'Mailbox operation failed. Check server configuration and Microsoft Graph availability.' });
}

export default router;
