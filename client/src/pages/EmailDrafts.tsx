import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Check, Eye, FileUp, Mail, Paperclip, Pencil, Plus, RefreshCw, Save, Send, Trash2, Upload, X } from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

const PLACEHOLDER_REGEX = /_{3,}|\{\{\s*TOTAL\s*\}\}/i;
const DEFAULT_DRAFT = `Dear Sir/Madam,\n\nThis is to inform that the monthly usage limit of the Tea Post card is ₹2,000/-. The unutilized amount is cumulative for a period of one year, up to 17.11.2026, subject to a maximum limit of ₹24,000/-.\n\nIt is further informed that any expenditure exceeding the cumulative limit of ₹24,000/- up to 17.11.2026 shall be borne by the respective faculty member. Your card usage as on 31.08.2026 is {{TOTAL}}.\n\nThis is for kind information, please.\n\nRegards,\nAdmin`;
const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const DOCUMENT_ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.rtf,.odt,.ods,.odp,.csv';
const MAX_ATTACHMENTS = 10;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const EMAIL_HISTORY_PAGE_SIZE = 10;

type Sender = { id: string; name: string; user: string; host: string; port: number };
type FacultyRow = { rowId: string; name: string; email: string; total: unknown };
type PreviewEntry = { rowId: string; html: string };
type EmailAttachment = { id: string; fileName: string; contentType: string; size: number };
type SendResult = { rowId?: string; email: string; status: 'sent' | 'failed' | 'skipped'; message: string };
type EmailHistoryEntry = { id: string; name: string; email: string; total: number | null; subject: string; senderName: string; senderEmail: string; status: 'sent' | 'failed' | 'skipped'; message: string; kind: 'faculty' | 'test'; sentAt: string; attachments?: EmailAttachment[]; attachment?: EmailAttachment };

function escapeHtml(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function textToHtml(value: string): string {
	return value.trim() ? value.trim().split(/\r?\n(?:[ \t]*\r?\n)+/).map((paragraph) =>
		`<p>${paragraph.split(/\r?\n/).map(escapeHtml).join('<br>')}</p>`
	).join('') : '';
}

function parseAmount(value: unknown): number | null {
	if (value === null || value === undefined || String(value).trim() === '') return null;
	const normalized = String(value).replace(/[₹,\s]/g, '');
	if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
	const amount = Number(normalized);
	return Number.isFinite(amount) ? amount : null;
}

function formatAmount(value: unknown): string {
	const amount = parseAmount(value);
	return amount === null ? '—' : `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/-`;
}

function errorMessage(error: unknown): string {
	const candidate = error as { response?: { data?: { message?: string } }; message?: string };
	return candidate.response?.data?.message || candidate.message || 'The request could not be completed.';
}

export function EmailDrafts() {
	const [senders, setSenders] = useState<Sender[]>([]);
	const [senderId, setSenderId] = useState('');
	const [senderForm, setSenderForm] = useState({ id: '', name: '', user: '', host: 'smtp.gmail.com', port: '587', pass: '' });
	const [hostPreset, setHostPreset] = useState('gmail');
	const [senderMessage, setSenderMessage] = useState('');
	const [busySender, setBusySender] = useState(false);
	const [mode, setMode] = useState<'manual' | 'word'>('manual');
	const [draft, setDraft] = useState(DEFAULT_DRAFT);
	const [templateHtml, setTemplateHtml] = useState('');
	const [attachments, setAttachments] = useState<File[]>([]);
	const [attachmentMessage, setAttachmentMessage] = useState('');
	const [draftMessage, setDraftMessage] = useState('');
	const [templateMessage, setTemplateMessage] = useState('');
	const [savingDraft, setSavingDraft] = useState(false);
	const [columns, setColumns] = useState<string[]>([]);
	const [rawRows, setRawRows] = useState<unknown[][]>([]);
	const [facultyFile, setFacultyFile] = useState<File | null>(null);
	const [sheetNames, setSheetNames] = useState<string[]>([]);
	const [selectedSheet, setSelectedSheet] = useState('');
	const [facultyLoading, setFacultyLoading] = useState(false);
	const [nameColumn, setNameColumn] = useState('');
	const [emailColumn, setEmailColumn] = useState('');
	const [totalColumn, setTotalColumn] = useState('');
	const [facultyMessage, setFacultyMessage] = useState('');
	const [subject, setSubject] = useState('');
	const [cc, setCc] = useState('');
	const [previewEntries, setPreviewEntries] = useState<PreviewEntry[]>([]);
	const [previewMessage, setPreviewMessage] = useState('');
	const [previewLoading, setPreviewLoading] = useState(false);
	const [selectedRows, setSelectedRows] = useState<string[]>([]);
	const [sendResults, setSendResults] = useState<Record<string, SendResult>>({});
	const [sendBusy, setSendBusy] = useState(false);
	const [confirmOpen, setConfirmOpen] = useState(false);
	const [testMessage, setTestMessage] = useState('');
	const [history, setHistory] = useState<EmailHistoryEntry[]>([]);
	const [historyFilter, setHistoryFilter] = useState('all');
	const [historyPage, setHistoryPage] = useState(0);
	const [historyLoading, setHistoryLoading] = useState(false);
	const [historyDeleting, setHistoryDeleting] = useState(false);
	const [historyError, setHistoryError] = useState('');
	const textareaRef = useRef<HTMLTextAreaElement>(null);

	const selectedSender = senders.find((sender) => sender.id === senderId);
	const recipients = useMemo<FacultyRow[]>(() => rawRows.map((row, index) => ({
		rowId: String(index),
		name: nameColumn === '' ? '' : String(row[Number(nameColumn)] ?? '').trim(),
		email: emailColumn === '' ? '' : String(row[Number(emailColumn)] ?? '').trim(),
		total: totalColumn === '' ? '' : row[Number(totalColumn)] ?? '',
	})), [rawRows, nameColumn, emailColumn, totalColumn]);
	const currentTemplateHtml = mode === 'manual' ? textToHtml(draft) : templateHtml;
	const hasPlaceholder = PLACEHOLDER_REGEX.test(currentTemplateHtml);
	const previewRecipients = useMemo(
		() => recipients.filter((recipient) => !hasPlaceholder || parseAmount(recipient.total) !== null),
		[recipients, hasPlaceholder]
	);
	const validRecipients = recipients.filter((recipient) => EMAIL_PATTERN.test(recipient.email) && (!hasPlaceholder || parseAmount(recipient.total) !== null));
	const selectedRecipients = recipients.filter((recipient) => selectedRows.includes(recipient.rowId) && (!hasPlaceholder || parseAmount(recipient.total) !== null));
	const selectedInvalidTotalCount = hasPlaceholder
		? recipients.filter((recipient) => selectedRows.includes(recipient.rowId) && parseAmount(recipient.total) === null).length
		: 0;

	async function loadSenders() {
		try {
			const response = await api.get('/email-drafts/senders');
			setSenders(response.data);
			setSenderId((current) =>
				current ||
				response.data.find((sender: Sender) => sender.user.toLowerCase() === 'admn@iimmumbai.ac.in')?.id ||
				response.data[0]?.id ||
				''
			);
		} catch (error) {
			setSenderMessage(errorMessage(error));
		}
	}

	async function loadHistory() {
		setHistoryLoading(true);
		setHistoryError('');
		try {
			const response = await api.get('/email-drafts/history');
			setHistory(response.data);
		} catch (error) {
			setHistoryError(errorMessage(error));
		} finally {
			setHistoryLoading(false);
		}
	}

	async function deleteHistoryEntry(entry: EmailHistoryEntry) {
		if (!window.confirm(`Delete the email history entry for ${entry.email}?`)) return;
		setHistoryDeleting(true);
		setHistoryError('');
		try {
			await api.delete(`/email-drafts/history/${encodeURIComponent(entry.id)}`);
			setHistory((current) => current.filter((item) => item.id !== entry.id));
		} catch (error) {
			setHistoryError(errorMessage(error));
		} finally {
			setHistoryDeleting(false);
		}
	}

	async function deleteAllHistory() {
		if (!window.confirm(`Delete all ${history.length} email history entries? This cannot be undone.`)) return;
		setHistoryDeleting(true);
		setHistoryError('');
		try {
			await api.delete('/email-drafts/history');
			setHistory([]);
		} catch (error) {
			setHistoryError(errorMessage(error));
		} finally {
			setHistoryDeleting(false);
		}
	}

	async function viewHistoryAttachment(entry: EmailHistoryEntry, attachment: EmailAttachment) {
		const previewWindow = window.open('', '_blank');
		try {
			const response = await api.get(`/email-drafts/history/${encodeURIComponent(entry.id)}/attachments/${encodeURIComponent(attachment.id)}`, { responseType: 'blob' });
			const url = URL.createObjectURL(response.data as Blob);
			if (previewWindow) previewWindow.location.href = url;
			else {
				const link = document.createElement('a');
				link.href = url;
				link.download = attachment.fileName;
				link.click();
			}
			window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
		} catch (error) {
			previewWindow?.close();
			setHistoryError(errorMessage(error));
		}
	}

	useEffect(() => {
		void loadSenders();
		void loadHistory();
		api.get('/email-drafts/template-draft')
			.then((response) => setDraft(response.data.draft || DEFAULT_DRAFT))
			.catch((error) => setDraftMessage(`Saved draft could not be loaded: ${errorMessage(error)}`));
	}, []);

	useEffect(() => {
		if (!currentTemplateHtml || !recipients.length || !previewRecipients.length) {
			setPreviewEntries([]);
			setPreviewMessage(!recipients.length ? 'Upload faculty data to create a preview.' : !currentTemplateHtml ? 'Add a template to preview email content.' : 'Map a Total column with valid amounts in section C to preview rows.');
			return;
		}
		let active = true;
		setPreviewEntries([]);
		setPreviewMessage('');
		const timer = window.setTimeout(async () => {
			setPreviewLoading(true);
			try {
				const response = await api.post('/email-drafts/preview', { templateHtml: currentTemplateHtml, recipients: previewRecipients });
				if (active) {
					setPreviewEntries(response.data.recipients.map((entry: { rowId: string; html: string }) => ({ rowId: entry.rowId, html: entry.html })));
					setPreviewMessage('');
				}
			} catch (error) {
				if (active) setPreviewMessage(`Preview unavailable: ${errorMessage(error)}`);
			} finally {
				if (active) setPreviewLoading(false);
			}
		}, 200);
		return () => {
			active = false;
			window.clearTimeout(timer);
		};
	}, [currentTemplateHtml, previewRecipients, recipients.length]);

	function updateSenderForm(key: string, value: string) {
		setSenderForm((current) => ({ ...current, [key]: value }));
	}

	function chooseHost(value: string) {
		setHostPreset(value);
		if (value === 'gmail') setSenderForm((current) => ({ ...current, host: 'smtp.gmail.com', port: '587' }));
		else if (value === 'outlook') setSenderForm((current) => ({ ...current, host: 'smtp.office365.com', port: '587' }));
	}

	function editSender(sender: Sender) {
		setSenderForm({ id: sender.id, name: sender.name, user: sender.user, host: sender.host, port: String(sender.port), pass: '' });
		setHostPreset(sender.host === 'smtp.gmail.com' ? 'gmail' : sender.host === 'smtp.office365.com' ? 'outlook' : 'custom');
		setSenderMessage('');
	}

	async function saveSender(event: FormEvent) {
		event.preventDefault();
		setBusySender(true);
		setSenderMessage('');
		try {
			const response = await api.post('/email-drafts/senders', { ...senderForm, id: senderForm.id || undefined, port: Number(senderForm.port) });
			setSenderForm({ id: '', name: '', user: '', host: 'smtp.gmail.com', port: '587', pass: '' });
			await loadSenders();
			setSenderId(response.data.id);
			setSenderMessage('Sender account saved.');
		} catch (error) {
			setSenderMessage(errorMessage(error));
		} finally {
			setBusySender(false);
		}
	}

	async function verifySender(sender: Sender) {
		setSenderMessage(`Testing ${sender.name}...`);
		try {
			const response = await api.post(`/email-drafts/senders/${sender.id}/verify`);
			setSenderMessage(response.data.message);
		} catch (error) {
			setSenderMessage(errorMessage(error));
		}
	}

	async function removeSender(sender: Sender) {
		if (!window.confirm(`Delete the sender account ${sender.name}?`)) return;
		try {
			await api.delete(`/email-drafts/senders/${sender.id}`);
			setSenders((current) => current.filter((entry) => entry.id !== sender.id));
			if (senderId === sender.id) setSenderId(senders.find((entry) => entry.id !== sender.id)?.id || '');
			if (senderForm.id === sender.id) setSenderForm({ id: '', name: '', user: '', host: 'smtp.gmail.com', port: '587', pass: '' });
			setSenderMessage('Sender account deleted.');
		} catch (error) {
			setSenderMessage(errorMessage(error));
		}
	}

	function insertPlaceholder(placeholder: string) {
		const textarea = textareaRef.current;
		const start = textarea?.selectionStart ?? draft.length;
		const end = textarea?.selectionEnd ?? draft.length;
		setDraft(`${draft.slice(0, start)}${placeholder}${draft.slice(end)}`);
		requestAnimationFrame(() => {
			textareaRef.current?.focus();
			textareaRef.current?.setSelectionRange(start + placeholder.length, start + placeholder.length);
		});
	}

	async function saveDraft() {
		setSavingDraft(true);
		setDraftMessage('');
		try {
			await api.post('/email-drafts/template-draft', { draft });
			setDraftMessage('Manual draft saved.');
		} catch (error) {
			setDraftMessage(`Draft was not saved: ${errorMessage(error)}`);
		} finally {
			setSavingDraft(false);
		}
	}

	async function uploadTemplate(file?: File) {
		if (!file) return;
		const form = new FormData();
		form.append('file', file);
		setTemplateMessage('Converting Word document...');
		try {
			const response = await api.post('/email-drafts/template', form);
			setTemplateHtml(response.data.html);
			setMode('word');
			setTemplateMessage('Word template converted.');
		} catch (error) {
			setTemplateMessage(errorMessage(error));
		}
	}

	function removeTemplate() {
		setTemplateHtml('');
		setTemplateMessage('Word template removed from this session.');
	}

	function inferColumn(columnNames: string[], expression: RegExp): string {
		const index = columnNames.findIndex((column) => expression.test(column));
		return index < 0 ? '' : String(index);
	}

	async function uploadFaculty(file?: File, sheetName?: string) {
		if (!file) return;
		if (file !== facultyFile) {
			setColumns([]);
			setRawRows([]);
			setSheetNames([]);
			setSelectedSheet('');
			setNameColumn('');
			setEmailColumn('');
			setTotalColumn('');
			setSelectedRows([]);
			setSendResults({});
		}
		const form = new FormData();
		form.append('file', file);
		if (sheetName) form.append('sheetName', sheetName);
		setFacultyFile(file);
		setFacultyLoading(true);
		setFacultyMessage('Reading faculty data...');
		setPreviewMessage('');
		setPreviewEntries([]);
		try {
			const response = await api.post('/email-drafts/faculty', form);
			setColumns(response.data.columns);
			setRawRows(response.data.rows);
			setSheetNames(response.data.sheetNames);
			setSelectedSheet(response.data.selectedSheet);
			setNameColumn(inferColumn(response.data.columns, /name|faculty/i));
			setEmailColumn(inferColumn(response.data.columns, /e-?mail/i));
			setTotalColumn(inferColumn(response.data.columns, /total|usage|amount|tea.?post/i));
			setSelectedRows(response.data.rows.map((_row: unknown[], index: number) => String(index)));
			setSendResults({});
			setFacultyMessage(`${response.data.rows.length} faculty rows loaded.`);
		} catch (error) {
			setFacultyMessage(errorMessage(error));
		} finally {
			setFacultyLoading(false);
		}
	}

	function removeFaculty() {
		setColumns([]);
		setRawRows([]);
		setFacultyFile(null);
		setSheetNames([]);
		setSelectedSheet('');
		setNameColumn('');
		setEmailColumn('');
		setTotalColumn('');
		setSelectedRows([]);
		setSendResults({});
		setFacultyMessage('Faculty data removed from this session.');
	}

	function setMapping(setter: (value: string) => void, value: string) {
		setter(value);
		setSendResults({});
	}

	function toggleRow(rowId: string, checked: boolean) {
		setSelectedRows((current) => checked ? [...new Set([...current, rowId])] : current.filter((id) => id !== rowId));
	}

	function addAttachments(addedFiles: File[]) {
		const uniqueFiles = addedFiles.filter((file) =>
			!attachments.some((existing) =>
				existing.name === file.name && existing.size === file.size && existing.lastModified === file.lastModified
			)
		);
		if (attachments.length + uniqueFiles.length > MAX_ATTACHMENTS) {
			setAttachmentMessage(`You can attach up to ${MAX_ATTACHMENTS} documents.`);
			return;
		}
		if ([...attachments, ...uniqueFiles].reduce((total, file) => total + file.size, 0) > MAX_ATTACHMENT_BYTES) {
			setAttachmentMessage('The combined attachment size must not exceed 10 MB.');
			return;
		}
		setAttachments((current) => [...current, ...uniqueFiles]);
		setAttachmentMessage('');
	}

	async function submitEmails(recipientsToSend: FacultyRow[], isTest: boolean) {
		if (!selectedSender || sendBusy) return;
		setSendBusy(true);
		setTestMessage(isTest ? 'Sending test message...' : 'Sending selected email drafts...');
		if (!isTest) setSendResults({});
		try {
			const formData = new FormData();
			formData.append('templateHtml', currentTemplateHtml);
			formData.append('subject', isTest ? `Test: ${subject}` : subject);
			formData.append('senderId', selectedSender.id);
			formData.append('kind', isTest ? 'test' : 'faculty');
			if (cc.trim()) formData.append('cc', cc.trim());
			formData.append('recipients', JSON.stringify(recipientsToSend.map((recipient) => ({ ...recipient, total: parseAmount(recipient.total), email: isTest ? selectedSender.user : recipient.email }))));
			attachments.forEach((file) => formData.append('attachments', file));
			const response = await api.post('/email-drafts/send', formData);
			if (isTest) {
				const result = response.data.results[0] as SendResult | undefined;
				setTestMessage(response.data.historyWarning || (result?.status === 'sent' ? `Test email sent to ${selectedSender.user}.` : result?.message || 'Test email failed.'));
			} else {
				const next: Record<string, SendResult> = {};
				(response.data.results as SendResult[]).forEach((result, index) => {
					const rowId = result.rowId ?? recipientsToSend[index]?.rowId;
					if (rowId) next[rowId] = result;
				});
				setSendResults(next);
				setTestMessage(response.data.historyWarning || 'Send attempt completed.');
				setConfirmOpen(false);
			}
			await loadHistory();
		} catch (error) {
			setTestMessage(errorMessage(error));
		} finally {
			setSendBusy(false);
		}
	}

	const canSend = Boolean(selectedSender && previewRecipients.length && !facultyLoading);
	const canSendTest = Boolean(selectedSender && validRecipients.length && !facultyLoading);
	const visibleHistory = historyFilter === 'all' ? history : history.filter((entry) => entry.status === historyFilter);
	const historyPageCount = Math.max(1, Math.ceil(visibleHistory.length / EMAIL_HISTORY_PAGE_SIZE));
	const paginatedHistory = visibleHistory.slice(
		historyPage * EMAIL_HISTORY_PAGE_SIZE,
		(historyPage + 1) * EMAIL_HISTORY_PAGE_SIZE
	);

	useEffect(() => {
		setHistoryPage((current) => Math.min(current, historyPageCount - 1));
	}, [historyPageCount]);

	return (
		<div className="flex-1">
			<header className="border-b bg-card px-6 py-5 sm:px-8">
				<p className="text-xs font-semibold uppercase text-primary">Faculty Mailer</p>
				<h1 className="mt-1 text-2xl font-semibold">Email drafts</h1>
				<p className="mt-1 text-sm text-muted-foreground">Prepare and send emails to faculty from a configured account.</p>
			</header>
			<div className="mx-auto w-full max-w-[1600px] space-y-6 p-4 sm:px-6 sm:py-8 lg:px-8">
				<section className="border-b pb-7">
					<div className="mb-4 flex items-center justify-between gap-3">
						<div><h2 className="text-lg font-semibold">A. Sender Accounts</h2><p className="text-sm text-muted-foreground">Up to two SMTP accounts</p></div>
						<span className="text-sm text-muted-foreground">{senders.length}/2</span>
					</div>
					<form onSubmit={saveSender} className="grid gap-3 rounded-md border bg-card p-4 sm:grid-cols-2 lg:grid-cols-3">
						<label className="space-y-1 text-sm">Display name<Input required value={senderForm.name} onChange={(event) => updateSenderForm('name', event.target.value)} /></label>
						<label className="space-y-1 text-sm">Email<Input type="email" required value={senderForm.user} onChange={(event) => updateSenderForm('user', event.target.value)} /></label>
						<label className="space-y-1 text-sm">SMTP preset<select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={hostPreset} onChange={(event) => chooseHost(event.target.value)}><option value="gmail">Gmail</option><option value="outlook">Outlook / Microsoft 365</option><option value="custom">Custom</option></select></label>
						<label className="space-y-1 text-sm">SMTP host<Input required value={senderForm.host} onChange={(event) => { updateSenderForm('host', event.target.value); setHostPreset('custom'); }} /></label>
						<label className="space-y-1 text-sm">Port<Input type="number" min="1" max="65535" required value={senderForm.port} onChange={(event) => updateSenderForm('port', event.target.value)} /></label>
						<label className="space-y-1 text-sm">App password<Input type="password" autoComplete="new-password" value={senderForm.pass} onChange={(event) => updateSenderForm('pass', event.target.value)} placeholder={senderForm.id ? 'Leave blank to keep current password' : 'Required'} required={!senderForm.id} /></label>
						{senderForm.id && <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-3">A blank password keeps the existing credential.</p>}
						<div className="flex gap-2 sm:col-span-2 lg:col-span-3"><Button type="submit" disabled={busySender || (!senderForm.id && senders.length >= 2)}><Save className="mr-2 h-4 w-4" />{senderForm.id ? 'Update account' : 'Save account'}</Button>{senderForm.id && <Button type="button" variant="outline" onClick={() => setSenderForm({ id: '', name: '', user: '', host: 'smtp.gmail.com', port: '587', pass: '' })}><X className="mr-2 h-4 w-4" />Cancel edit</Button>}</div>
					</form>
					  {senderMessage && <p className="mt-2 text-sm text-muted-foreground" role="status">{senderMessage}</p>}
					  <div className="mt-3 divide-y rounded-md border">
						{senders.map((sender) => <div key={sender.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"><div><p className="font-medium">{sender.name}</p><p className="text-sm text-muted-foreground">{sender.user} · {sender.host}:{sender.port}</p></div><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => editSender(sender)}><Pencil className="mr-1 h-4 w-4" />Edit</Button><Button size="sm" variant="outline" onClick={() => void verifySender(sender)}><Check className="mr-1 h-4 w-4" />Test connection</Button><Button size="sm" variant="outline" onClick={() => void removeSender(sender)}><Trash2 className="mr-1 h-4 w-4" />Delete</Button></div></div>)}
						{!senders.length && <p className="px-4 py-3 text-sm text-muted-foreground">No sender accounts configured.</p>}
					</div>
				</section>

				<section className="border-b pb-7">
					<div className="mb-4"><h2 className="text-lg font-semibold">B. Email Template</h2><p className="text-sm text-muted-foreground">Write a reusable draft or convert a Word document.</p></div>
					<label className="mb-4 flex max-w-sm items-center gap-3 text-sm font-medium">Template mode<select className="h-10 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm" value={mode} onChange={(event) => setMode(event.target.value as 'manual' | 'word')}><option value="manual">Write manually</option><option value="word">Upload Word (.docx)</option></select></label>
					{mode === 'manual' ? <>
						<textarea ref={textareaRef} value={draft} onChange={(event) => setDraft(event.target.value)} rows={12} className="w-full resize-y rounded-md border bg-background p-3 font-mono text-sm leading-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Manual email template" />
						<div className="mt-3 flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={() => insertPlaceholder('{{name}}')}><Plus className="mr-2 h-4 w-4" />Insert name placeholder</Button><Button type="button" variant="outline" onClick={() => insertPlaceholder('{{TOTAL}}')}><Plus className="mr-2 h-4 w-4" />Insert total placeholder</Button><Button type="button" variant="outline" onClick={() => setDraft('')}><X className="mr-2 h-4 w-4" />Clear</Button><Button type="button" onClick={() => void saveDraft()} disabled={savingDraft}><Save className="mr-2 h-4 w-4" />Save manual draft</Button></div>
						<p className="mt-2 text-xs text-muted-foreground">Use {'{{name}}'} to personalize the message with each faculty member’s name.</p>
						{draftMessage && <p className="mt-2 text-sm text-muted-foreground" role="status">{draftMessage}</p>}
					</> : <div className="rounded-md border border-dashed p-6 text-center">
						<div className="flex flex-wrap items-center justify-center gap-2"><label className="inline-flex cursor-pointer items-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium hover:bg-muted"><FileUp className="h-4 w-4" />Choose Word document<input className="sr-only" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => { void uploadTemplate(event.target.files?.[0]); event.currentTarget.value = ''; }} /></label>{templateHtml && <Button type="button" variant="outline" onClick={removeTemplate}><Trash2 className="h-4 w-4" />Remove</Button>}</div>
						<p className="mt-2 text-sm text-muted-foreground">Upload a .docx file, converted on the server for safe preview.</p>
						{templateMessage && <p className="mt-2 text-sm text-muted-foreground" role="status">{templateMessage}</p>}
						{templateHtml && <div className="mt-4 flex items-center justify-center gap-2 text-sm"><Check className="h-4 w-4 text-green-700" />Word template ready</div>}
					</div>}
					<div className="mt-4 flex flex-wrap items-center gap-2">
						<label className="inline-flex cursor-pointer items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm font-medium hover:bg-muted"><Paperclip className="h-4 w-4" />Attach documents<input className="sr-only" type="file" accept={DOCUMENT_ACCEPT} multiple onChange={(event) => { addAttachments(Array.from(event.currentTarget.files || [])); event.currentTarget.value = ''; }} /></label>
						<span className="text-xs text-muted-foreground">Up to 10 documents, 10 MB combined.</span>
						{attachments.length > 0 && <span className="text-sm text-muted-foreground">{attachments.length} of {MAX_ATTACHMENTS} documents selected</span>}
						{attachments.map((file, index) => <div key={`${file.name}-${file.lastModified}-${index}`} className="flex max-w-full items-center gap-2 rounded-md border px-2 py-1 text-sm"><span className="max-w-64 truncate text-muted-foreground">{file.name} · {(file.size / 1024).toFixed(1)} KB</span><Button type="button" size="sm" variant="ghost" aria-label={`Remove ${file.name}`} onClick={() => { setAttachments((current) => current.filter((_item, itemIndex) => itemIndex !== index)); setAttachmentMessage(''); }}><X className="h-4 w-4" /></Button></div>)}
						{attachmentMessage && <p className="w-full text-sm text-destructive" role="alert">{attachmentMessage}</p>}
					</div>
					{hasPlaceholder && !totalColumn && <p className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">This draft uses a total placeholder. Map a valid Total column in section C before sending.</p>}
				</section>

				<section className="border-b pb-7">
					<div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">C. Faculty data</h2><p className="text-sm text-muted-foreground">Excel or CSV{sheetNames.length > 1 ? ' · choose a worksheet after upload' : ''}</p></div><div className="flex flex-wrap gap-2"><label className="inline-flex cursor-pointer items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm font-medium hover:bg-muted"><Upload className="h-4 w-4" />Upload Excel / CSV<input className="sr-only" type="file" accept=".xlsx,.xls,.csv" disabled={facultyLoading} onChange={(event) => { void uploadFaculty(event.target.files?.[0]); event.currentTarget.value = ''; }} /></label>{columns.length > 0 && <Button type="button" variant="outline" disabled={facultyLoading} onClick={removeFaculty}><Trash2 className="h-4 w-4" />Remove</Button>}</div></div>
					{sheetNames.length > 1 && <label className="mb-3 block max-w-sm space-y-1 text-sm">Worksheet<select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={selectedSheet} disabled={facultyLoading} onChange={(event) => { if (facultyFile) void uploadFaculty(facultyFile, event.target.value); }}><option value="" disabled>Select worksheet</option>{sheetNames.map((sheetName) => <option key={sheetName} value={sheetName}>{sheetName}</option>)}</select></label>}
					{columns.length > 0 && <div className="grid gap-3 sm:grid-cols-3">
						{[['Name', nameColumn, setNameColumn], ['Email', emailColumn, setEmailColumn], ['Total', totalColumn, setTotalColumn]].map(([label, value, setter]) => <label key={String(label)} className="space-y-1 text-sm">{String(label)} column<select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={String(value)} onChange={(event) => setMapping(setter as (value: string) => void, event.target.value)}><option value="">Not mapped</option>{columns.map((column, index) => <option key={`${column}-${index}`} value={index}>{column}</option>)}</select></label>)}
					</div>}
					  {facultyMessage && <p className="mt-2 text-sm text-muted-foreground" role="status">{facultyMessage}</p>}
					{!!recipients.length && <p className="mt-2 text-sm text-muted-foreground">{recipients.length} rows · {validRecipients.length} with a valid email{hasPlaceholder ? ' and total' : ''}</p>}
				</section>

				<section className="border-b pb-7">
					<h2 className="mb-4 text-lg font-semibold">D. Send settings</h2>
					<div className="grid gap-4 sm:grid-cols-2"><label className="space-y-1 text-sm">Subject<Input value={subject} maxLength={200} onChange={(event) => setSubject(event.target.value)} /></label><label className="space-y-1 text-sm">Sender account<select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={senderId} onChange={(event) => setSenderId(event.target.value)}><option value="">Select sender</option>{senders.map((sender) => <option key={sender.id} value={sender.id}>{sender.name} · {sender.user}</option>)}</select></label><label className="space-y-1 text-sm sm:col-span-2">CC (optional)<Input type="text" value={cc} onChange={(event) => setCc(event.target.value)} placeholder="Enter email addresses separated by commas" autoComplete="off" /><span className="block text-xs text-muted-foreground">These addresses will be copied on each email.</span></label></div>
				</section>

				<section className="pb-8">
					<div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">E. Preview and send</h2><p className="text-sm text-muted-foreground">Review each rendered message and choose recipients.</p></div><div className="flex flex-wrap gap-2"><Button variant="outline" disabled={sendBusy || !canSendTest} onClick={() => void submitEmails(validRecipients.slice(0, 1), true)}><Mail className="mr-2 h-4 w-4" />Send test email to myself</Button><Button disabled={sendBusy || !canSend || !selectedRecipients.length} onClick={() => setConfirmOpen(true)}><Send className="mr-2 h-4 w-4" />Send selected ({selectedRecipients.length})</Button></div></div>
					{previewMessage && <p className="mb-3 text-sm text-muted-foreground" role="status">{previewMessage}</p>}
					{previewLoading && <p className="mb-3 text-sm text-muted-foreground">Rendering previews...</p>}
					{testMessage && <p className="mb-3 text-sm text-muted-foreground" role="status">{testMessage}</p>}
					{attachments.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm"><Paperclip className="h-4 w-4 shrink-0" /><span className="font-medium">Attachments:</span>{attachments.map((file, index) => <span key={`${file.name}-${file.lastModified}-${index}`} className="max-w-64 truncate text-muted-foreground" title={file.name}>{file.name}</span>)}</div>}
					<div className="overflow-x-auto rounded-md border">
						<table className="w-full min-w-[760px] text-left text-sm">
							<thead className="bg-muted/70"><tr><th className="w-10 p-3"><span className="sr-only">Select recipient</span></th><th className="p-3">Faculty</th><th className="p-3">Email</th>{(totalColumn || hasPlaceholder) && <th className="p-3">Usage total</th>}<th className="p-3">Status</th><th className="p-3">Rendered email</th></tr></thead>
							<tbody className="divide-y">{recipients.map((recipient) => {
								const validAddress = EMAIL_PATTERN.test(recipient.email);
								const amountValid = !hasPlaceholder || parseAmount(recipient.total) !== null;
								const preview = previewEntries.find((entry) => entry.rowId === recipient.rowId);
								const result = sendResults[recipient.rowId];
								return <tr key={recipient.rowId} className={!validAddress || !amountValid ? 'bg-red-50/70 dark:bg-red-950/30' : ''}>
									<td className="p-3 align-top"><Checkbox checked={selectedRows.includes(recipient.rowId)} disabled={!amountValid} onCheckedChange={(checked) => toggleRow(recipient.rowId, checked === true)} aria-label={`Select ${recipient.name || `row ${Number(recipient.rowId) + 1}`}`} /></td>
									<td className="p-3 align-top font-medium">{recipient.name || <span className="text-muted-foreground">Unnamed</span>}</td>
									<td className="p-3 align-top"><span className={!validAddress ? 'font-medium text-red-700 dark:text-red-300' : ''}>{recipient.email || 'Missing email'}</span>{!validAddress && <p className="text-xs text-red-700 dark:text-red-300">Invalid or missing address</p>}</td>
									{(totalColumn || hasPlaceholder) && <td className="p-3 align-top"><span className={hasPlaceholder && !amountValid ? 'font-medium text-red-700 dark:text-red-300' : ''}>{formatAmount(recipient.total)}</span></td>}
									<td className="p-3 align-top"><span className="capitalize">{result?.status || (hasPlaceholder && !amountValid ? 'Fix total' : !validAddress ? 'Will skip' : sendBusy ? 'Sending…' : 'Ready')}</span>{result?.message && <p className="max-w-48 text-xs text-muted-foreground">{result.message}</p>}</td>
									<td className="max-w-[420px] p-3 align-top"><div className="max-h-40 overflow-auto rounded border bg-background p-3 text-xs leading-5" dangerouslySetInnerHTML={{ __html: preview?.html || (amountValid ? 'Preview pending' : 'Map a valid Total column in section C') }} /></td>
								</tr>;
							})}
							{!recipients.length && <tr><td colSpan={(totalColumn || hasPlaceholder) ? 6 : 5} className="p-8 text-center text-muted-foreground">Upload a faculty spreadsheet to begin.</td></tr>}</tbody>
						</table>
					</div>
				</section>

				<section className="border-t pb-8 pt-6">
					<div className="mb-4 flex flex-wrap items-center justify-between gap-3">
						<div><h2 className="text-lg font-semibold">F. Email History</h2><p className="text-sm text-muted-foreground">Recent faculty deliveries and test emails.</p></div>
						<div className="flex flex-wrap gap-2"><select aria-label="Filter email history by status" className="h-10 rounded-md border bg-background px-3 text-sm" value={historyFilter} onChange={(event) => { setHistoryFilter(event.target.value); setHistoryPage(0); }}><option value="all">All statuses</option><option value="sent">Sent</option><option value="failed">Failed</option><option value="skipped">Skipped</option></select><Button type="button" variant="outline" onClick={() => void deleteAllHistory()} disabled={historyDeleting || !history.length}><Trash2 className="mr-2 h-4 w-4" />Delete all</Button><Button type="button" variant="outline" onClick={() => void loadHistory()} disabled={historyLoading || historyDeleting}><RefreshCw className={`mr-2 h-4 w-4 ${historyLoading ? 'animate-spin' : ''}`} />Refresh</Button></div>
					</div>
					{historyError && <p className="mb-3 text-sm text-red-700" role="alert">{historyError}</p>}
					<div className="overflow-hidden rounded-md border">
						<table className="w-full table-fixed text-left text-xs">
							<thead className="bg-muted/70"><tr><th className="w-[13%] p-2">Time</th><th className="w-[10%] p-2">Recipient</th><th className="w-[13%] p-2">Email</th><th className="w-[7%] p-2">Usage</th><th className="w-[12%] p-2">Subject</th><th className="w-[12%] p-2">Sender</th><th className="w-[12%] p-2">Status</th><th className="w-[15%] p-2">Attachment</th><th className="w-[6%] p-2"><span className="sr-only">Actions</span></th></tr></thead>
							<tbody className="divide-y">
								{paginatedHistory.map((entry) => <tr key={entry.id}>
									<td className="break-words p-2 align-top">{new Date(entry.sentAt).toLocaleString()}</td>
									<td className="break-words p-2 align-top">{entry.name || (entry.kind === 'test' ? 'Test email' : 'Unnamed')}</td>
									<td className="break-all p-2 align-top">{entry.email}</td>
									<td className="break-words p-2 align-top">{formatAmount(entry.total)}</td>
									<td className="break-words p-2 align-top">{entry.subject}</td>
									<td className="break-all p-2 align-top">{entry.senderName}<p className="text-[10px] text-muted-foreground">{entry.senderEmail}</p></td>
									<td className="break-words p-2 align-top"><span className={`font-medium capitalize ${entry.status === 'sent' ? 'text-green-700 dark:text-green-300' : entry.status === 'failed' ? 'text-red-700 dark:text-red-300' : 'text-muted-foreground'}`}>{entry.status}</span><p className="text-[10px] text-muted-foreground">{entry.message}</p></td>
									<td className="p-2 align-top">{(entry.attachments || (entry.attachment ? [entry.attachment] : [])).length ? <div className="flex min-w-0 flex-col items-start gap-1">{(entry.attachments || (entry.attachment ? [entry.attachment] : [])).map((file) => <div key={file.id} className="flex min-w-0 max-w-full items-center gap-1"><span className="min-w-0 break-all text-[10px]" title={file.fileName}>{file.fileName}</span><Button type="button" size="sm" variant="outline" className="h-7 shrink-0 px-1" onClick={() => void viewHistoryAttachment(entry, file)} aria-label={`View attachment ${file.fileName}`}><Eye className="h-3 w-3" /><span className="sr-only">View</span></Button></div>)}</div> : <span className="text-muted-foreground">None</span>}</td>
									<td className="p-2 align-top"><Button type="button" size="sm" variant="outline" className="h-7 w-7 p-1" onClick={() => void deleteHistoryEntry(entry)} disabled={historyDeleting} aria-label={`Delete email to ${entry.email}`}><Trash2 className="h-3 w-3" /><span className="sr-only">Delete</span></Button></td>
								</tr>)}
								{!visibleHistory.length && <tr><td colSpan={9} className="p-8 text-center text-muted-foreground">{historyLoading ? 'Loading email history...' : history.length ? 'No history matches this status.' : 'No email attempts recorded yet.'}</td></tr>}
							</tbody>
						</table>
					</div>
					{visibleHistory.length > 0 && <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
						<p className="text-xs text-muted-foreground">Showing {historyPage * EMAIL_HISTORY_PAGE_SIZE + 1}–{Math.min((historyPage + 1) * EMAIL_HISTORY_PAGE_SIZE, visibleHistory.length)} of {visibleHistory.length} emails</p>
						<div className="flex items-center gap-2">
							<Button type="button" size="sm" variant="outline" onClick={() => setHistoryPage((page) => Math.max(0, page - 1))} disabled={historyPage === 0}>Previous</Button>
							<span className="text-xs text-muted-foreground">Page {historyPage + 1} of {historyPageCount}</span>
							<Button type="button" size="sm" variant="outline" onClick={() => setHistoryPage((page) => Math.min(historyPageCount - 1, page + 1))} disabled={historyPage >= historyPageCount - 1}>Next</Button>
						</div>
					</div>}
				</section>
			</div>
			<Dialog open={confirmOpen} onOpenChange={(open) => !sendBusy && setConfirmOpen(open)}>
				<DialogContent>
					<DialogHeader><DialogTitle>Send faculty emails?</DialogTitle></DialogHeader>
					<p className="text-sm text-muted-foreground">{selectedRecipients.length} selected recipient(s) with valid totals will be processed from {selectedSender ? `${selectedSender.name} <${selectedSender.user}>` : 'the selected sender'}. {cc.trim() && <>CC: {cc.trim()}. </>}{selectedInvalidTotalCount > 0 && `${selectedInvalidTotalCount} row(s) with invalid totals will be excluded. `}Invalid email addresses will be skipped.</p>
					<div className="flex justify-end gap-2"><Button variant="outline" disabled={sendBusy} onClick={() => setConfirmOpen(false)}>Cancel</Button><Button disabled={sendBusy || !canSend || !selectedRecipients.length} onClick={() => void submitEmails(selectedRecipients, false)}>{sendBusy ? 'Sending...' : 'Confirm send'}</Button></div>
				</DialogContent>
			</Dialog>
		</div>
	);
}
