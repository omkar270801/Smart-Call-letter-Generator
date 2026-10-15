import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const dataDirectory = path.join(__dirname, '../../data');
const sendersPath = path.join(dataDirectory, 'senders.json');

export interface StoredSender {
  id: string;
  name: string;
  user: string;
  host: string;
  port: number;
  password: string;
}

export interface SenderInput {
  id?: string;
  name: string;
  user: string;
  host: string;
  port: number;
  pass?: string;
}

export class SenderStoreError extends Error {}

function encryptionKey(): Buffer {
  const value = process.env.SENDER_ENC_KEY;
  if (!value || !/^[a-f\d]{64}$/i.test(value)) {
    throw new SenderStoreError('SENDER_ENC_KEY is missing or malformed. Set it to exactly 64 hexadecimal characters (32 bytes).');
  }
  return Buffer.from(value, 'hex');
}

function ensureDataDirectory(): void {
  fs.mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
}

function writeSenders(senders: StoredSender[]): void {
  ensureDataDirectory();
  const temporaryPath = `${sendersPath}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify(senders, null, 2), { mode: 0o600 });
  fs.chmodSync(temporaryPath, 0o600);
  fs.renameSync(temporaryPath, sendersPath);
  fs.chmodSync(sendersPath, 0o600);
}

export function readSenders(): StoredSender[] {
  if (!fs.existsSync(sendersPath)) return [];
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(sendersPath, 'utf8'));
    if (!Array.isArray(parsed) || parsed.length > 2) throw new Error();
    return parsed as StoredSender[];
  } catch {
    throw new SenderStoreError('Sender storage is invalid. Repair or remove data/senders.json before continuing.');
  }
}

export function saveSender(input: SenderInput): StoredSender {
  const senders = readSenders();
  const existingIndex = input.id ? senders.findIndex((sender) => sender.id === input.id) : -1;
  if (input.id && existingIndex < 0) throw new SenderStoreError('Sender account was not found.');
  if (existingIndex < 0 && senders.length >= 2) throw new SenderStoreError('At most two sender accounts can be configured.');

  const previous = existingIndex >= 0 ? senders[existingIndex] : undefined;
  const password = input.pass?.trim() ? encrypt(input.pass) : previous?.password;
  if (!password) throw new SenderStoreError('An app password is required for a new sender account.');

  const sender: StoredSender = {
    id: previous?.id || crypto.randomUUID(),
    name: input.name.trim(),
    user: input.user.trim(),
    host: input.host.trim(),
    port: input.port,
    password,
  };
  if (existingIndex >= 0) senders[existingIndex] = sender;
  else senders.push(sender);
  writeSenders(senders);
  return sender;
}

export function deleteSender(id: string): boolean {
  const senders = readSenders();
  const remaining = senders.filter((sender) => sender.id !== id);
  if (remaining.length === senders.length) return false;
  writeSenders(remaining);
  return true;
}

function encrypt(value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${ciphertext.toString('hex')}`;
}

export function decrypt(value: string): string {
  const [ivHex, authTagHex, ciphertextHex, extra] = value.split(':');
  if (!ivHex || !authTagHex || ciphertextHex === undefined || extra !== undefined || !/^[a-f\d]{24}$/i.test(ivHex) || !/^[a-f\d]{32}$/i.test(authTagHex) || !/^(?:[a-f\d]{2})*$/i.test(ciphertextHex)) {
    throw new SenderStoreError('Stored SMTP password is invalid. Update the sender account password.');
  }
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(ciphertextHex, 'hex')), decipher.final()]).toString('utf8');
  } catch (error) {
    if (error instanceof SenderStoreError) throw error;
    throw new SenderStoreError('Could not decrypt the SMTP password. Confirm SENDER_ENC_KEY matches the key used to save this account.');
  }
}