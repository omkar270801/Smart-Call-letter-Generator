import { Router, Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import nodemailer from 'nodemailer';
import { randomUUID } from 'crypto';
import { authMiddleware } from '../middleware/auth';
import { deleteSender, decrypt, readSenders, saveSender, SenderInput, SenderStoreError } from './senderStore';
import { appendEmailHistory, deleteAllEmailHistory, deleteEmailAttachments, deleteEmailHistoryEntry, EmailAttachmentInfo, EmailHistoryEntry, getEmailAttachmentForHistory, listEmailHistory, saveEmailAttachments } from '../lib/emailHistoryStore';

const router = Router();
router.use(authMiddleware);

const PLACEHOLDER_REGEX = /_{3,}|\{\{\s*TOTAL\s*\}\}/i;
const NAME_PLACEHOLDER_REGEX = /\{\{\s*NAME\s*\}\}/gi;
const dataDirectory = path.join(__dirname, '../../data');
const draftPath = path.join(dataDirectory, 'template.json');
const historyPath = path.join(dataDirectory, 'email-history.json');
const maxUploadBytes = 10 * 1024 * 1024;
const emailDocumentTypes: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain',
  '.rtf': 'application/rtf',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  '.odp': 'application/vnd.oasis.opendocument.presentation',
  '.csv': 'text/csv',
};
const defaultDraft = `Dear Sir/Madam,\n\nThis is to inform that the monthly usage limit of the Tea Post card is ₹2,000/-. The unutilized amount is cumulative for a period of one year, up to 17.11.2026, subject to a maximum limit of ₹24,000/-.\n\nIt is further informed that any expenditure exceeding the cumulative limit of ₹24,000/- up to 17.11.2026 shall be borne by the respective faculty member. Your card usage as on 31.08.2026 is {{TOTAL}}.\n\nThis is for kind information, please.\n\nRegards,\nAdmin`;

let legacyHistoryImported = false;

async function importLegacyHistory(): Promise<void> {
  if (legacyHistoryImported) return;
  if (fs.existsSync(historyPath)) {
    const parsed: unknown = JSON.parse(fs.readFileSync(historyPath, 'utf8'));
    if (!Array.isArray(parsed)) throw new Error('Existing email history is invalid.');
    await appendEmailHistory(parsed as EmailHistoryEntry[]);
    fs.unlinkSync(historyPath);
  }
  legacyHistoryImported = true;
}

class RequestError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function fail(res: Response, error: unknown, fallback: string): void {
  if (error instanceof RequestError || error instanceof SenderStoreError) {
    const status = error instanceof RequestError ? error.status : 400;
    res.status(status).json({ message: error.message });
    return;
  }
  res.status(500).json({ message: fallback });
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function sanitizeHtml(value: string): string {
  const stripped = value.replace(/<(script|style|iframe|object|svg|math|form)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const allowed = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'sub', 'sup']);
  return (stripped.match(/<!--[\s\S]*?-->|<\/?[a-z][^>]*>|[^<]+|</gi) || []).map((token) => {
    if (token.startsWith('<!--')) return '';
    if (!token.startsWith('<') || token === '<') {
      return token.replace(/&(?!(?:#\d+|#x[\da-f]+|[a-z][\da-z]+);)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    const match = token.match(/^<\s*(\/?)\s*([a-z][a-z\d]*)\b[^>]*>$/i);
    if (!match) return '';
    const tag = match[2].toLowerCase();
    if (!allowed.has(tag)) return '';
    if (tag === 'br') return '<br>';
    return match[1] ? `</${tag}>` : `<${tag}>`;
  }).join('');
}

function hasPlaceholder(value: string): boolean {
  return PLACEHOLDER_REGEX.test(value);
}

function parseTotal(value: unknown): number {
  if (typeof value !== 'number' && typeof value !== 'string') throw new RequestError(400, 'Each recipient must include a numeric total.');
  const normalized = String(value).replace(/[₹,\s]/g, '');
  const amount = Number(normalized);
  if (!normalized || !Number.isFinite(amount) || amount < 0) throw new RequestError(400, 'Each recipient must include a valid non-negative total.');
  return amount;
}

interface RecipientInput {
  rowId?: string;
  name: string;
  email: string;
  total: number | null;
}

function validateRecipients(value: unknown, requireTotal: boolean): RecipientInput[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 1000) throw new RequestError(400, 'Recipients must be a non-empty list of at most 1,000 rows.');
  return value.map((recipient) => {
    if (!recipient || typeof recipient !== 'object' || Array.isArray(recipient)) throw new RequestError(400, 'Recipient rows must be objects.');
    const row = recipient as Record<string, unknown>;
    const name = row.name === undefined || row.name === null ? '' : row.name;
    const email = row.email === undefined || row.email === null ? '' : row.email;
    if (typeof name !== 'string' || name.length > 200 || typeof email !== 'string' || email.length > 320) throw new RequestError(400, 'Recipient names or email addresses are invalid.');
    if (row.rowId !== undefined && (typeof row.rowId !== 'string' || row.rowId.length > 100)) throw new RequestError(400, 'Recipient row ID is invalid.');
    const totalMissing = row.total === undefined || row.total === null || (typeof row.total === 'string' && row.total.trim() === '');
    if (requireTotal && totalMissing) throw new RequestError(400, 'Each recipient must include a numeric total for this email template.');
    return {
      rowId: row.rowId as string | undefined,
      name,
      email: email.trim(),
      total: totalMissing ? null : parseTotal(row.total),
    };
  });
}

function validateTemplate(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 500_000) throw new RequestError(400, 'A template of at most 500 KB is required.');
  return sanitizeHtml(value);
}

function renderRecipient(template: string, total: number | null, name: string): string {
  let html = template;
  if (total !== null) {
    const amount = `₹${total.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/-`;
    const replacement = `<strong>${escapeHtml(amount)}</strong>`;
    while (hasPlaceholder(html)) html = html.replace(PLACEHOLDER_REGEX, replacement);
  }
  html = html.replace(NAME_PLACEHOLDER_REGEX, escapeHtml(name));
  return html;
}

function validEmail(email: string): boolean {
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) && email.length <= 320;
}

function validateCc(value: unknown): string[] {
  if (value === undefined || value === '') return [];
  if (typeof value !== 'string' || value.length > 16_000) {
    throw new RequestError(400, 'CC email addresses are invalid.');
  }
  const addresses = value.split(/[;,]/).map((address) => address.trim()).filter(Boolean);
  if (addresses.length > 50 || addresses.some((address) => !validEmail(address))) {
    throw new RequestError(400, 'Enter up to 50 valid CC email addresses, separated by commas or semicolons.');
  }
  return [...new Set(addresses.map((address) => address.toLowerCase()))];
}

function publicSender(sender: ReturnType<typeof readSenders>[number]) {
  return { id: sender.id, name: sender.name, user: sender.user, host: sender.host, port: sender.port };
}

function smtpError(error: unknown): string {
  const candidate = error as { code?: unknown; responseCode?: unknown } | undefined;
  switch (candidate?.code) {
    case 'EAUTH': return 'SMTP authentication failed. Check the app password and account settings.';
    case 'ECONNECTION':
    case 'ECONNREFUSED':
    case 'ENOTFOUND': return 'Could not connect to the SMTP server. Check the host and port.';
    case 'ETIMEDOUT':
    case 'ESOCKET': return 'The SMTP connection timed out. Try again or check the server settings.';
    default:
      if (typeof candidate?.responseCode === 'number' && candidate.responseCode >= 500) return 'The mail server rejected the request. Check the recipient and sender settings.';
      return 'The email could not be sent. Check the sender settings and try again.';
  }
}

function uploadError(error: unknown, _req: Request, res: Response, next: NextFunction): void {
  if (!error) return next();
  const multerError = error as { code?: string };
  if (multerError.code === 'LIMIT_FILE_SIZE') {
    res.status(400).json({ message: 'File size exceeds the 10 MB limit.' });
    return;
  }
  if (multerError.code === 'LIMIT_FILE_COUNT') {
    res.status(400).json({ message: 'You can attach up to 10 documents.' });
    return;
  }
  res.status(400).json({ message: 'Upload must be a supported document, Word, Excel, or CSV file.' });
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxUploadBytes, files: 1 },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const allowed = file.fieldname === 'file'
      ? ['.docx', '.xlsx', '.xls', '.csv'].includes(extension)
      : false;
    if (allowed) callback(null, true);
    else callback(new Error('Unsupported upload'));
  },
});

const emailAttachmentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxUploadBytes, files: 10, fields: 6, fieldSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (file.fieldname === 'attachments' && emailDocumentTypes[extension]) callback(null, true);
    else callback(new Error('Unsupported attachment type'));
  },
});

router.post('/template', (req, res, next) => upload.single('file')(req, res, (error) => uploadError(error, req, res, next)), async (req, res) => {
  if (!req.file || path.extname(req.file.originalname).toLowerCase() !== '.docx') return res.status(400).json({ message: 'Upload a .docx Word document.' });
  try {
    const result = await mammoth.convertToHtml({ buffer: req.file.buffer });
    const html = sanitizeHtml(result.value);
    return res.json({ html, hasPlaceholder: hasPlaceholder(html) });
  } catch {
    return res.status(400).json({ message: 'The Word document could not be read.' });
  }
});

router.post('/faculty', (req, res, next) => upload.single('file')(req, res, (error) => uploadError(error, req, res, next)), (req, res) => {
  if (!req.file || !['.xlsx', '.xls', '.csv'].includes(path.extname(req.file.originalname).toLowerCase())) return res.status(400).json({ message: 'Upload an .xlsx, .xls, or .csv file.' });
  try {
    const workbook = XLSX.read(req.file.buffer, { type: 'buffer', cellFormula: false });
    const sheetNames = workbook.SheetNames;
    if (!sheetNames.length) return res.status(400).json({ message: 'The uploaded file has no worksheets.' });
    const requestedSheet = typeof req.body.sheetName === 'string' ? req.body.sheetName : sheetNames[0];
    if (!sheetNames.includes(requestedSheet)) return res.status(400).json({ message: 'The selected worksheet does not exist in the uploaded file.' });
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[requestedSheet], { header: 1, defval: '', raw: true });
    const header = matrix[0];
    const columns = (header || []).map((cell, index) => String(cell ?? '').trim() || `Column ${index + 1}`);
    const rows = matrix.slice(1).filter((row) => row.some((cell) => cell !== '' && cell !== null && cell !== undefined)).map((row) =>
      columns.map((_column, index) => {
        const value = row[index];
        return value === null || value === undefined ? '' : value;
      })
    );
    return res.json({ columns, rows, sheetNames, selectedSheet: requestedSheet });
  } catch {
    return res.status(400).json({ message: 'The spreadsheet could not be read.' });
  }
});

router.post('/preview', (req, res) => {
  try {
    const templateHtml = validateTemplate(req.body?.templateHtml);
    const recipients = validateRecipients(req.body?.recipients, hasPlaceholder(templateHtml));
    return res.json({
      hasPlaceholder: hasPlaceholder(templateHtml),
      recipients: recipients.map((recipient) => ({ ...recipient, html: renderRecipient(templateHtml, recipient.total, recipient.name) })),
    });
  } catch (error) {
    return fail(res, error, 'Could not create the email preview.');
  }
});

router.get('/senders', (_req, res) => {
  try {
    return res.json(readSenders().map(publicSender));
  } catch {
    return res.status(500).json({ message: 'Could not read sender accounts.' });
  }
});

router.get('/history/:id/attachment', async (req, res) => {
  if (!/^[\w-]{1,100}$/.test(req.params.id)) return res.status(400).json({ message: 'Email history ID is invalid.' });
  try {
    const attachment = await getEmailAttachmentForHistory(req.params.id);
    if (!attachment) return res.status(404).json({ message: 'The attachment was not found.' });
    res.setHeader('Content-Type', attachment.contentType);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(Buffer.from(attachment.data));
  } catch {
    return res.status(500).json({ message: 'Could not read the email attachment.' });
  }
});

router.get('/history/:id/attachments/:attachmentId', async (req, res) => {
  if (!/^[\w-]{1,100}$/.test(req.params.id) || !/^[\w-]{1,100}$/.test(req.params.attachmentId)) {
    return res.status(400).json({ message: 'Email attachment ID is invalid.' });
  }
  try {
    const attachment = await getEmailAttachmentForHistory(req.params.id, req.params.attachmentId);
    if (!attachment) return res.status(404).json({ message: 'The attachment was not found.' });
    res.setHeader('Content-Type', attachment.contentType);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(Buffer.from(attachment.data));
  } catch {
    return res.status(500).json({ message: 'Could not read the email attachment.' });
  }
});

router.get('/history', async (_req, res) => {
  try {
    await importLegacyHistory();
    return res.json(await listEmailHistory());
  } catch {
    return res.status(500).json({ message: 'Could not read email history.' });
  }
});

router.delete('/history', async (_req, res) => {
  try {
    await importLegacyHistory();
    const deletedCount = await deleteAllEmailHistory();
    return res.json({ success: true, deletedCount });
  } catch {
    return res.status(500).json({ message: 'Could not delete email history.' });
  }
});

router.delete('/history/:id', async (req, res) => {
  if (!/^[\w-]{1,100}$/.test(req.params.id)) return res.status(400).json({ message: 'Email history ID is invalid.' });
  try {
    await importLegacyHistory();
    if (!await deleteEmailHistoryEntry(req.params.id)) return res.status(404).json({ message: 'Email history entry was not found.' });
    return res.json({ success: true });
  } catch {
    return res.status(500).json({ message: 'Could not delete the email history entry.' });
  }
});

router.post('/senders', (req, res) => {
  const body = req.body as Record<string, unknown> | undefined;
  if (!body || typeof body !== 'object') return res.status(400).json({ message: 'Sender account details are required.' });
  const { id, name, user, host, port, pass } = body;
  const parsedPort = typeof port === 'number' ? port : typeof port === 'string' && /^\d+$/.test(port) ? Number(port) : NaN;
  if (id !== undefined && (typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id))) return res.status(400).json({ message: 'Sender ID is invalid.' });
  if (typeof name !== 'string' || !name.trim() || name.length > 100) return res.status(400).json({ message: 'Display name is required and must be at most 100 characters.' });
  if (typeof user !== 'string' || !validEmail(user.trim())) return res.status(400).json({ message: 'Enter a valid sender email address.' });
  if (typeof host !== 'string' || !/^[a-z\d.-]{1,253}$/i.test(host.trim())) return res.status(400).json({ message: 'Enter a valid SMTP host.' });
  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) return res.status(400).json({ message: 'SMTP port must be a number from 1 to 65535.' });
  if (pass !== undefined && (typeof pass !== 'string' || pass.length > 500)) return res.status(400).json({ message: 'App password is invalid.' });
  try {
    const sender = saveSender({ id: id as string | undefined, name, user, host, port: parsedPort, pass: pass as string | undefined } satisfies SenderInput);
    return res.json(publicSender(sender));
  } catch (error) {
    return fail(res, error, 'Could not save the sender account.');
  }
});

router.delete('/senders/:id', (req, res) => {
  if (!/^[\w-]{1,80}$/.test(req.params.id)) return res.status(400).json({ message: 'Sender ID is invalid.' });
  try {
    if (!deleteSender(req.params.id)) return res.status(404).json({ message: 'Sender account was not found.' });
    return res.json({ success: true });
  } catch {
    return res.status(500).json({ message: 'Could not delete the sender account.' });
  }
});

router.post('/senders/:id/verify', async (req, res) => {
  try {
    const sender = readSenders().find((entry) => entry.id === req.params.id);
    if (!sender) return res.status(404).json({ message: 'Sender account was not found.' });
    const transporter = nodemailer.createTransport({
      host: sender.host,
      port: sender.port,
      secure: sender.port === 465,
      auth: { user: sender.user, pass: decrypt(sender.password) },
    });
    await transporter.verify();
    return res.json({ success: true, message: 'Connection verified.' });
  } catch (error) {
    if (error instanceof SenderStoreError) return res.status(400).json({ success: false, message: error.message });
    return res.status(400).json({ success: false, message: smtpError(error) });
  }
});

router.post('/send', (req, res, next) => emailAttachmentUpload.array('attachments', 10)(req, res, (error) => uploadError(error, req, res, next)), async (req, res) => {
  try {
    const templateHtml = validateTemplate(req.body?.templateHtml);
    const templateUsesTotal = hasPlaceholder(templateHtml);
    const subject = req.body?.subject;
    const senderId = req.body?.senderId;
    const kind = req.body?.kind === undefined ? 'faculty' : req.body.kind;
    if (typeof subject !== 'string' || !subject.trim() || subject.length > 200 || /[\r\n]/.test(subject)) throw new RequestError(400, 'A subject of at most 200 characters is required.');
    if (typeof senderId !== 'string' || !/^[\w-]{1,80}$/.test(senderId)) throw new RequestError(400, 'Select a valid sender account.');
    if (kind !== 'faculty' && kind !== 'test') throw new RequestError(400, 'Email type is invalid.');
    const cc = validateCc(req.body?.cc);
    let recipientData = req.body?.recipients;
    if (typeof recipientData === 'string') {
      try {
        recipientData = JSON.parse(recipientData);
      } catch {
        throw new RequestError(400, 'Recipient data is invalid.');
      }
    }
    const recipients = validateRecipients(recipientData, templateUsesTotal);
    const sender = readSenders().find((entry) => entry.id === senderId);
    if (!sender) throw new RequestError(404, 'Sender account was not found.');
    const uploadedAttachments = (req.files || []) as Express.Multer.File[];
    if (uploadedAttachments.reduce((total, file) => total + file.size, 0) > maxUploadBytes) {
      throw new RequestError(400, 'The combined attachment size must not exceed 10 MB.');
    }
    const attachments: EmailAttachmentInfo[] = uploadedAttachments.map((file) => {
      const fileName = path.basename(file.originalname.replace(/\\/g, '/'));
      if (!fileName || /[\r\n]/.test(fileName)) throw new RequestError(400, 'Attachment filename is invalid.');
      return {
        id: randomUUID(),
        fileName,
        contentType: emailDocumentTypes[path.extname(fileName).toLowerCase()],
        size: file.size,
      };
    });
    const results: Array<Record<string, unknown>> = [];
    const eligible = recipients.filter((recipient) => validEmail(recipient.email));
    for (const recipient of recipients) {
      if (!validEmail(recipient.email)) results.push({ ...recipient, status: 'skipped', message: 'Missing or invalid email address.' });
    }
    if (eligible.length) {
      let transporter: nodemailer.Transporter;
      try {
        transporter = nodemailer.createTransport({
          host: sender.host,
          port: sender.port,
          secure: sender.port === 465,
          auth: { user: sender.user, pass: decrypt(sender.password) },
        });
      } catch (error) {
        if (error instanceof SenderStoreError) throw error;
        throw new RequestError(400, 'Could not configure the SMTP connection. Check the sender settings.');
      }
      for (let index = 0; index < eligible.length; index += 1) {
        const recipient = eligible[index];
        if (index > 0) await new Promise((resolve) => setTimeout(resolve, 1000));
        try {
          await transporter.sendMail({
            from: { name: sender.name, address: sender.user },
            to: recipient.email,
            ...(cc.length ? { cc } : {}),
            subject: subject.trim(),
            html: renderRecipient(templateHtml, recipient.total, recipient.name),
            ...(uploadedAttachments.length ? {
              attachments: uploadedAttachments.map((file, attachmentIndex) => ({
                filename: attachments[attachmentIndex].fileName,
                content: file.buffer,
                contentType: attachments[attachmentIndex].contentType,
              })),
            } : {}),
          });
          results.push({ ...recipient, status: 'sent', message: 'Email sent.' });
        } catch (error) {
          results.push({ ...recipient, status: 'failed', message: smtpError(error) });
        }
      }
    }
    const resultOrder = new Map(recipients.map((recipient, index) => [recipient.rowId || `${index}`, index]));
    results.sort((left, right) => (resultOrder.get(String(left.rowId || '')) ?? recipients.length) - (resultOrder.get(String(right.rowId || '')) ?? recipients.length));
    const sentAt = new Date().toISOString();
    const historyEntries: EmailHistoryEntry[] = results.map((result) => ({
      id: randomUUID(),
      name: typeof result.name === 'string' ? result.name : '',
      email: typeof result.email === 'string' ? result.email : '',
      total: typeof result.total === 'number' ? result.total : null,
      subject: subject.trim(),
      senderName: sender.name,
      senderEmail: sender.user,
      status: result.status as EmailHistoryEntry['status'],
      message: typeof result.message === 'string' ? result.message : '',
      kind,
      sentAt,
      ...(attachments.length ? { attachments } : {}),
    }));
    let historyWarning: string | undefined;
    try {
      await importLegacyHistory();
      await saveEmailAttachments(attachments.map((attachment, index) => ({
        ...attachment,
        data: uploadedAttachments[index].buffer,
      })));
      await appendEmailHistory(historyEntries);
    } catch {
      await deleteEmailAttachments(attachments.map((attachment) => attachment.id)).catch(() => undefined);
      historyWarning = 'Emails were processed, but their history could not be saved.';
    }
    return res.json({ results, historyWarning });
  } catch (error) {
    return fail(res, error, 'Could not send the emails.');
  }
});

router.get('/template-draft', (_req, res) => {
  try {
    if (!fs.existsSync(draftPath)) return res.json({ draft: defaultDraft });
    const parsed = JSON.parse(fs.readFileSync(draftPath, 'utf8')) as { draft?: unknown };
    if (typeof parsed.draft !== 'string') return res.status(500).json({ message: 'Saved email draft is invalid.' });
    return res.json({ draft: parsed.draft });
  } catch {
    return res.status(500).json({ message: 'Could not read the saved email draft.' });
  }
});

router.post('/template-draft', (req, res) => {
  const draft = req.body?.draft;
  if (typeof draft !== 'string' || draft.length > 100_000) return res.status(400).json({ message: 'Draft must be text of at most 100 KB.' });
  try {
    fs.mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    fs.writeFileSync(draftPath, JSON.stringify({ draft }), { mode: 0o600 });
    fs.chmodSync(draftPath, 0o600);
    return res.json({ success: true });
  } catch {
    return res.status(500).json({ message: 'Could not save the email draft.' });
  }
});

export default router;
