import { prisma } from './prisma';

export interface EmailHistoryEntry {
  id: string;
  name: string;
  email: string;
  total: number | null;
  subject: string;
  senderName: string;
  senderEmail: string;
  status: 'sent' | 'failed' | 'skipped';
  message: string;
  kind: 'faculty' | 'test';
  sentAt: string;
  attachments?: EmailAttachmentInfo[];
  attachment?: EmailAttachmentInfo;
}

export interface EmailAttachmentInfo {
  id: string;
  fileName: string;
  contentType: string;
  size: number;
}

export interface StoredEmailAttachment extends EmailAttachmentInfo {
  data: Uint8Array;
}

async function ensureHistoryTable(): Promise<void> {
  await prisma.$executeRaw`
    CREATE TABLE IF NOT EXISTS tea_post_email_history (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      total DOUBLE PRECISION,
      subject TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      sender_email TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
      message TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('faculty', 'test')),
      sent_at TIMESTAMPTZ NOT NULL
    )
  `;
  await prisma.$executeRaw`
    CREATE INDEX IF NOT EXISTS tea_post_email_history_sent_at_idx
    ON tea_post_email_history (sent_at DESC)
  `;
  await prisma.$executeRaw`
    ALTER TABLE tea_post_email_history ADD COLUMN IF NOT EXISTS attachment_id TEXT
  `;
  await prisma.$executeRaw`
    ALTER TABLE tea_post_email_history ALTER COLUMN total DROP NOT NULL
  `;
  await prisma.$executeRaw`
    CREATE TABLE IF NOT EXISTS tea_post_email_attachments (
      id TEXT PRIMARY KEY,
      file_name TEXT NOT NULL,
      content_type TEXT NOT NULL,
      data BYTEA NOT NULL
    )
  `;
  await prisma.$executeRaw`
    CREATE TABLE IF NOT EXISTS tea_post_email_history_attachments (
      history_id TEXT NOT NULL,
      attachment_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      PRIMARY KEY (history_id, attachment_id)
    )
  `;
}

export async function saveEmailAttachments(attachments: StoredEmailAttachment[]): Promise<void> {
  if (!attachments.length) return;
  await ensureHistoryTable();
  for (const attachment of attachments) {
    await prisma.$executeRaw`
      INSERT INTO tea_post_email_attachments (id, file_name, content_type, data)
      VALUES (${attachment.id}, ${attachment.fileName}, ${attachment.contentType}, ${attachment.data})
    `;
  }
}

export async function deleteEmailAttachments(ids: string[]): Promise<void> {
  if (!ids.length) return;
  await ensureHistoryTable();
  for (const id of ids) {
    await prisma.$executeRaw`
      DELETE FROM tea_post_email_attachments
      WHERE id = ${id}
        AND NOT EXISTS (SELECT 1 FROM tea_post_email_history WHERE attachment_id = ${id})
        AND NOT EXISTS (SELECT 1 FROM tea_post_email_history_attachments WHERE attachment_id = ${id})
    `;
  }
}

async function deleteOrphanedAttachments(): Promise<void> {
  await prisma.$executeRaw`
    DELETE FROM tea_post_email_history_attachments
    WHERE history_id NOT IN (SELECT id FROM tea_post_email_history)
  `;
  await prisma.$executeRaw`
    DELETE FROM tea_post_email_attachments
    WHERE id NOT IN (
      SELECT DISTINCT attachment_id FROM tea_post_email_history WHERE attachment_id IS NOT NULL
      UNION
      SELECT DISTINCT attachment_id FROM tea_post_email_history_attachments
    )
  `;
}

export async function getEmailAttachmentForHistory(historyId: string, attachmentId?: string): Promise<StoredEmailAttachment | null> {
  await ensureHistoryTable();
  if (attachmentId) {
    const rows = await prisma.$queryRaw<Array<{
      id: string;
      file_name: string;
      content_type: string;
      size: number;
      data: Uint8Array;
    }>>`
      SELECT attachment.id, attachment.file_name, attachment.content_type,
        octet_length(attachment.data) AS size, attachment.data
      FROM tea_post_email_history_attachments AS history_attachment
      INNER JOIN tea_post_email_attachments AS attachment ON attachment.id = history_attachment.attachment_id
      WHERE history_attachment.history_id = ${historyId}
        AND history_attachment.attachment_id = ${attachmentId}
    `;
    const row = rows[0];
    return row ? {
      id: row.id,
      fileName: row.file_name,
      contentType: row.content_type,
      size: Number(row.size),
      data: row.data,
    } : null;
  }
  const rows = await prisma.$queryRaw<Array<{
    id: string;
    file_name: string;
    content_type: string;
    size: number;
    data: Uint8Array;
  }>>`
    SELECT attachment.id, attachment.file_name, attachment.content_type,
      octet_length(attachment.data) AS size, attachment.data
    FROM tea_post_email_history AS history
    INNER JOIN tea_post_email_attachments AS attachment ON attachment.id = history.attachment_id
    WHERE history.id = ${historyId}
  `;
  const row = rows[0];
  return row ? {
    id: row.id,
    fileName: row.file_name,
    contentType: row.content_type,
    size: Number(row.size),
    data: row.data,
  } : null;
}

export async function appendEmailHistory(entries: EmailHistoryEntry[]): Promise<void> {
  if (!entries.length) return;
  await ensureHistoryTable();
  const serializedEntries = JSON.stringify(entries.map(({ senderName, senderEmail, sentAt, attachment, attachments, ...entry }) => ({
    ...entry,
    sender_name: senderName,
    sender_email: senderEmail,
    sent_at: sentAt,
    attachment_ids: attachments?.map(({ id }) => id) ?? (attachment ? [attachment.id] : []),
    attachment_id: attachments?.[0]?.id ?? attachment?.id ?? null,
  })));
  await prisma.$executeRaw`
    INSERT INTO tea_post_email_history (
      id, name, email, total, subject, sender_name, sender_email, status, message, kind, sent_at, attachment_id
    )
    SELECT id, name, email, total, subject, sender_name, sender_email, status, message, kind, sent_at, attachment_id
    FROM jsonb_to_recordset(${serializedEntries}::jsonb) AS item(
      id TEXT,
      name TEXT,
      email TEXT,
      total DOUBLE PRECISION,
      subject TEXT,
      sender_name TEXT,
      sender_email TEXT,
      status TEXT,
      message TEXT,
      kind TEXT,
      sent_at TIMESTAMPTZ,
      attachment_id TEXT
    )
    ON CONFLICT (id) DO NOTHING
  `;
  await prisma.$executeRaw`
    INSERT INTO tea_post_email_history_attachments (history_id, attachment_id, position)
    SELECT item.id, item_attachment.attachment_id, (item_attachment.ordinality - 1)::INTEGER
    FROM jsonb_to_recordset(${serializedEntries}::jsonb) AS item(
      id TEXT,
      attachment_ids JSONB
    )
    CROSS JOIN LATERAL jsonb_array_elements_text(item.attachment_ids) WITH ORDINALITY
      AS item_attachment(attachment_id, ordinality)
    ON CONFLICT (history_id, attachment_id) DO NOTHING
  `;
  await prisma.$executeRaw`
    DELETE FROM tea_post_email_history
    WHERE id NOT IN (
      SELECT id FROM tea_post_email_history ORDER BY sent_at DESC LIMIT 1000
    )
  `;
  await deleteOrphanedAttachments();
}

export async function listEmailHistory(): Promise<EmailHistoryEntry[]> {
  await ensureHistoryTable();
  const rows = await prisma.$queryRaw<Array<{
    id: string;
    name: string;
    email: string;
    total: number | null;
    subject: string;
    sender_name: string;
    sender_email: string;
    status: EmailHistoryEntry['status'];
    message: string;
    kind: EmailHistoryEntry['kind'];
    sent_at: Date | string;
    attachment_id: string | null;
    attachment_file_name: string | null;
    attachment_content_type: string | null;
    attachment_size: number | null;
    attachments: EmailAttachmentInfo[] | null;
  }>>`
    SELECT history.id, history.name, history.email, history.total, history.subject,
      history.sender_name, history.sender_email, history.status, history.message, history.kind, history.sent_at,
      attachment.id AS attachment_id, attachment.file_name AS attachment_file_name,
      attachment.content_type AS attachment_content_type, octet_length(attachment.data) AS attachment_size,
      COALESCE(linked.items, CASE WHEN attachment.id IS NOT NULL THEN
        jsonb_build_array(jsonb_build_object(
          'id', attachment.id,
          'fileName', attachment.file_name,
          'contentType', attachment.content_type,
          'size', octet_length(attachment.data)
        ))
      ELSE '[]'::jsonb END) AS attachments
    FROM tea_post_email_history AS history
    LEFT JOIN tea_post_email_attachments AS attachment ON attachment.id = history.attachment_id
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object(
        'id', linked_attachment.id,
        'fileName', linked_attachment.file_name,
        'contentType', linked_attachment.content_type,
        'size', octet_length(linked_attachment.data)
      ) ORDER BY history_attachment.position) AS items
      FROM tea_post_email_history_attachments AS history_attachment
      INNER JOIN tea_post_email_attachments AS linked_attachment ON linked_attachment.id = history_attachment.attachment_id
      WHERE history_attachment.history_id = history.id
    ) AS linked ON TRUE
    ORDER BY sent_at DESC
    LIMIT 1000
  `;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    total: row.total === null ? null : Number(row.total),
    subject: row.subject,
    senderName: row.sender_name,
    senderEmail: row.sender_email,
    status: row.status,
    message: row.message,
    kind: row.kind,
    sentAt: new Date(row.sent_at).toISOString(),
    ...(row.attachments?.length ? { attachments: row.attachments } : {}),
    ...(row.attachment_id && row.attachment_file_name && row.attachment_content_type ? {
      attachment: {
        id: row.attachment_id,
        fileName: row.attachment_file_name,
        contentType: row.attachment_content_type,
        size: Number(row.attachment_size),
      },
    } : {}),
  }));
}

export async function deleteEmailHistoryEntry(id: string): Promise<boolean> {
  await ensureHistoryTable();
  await prisma.$executeRaw`
    DELETE FROM tea_post_email_history_attachments WHERE history_id = ${id}
  `;
  const deleted = await prisma.$executeRaw`
    DELETE FROM tea_post_email_history WHERE id = ${id}
  `;
  await deleteOrphanedAttachments();
  return deleted > 0;
}

export async function deleteAllEmailHistory(): Promise<number> {
  await ensureHistoryTable();
  await prisma.$executeRaw`DELETE FROM tea_post_email_history_attachments`;
  const deleted = await prisma.$executeRaw`DELETE FROM tea_post_email_history`;
  await deleteOrphanedAttachments();
  return deleted;
}