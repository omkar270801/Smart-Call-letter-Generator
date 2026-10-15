import { prisma } from './prisma';

export interface EmailHistoryEntry {
  id: string;
  name: string;
  email: string;
  total: number;
  subject: string;
  senderName: string;
  senderEmail: string;
  status: 'sent' | 'failed' | 'skipped';
  message: string;
  kind: 'faculty' | 'test';
  sentAt: string;
}

async function ensureHistoryTable(): Promise<void> {
  await prisma.$executeRaw`
    CREATE TABLE IF NOT EXISTS tea_post_email_history (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      total DOUBLE PRECISION NOT NULL,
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
}

export async function appendEmailHistory(entries: EmailHistoryEntry[]): Promise<void> {
  if (!entries.length) return;
  await ensureHistoryTable();
  const serializedEntries = JSON.stringify(entries.map(({ senderName, senderEmail, sentAt, ...entry }) => ({
    ...entry,
    sender_name: senderName,
    sender_email: senderEmail,
    sent_at: sentAt,
  })));
  await prisma.$executeRaw`
    INSERT INTO tea_post_email_history (
      id, name, email, total, subject, sender_name, sender_email, status, message, kind, sent_at
    )
    SELECT id, name, email, total, subject, sender_name, sender_email, status, message, kind, sent_at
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
      sent_at TIMESTAMPTZ
    )
    ON CONFLICT (id) DO NOTHING
  `;
  await prisma.$executeRaw`
    DELETE FROM tea_post_email_history
    WHERE id NOT IN (
      SELECT id FROM tea_post_email_history ORDER BY sent_at DESC LIMIT 1000
    )
  `;
}

export async function listEmailHistory(): Promise<EmailHistoryEntry[]> {
  await ensureHistoryTable();
  const rows = await prisma.$queryRaw<Array<{
    id: string;
    name: string;
    email: string;
    total: number;
    subject: string;
    sender_name: string;
    sender_email: string;
    status: EmailHistoryEntry['status'];
    message: string;
    kind: EmailHistoryEntry['kind'];
    sent_at: Date | string;
  }>>`
    SELECT id, name, email, total, subject, sender_name, sender_email, status, message, kind, sent_at
    FROM tea_post_email_history
    ORDER BY sent_at DESC
    LIMIT 1000
  `;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    total: Number(row.total),
    subject: row.subject,
    senderName: row.sender_name,
    senderEmail: row.sender_email,
    status: row.status,
    message: row.message,
    kind: row.kind,
    sentAt: new Date(row.sent_at).toISOString(),
  }));
}

export async function deleteEmailHistoryEntry(id: string): Promise<boolean> {
  await ensureHistoryTable();
  const deleted = await prisma.$executeRaw`
    DELETE FROM tea_post_email_history WHERE id = ${id}
  `;
  return deleted > 0;
}

export async function deleteAllEmailHistory(): Promise<number> {
  await ensureHistoryTable();
  return prisma.$executeRaw`DELETE FROM tea_post_email_history`;
}