import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Check, Eye, EyeOff, FileUp, Mail, Paperclip, Pencil, Plus, RefreshCw, Save, Send, Trash2, Upload, X } from 'lucide-react';
import api from '@/lib/api';
import * as XLSX from 'xlsx';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

const PLACEHOLDER_REGEX = /_{3,}|\{\{\s*TOTAL\s*\}\}/i;
const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const DOCUMENT_ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.rtf,.odt,.ods,.odp,.csv';
const DEFAULT_DRAFT = 'Dear {{name}},\n\nYour tea post card usage total is {{TOTAL}}.\n\nRegards';

type Sender = { id: string; name: string; user: string; host: string; port: number };
type FacultyRow = { rowId: string; name: string; email: string; total: unknown };
type PreviewEntry = { rowId: string; html: string };
type EmailAttachment = { id: string; fileName: string; contentType: string; size: number };
type SendResult = { rowId?: string; email: string; status: 'sent' | 'failed' | 'skipped'; message: string };
type EmailHistoryEntry = { id: string; name: string; email: string; total: number; subject: string; senderName: string; senderEmail: string; status: 'sent' | 'failed' | 'skipped'; message: string; kind: 'faculty' | 'test'; sentAt: string; attachment?: EmailAttachment };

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
	return amount === null ? 'Invalid total' : `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/-`;
}

function errorMessage(error: unknown): string {
	const candidate = error as { response?: { data?: { message?: string } }; message?: string };
	return candidate.response?.data?.message || candidate.message || 'The request could not be completed.';
}

export function EmailDrafts() {
	const [senders, setSenders] = useState<Sender[]>([]);
	const [senderId, setSenderId] = useState('');
	const [senderForm, setSenderForm] = useState({ id: '', name: '', user: '', host: 'smtp.gmail.com', port: '587', pass: '' });
	const [showSenderPassword, setShowSenderPassword] = useState(false);
	const [hostPreset, setHostPreset] = useState('gmail');
	const [senderMessage, setSenderMessage] = useState('');
	const [busySender, setBusySender] = useState(false);
	const [mode, setMode] = useState<'manual' | 'word'>('manual');
	const [draft, setDraft] = useState(DEFAULT_DRAFT);
	const [templateHtml, setTemplateHtml] = useState('');
	const [attachment, setAttachment] = useState<File | null>(null);
	const [attachmentUrl, setAttachmentUrl] = useState('');
	const [draftMessage, setDraftMessage] = useState('');
	const [savingDraft, setSavingDraft] = useState(false);
	const [templateMessage, setTemplateMessage] = useState('');
	const [columns, setColumns] = useState<string[]>([]);
	const [rawRows, setRawRows] = useState<unknown[][]>([]);
	const [nameColumn, setNameColumn] = useState('');
	const [emailColumn, setEmailColumn] = useState('');
	const [totalColumn, setTotalColumn] = useState('');
	const [facultyMessage, setFacultyMessage] = useState('');
	const [facultyFile, setFacultyFile] = useState<File | null>(null);
	const [facultySheets, setFacultySheets] = useState<string[]>([]);
	const [facultySheet, setFacultySheet] = useState('');
	const [subject, setSubject] = useState('Tea Post Card Usage as on 31.08.2026');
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
	const [historyLoading, setHistoryLoading] = useState(false);
	const [historyDeleting, setHistoryDeleting] = useState(false);
	const [historyError, setHistoryError] = useState('');
	const textareaRef = useRef<HTMLTextAreaElement>(null);

	useEffect(() => {
		if (!attachment) {
			setAttachmentUrl('');
			return;
		}
		const url = URL.createObjectURL(attachment);
		setAttachmentUrl(url);
		return () => URL.revokeObjectURL(url);
	}, [attachment]);

	const selectedSender = senders.find((sender) => sender.id === senderId);
	const recipients = useMemo<FacultyRow[]>(() => rawRows.map((row, index) => ({
		rowId: String(index),
		name: nameColumn === '' ? '' : String(row[Number(nameColumn)] ?? '').trim(),
		email: emailColumn === '' ? '' : String(row[Number(emailColumn)] ?? '').trim(),
		total: totalColumn === '' ? '' : row[Number(totalColumn)] ?? '',
	})), [rawRows, nameColumn, emailColumn, totalColumn]);
	const currentTemplateHtml = mode === 'manual' ? textToHtml(draft) : templateHtml;
	const hasPlaceholder = PLACEHOLDER_REGEX.test(currentTemplateHtml);
	const previewRecipients = useMemo(() => recipients.filter((recipient) => parseAmount(recipient.total) !== null), [recipients]);
	const validRecipients = recipients.filter((recipient) => EMAIL_PATTERN.test(recipient.email) && (!hasPlaceholder || parseAmount(recipient.total) !== null));
	const selectedRecipients = recipients.filter((recipient) => selectedRows.includes(recipient.rowId) && (!hasPlaceholder || parseAmount(recipient.total) !== null));
	const selectedInvalidTotalCount = hasPlaceholder ? recipients.filter((recipient) => selectedRows.includes(recipient.rowId) && parseAmount(recipient.total) === null).length : 0;

	async function loadSenders() {
		try {
			const response = await api.get('/email-drafts/senders');
			setSenders(response.data);
			setSenderId((current) => current || response.data[0]?.id || '');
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

	async function viewHistoryAttachment(entry: EmailHistoryEntry) {
		if (!entry.attachment) return;
		const previewWindow = window.open('', '_blank');
		try {
			const response = await api.get(`/email-drafts/history/${encodeURIComponent(entry.id)}/attachment`, { responseType: 'blob' });
			const url = URL.createObjectURL(response.data as Blob);
			if (previewWindow) previewWindow.location.href = url;
			else {
				const link = document.createElement('a');
				link.href = url;
				link.download = entry.attachment.fileName;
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
		void loadDraft();
	}, []);

	useEffect(() => {
		if (!currentTemplateHtml || !recipients.length) {
			setPreviewEntries([]);
			setPreviewMessage(!recipients.length ? 'Upload faculty data to create a preview.' : 'Add a template to preview email content.');
			return;
		}
		if (!previewRecipients.length) {
			setPreviewEntries([]);
			setPreviewMessage('Map a valid Total column in section C to preview the final amount. The email content is shown below with the total placeholder.');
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
	}, [currentTemplateHtml, previewRecipients, recipients]);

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

	function insertPlaceholder(placeholder = '{{TOTAL}}') {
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
			setDraftMessage(errorMessage(error));
		} finally {
			setSavingDraft(false);
		}
	}

	async function loadDraft() {
		try {
			const response = await api.get('/email-drafts/template-draft');
			if (typeof response.data?.draft === 'string') setDraft(response.data.draft);
		} catch (error) {
			setDraftMessage(errorMessage(error));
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
		if (!sheetName) {
			try {
				const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', bookSheets: true });
				const sheetNames = workbook.SheetNames;
				if (!sheetNames.length) throw new Error('The uploaded file has no worksheets.');
				setFacultyFile(file);
				setFacultySheets(sheetNames);
				setFacultySheet(sheetNames[0]);
				if (sheetNames.length > 1) {
					setFacultyMessage('Choose a worksheet, then load it.');
					return;
				}
				sheetName = sheetNames[0];
			} catch (error) {
				setFacultyMessage(errorMessage(error));
				return;
			}
		}
		const form = new FormData();
		form.append('file', file);
		form.append('sheetName', sheetName);
		setFacultyMessage('Reading faculty data...');
		setPreviewMessage('');
		setPreviewEntries([]);
		try {
			const response = await api.post('/email-drafts/faculty', form);
			setColumns(response.data.columns);
			setRawRows(response.data.rows);
			setNameColumn(inferColumn(response.data.columns, /name|faculty/i));
			setEmailColumn(inferColumn(response.data.columns, /e-?mail/i));
			setTotalColumn(inferColumn(response.data.columns, /total|usage|amount|tea.?post/i));
			setSelectedRows(response.data.rows.map((_row: unknown[], index: number) => String(index)));
			setSendResults({});
			setFacultyMessage(`${response.data.rows.length} faculty rows loaded.`);
		} catch (error) {
			setFacultyMessage(errorMessage(error));
		}
	}

	function removeFaculty() {
		setFacultyFile(null);
		setFacultySheets([]);
		setFacultySheet('');
		setColumns([]);
		setRawRows([]);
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
			formData.append('recipients', JSON.stringify(recipientsToSend.map((recipient) => ({ ...recipient, total: parseAmount(recipient.total), email: isTest ? selectedSender.user : recipient.email }))));
			if (attachment) formData.append('attachment', attachment);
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

	const canSend = Boolean(selectedSender && (hasPlaceholder ? previewRecipients.length : recipients.length));
	const canSendTest = Boolean(selectedSender && validRecipients.length);
	const visibleHistory = historyFilter === 'all' ? history : history.filter((entry) => entry.status === historyFilter);

	return (
		<div className="flex-1">
			<header className="border-b bg-card px-6 py-5 sm:px-8">
				<p className="text-xs font-semibold uppercase text-primary">Tea Post Card</p>
				<h1 className="mt-1 text-2xl font-semibold">Email drafts</h1>
				<p className="mt-1 text-sm text-muted-foreground">Prepare each faculty member's usage email and send it from a configured account.</p>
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
						<label className="space-y-1 text-sm">App password<div className="relative"><Input type={showSenderPassword ? 'text' : 'password'} autoComplete="new-password" value={senderForm.pass} onChange={(event) => updateSenderForm('pass', event.target.value)} placeholder={senderForm.id ? 'Leave blank to keep current password' : 'Required'} className="pr-10" required={!senderForm.id} /><button type="button" onClick={() => setShowSenderPassword((visible) => !visible)} className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground" aria-label={showSenderPassword ? 'Hide password' : 'Show password'} aria-pressed={showSenderPassword}>{showSenderPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div></label>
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
						<div className="mt-3 flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={() => insertPlaceholder()}><Plus className="mr-2 h-4 w-4" />Insert total placeholder</Button><Button type="button" variant="outline" onClick={() => setDraft(DEFAULT_DRAFT)}><RefreshCw className="mr-2 h-4 w-4" />Reset to default</Button><Button type="button" onClick={() => void saveDraft()} disabled={savingDraft}><Save className="mr-2 h-4 w-4" />Save manual draft</Button></div>
						{draftMessage && <p className="mt-2 text-sm text-muted-foreground" role="status">{draftMessage}</p>}
						<div className="mt-3 flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={() => insertPlaceholder('{{name}}')}><Plus className="mr-2 h-4 w-4" />Insert name placeholder</Button><Button type="button" variant="outline" onClick={() => insertPlaceholder('{{TOTAL}}')}><Plus className="mr-2 h-4 w-4" />Insert total placeholder</Button><Button type="button" variant="outline" onClick={() => setDraft('')}><X className="mr-2 h-4 w-4" />Clear</Button></div>
						<p className="mt-2 text-xs text-muted-foreground">Use {'{{name}}'} to personalize the message with each faculty member’s name.</p>
					</> : <div className="rounded-md border border-dashed p-6 text-center">
						<div className="flex flex-wrap items-center justify-center gap-2"><label className="inline-flex cursor-pointer items-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium hover:bg-muted"><FileUp className="h-4 w-4" />Choose Word document<input className="sr-only" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => { void uploadTemplate(event.target.files?.[0]); event.currentTarget.value = ''; }} /></label>{templateHtml && <Button type="button" variant="outline" onClick={removeTemplate}><Trash2 className="h-4 w-4" />Remove</Button>}</div>
						<p className="mt-2 text-sm text-muted-foreground">Upload a .docx file, converted on the server for safe preview.</p>
						{templateMessage && <p className="mt-2 text-sm text-muted-foreground" role="status">{templateMessage}</p>}
						{templateHtml && <div className="mt-4 flex items-center justify-center gap-2 text-sm"><Check className="h-4 w-4 text-green-700" />Word template ready</div>}
					</div>}
					<div className="mt-4 flex flex-wrap items-center gap-2">
						<label className="inline-flex cursor-pointer items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm font-medium hover:bg-muted"><Paperclip className="h-4 w-4" />Attach document<input className="sr-only" type="file" accept={DOCUMENT_ACCEPT} onChange={(event) => { setAttachment(event.currentTarget.files?.[0] || null); event.currentTarget.value = ''; }} /></label>
						{attachment && <><span className="max-w-full truncate text-sm text-muted-foreground">{attachment.name} · {(attachment.size / 1024).toFixed(1)} KB</span><Button type="button" size="sm" variant="outline" onClick={() => setAttachment(null)}><X className="h-4 w-4" />Remove attachment</Button></>}
					</div>
					{!hasPlaceholder && <p className="mt-3 rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">Total placeholder is optional. Without it, the email will be sent with the template content as written.</p>}
				</section>

				<section className="border-b pb-7">
					<div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">C. Faculty data</h2><p className="text-sm text-muted-foreground">Excel or CSV; choose a worksheet when the workbook has multiple sheets.</p></div><div className="flex flex-wrap gap-2"><label className="inline-flex cursor-pointer items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm font-medium hover:bg-muted"><Upload className="h-4 w-4" />Upload Excel / CSV<input className="sr-only" type="file" accept=".xlsx,.xls,.csv" onChange={(event) => { void uploadFaculty(event.target.files?.[0]); event.currentTarget.value = ''; }} /></label>{columns.length > 0 && <Button type="button" variant="outline" onClick={removeFaculty}><Trash2 className="h-4 w-4" />Remove</Button>}</div></div>
					{facultyFile && facultySheets.length > 1 && <div className="mb-4 flex flex-wrap items-end gap-3 rounded-md border p-3"><label className="min-w-56 space-y-1 text-sm">Worksheet<select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={facultySheet} onChange={(event) => setFacultySheet(event.target.value)}>{facultySheets.map((sheet) => <option key={sheet} value={sheet}>{sheet}</option>)}</select></label><Button type="button" onClick={() => void uploadFaculty(facultyFile, facultySheet)} disabled={!facultySheet}>Load worksheet</Button></div>}
					{columns.length > 0 && <div className="grid gap-3 sm:grid-cols-3">
						{[['Name', nameColumn, setNameColumn], ['Email', emailColumn, setEmailColumn], ['Total', totalColumn, setTotalColumn]].map(([label, value, setter]) => <label key={String(label)} className="space-y-1 text-sm">{String(label)} column<select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={String(value)} onChange={(event) => setMapping(setter as (value: string) => void, event.target.value)}><option value="">Not mapped</option>{columns.map((column, index) => <option key={`${column}-${index}`} value={index}>{column}</option>)}</select></label>)}
					</div>}
					  {facultyMessage && <p className="mt-2 text-sm text-muted-foreground" role="status">{facultyMessage}</p>}
					{!!recipients.length && <p className="mt-2 text-sm text-muted-foreground">{recipients.length} rows · {validRecipients.length} with valid email and total</p>}
				</section>

				<section className="border-b pb-7">
					<h2 className="mb-4 text-lg font-semibold">D. Send settings</h2>
					<div className="grid gap-4 sm:grid-cols-2"><label className="space-y-1 text-sm">Subject<Input value={subject} maxLength={200} onChange={(event) => setSubject(event.target.value)} /></label><label className="space-y-1 text-sm">Sender account<select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={senderId} onChange={(event) => setSenderId(event.target.value)}><option value="">Select sender</option>{senders.map((sender) => <option key={sender.id} value={sender.id}>{sender.name} · {sender.user}</option>)}</select></label></div>
				</section>

				<section className="pb-8">
					<div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">E. Preview and send</h2><p className="text-sm text-muted-foreground">Review each rendered message and choose recipients.</p></div><div className="flex flex-wrap gap-2"><Button variant="outline" disabled={sendBusy || !canSendTest} onClick={() => void submitEmails(validRecipients.slice(0, 1), true)}><Mail className="mr-2 h-4 w-4" />Send test email to myself</Button><Button disabled={sendBusy || !canSend || !selectedRecipients.length} onClick={() => setConfirmOpen(true)}><Send className="mr-2 h-4 w-4" />Send selected ({selectedRecipients.length})</Button></div></div>
					{previewMessage && <p className="mb-3 text-sm text-muted-foreground" role="status">{previewMessage}</p>}
					{previewLoading && <p className="mb-3 text-sm text-muted-foreground">Rendering previews...</p>}
					{testMessage && <p className="mb-3 text-sm text-muted-foreground" role="status">{testMessage}</p>}
					{attachment && <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm"><Paperclip className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1 truncate">{attachment.name}</span><Button type="button" size="sm" variant="outline" onClick={() => attachmentUrl && window.open(attachmentUrl, '_blank', 'noopener,noreferrer')} disabled={!attachmentUrl}><Eye className="h-4 w-4" />View attachment</Button></div>}
					<div className="overflow-x-auto rounded-md border">
						<table className="w-full min-w-[760px] text-left text-sm">
							<thead className="bg-muted/70"><tr><th className="w-10 p-3"><span className="sr-only">Select recipient</span></th><th className="p-3">Faculty</th><th className="p-3">Email</th><th className="p-3">Usage total</th><th className="p-3">Status</th><th className="p-3">Rendered email</th></tr></thead>
							<tbody className="divide-y">{recipients.map((recipient) => {
								const validAddress = EMAIL_PATTERN.test(recipient.email);
								const amountValid = parseAmount(recipient.total) !== null;
								const preview = previewEntries.find((entry) => entry.rowId === recipient.rowId);
								const result = sendResults[recipient.rowId];
								return <tr key={recipient.rowId} className={!validAddress || (!amountValid && hasPlaceholder) ? 'bg-red-50/70 dark:bg-red-950/30' : ''}>
									<td className="p-3 align-top"><Checkbox checked={selectedRows.includes(recipient.rowId)} disabled={!amountValid && hasPlaceholder} onCheckedChange={(checked) => toggleRow(recipient.rowId, checked === true)} aria-label={`Select ${recipient.name || `row ${Number(recipient.rowId) + 1}`}`} /></td>
									<td className="p-3 align-top font-medium">{recipient.name || <span className="text-muted-foreground">Unnamed</span>}</td>
									<td className="p-3 align-top"><span className={!validAddress ? 'font-medium text-red-700 dark:text-red-300' : ''}>{recipient.email || 'Missing email'}</span>{!validAddress && <p className="text-xs text-red-700 dark:text-red-300">Invalid or missing address</p>}</td>
									<td className="p-3 align-top"><span className={!amountValid && hasPlaceholder ? 'font-medium text-red-700 dark:text-red-300' : ''}>{!hasPlaceholder ? 'Not used' : formatAmount(recipient.total)}</span></td>
									<td className="p-3 align-top"><span className="capitalize">{result?.status || (!amountValid && hasPlaceholder ? 'Fix total' : !validAddress ? 'Will skip' : sendBusy ? 'Sending…' : 'Ready')}</span>{result?.message && <p className="max-w-48 text-xs text-muted-foreground">{result.message}</p>}</td>
									<td className="max-w-[420px] p-3 align-top"><div className="max-h-40 overflow-auto rounded border bg-background p-3 text-xs leading-5" dangerouslySetInnerHTML={{ __html: preview?.html || (amountValid ? 'Preview pending' : currentTemplateHtml ? currentTemplateHtml.replace(/\{\{\s*name\s*\}\}/gi, escapeHtml(recipient.name || '')) : 'Add a template to preview email content.') }} /></td>
								</tr>;
							})}
							{!recipients.length && <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">Upload a faculty spreadsheet to begin.</td></tr>}</tbody>
						</table>
					</div>
				</section>

				<section className="border-t pb-8 pt-6">
					<div className="mb-4 flex flex-wrap items-center justify-between gap-3">
						<div><h2 className="text-lg font-semibold">F. Email History</h2><p className="text-sm text-muted-foreground">Recent faculty deliveries and test emails.</p></div>
						<div className="flex flex-wrap gap-2"><select aria-label="Filter email history by status" className="h-10 rounded-md border bg-background px-3 text-sm" value={historyFilter} onChange={(event) => setHistoryFilter(event.target.value)}><option value="all">All statuses</option><option value="sent">Sent</option><option value="failed">Failed</option><option value="skipped">Skipped</option></select><Button type="button" variant="outline" onClick={() => void deleteAllHistory()} disabled={historyDeleting || !history.length}><Trash2 className="mr-2 h-4 w-4" />Delete all</Button><Button type="button" variant="outline" onClick={() => void loadHistory()} disabled={historyLoading || historyDeleting}><RefreshCw className={`mr-2 h-4 w-4 ${historyLoading ? 'animate-spin' : ''}`} />Refresh</Button></div>
					</div>
					{historyError && <p className="mb-3 text-sm text-red-700" role="alert">{historyError}</p>}
					<div className="overflow-x-auto rounded-md border">
						<table className="w-full min-w-[1000px] table-fixed text-left text-sm">
							<thead className="bg-muted/70"><tr><th className="w-[16%] p-3">Time</th><th className="w-[12%] p-3">Recipient</th><th className="w-[14%] p-3">Email</th><th className="w-[9%] p-3">Usage</th><th className="w-[10%] p-3">Subject</th><th className="w-[12%] p-3">Sender</th><th className="w-[12%] p-3">Status</th><th className="w-[9%] p-3">Attachment</th><th className="w-[6%] p-3"><span className="sr-only">Actions</span></th></tr></thead>
							<tbody className="divide-y">
								{visibleHistory.map((entry) => <tr key={entry.id}>
									<td className="whitespace-nowrap p-3 align-top">{new Date(entry.sentAt).toLocaleString()}</td>
									<td className="break-words p-3 align-top">{entry.name || (entry.kind === 'test' ? 'Test email' : 'Unnamed')}</td>
									<td className="break-all p-3 align-top">{entry.email}</td>
									<td className="whitespace-nowrap p-3 align-top">{formatAmount(entry.total)}</td>
									<td className="break-words p-3 align-top">{entry.subject}</td>
									<td className="break-words p-3 align-top">{entry.senderName}<p className="break-all text-xs text-muted-foreground">{entry.senderEmail}</p></td>
									<td className="p-3 align-top"><span className={`font-medium capitalize ${entry.status === 'sent' ? 'text-green-700 dark:text-green-300' : entry.status === 'failed' ? 'text-red-700 dark:text-red-300' : 'text-muted-foreground'}`}>{entry.status}</span><p className="max-w-48 text-xs text-muted-foreground">{entry.message}</p></td>
									<td className="p-3 align-top">{entry.attachment ? <div className="flex min-w-0 flex-col items-start gap-1"><span className="w-full truncate text-xs" title={entry.attachment.fileName}>{entry.attachment.fileName}</span><Button type="button" size="sm" variant="outline" className="h-8 px-2" onClick={() => void viewHistoryAttachment(entry)} aria-label={`View attachment ${entry.attachment.fileName}`}><Eye className="h-4 w-4" />View</Button></div> : <span className="text-muted-foreground">None</span>}</td>
									<td className="p-3 align-top"><Button type="button" size="sm" variant="outline" onClick={() => void deleteHistoryEntry(entry)} disabled={historyDeleting} aria-label={`Delete email to ${entry.email}`}><Trash2 className="h-4 w-4" /><span className="sr-only">Delete</span></Button></td>
								</tr>)}
								{!visibleHistory.length && <tr><td colSpan={9} className="p-8 text-center text-muted-foreground">{historyLoading ? 'Loading email history...' : history.length ? 'No history matches this status.' : 'No email attempts recorded yet.'}</td></tr>}
							</tbody>
						</table>
					</div>
				</section>
			</div>
			<Dialog open={confirmOpen} onOpenChange={(open) => !sendBusy && setConfirmOpen(open)}>
				<DialogContent>
					<DialogHeader><DialogTitle>Send Tea Post Card emails?</DialogTitle></DialogHeader>
					<p className="text-sm text-muted-foreground">{selectedRecipients.length} selected recipient(s){hasPlaceholder ? ' with valid totals' : ''} will be processed from {selectedSender ? `${selectedSender.name} <${selectedSender.user}>` : 'the selected sender'}. {selectedInvalidTotalCount > 0 && `${selectedInvalidTotalCount} row(s) with invalid totals will be excluded. `}Invalid email addresses will be skipped.</p>
					<div className="flex justify-end gap-2"><Button variant="outline" disabled={sendBusy} onClick={() => setConfirmOpen(false)}>Cancel</Button><Button disabled={sendBusy || !canSend || !selectedRecipients.length} onClick={() => void submitEmails(selectedRecipients, false)}>{sendBusy ? 'Sending...' : 'Confirm send'}</Button></div>
				</DialogContent>
			</Dialog>
		</div>
	);
}
