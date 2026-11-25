import { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, ArrowLeft, ArrowLeftRight, Download, Forward, Inbox, Mail, MailOpen, Paperclip, Printer, RefreshCw, Reply, ReplyAll, Search, Send, Star, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { candidatesApi, lettersApi, mailboxApi } from '@/lib/api';

type Folder = 'inbox' | 'sentitems' | 'drafts' | 'starred' | 'archive' | 'search';
type MailboxStatus = { connected: boolean; mailbox?: { address: string; displayName?: string }; lastSyncedAt?: string | null };
type Recipient = { name?: string; address: string };
type EmailMessage = {
  id: string;
  conversationRecordId?: string | null;
  folder: string;
  source: string;
  senderName?: string | null;
  senderEmail?: string | null;
  toRecipients: Recipient[];
  ccRecipients: Recipient[];
  subject: string;
  bodyPreview: string;
  receivedDateTime?: string | null;
  sentDateTime?: string | null;
  isRead: boolean;
  isStarred: boolean;
  hasAttachments: boolean;
  graphConversationId?: string | null;
};
type EmailDetail = EmailMessage & {
  from?: { emailAddress?: { name?: string; address?: string } };
  body?: { contentType?: string; content?: string };
  attachments?: { id: string; name: string; contentType: string; size: number; isInline?: boolean }[];
};
type ThreadMessage = EmailMessage & {
  body?: { contentType?: string; content?: string };
  from?: { emailAddress?: { name?: string; address?: string } };
};
type CandidateOption = { id: string; name: string; applicationNumber: string };
type LetterOption = { id: string; candidateName: string; applicationNumber: string };

const folders: { id: Folder; label: string; icon: typeof Inbox }[] = [
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'sentitems', label: 'Sent', icon: Send },
  { id: 'drafts', label: 'Drafts', icon: Mail },
  { id: 'starred', label: 'Starred', icon: Star },
  { id: 'archive', label: 'Archived', icon: Archive },
  { id: 'search', label: 'Search', icon: Search },
];

function getError(error: unknown): string {
  const value = error as { response?: { data?: { message?: string } }; message?: string };
  return value.response?.data?.message || value.message || 'The mailbox request could not be completed.';
}

function formatDate(value?: string | null): string {
  if (!value) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] || character);
}

function toAddresses(value: Recipient[] | undefined, mailboxAddress: string): string[] {
  return [...new Set((value || []).map((item) => item.address?.toLowerCase()).filter((address): address is string => Boolean(address) && address !== mailboxAddress))];
}

function recipientAddresses(value: unknown): Recipient[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    const graph = item as { address?: string; name?: string; emailAddress?: { address?: string; name?: string } };
    return {
      address: graph.emailAddress?.address || graph.address || '',
      name: graph.emailAddress?.name || graph.name || '',
    };
  }).filter((item) => item.address);
}

function htmlToPlainText(value: string): string {
  const parsed = new DOMParser().parseFromString(value, 'text/html');
  return parsed.body.textContent || '';
}

function bodyAsHtml(message: EmailDetail, writtenText: string): string {
  const reply = `<div>${escapeHtml(writtenText).replace(/\r?\n/g, '<br>')}</div>`;
  const original = message.body?.content || message.bodyPreview || '';
  const quotedText = message.body?.contentType?.toLowerCase() === 'html' ? htmlToPlainText(original) : original;
  return `${reply}<br><br><div>On ${escapeHtml(formatDate(message.receivedDateTime || message.sentDateTime))}, ${escapeHtml(message.senderName || message.senderEmail || 'the sender')} wrote:</div><blockquote>${escapeHtml(quotedText).replace(/\r?\n/g, '<br>')}</blockquote>`;
}

function emailBodyDocument(body: string, contentType?: string): string {
  const content = contentType?.toLowerCase() === 'html' ? body : `<pre>${escapeHtml(body)}</pre>`;
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline';"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:14px/1.6 system-ui,sans-serif;color:#202124;padding:16px;overflow-wrap:anywhere}img{max-width:100%;height:auto}blockquote{border-left:3px solid #ddd;padding-left:12px;color:#666}</style>${content}`;
}

function addressLine(message: EmailMessage): string {
  if (message.senderEmail) return message.senderName ? `${message.senderName} <${message.senderEmail}>` : message.senderEmail;
  const recipients = recipientAddresses(message.toRecipients).map((recipient) => recipient.address);
  return recipients.length ? `To: ${recipients.join(', ')}` : 'Unknown sender';
}

export function EmailManagement() {
  const [status, setStatus] = useState<MailboxStatus | null>(null);
  const [messages, setMessages] = useState<EmailMessage[]>([]);
  const [folder, setFolder] = useState<Folder>('inbox');
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState<EmailDetail | null>(null);
  const [thread, setThread] = useState<ThreadMessage[]>([]);
  const [search, setSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [composer, setComposer] = useState<'' | 'reply' | 'reply-all' | 'forward'>('');
  const [toLine, setToLine] = useState('');
  const [ccLine, setCcLine] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [attachments, setAttachments] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [candidates, setCandidates] = useState<CandidateOption[]>([]);
  const [letters, setLetters] = useState<LetterOption[]>([]);
  const [linkCandidateId, setLinkCandidateId] = useState('');
  const [linkCallLetterId, setLinkCallLetterId] = useState('');
  const [linkConversationId, setLinkConversationId] = useState('');

  function showAuditWarning(response: { auditWarning?: string }) {
    if (response.auditWarning) setError(response.auditWarning);
  }

  const loadStatus = useCallback(async () => {
    try {
      const response = await mailboxApi.getStatus();
      setStatus(response.data);
      return response.data as MailboxStatus;
    } catch (requestError) {
      setError(getError(requestError));
      return null;
    }
  }, []);

  const loadMessages = useCallback(async (nextFolder: Folder = folder) => {
    setBusy(true);
    setError('');
    try {
      const response = await mailboxApi.getMessages({
        folder: nextFolder === 'search' ? 'all' : nextFolder,
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(unreadOnly && nextFolder === 'inbox' ? { unread: true } : {}),
      });
      setMessages(response.data);
    } catch (requestError) {
      setError(getError(requestError));
    } finally {
      setBusy(false);
    }
  }, [folder, search, unreadOnly]);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get('connected') === '1') setNotice('The institutional mailbox is connected.');
    if (query.has('oauthError')) setError(query.get('oauthError') || 'Mailbox authorization failed.');
    if (query.has('warning')) setError(query.get('warning') || '');
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (!status?.connected) return;
    const timer = setTimeout(() => void loadMessages(folder), 250);
    return () => clearTimeout(timer);
  }, [folder, search, unreadOnly, status?.connected, loadMessages]);

  async function connectMailbox() {
    setBusy(true);
    setError('');
    try {
      const response = await mailboxApi.connect();
      window.location.assign(response.data.authorizationUrl);
    } catch (requestError) {
      setError(getError(requestError));
      setBusy(false);
    }
  }

  async function disconnectMailbox() {
    if (!window.confirm('Disconnect Microsoft 365 and remove its synchronized mailbox cache from this application?')) return;
    try {
      const response = await mailboxApi.disconnect();
      setStatus({ connected: false });
      setMessages([]);
      setDetail(null);
      setThread([]);
      setSelectedId('');
      setNotice('Mailbox disconnected.');
      showAuditWarning(response.data);
    } catch (requestError) { setError(getError(requestError)); }
  }

  async function syncMailbox(showSyncedNotice = true) {
    setSyncing(true);
    setError('');
    try {
      const response = await mailboxApi.sync();
      await loadMessages();
      const current = await loadStatus();
      setStatus(current ? { ...current, lastSyncedAt: response.data.lastSyncedAt } : current);
      if (showSyncedNotice) setNotice('Mailbox synchronized.');
      showAuditWarning(response.data);
    } catch (requestError) {
      setError(getError(requestError));
    } finally {
      setSyncing(false);
    }
  }

  async function openMessage(message: EmailMessage) {
    setSelectedId(message.id);
    setDetail(null);
    setComposer('');
    setBusy(true);
    setError('');
    try {
      const response = await mailboxApi.getMessage(message.id);
      const opened = response.data as EmailDetail;
      setDetail(opened);
      const threadId = opened.conversationRecordId;
      if (threadId) {
        const conversationResponse = await mailboxApi.getConversation(threadId);
        const conversation = conversationResponse.data;
        setThread(conversation.messages || []);
        setLinkConversationId(threadId);
        setLinkCandidateId(conversation.candidateId || '');
        setLinkCallLetterId(conversation.callLetterId || '');
      } else {
        setThread([opened]);
        setLinkConversationId('');
      }
      if (!opened.isRead && opened.source === 'GRAPH') {
        await mailboxApi.setRead(opened.id, true);
        opened.isRead = true;
        setMessages((items) => items.map((item) => item.id === opened.id ? { ...item, isRead: true } : item));
      }
    } catch (requestError) {
      setError(getError(requestError));
      setSelectedId('');
    } finally {
      setBusy(false);
    }
  }

  async function toggleStar(message: EmailMessage) {
    try {
      const response = await mailboxApi.setStarred(message.id, !message.isStarred);
      setMessages((items) => items.map((item) => item.id === message.id ? { ...item, isStarred: !item.isStarred } : item));
      if (detail?.id === message.id) setDetail({ ...detail, isStarred: !detail.isStarred });
      setNotice(message.isStarred ? 'Email removed from Starred.' : 'Email added to Starred.');
      showAuditWarning(response.data);
    } catch (requestError) { setError(getError(requestError)); }
  }

  async function markUnread(message: EmailMessage) {
    try {
      const response = await mailboxApi.setRead(message.id, false);
      await loadMessages();
      setNotice('Email marked unread.');
      showAuditWarning(response.data);
    } catch (requestError) { setError(getError(requestError)); }
  }

  async function archiveMessage(message: EmailMessage) {
    try {
      const response = await mailboxApi.archive(message.id);
      setSelectedId('');
      setDetail(null);
      await loadMessages();
      setNotice('Email archived.');
      showAuditWarning(response.data);
    } catch (requestError) { setError(getError(requestError)); }
  }

  async function deleteMessage(message: EmailMessage) {
    if (message.source !== 'GRAPH') return;
    if (!window.confirm('Delete this email from the mailbox?')) return;
    try {
      const response = await mailboxApi.delete(message.id);
      setSelectedId('');
      setDetail(null);
      await loadMessages();
      setNotice('Email deleted.');
      showAuditWarning(response.data);
    } catch (requestError) { setError(getError(requestError)); }
  }

  async function beginCompose(mode: 'reply' | 'reply-all' | 'forward') {
    if (!detail || detail.source !== 'GRAPH') return;
    const senderAddress = detail.from?.emailAddress?.address || detail.senderEmail || '';
    const to = mode === 'reply'
      ? [senderAddress].filter(Boolean)
      : mode === 'reply-all'
        ? [...new Set([senderAddress, ...toAddresses(recipientAddresses(detail.toRecipients), status?.mailbox?.address?.toLowerCase() || '')].filter(Boolean))]
        : [];
    const cc = mode === 'reply-all'
      ? toAddresses(recipientAddresses(detail.ccRecipients), status?.mailbox?.address?.toLowerCase() || '').filter((address) => !to.includes(address))
      : [];
    setComposer(mode);
    setToLine(to.join(', '));
    setCcLine(cc.join(', '));
    setBodyText('');
    setAttachments([]);
  }

  async function sendReply() {
    if (!detail || !composer) return;
    const to = toLine.split(/[;,]/).map((address) => address.trim()).filter(Boolean);
    const cc = ccLine.split(/[;,]/).map((address) => address.trim()).filter(Boolean);
    if (!to.length && !cc.length) {
      setError('Add at least one recipient.');
      return;
    }
    setSending(true);
    setError('');
    try {
      const action = composer === 'reply-all' ? 'reply-all' : composer;
      const response = await mailboxApi.sendThreaded(detail.id, action, {
        to,
        cc,
        html: bodyAsHtml(detail, bodyText),
        attachments,
      });
      const auditWarning = response.data.auditWarning;
      setComposer('');
      setAttachments([]);
      setNotice(composer === 'forward' ? 'Email forwarded.' : 'Reply sent in the original conversation.');
      await syncMailbox(false);
      if (auditWarning) setError(auditWarning);
    } catch (requestError) {
      setError(getError(requestError));
    } finally {
      setSending(false);
    }
  }

  async function downloadAttachment(attachmentId: string, name: string) {
    if (!detail) return;
    try {
      const response = await mailboxApi.downloadAttachment(detail.id, attachmentId);
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = name;
      anchor.click();
      URL.revokeObjectURL(url);
      const auditWarning = response.headers['x-audit-warning'];
      if (auditWarning) setError(auditWarning);
    } catch (requestError) { setError(getError(requestError)); }
  }

  async function loadLinkOptions() {
    try {
      const [candidateResponse, letterResponse] = await Promise.all([candidatesApi.getAll(), lettersApi.getAll()]);
      setCandidates(candidateResponse.data);
      setLetters(letterResponse.data);
    } catch (requestError) { setError(getError(requestError)); }
  }

  async function saveLink() {
    if (!linkConversationId) return;
    try {
      const response = await mailboxApi.linkConversation(linkConversationId, linkCandidateId || null, linkCallLetterId || null);
      setNotice('Conversation links saved.');
      showAuditWarning(response.data);
    } catch (requestError) { setError(getError(requestError)); }
  }

  async function downloadLinkedCallLetter() {
    if (!linkCallLetterId) return;
    try {
      const response = await lettersApi.downloadPdf(linkCallLetterId);
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `CallLetter_${linkCallLetterId}.pdf`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (requestError) { setError(getError(requestError)); }
  }

  function printEmail() {
    if (!detail) return;
    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) {
      setError('Allow pop-ups to print this email.');
      return;
    }
    const sender = detail.from?.emailAddress?.address || detail.senderEmail || '';
    const body = detail.body?.contentType?.toLowerCase() === 'html'
      ? htmlToPlainText(detail.body.content || '')
      : detail.body?.content || detail.bodyPreview;
    printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escapeHtml(detail.subject)}</title><style>body{font:14px/1.6 Arial,sans-serif;padding:32px;color:#111}h1{font-size:20px}p{color:#555;border-bottom:1px solid #ddd;padding-bottom:12px}main{overflow-wrap:anywhere;white-space:pre-wrap}</style></head><body><h1>${escapeHtml(detail.subject)}</h1><p>${escapeHtml(sender)} · ${escapeHtml(formatDate(detail.receivedDateTime || detail.sentDateTime))}</p><main>${escapeHtml(body)}</main></body></html>`);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => printWindow.print(), 250);
  }

  const listLabel = useMemo(() => folders.find((item) => item.id === folder)?.label || 'Inbox', [folder]);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-card px-5 py-4">
        <div>
          <h1 className="text-xl font-semibold">Email Management</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {status?.connected ? `${status.mailbox?.displayName || 'Connected mailbox'} · ${status.mailbox?.address}` : 'Connect the institutional Microsoft 365 mailbox'}
          </p>
        </div>
        {status?.connected ? (
          <div className="flex items-center gap-2">
            <span className="hidden text-xs text-muted-foreground sm:inline">Last sync: {formatDate(status.lastSyncedAt)}</span>
            <Button variant="outline" onClick={() => void syncMailbox()} disabled={syncing || busy}>
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} /> {syncing ? 'Syncing…' : 'Sync now'}
            </Button>
            <Button variant="ghost" onClick={disconnectMailbox}>Disconnect</Button>
          </div>
        ) : null}
      </header>

      {error && <div role="alert" className="mx-5 mt-3 flex items-center justify-between rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}<button onClick={() => setError('')} aria-label="Dismiss error"><X className="h-4 w-4" /></button></div>}
      {notice && <div role="status" className="mx-5 mt-3 flex items-center justify-between rounded-md border bg-accent px-3 py-2 text-sm">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss notice"><X className="h-4 w-4" /></button></div>}

      {!status?.connected ? (
        <section className="m-auto max-w-xl rounded-xl border bg-card p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary"><MailOpen className="h-7 w-7" /></div>
          <h2 className="text-xl font-semibold">Connect your Microsoft 365 mailbox</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Sign in to the authorized institutional mailbox to synchronize email and manage threaded replies. Tokens remain encrypted on the server and are never sent to this browser.</p>
          <Button className="mt-6" onClick={connectMailbox} disabled={busy}>Connect Microsoft 365</Button>
        </section>
      ) : (
        <div className="flex min-h-0 flex-1">
          <aside className={`${selectedId ? 'hidden md:flex' : 'flex'} w-full shrink-0 flex-col border-r bg-card md:w-56`}>
            <div className="border-b p-3">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input className="pl-9" placeholder="Search emails" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && void loadMessages()} />
              </div>
            </div>
            <nav className="space-y-1 p-2" aria-label="Email folders">
              {folders.map(({ id, label, icon: Icon }) => (
                <button key={id} onClick={() => { setFolder(id); setSelectedId(''); setDetail(null); }} className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm ${folder === id ? 'bg-primary text-primary-foreground' : 'hover:bg-accent'}`}>
                  <Icon className="h-4 w-4" /> {label}
                </button>
              ))}
            </nav>
            {folder === 'inbox' && <label className="mt-1 flex cursor-pointer items-center gap-2 border-t px-4 py-3 text-sm text-muted-foreground"><input type="checkbox" checked={unreadOnly} onChange={(event) => setUnreadOnly(event.target.checked)} /> Unread only</label>}
            <div className="border-t px-4 py-3 text-xs text-muted-foreground">{messages.length} message{messages.length === 1 ? '' : 's'} shown</div>
          </aside>

          <section className={`${selectedId ? 'hidden md:flex' : 'flex'} min-w-0 flex-1 flex-col`}>
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h2 className="font-semibold">{listLabel}</h2>
              <Button variant="ghost" size="icon" aria-label="Refresh messages" onClick={() => void loadMessages()} disabled={busy}><RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} /></Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {messages.length === 0 && !busy ? <p className="p-6 text-sm text-muted-foreground">No emails found in this folder.</p> : messages.map((message) => (
                <article key={message.id} className={`flex cursor-pointer gap-3 border-b px-4 py-3 hover:bg-accent/70 ${!message.isRead ? 'bg-primary/5' : ''} ${selectedId === message.id ? 'bg-accent' : ''}`} onClick={() => void openMessage(message)}>
                  <span className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${message.isRead ? 'bg-transparent' : 'bg-primary'}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <p className={`truncate text-sm ${message.isRead ? 'font-normal' : 'font-semibold'}`}>{addressLine(message)}</p>
                      <time className="shrink-0 text-xs text-muted-foreground">{formatDate(message.receivedDateTime || message.sentDateTime)}</time>
                    </div>
                    <p className={`mt-1 truncate text-sm ${message.isRead ? '' : 'font-semibold'}`}>{message.subject}</p>
                    <div className="mt-1 flex items-center gap-2">
                      <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{message.bodyPreview}</p>
                      {message.hasAttachments && <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                      {message.graphConversationId && <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Conversation" />}
                      {message.isStarred && <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500" />}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className={`${selectedId ? 'flex' : 'hidden md:flex'} min-w-0 flex-[1.4] flex-col border-l`}>
            {!selectedId ? (
              <div className="m-auto max-w-sm px-6 text-center text-sm text-muted-foreground">Select an email to read the message and its conversation.</div>
            ) : busy && !detail ? (
              <div className="m-auto text-sm text-muted-foreground">Loading email…</div>
            ) : detail ? (
              <>
                <div className="flex items-center gap-2 border-b px-4 py-3">
                  <Button variant="ghost" size="icon" className="md:hidden" aria-label="Back to messages" onClick={() => { setSelectedId(''); setDetail(null); }}><ArrowLeft className="h-4 w-4" /></Button>
                  <div className="flex-1" />
                  {detail.source === 'GRAPH' && <>
                    <Button variant="ghost" size="icon" aria-label={detail.isStarred ? 'Unstar email' : 'Star email'} onClick={() => void toggleStar(detail)}><Star className={`h-4 w-4 ${detail.isStarred ? 'fill-amber-400 text-amber-500' : ''}`} /></Button>
                    <Button variant="ghost" size="icon" aria-label="Mark unread" onClick={() => void markUnread(detail)}><MailOpen className="h-4 w-4" /></Button>
                    {detail.folder !== 'archive' && <Button variant="ghost" size="icon" aria-label="Archive email" onClick={() => void archiveMessage(detail)}><Archive className="h-4 w-4" /></Button>}
                    <Button variant="ghost" size="icon" aria-label="Delete email" onClick={() => void deleteMessage(detail)}><Trash2 className="h-4 w-4" /></Button>
                  </>}
                  <Button variant="ghost" size="icon" aria-label="Print email" onClick={printEmail}><Printer className="h-4 w-4" /></Button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
                  <h2 className="break-words text-xl font-semibold">{detail.subject}</h2>
                  <div className="mt-4 border-b pb-4 text-sm">
                    <p className="font-medium">{detail.from?.emailAddress?.name || detail.senderName || detail.senderEmail || 'Unknown sender'}</p>
                    <p className="mt-1 break-all text-xs text-muted-foreground">{detail.from?.emailAddress?.address || detail.senderEmail || ''}</p>
                    <p className="mt-2 break-all text-xs text-muted-foreground">To: {recipientAddresses(detail.toRecipients).map((item) => item.address).join(', ') || '—'}</p>
                    {recipientAddresses(detail.ccRecipients).length > 0 && <p className="mt-1 break-all text-xs text-muted-foreground">CC: {recipientAddresses(detail.ccRecipients).map((item) => item.address).join(', ')}</p>}
                    <p className="mt-2 text-xs text-muted-foreground">{formatDate(detail.receivedDateTime || detail.sentDateTime)}</p>
                  </div>

                  {detail.source === 'SMTP' ? (
                    <div className="mt-5 rounded-md bg-muted p-4 text-sm text-muted-foreground">{detail.bodyPreview}<p className="mt-2">SMTP messages do not contain a Graph ID and cannot be replied to as an Outlook thread.</p></div>
                  ) : (
                    <iframe
                      title="Email message body"
                      sandbox=""
                      referrerPolicy="no-referrer"
                      className="mt-5 h-80 w-full rounded-md border bg-white"
                      srcDoc={emailBodyDocument(detail.body?.content || detail.bodyPreview, detail.body?.contentType)}
                    />
                  )}

                  {detail.attachments && detail.attachments.length > 0 && <div className="mt-5 border-t pt-4"><h3 className="mb-2 text-sm font-medium">Attachments</h3><div className="flex flex-wrap gap-2">{detail.attachments.map((attachment) => <Button key={attachment.id} variant="outline" size="sm" onClick={() => void downloadAttachment(attachment.id, attachment.name)}><Download className="h-4 w-4" />{attachment.name}</Button>)}</div></div>}

                  {thread.length > 1 && <div className="mt-6 border-t pt-4"><h3 className="mb-2 text-sm font-medium">Earlier messages in this conversation</h3><div className="space-y-2">{thread.filter((item) => item.id !== detail.id).map((item) => <details key={item.id} className="rounded-md border p-3"><summary className="cursor-pointer text-xs font-medium">{item.from?.emailAddress?.name || item.senderName || item.senderEmail || 'Email'} · {formatDate(item.receivedDateTime || item.sentDateTime)}<span className="ml-2 font-normal text-muted-foreground">{item.subject}</span></summary><p className="mt-2 text-xs text-muted-foreground">{item.bodyPreview}</p>{item.body && <iframe title="Previous email in conversation" sandbox="" referrerPolicy="no-referrer" className="mt-2 h-56 w-full rounded border bg-white" srcDoc={emailBodyDocument(item.body.content || item.bodyPreview, item.body.contentType)} />}</details>)}</div></div>}

                  {detail.source === 'GRAPH' ? (
                    <div className="mt-5 flex flex-wrap gap-2 border-t pt-4">
                      <Button variant="outline" onClick={() => void beginCompose('reply')}><Reply className="h-4 w-4" /> Reply</Button>
                      <Button variant="outline" onClick={() => void beginCompose('reply-all')}><ReplyAll className="h-4 w-4" /> Reply all</Button>
                      <Button variant="outline" onClick={() => void beginCompose('forward')}><Forward className="h-4 w-4" /> Forward</Button>
                    </div>
                  ) : null}

                  {linkConversationId && <details className="mt-5 border-t pt-4" onToggle={(event) => { if ((event.currentTarget as HTMLDetailsElement).open && candidates.length === 0) void loadLinkOptions(); }}>
                    <summary className="cursor-pointer text-sm font-medium">Link to candidate / call letter</summary>
                    <p className="mt-2 text-xs text-muted-foreground">Automatic matching uses an exact, unique candidate email. Use these selectors when a link needs manual confirmation.</p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <select className="h-10 rounded-md border bg-background px-2 text-sm" value={linkCandidateId} onChange={(event) => setLinkCandidateId(event.target.value)}><option value="">No candidate link</option>{candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name} · {candidate.applicationNumber}</option>)}</select>
                      <select className="h-10 rounded-md border bg-background px-2 text-sm" value={linkCallLetterId} onChange={(event) => setLinkCallLetterId(event.target.value)}><option value="">No call letter link</option>{letters.map((letter) => <option key={letter.id} value={letter.id}>{letter.candidateName} · {letter.applicationNumber}</option>)}</select>
                    </div>
                    <Button className="mt-2" size="sm" variant="outline" onClick={() => void saveLink()}>Save links</Button>
                    {linkCallLetterId && <Button className="mt-2 ml-2" size="sm" variant="outline" onClick={() => void downloadLinkedCallLetter()}><Download className="h-4 w-4" /> Download linked call letter</Button>}
                  </details>}
                </div>

                {composer && <div className="border-t bg-card p-4">
                  <div className="mb-2 flex items-center justify-between"><h3 className="font-medium">{composer === 'reply-all' ? 'Reply all' : composer === 'forward' ? 'Forward' : 'Reply'}</h3><Button variant="ghost" size="icon" aria-label="Close composer" onClick={() => setComposer('')}><X className="h-4 w-4" /></Button></div>
                  <label className="mb-2 flex items-center gap-2 text-xs">To <Input value={toLine} onChange={(event) => setToLine(event.target.value)} placeholder="name@example.com, ..." /></label>
                  {composer !== 'reply' && <label className="mb-2 flex items-center gap-2 text-xs">CC <Input value={ccLine} onChange={(event) => setCcLine(event.target.value)} placeholder="Optional recipients" /></label>}
                  <textarea className="min-h-24 w-full resize-y rounded-md border bg-background p-3 text-sm" value={bodyText} onChange={(event) => setBodyText(event.target.value)} placeholder="Write your message…" />
                  {composer === 'forward' && detail.attachments?.length ? <p className="mt-2 text-xs text-muted-foreground">Original attachments are included by Microsoft Graph when forwarding.</p> : null}
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"><Paperclip className="h-4 w-4" /> Add attachments (PDF, text, image, Office; up to 3 MB each)<input className="max-w-52 text-xs" type="file" multiple onChange={(event) => setAttachments(Array.from(event.target.files || []))} /></label>
                    <Button onClick={() => void sendReply()} disabled={sending}><Send className="h-4 w-4" />{sending ? 'Sending…' : 'Send'}</Button>
                  </div>
                  {attachments.length > 0 && <p className="mt-2 text-xs text-muted-foreground">{attachments.map((file) => file.name).join(', ')}</p>}
                </div>}
              </>
            ) : <div className="m-auto text-sm text-muted-foreground">Could not load this email.</div>}
          </section>
        </div>
      )}
    </div>
  );
}
