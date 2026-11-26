import { useCallback, useEffect, useState, useRef, useMemo } from 'react';
import { Upload, Search, Mail, Edit, Eye, FileDown, Download, ChevronDown, FileSpreadsheet, Sparkles, Loader2, Trash2, Paperclip, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { candidatesApi, lettersApi, emailApi, templatesApi } from '@/lib/api';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getFieldKeyForHeader, getSheetHeaders, getSheetRows, getWorkbookSheetNames, mapRows, remapAndSerialize, extractApplicationNumbers } from '@/lib/excel';
import type { Candidate, LetterStatus } from '@/types';
import { Label } from '@/components/ui/label';

const candidateEmailDraft = `Dear Candidate,

This is to inform you that you have been shortlisted for appearing for selection process for the position of Associate Manager (Electrical) at IIM Mumbai. You are requested to appear in person for the Personal interaction scheduled at 09.00 am onwards on 13th November 2026.

Attached herewith is your call letter containing all the pertinent details for the upcoming assessments. You are to download the attached call letter and bring a hard copy duly signed and with the latest passport size photo pasted thereon.

kindly also find attached the checklist to be submitted along with relevant documents during Selection Process.

Best of luck.

Warm regards,
Admin`;

function EmailPreview({ subject, text }: { subject: string; text: string }) {
  return (
    <div className="rounded-md border border-gray-200 bg-gray-50 p-3 space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Email Preview</p>
      <div className="rounded-md border border-gray-200 bg-white p-3">
        <p className="text-xs text-gray-500">Subject</p>
        <p className="font-medium text-gray-900 break-words">{subject || '(No subject)'}</p>
        <div className="mt-3 border-t border-gray-100 pt-3">
          <p className="text-xs text-gray-500 mb-1">Message</p>
          {text ? (
            <div className="whitespace-pre-wrap break-words text-sm text-gray-800">{text}</div>
          ) : (
            <p className="text-sm text-gray-500">(No message)</p>
          )}
        </div>
      </div>
    </div>
  );
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function AttachmentList({ files, onRemove }: { files: File[]; onRemove: (index: number) => void }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-green-700">Attached files (sent to every candidate):</p>
      {files.map((file, index) => (
        <div key={`${file.name}-${index}`} className="flex items-center gap-3 rounded-md border border-green-200 bg-green-50 px-3 py-2">
          <Paperclip className="h-4 w-4 shrink-0 text-green-700" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-gray-900 break-words">{file.name}</p>
            <p className="text-xs text-gray-500">{formatFileSize(file.size)}</p>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={() => onRemove(index)}>
            Remove
          </Button>
        </div>
      ))}
    </div>
  );
}

export function CandidatesPage() {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [search, setSearch] = useState('');
  const [positionFilter, setPositionFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [positionSummary, setPositionSummary] = useState<{
    total: number;
    generatedLetters: number;
    pending: number;
  } | null>(null);
  const [positionSummaryLoading, setPositionSummaryLoading] = useState(false);
  const [positionSummaryError, setPositionSummaryError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [savedTemplates, setSavedTemplates] = useState<any[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [removingCandidates, setRemovingCandidates] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [bulkEmailOpen, setBulkEmailOpen] = useState(false);
  const [resendingAll, setResendingAll] = useState(false);
  const [resendingPosition, setResendingPosition] = useState('');
  const [sending, setSending] = useState(false);
  const [syllabusFiles, setSyllabusFiles] = useState<File[]>([]);
  const [senderEmail, setSenderEmail] = useState('Loading sender address...');
  const [emailForm, setEmailForm] = useState({ to: '', subject: '', text: '' });
  const [bulkEmailForm, setBulkEmailForm] = useState({ subject: '', text: '' });
  const [selectedCandidate, setSelectedCandidate] = useState<Candidate | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const bulkGenRef = useRef<HTMLInputElement>(null);
  const bulkSyllabusInputRef = useRef<HTMLInputElement>(null);
  const syllabusInputRef = useRef<HTMLInputElement>(null);

  const loadCandidates = useCallback(() => {
    const params: Record<string, string> = {};
    if (search) params.search = search;
    candidatesApi
      .getAll(params)
      .then((res) => setCandidates(res.data))
      .catch(() => setCandidates([]));
  }, [search]);

  useEffect(() => {
    loadCandidates();
  }, [loadCandidates]);

  useEffect(() => {
    if (!positionFilter) {
      setPositionSummary(null);
      setPositionSummaryLoading(false);
      setPositionSummaryError('');
      return;
    }

    let active = true;
    setPositionSummary(null);
    setPositionSummaryLoading(true);
    setPositionSummaryError('');
    candidatesApi.getPositionSummary(positionFilter)
      .then((response) => {
        if (active) setPositionSummary(response.data);
      })
      .catch((error: any) => {
        if (active) {
          setPositionSummaryError(error?.response?.data?.message || error?.message || 'Unable to load counts for this position.');
        }
      })
      .finally(() => {
        if (active) setPositionSummaryLoading(false);
      });

    return () => {
      active = false;
    };
  }, [candidates, positionFilter]);

  useEffect(() => {
    templatesApi.getAll().then((res) => setSavedTemplates(res.data)).catch(() => setSavedTemplates([]));
  }, []);

  useEffect(() => {
    emailApi.getSender()
      .then((res) => setSenderEmail(res.data.sender || 'Not configured'))
      .catch(() => setSenderEmail('Unable to load sender address'));
  }, []);

  const getCandidateStatus = (c: Candidate): LetterStatus | 'none' => {
    if (c.emailSent) return 'sent';
    return c.callLetterGenerated ? 'generated' : 'none';
  };

  const filteredCandidates = useMemo(() => {
    return candidates.filter((candidate) =>
      (!positionFilter || candidate.position?.trim() === positionFilter) &&
      (!statusFilter || getCandidateStatus(candidate) === statusFilter)
    );
  }, [candidates, positionFilter, statusFilter]);

  const generatedCount = useMemo(
    () => candidates.filter((c) => {
      const s = getCandidateStatus(c);
      return s === 'generated' || s === 'sent';
    }).length,
    [candidates]
  );

  const positions = [...new Set(candidates
    .map((candidate) => candidate.position?.trim())
    .filter((position): position is string => typeof position === 'string' && position.length > 0 && position.toLowerCase() !== 'position'))];
  const wordTemplates = savedTemplates.filter((item) => item.type === 'WORD');
  const hasSelectedWordTemplate = wordTemplates.some((item) => item.id === selectedTemplateId);

  const handleBulkUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const sheetNames = await getWorkbookSheetNames(file);
      const preferredSheet = sheetNames.find((name) => name.trim().toLowerCase() === 'eligible') || sheetNames[0];
      const headers = await getSheetHeaders(file, preferredSheet);
      const rows = await getSheetRows(file, preferredSheet);
      if (headers.length === 0 || rows.length === 0) throw new Error('The first worksheet has no data rows.');
      const initialMap: Record<string, string | null> = {};
      headers.forEach((h) => { initialMap[h] = getFieldKeyForHeader(h); });
      setMappingHeaders(headers.filter(Boolean));
      setHeaderMap(initialMap);
      setPendingRows(rows);
      setPendingFile(file);
      setWorkbookSheets(sheetNames);
      setSelectedSheetName(preferredSheet);
      setShowMapping(true);
      setUploading(false);
    } catch {
      alert('Failed to read file');
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const [showMapping, setShowMapping] = useState(false);
  const [mappingHeaders, setMappingHeaders] = useState<string[]>([]);
  const [headerMap, setHeaderMap] = useState<Record<string, string | null>>({});
  const [uploadPosition, setUploadPosition] = useState('');
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [workbookSheets, setWorkbookSheets] = useState<string[]>([]);
  const [selectedSheetName, setSelectedSheetName] = useState('');
  const [pendingRows, setPendingRows] = useState<Record<string, any>[]>([]);
  const mappedPreviewRows = useMemo(() => mapRows(pendingRows, headerMap), [pendingRows, headerMap]);
  // Some recruitment workbooks contain continuation rows for qualifications or
  // experience.  They stay visible in the preview, but only numbered rows are
  // candidate records and therefore eligible for import/generation.
  const candidatePreviewRows = useMemo(() => mappedPreviewRows.filter((row) => Boolean(row.applicationNumber)), [mappedPreviewRows]);
  const invalidPreviewRows = useMemo(() => candidatePreviewRows.filter((row) => !row.name), [candidatePreviewRows]);
  const changePreviewSheet = async (sheetName: string) => {
    if (!pendingFile) return;
    const headers = await getSheetHeaders(pendingFile, sheetName);
    const rows = await getSheetRows(pendingFile, sheetName);
    const nextMap: Record<string, string | null> = {};
    headers.forEach((header) => { nextMap[header] = getFieldKeyForHeader(header); });
    setSelectedSheetName(sheetName);
    setMappingHeaders(headers.filter(Boolean));
    setHeaderMap(nextMap);
    setPendingRows(rows);
  };
  const handleRemoveExcelData = async () => {
    const confirmation = window.prompt(
      'This will permanently remove all candidate records imported from Excel (and any manually added candidates), including their generated call-letter status. Type REMOVE to continue.'
    );
    if (confirmation !== 'REMOVE') return;

    setRemovingCandidates(true);
    try {
      const res = await candidatesApi.deleteAll();
      setCandidates([]);
      alert(res.data.message);
    } catch (error: any) {
      alert(`Unable to remove candidate records: ${error?.response?.data?.message || 'Please try again.'}`);
    } finally {
      setRemovingCandidates(false);
    }
  };

  const handleDeletePositionCandidates = async () => {
    const position = positionFilter.trim();
    if (!position || !positionSummary || positionSummaryLoading || removingCandidates) return;

    const confirmation = window.prompt(
      `Permanently delete all ${positionSummary.total} candidate(s) for "${position}"? Type DELETE to continue.`
    );
    if (confirmation !== 'DELETE') return;

    setRemovingCandidates(true);
    try {
      const response = await candidatesApi.deleteByPosition(position);
      setCandidates((current) => current.filter((candidate) => candidate.position?.trim() !== position));
      setPositionFilter('');
      alert(response.data.message);
    } catch (error: any) {
      alert(error?.response?.data?.message || error?.message || 'Unable to delete candidates for this position.');
    } finally {
      setRemovingCandidates(false);
    }
  };

  const confirmMappingAndUpload = async () => {
    if (!pendingFile) {
      alert('No file selected');
      return;
    }
    setUploading(true);
    try {
      if (!['applicationNumber', 'name'].every((field) => Object.values(headerMap).includes(field))) {
        alert('This sheet must contain Registration/Application Number and Applicant/Candidate Name columns.');
        setUploading(false);
        return;
      }
      if (candidatePreviewRows.length === 0) {
        alert('No candidate rows were found. The sheet needs a Registration/Application Number column with at least one number.');
        setUploading(false);
        return;
      }
      if (invalidPreviewRows.length > 0) {
        alert(`${invalidPreviewRows.length} numbered row(s) are missing Candidate Name. Correct the source file before uploading.`);
        setUploading(false);
        return;
      }
      const blob = await remapAndSerialize(pendingFile, headerMap, selectedSheetName);
      const mappedFile = new File([blob], `mapped-${pendingFile.name}`, { type: blob.type });
      const res = await candidatesApi.bulkUpload(mappedFile, uploadPosition);
      const uploadedNumbers = Array.from(new Set<string>(
        (res.data.candidates || [])
          .map((candidate: Candidate) => String(candidate.applicationNumber || '').trim())
          .filter((applicationNumber: string) => applicationNumber.length > 0)
      ));
      setLastUploadedApplicationNumbers(uploadedNumbers);
      alert(res.data.message);
      loadCandidates();
      if (uploadedNumbers.length > 0) {
        setAppNumbersInput(uploadedNumbers.join(', '));
        setBulkGenScope('uploaded');
        await generateForApplications(uploadedNumbers);
      } else {
        alert('The sheet was uploaded but no candidate numbers were returned. No letters were generated.');
      }
    } catch {
      alert('Upload failed. Check browser console (F12).');
    } finally {
      setUploading(false);
      setShowMapping(false);
      setPendingFile(null);
      setPendingRows([]);
      setWorkbookSheets([]);
      setSelectedSheetName('');
      setUploadPosition('');
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const [showBulkGenDialog, setShowBulkGenDialog] = useState(false);
  const [bulkGenScope, setBulkGenScope] = useState<'filtered' | 'uploaded'>('uploaded');
  const [appNumbersInput, setAppNumbersInput] = useState('');
  const [lastUploadedApplicationNumbers, setLastUploadedApplicationNumbers] = useState<string[]>([]);

  const openGenerationDialog = (scope: 'filtered' | 'uploaded', applicationNumbers = '') => {
    setSelectedTemplateId('');
    setBulkGenScope(scope);
    setAppNumbersInput(applicationNumbers);
    setShowBulkGenDialog(true);
  };

  const applySavedTemplate = (id: string) => {
    setSelectedTemplateId(id);
  };

  const generateForApplications = async (appNos: string[]) => {
    if (appNos.length === 0) return;
    const templateId = hasSelectedWordTemplate ? selectedTemplateId : '';
    if (!templateId) {
      alert('Select a saved Word template before generating letters.');
      return;
    }
    setGenerating(true);
    try {
      const res = await lettersApi.generateByApplications(appNos, templateId);
      loadCandidates();
      alert(res.data.message || `Generated ${appNos.length} letters`);
    } catch (err: any) {
      const genericMsg = err?.response?.data?.message || err?.message || 'Generation failed.';
      const detailMsg = err?.response?.data?.error;
      const msg = detailMsg ? `${genericMsg}\n\nDetails: ${detailMsg}` : genericMsg;
      alert(msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleBulkGenerateByFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setGenerating(true);
    try {
      const appNos = await extractApplicationNumbers(file);
      if (appNos.length === 0) {
        alert('Could not find any application numbers in the file. Expected a column named "Application Number" (or similar).');
        setGenerating(false);
        if (bulkGenRef.current) bulkGenRef.current.value = '';
        return;
      }
      setAppNumbersInput(appNos.join(', '));
      setSelectedTemplateId('');
      setBulkGenScope('filtered');
      setPendingFileForGen(file);
      setShowBulkGenDialog(true);
    } catch {
      alert('Failed to read file for application numbers.');
    } finally {
      setGenerating(false);
    }
  };

  const [, setPendingFileForGen] = useState<File | null>(null);

  const runBulkGenerate = async () => {
    let appNos: string[] = [];

    if (bulkGenScope === 'uploaded') {
      appNos = lastUploadedApplicationNumbers;
    } else if (bulkGenScope === 'filtered') {
      const raw = appNumbersInput.split(',').map((s) => s.trim()).filter(Boolean);
      if (raw.length === 0) {
        alert('Enter one or more application numbers (comma-separated)');
        return;
      }
      appNos = raw;
    }

    if (appNos.length === 0) {
      alert('No candidates to generate letters for.');
      return;
    }

    setShowBulkGenDialog(false);
    await generateForApplications(appNos);
    setAppNumbersInput('');
    setPendingFileForGen(null);
    if (bulkGenRef.current) bulkGenRef.current.value = '';
  };

  const [editCandidate, setEditCandidate] = useState<Candidate | null>(null);
  const [editForm, setEditForm] = useState<Partial<Candidate>>({});
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const [deletingCandidateId, setDeletingCandidateId] = useState<string | null>(null);

  const handlePreview = (c: Candidate) => {
    if (!c.callLetterGenerated) {
      if (confirm('No call letter generated yet. Generate one now?')) {
        openGenerationDialog('filtered', c.applicationNumber);
      }
      return;
    }
    void handleDownloadPDF(c, true);
  };

  const handleDownloadPDF = async (c: Candidate, openPreview = false) => {
    if (!c.callLetterGenerated) {
      if (confirm('No call letter generated yet. Generate one now?')) {
        openGenerationDialog('filtered', c.applicationNumber);
      }
      return;
    }
    const previewWindow = openPreview ? window.open('about:blank', '_blank') : null;
    try {
      const res = await lettersApi.downloadCandidatePdf(c.applicationNumber);
      const blob = res.data;
      const url = URL.createObjectURL(blob);
      if (previewWindow) {
        previewWindow.opener = null;
        previewWindow.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = `CallLetter_${c.applicationNumber}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        // Keep the object URL alive while the browser starts the download.
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (err: any) {
      previewWindow?.close();
      const message = err?.response?.data?.message || err?.response?.data?.error || err?.message || 'Unknown error';
      alert(`PDF download failed:\n${message}`);
    }
  };

  const handleDownloadAllCandidatePdfs = async () => {
    if (downloadableCandidates.length === 0 || downloadingAll) return;
    setDownloadingAll(true);
    try {
      const response = await lettersApi.downloadAllCandidatePdfs(
        downloadableCandidates.map((candidate) => candidate.applicationNumber)
      );
      const url = URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'Candidate_Call_Letters.zip';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error: any) {
      let message = error?.response?.data?.message || error?.response?.data?.error || error?.message || 'Unknown error';
      if (error?.response?.data instanceof Blob) {
        try {
          const responseError = JSON.parse(await error.response.data.text());
          message = responseError.message || responseError.error || message;
        } catch {
          // Keep the available generic error if the response is not JSON.
        }
      }
      alert(`Download all call letters failed:\n${message}`);
    } finally {
      setDownloadingAll(false);
    }
  };

  const openEmailDialog = (c: Candidate) => {
    if (!c.callLetterGenerated) {
      if (confirm('No call letter generated yet. Generate one now?')) {
        openGenerationDialog('filtered', c.applicationNumber);
      }
      return;
    }
    if (!c.email) {
      alert('Candidate has no email address.');
      return;
    }
    setSelectedCandidate(c);
    setEmailForm({
      to: c.email,
      subject: 'Call Letter for the Associate Manager (Electrical) at IIM Mumbai',
      text: candidateEmailDraft,
    });
    setSyllabusFiles([]);
    setEmailOpen(true);
  };

  const handleSendEmail = async () => {
    if (!selectedCandidate) return;
    setSending(true);
    try {
      const response = await emailApi.send({
        to: emailForm.to,
        subject: emailForm.subject,
        text: emailForm.text,
        applicationNumber: selectedCandidate.applicationNumber,
        syllabus: syllabusFiles.length > 0 ? syllabusFiles : undefined,
      });
      alert(response.data.message || 'Email accepted by the mail server.');
      setEmailOpen(false);
      loadCandidates();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to send email.';
      alert(msg);
    } finally {
      setSending(false);
    }
  };

  const bulkCandidates = useMemo(
    () => candidates.filter((c) => Boolean(c.email) && c.callLetterGenerated && !c.emailSent),
    [candidates]
  );
  const positionBulkCandidates = useMemo(
    () => bulkCandidates.filter((candidate) => candidate.position?.trim() === positionFilter),
    [bulkCandidates, positionFilter]
  );
  const downloadableCandidates = useMemo(
    () => candidates.filter((candidate) =>
      candidate.callLetterGenerated &&
      (!positionFilter || candidate.position?.trim() === positionFilter)
    ),
    [candidates, positionFilter]
  );
  const allEmailCandidates = useMemo(
    () => candidates.filter((c) => Boolean(c.email) && c.callLetterGenerated),
    [candidates]
  );
  const positionEmailCandidates = useMemo(
    () => allEmailCandidates.filter((candidate) => candidate.position?.trim() === positionFilter),
    [allEmailCandidates, positionFilter]
  );

  const openBulkEmailDialog = (resend = false, position = '') => {
    const targetCandidates = position
      ? resend ? positionEmailCandidates : positionBulkCandidates
      : resend ? allEmailCandidates : bulkCandidates;
    if (targetCandidates.length === 0) {
      alert('No generated candidates with email addresses are available to send.');
      return;
    }

    setResendingAll(resend);
    setResendingPosition(position);
    setBulkEmailForm({
      subject: `Call Letter${position ? ` - ${position}` : ''} at IIM Mumbai`,
      text: candidateEmailDraft,
    });
    setSyllabusFiles([]);
    setBulkEmailOpen(true);
  };

  const handleSendBulkEmail = async () => {
    const targetCandidates = resendingPosition
      ? resendingAll ? positionEmailCandidates : positionBulkCandidates
      : resendingAll ? allEmailCandidates : bulkCandidates;
    if (targetCandidates.length === 0) return;
    setSending(true);
    try {
      const response = await emailApi.sendAll({
        subject: bulkEmailForm.subject,
        text: bulkEmailForm.text,
        applicationNumbers: targetCandidates.map((candidate) => candidate.applicationNumber),
        syllabus: syllabusFiles.length > 0 ? syllabusFiles : undefined,
        resendAll: resendingAll,
      });
      const attachmentMessage = response.data.attachments?.length
        ? `\nAttachments sent to every recipient:\n${response.data.attachments.join('\n')}`
        : '';
      alert(`${response.data.message || `Email sent to ${targetCandidates.length} candidates.`}${attachmentMessage}`);
      setBulkEmailOpen(false);
      loadCandidates();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to send email to all candidates.';
      alert(msg);
    } finally {
      setSending(false);
    }
  };

  const getCandidateId = (c: Candidate): string => {
    return (c as any).id || c._id || '';
  };

  const handleEdit = (c: Candidate) => {
    setEditCandidate(c);
    setEditForm({ ...c });
    setEditError('');
  };

  const handleGenerateOne = (c: Candidate) => {
    openGenerationDialog('filtered', c.applicationNumber);
  };

  const saveEdit = async () => {
    if (!editCandidate || savingEdit) return;
    const id = getCandidateId(editCandidate);
    if (!id) {
      setEditError('This candidate is missing an ID and cannot be updated. Refresh the page and try again.');
      return;
    }
    setSavingEdit(true);
    setEditError('');
    try {
      const response = await candidatesApi.update(id, editForm);
      const updatedCandidate = response.data as Candidate;
      setCandidates((current) => current.map((candidate) =>
        getCandidateId(candidate) === id ? updatedCandidate : candidate
      ));
      alert('Candidate updated successfully.');
      setEditCandidate(null);
    } catch (error: any) {
      setEditError(error?.response?.data?.message || error?.message || 'Candidate could not be updated. Please try again.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteCandidate = async (candidate: Candidate) => {
    const id = getCandidateId(candidate);
    if (!id || deletingCandidateId) return;
    if (!window.confirm(`Delete ${candidate.name} (${candidate.applicationNumber})? This cannot be undone.`)) return;

    setDeletingCandidateId(id);
    try {
      await candidatesApi.delete(id);
      setCandidates((current) => current.filter((item) => getCandidateId(item) !== id));
    } catch (error: any) {
      alert(error?.response?.data?.message || error?.message || 'Failed to delete candidate.');
    } finally {
      setDeletingCandidateId(null);
    }
  };

  const StatusBadge = ({ status }: { status: LetterStatus | 'none' }) => {
    const styles: Record<string, string> = {
      none: 'bg-gray-100 text-gray-600 border-gray-300',
      draft: 'bg-yellow-50 text-yellow-700 border-yellow-300',
      generated: 'bg-green-50 text-green-700 border-green-300',
      sent: 'bg-blue-50 text-blue-700 border-blue-300',
    };
    const label: Record<string, string> = {
      none: '⬚ Not Generated',
      draft: '📝 Draft',
      generated: '✅ Generated',
      sent: '📧 Sent',
    };
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-medium ${styles[status]}`}>
        {label[status]}
      </span>
    );
  };

  const notGenCount = candidates.filter((c) => getCandidateStatus(c) === 'none').length;
  const totalCandidateCount = positionFilter ? positionSummary?.total : candidates.length;
  const generatedLetterCount = positionFilter ? positionSummary?.generatedLetters : generatedCount;
  const pendingCandidateCount = positionFilter ? positionSummary?.pending : notGenCount;

  return (
    <div className="p-6 h-full overflow-y-auto">
      <div className="border border-gray-200 rounded-lg bg-white shadow-sm">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-gray-50">
          <h2 className="text-xl font-semibold text-gray-900">Candidate Database</h2>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={handleBulkUpload}
            />
            <input
              ref={bulkGenRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={handleBulkGenerateByFile}
            />
            <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading || generating} className="gap-2">
              <Upload className="h-4 w-4" />
              Upload Excel
            </Button>
            <Button
              variant="destructive"
              onClick={handleRemoveExcelData}
              disabled={uploading || generating || removingCandidates || candidates.length === 0}
              className="gap-2"
            >
              <Trash2 className="h-4 w-4" />
              {removingCandidates ? 'Removing...' : 'Remove Excel Data'}
            </Button>
            <Button
              variant="outline"
              onClick={() => bulkGenRef.current?.click()}
              disabled={uploading || generating}
              className="gap-2"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Generate from Excel
            </Button>
            <Button
              variant="outline"
              onClick={handleDownloadAllCandidatePdfs}
              disabled={uploading || generating || downloadingAll || downloadableCandidates.length === 0}
              className="gap-2"
            >
              {downloadingAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {downloadingAll ? 'Preparing PDFs...' : `Download All PDFs (${downloadableCandidates.length})`}
            </Button>
            <Button
              variant="outline"
              onClick={() => positionFilter
                ? openBulkEmailDialog(positionBulkCandidates.length === 0, positionFilter)
                : openBulkEmailDialog(false)}
              disabled={uploading || generating || (positionFilter ? positionEmailCandidates.length : bulkCandidates.length) === 0}
              className="gap-2"
            >
              <Mail className="h-4 w-4" />
              {positionFilter
                ? positionBulkCandidates.length > 0
                  ? `Email All for Position (${positionBulkCandidates.length})`
                  : `Resend All Email for Position (${positionEmailCandidates.length})`
                : `Email All (${bulkCandidates.length})`}
            </Button>
            <Button
              onClick={() => openGenerationDialog('uploaded')}
              disabled={uploading || generating || lastUploadedApplicationNumbers.length === 0}
              className="gap-2"
            >
              <Sparkles className="h-4 w-4" />
              Generate Uploaded Excel ({lastUploadedApplicationNumbers.length})
            </Button>
          </div>
        </div>

        <div className="px-6 py-3 border-b border-gray-200 bg-gray-50/70">
          <div className="flex gap-3 flex-wrap items-center">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
              <Input
                placeholder="Search Candidate..."
                className="pl-9 bg-white"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="relative w-44">
              <select
                className={`h-10 w-full rounded-md border border-gray-300 bg-white pl-3 pr-10 text-sm appearance-none cursor-pointer hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-200 ${positionFilter ? 'text-gray-900' : 'text-transparent'}`}
                value={positionFilter}
                onChange={(e) => setPositionFilter(e.target.value)}
              >
                <option value="" hidden />
                {positions.map((p) => (
                  <option key={p} value={p} className="text-gray-900">{p}</option>
                ))}
              </select>
              {!positionFilter && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-base text-gray-700 pointer-events-none">Position</span>}
              <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
            </div>

            <div className="relative">
              <select
                className="h-10 rounded-md border border-gray-300 bg-white pl-3 pr-10 text-sm appearance-none cursor-pointer hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-200"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">Status</option>
                <option value="none">Not Generated</option>
                <option value="draft">Draft</option>
                <option value="generated">Generated</option>
                <option value="sent">Sent</option>
              </select>
              <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
            </div>

          </div>
        </div>

        <div className="px-6 py-3 border-b border-gray-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-8 text-sm">
              {positionFilter && (
                <div className="flex items-center gap-2">
                  <span className="text-gray-500">Position:</span>
                  <span className="font-semibold text-gray-900">{positionFilter}</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <span className="text-gray-500">Total Candidates:</span>
                <span className="font-semibold text-gray-900">
                  {positionFilter && positionSummaryLoading ? '…' : totalCandidateCount ?? '—'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-gray-500">Generated Letters:</span>
                <span className="font-semibold text-green-700">
                  {positionFilter && positionSummaryLoading ? '…' : generatedLetterCount ?? '—'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-gray-500">Pending:</span>
                <span className="font-semibold text-amber-700">
                  {positionFilter && positionSummaryLoading ? '…' : pendingCandidateCount ?? '—'}
                </span>
              </div>
            </div>
            {positionFilter && (
              <Button
                variant="destructive"
                size="sm"
                onClick={handleDeletePositionCandidates}
                disabled={!positionSummary || positionSummaryLoading || removingCandidates || positionSummary.total === 0}
                className="gap-2"
              >
                {removingCandidates ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                {removingCandidates ? 'Deleting…' : `Delete all for this position (${positionSummary?.total ?? '…'})`}
              </Button>
            )}
          </div>
          {positionFilter && positionSummaryError && (
            <p className="mt-2 text-sm text-destructive" role="alert">{positionSummaryError}</p>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50 text-gray-700">
                <th className="text-left px-6 py-3 font-semibold">Application</th>
                <th className="text-left px-6 py-3 font-semibold">Candidate</th>
                <th className="text-left px-6 py-3 font-semibold">Email</th>
                <th className="text-left px-6 py-3 font-semibold">Position</th>
                <th className="text-left px-6 py-3 font-semibold">Email Sent</th>
                <th className="text-left px-6 py-3 font-semibold">Status</th>
                <th className="text-left px-6 py-3 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredCandidates.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-gray-500">
                    {candidates.length === 0 ? (
                      <>
                        No candidates yet. Upload an Excel file with columns: Application Number,
                        Candidate Name, Email, Mobile, Position
                      </>
                    ) : (
                      'No candidates match your filters.'
                    )}
                  </td>
                </tr>
              ) : (
                filteredCandidates.map((c) => {
                  const status = getCandidateStatus(c);
                  const notGen = status === 'none' || status === 'draft';
                  return (
                    <tr
                      key={getCandidateId(c) || c.applicationNumber}
                      className="border-b border-gray-100 hover:bg-gray-50 transition-colors"
                    >
                      <td className="px-6 py-3 font-mono text-gray-900">{c.applicationNumber}</td>
                      <td className="px-6 py-3 text-gray-900">{c.name}</td>
                      <td className="px-6 py-3 text-gray-700">{c.email || 'Not provided'}</td>
                      <td className="px-6 py-3 text-gray-700">{c.position}</td>
                      <td className="px-6 py-3">
                        <span className={c.emailSent || status === 'sent' ? 'text-green-700 font-medium' : 'text-gray-500'}>
                          {c.emailSent || status === 'sent' ? 'Sent' : 'Not sent'}
                        </span>
                      </td>
                      <td className="px-6 py-3">
                        <StatusBadge status={status} />
                      </td>
                      <td className="px-6 py-3">
                        <div className="flex items-center gap-1 flex-wrap">
                          {notGen ? (
                            <Button
                              size="sm"
                              className="h-8 px-2 text-xs gap-1"
                              onClick={() => handleGenerateOne(c)}
                              disabled={generating}
                            >
                              {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                              Generate
                            </Button>
                          ) : null}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2 text-xs gap-1 text-gray-600 hover:text-blue-700 hover:bg-blue-50"
                            onClick={() => handlePreview(c)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Preview
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2 text-xs gap-1 text-gray-600 hover:text-red-700 hover:bg-red-50"
                            onClick={() => handleDownloadPDF(c)}
                          >
                            <FileDown className="h-3.5 w-3.5" />
                            PDF
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2 text-xs gap-1 text-gray-600 hover:text-green-700 hover:bg-green-50"
                            onClick={() => openEmailDialog(c)}
                          >
                            <Mail className="h-3.5 w-3.5" />
                            Send Call Letter
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2 text-xs gap-1 text-gray-600 hover:text-amber-700 hover:bg-amber-50"
                            onClick={() => handleEdit(c)}
                          >
                            <Edit className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2 text-xs gap-1 text-gray-600 hover:text-red-700 hover:bg-red-50"
                            onClick={() => handleDeleteCandidate(c)}
                            disabled={deletingCandidateId !== null}
                          >
                            {deletingCandidateId === getCandidateId(c)
                              ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              : <Trash2 className="h-3.5 w-3.5" />}
                            Delete
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog open={showBulkGenDialog} onOpenChange={(open) => { if (!open && !generating) setShowBulkGenDialog(false); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Generate Call Letters</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="rounded-md bg-blue-50 border border-blue-200 p-3 text-sm text-blue-800">
              {bulkGenScope === 'uploaded' && <p>Will generate for <strong>exactly {lastUploadedApplicationNumbers.length} candidates from the Excel file just uploaded</strong>.</p>}
              {bulkGenScope === 'filtered' && (
                <div className="space-y-2">
                  <p>Enter application numbers (comma-separated), e.g. <code>IIMM-001, IIMM-002, IIMM-003</code></p>
                  <Input
                    placeholder="App#1, App#2, App#3, ..."
                    value={appNumbersInput}
                    onChange={(e) => setAppNumbersInput(e.target.value)}
                    className="font-mono text-xs"
                  />
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label className="text-sm font-medium">Generation Scope</Label>
              <div className="flex gap-2 flex-wrap">
                <Button
                  variant={bulkGenScope === 'uploaded' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setBulkGenScope('uploaded')}
                  disabled={generating || lastUploadedApplicationNumbers.length === 0}
                >
                  Last Uploaded Excel ({lastUploadedApplicationNumbers.length})
                </Button>
                <Button
                  variant={bulkGenScope === 'filtered' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setBulkGenScope('filtered')}
                  disabled={generating}
                >
                  By App# List
                </Button>
              </div>
            </div>

            <div className="border-t pt-4 space-y-3">
              <h3 className="font-semibold text-sm">Call Letter Template</h3>
              {wordTemplates.length > 0 && (
                <div>
                  <Label className="text-xs">Selected Saved Template</Label>
                  <select className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm" value={selectedTemplateId} onChange={(e) => applySavedTemplate(e.target.value)}>
                    <option value="">Select a saved Word template</option>
                    {wordTemplates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </div>
              )}
              {wordTemplates.length === 0 && <p className="text-sm text-destructive">Save a Word template before generating call letters.</p>}
              <div className="flex items-center justify-between pt-2 border-t">
                <span className="text-sm font-medium">
                  Candidates:{' '}
                  <span className="text-lg font-bold text-primary">
                    {bulkGenScope === 'uploaded'
                      ? lastUploadedApplicationNumbers.length
                      : appNumbersInput.split(',').map((s) => s.trim()).filter(Boolean).length}
                  </span>
                </span>
              </div>
              <p className="text-sm text-muted-foreground">Each letter will be generated from the selected saved Word template using candidate data from the database. Template layout, formatting, and fixed content are preserved exactly from the selected Word file.</p>
            </div>
          </div>

          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => setShowBulkGenDialog(false)} disabled={generating}>
              Cancel
            </Button>
            <Button onClick={runBulkGenerate} disabled={generating || !hasSelectedWordTemplate} className="gap-2">
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {generating ? 'Generating...' : 'Generate Letters'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showMapping} onOpenChange={(open) => { if (!open && !uploading) { setShowMapping(false); setPendingRows([]); } }}>
        <DialogContent className="max-w-6xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Excel Sheet Preview</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
              <p className="font-medium">{pendingRows.length} row(s) found in the uploaded worksheet.</p>
              <p className="mt-1">This is your Excel sheet exactly as uploaded. Only rows with a Registration/Application Number are imported and used to generate call letters. Blank continuation rows stay visible but are ignored.</p>
            </div>
            <div className="max-w-md space-y-1.5">
              <Label htmlFor="upload-position">Position for this upload (optional)</Label>
              <Input
                id="upload-position"
                list="candidate-position-options"
                value={uploadPosition}
                onChange={(event) => setUploadPosition(event.target.value)}
                placeholder="Enter or choose a position"
                disabled={uploading}
              />
              <datalist id="candidate-position-options">
                {[...new Set([
                  ...positions,
                  ...savedTemplates.map((template) => template.position).filter((value): value is string => typeof value === 'string' && Boolean(value.trim())),
                ])].map((value) => <option key={value} value={value} />)}
              </datalist>
              <p className="text-xs text-muted-foreground">If set, this position is saved for every candidate in this upload. Leave blank to use positions from the Excel sheet.</p>
            </div>
            {workbookSheets.length > 1 && (
              <div className="flex items-center gap-3">
                <Label className="whitespace-nowrap">Worksheet to preview</Label>
                <select className="h-10 min-w-64 rounded-md border border-input bg-background px-3 text-sm" value={selectedSheetName} onChange={(event) => changePreviewSheet(event.target.value)} disabled={uploading}>
                  {workbookSheets.map((sheetName) => <option key={sheetName} value={sheetName}>{sheetName}</option>)}
                </select>
              </div>
            )}
            <p className="text-sm text-muted-foreground">{candidatePreviewRows.length} candidate row(s) will be imported and used for call-letter generation.</p>
            {invalidPreviewRows.length > 0 && <p className="text-sm text-destructive">{invalidPreviewRows.length} numbered candidate row(s) are missing Candidate Name and cannot be uploaded.</p>}
            <div className="rounded-md border overflow-auto max-h-72">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted"><tr>{mappingHeaders.map((header) => <th className="text-left whitespace-nowrap px-3 py-2 font-medium" key={header}>{header}</th>)}</tr></thead>
                <tbody>{pendingRows.slice(0, 50).map((row, index) => <tr key={index} className="border-t">{mappingHeaders.map((header) => <td className="whitespace-nowrap px-3 py-2" key={header}>{String(row[header] ?? '') || '—'}</td>)}</tr>)}</tbody>
              </table>
            </div>
            {pendingRows.length > 50 && <p className="text-xs text-muted-foreground">Showing the first 50 of {pendingRows.length} rows.</p>}
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => { setShowMapping(false); setPendingFile(null); setPendingRows([]); setWorkbookSheets([]); setSelectedSheetName(''); }} disabled={uploading}>
              Cancel
            </Button>
            <Button disabled={uploading || candidatePreviewRows.length === 0 || invalidPreviewRows.length > 0 || !['applicationNumber', 'name'].every((field) => Object.values(headerMap).includes(field))} onClick={() => confirmMappingAndUpload()}>
              {uploading ? 'Uploading...' : `Upload & Generate ${candidatePreviewRows.length} Call Letter${candidatePreviewRows.length === 1 ? '' : 's'}`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editCandidate} onOpenChange={(open) => { if (!open && !savingEdit) setEditCandidate(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Candidate - {editCandidate?.applicationNumber}</DialogTitle>
          </DialogHeader>
          {editCandidate && (
            <div className="space-y-3">
              <div>
                <Label className="text-sm font-medium text-gray-700 block mb-1">Application Number</Label>
                <Input
                  value={editForm.applicationNumber ?? ''}
                  onChange={(e) => setEditForm({ ...editForm, applicationNumber: e.target.value })}
                  disabled={savingEdit}
                />
              </div>
              <div>
                <Label className="text-sm font-medium text-gray-700 block mb-1">Name</Label>
                <Input
                  value={editForm.name ?? ''}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  disabled={savingEdit}
                />
              </div>
              <div>
                <Label className="text-sm font-medium text-gray-700 block mb-1">Email</Label>
                <Input
                  type="email"
                  value={editForm.email ?? ''}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                  disabled={savingEdit}
                />
              </div>
              <div>
                <Label className="text-sm font-medium text-gray-700 block mb-1">Mobile</Label>
                <Input
                  value={editForm.mobile ?? ''}
                  onChange={(e) => setEditForm({ ...editForm, mobile: e.target.value })}
                  disabled={savingEdit}
                />
              </div>
              <div>
                <Label className="text-sm font-medium text-gray-700 block mb-1">Position</Label>
                <Input
                  value={editForm.position ?? ''}
                  onChange={(e) => setEditForm({ ...editForm, position: e.target.value })}
                  disabled={savingEdit}
                />
              </div>
            </div>
          )}
          {editError && <p className="mt-3 text-sm text-destructive" role="alert">{editError}</p>}
          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => setEditCandidate(null)} disabled={savingEdit}>Cancel</Button>
            <Button onClick={saveEdit} disabled={savingEdit}>{savingEdit ? 'Saving...' : 'Save'}</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkEmailOpen} onOpenChange={(v) => { if (!v && !sending) setBulkEmailOpen(false); }}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{resendingPosition ? `Send Call Letters - ${resendingPosition}` : resendingAll ? 'Send Call Letters to All Candidates' : 'Send Call Letters to All Candidates'}</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
              Sending from: <span className="font-medium text-gray-900">{senderEmail}</span>
            </div>
            {resendingPosition ? (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Each candidate for {resendingPosition} will receive their own generated call letter PDF with this email ({positionEmailCandidates.length} recipient{positionEmailCandidates.length === 1 ? '' : 's'}).
              </div>
            ) : resendingAll ? (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                This will send call letters to all {allEmailCandidates.length} generated candidate{allEmailCandidates.length === 1 ? '' : 's'} with an email address, including candidates previously marked as sent.
              </div>
            ) : (
              <div className="rounded-md border border-blue-100 bg-blue-50 px-3 py-2 text-sm text-blue-800">
                {bulkCandidates.length} generated candidate{bulkCandidates.length === 1 ? '' : 's'} will receive this email.
              </div>
            )}

            <div className="space-y-2">
              <Label>Subject</Label>
              <Input value={bulkEmailForm.subject} onChange={(e) => setBulkEmailForm({ ...bulkEmailForm, subject: e.target.value })} />
            </div>

            <div className="space-y-2">
              <Label>Message</Label>
              <textarea
                className="w-full min-h-72 resize-y rounded-md border border-gray-300 p-2 text-sm"
                value={bulkEmailForm.text}
                onChange={(e) => setBulkEmailForm({ ...bulkEmailForm, text: e.target.value })}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Label>Attach Documents (Optional)</Label>
              <input
                ref={bulkSyllabusInputRef}
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.currentTarget.files || []);
                  if (files.length > 0) setSyllabusFiles((prev) => [...prev, ...files]);
                  if (bulkSyllabusInputRef.current) bulkSyllabusInputRef.current.value = '';
                }}
              />
              <Button type="button" variant="outline" onClick={() => bulkSyllabusInputRef.current?.click()}>
                {syllabusFiles.length === 0 ? 'Choose Files' : 'Add More'}
              </Button>
              {syllabusFiles.map((file, index) => (
                <div key={`${file.name}-${file.lastModified}-${index}`} className="flex max-w-full items-center gap-1 rounded-md border border-green-200 bg-green-50 px-2 py-1 text-sm">
                  <Paperclip className="h-3.5 w-3.5 shrink-0 text-green-700" />
                  <span className="max-w-48 truncate" title={file.name}>{file.name}</span>
                  <button
                    type="button"
                    className="ml-1 rounded p-1 text-muted-foreground hover:bg-green-100 hover:text-foreground"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => setSyllabusFiles((current) => current.filter((_item, itemIndex) => itemIndex !== index))}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <span className="text-xs text-muted-foreground">PDF or DOCX, up to 10 files</span>
            </div>

            <EmailPreview subject={bulkEmailForm.subject} text={bulkEmailForm.text} />
            <div className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-900">
              Call letter attachment: each recipient automatically gets their own generated PDF. Any files you add above are extra shared attachments.
            </div>
            <details className="rounded-md border px-3 py-2 text-sm">
              <summary className="cursor-pointer font-medium">Recipients ({(resendingPosition ? positionEmailCandidates : resendingAll ? allEmailCandidates : bulkCandidates).length})</summary>
              <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto text-muted-foreground">
                {(resendingPosition ? positionEmailCandidates : resendingAll ? allEmailCandidates : bulkCandidates).map((candidate) => (
                  <li key={candidate.applicationNumber}>{candidate.name || 'Candidate'} &lt;{candidate.email}&gt;</li>
                ))}
              </ul>
            </details>

            <div className="sticky bottom-0 flex justify-end gap-2 border-t border-gray-200 bg-background pt-3">
              <Button variant="outline" onClick={() => setBulkEmailOpen(false)} disabled={sending}>Cancel</Button>
              <Button onClick={handleSendBulkEmail} disabled={sending || !bulkEmailForm.text.trim()}>
                {sending ? 'Sending...' : resendingPosition ? 'Send Call Letters' : resendingAll ? 'Send Call Letters to All' : 'Send Call Letters to All'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={emailOpen} onOpenChange={(v) => { if (!v && !sending) setEmailOpen(false); }}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Send Call Letter Email</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
              Sending from: <span className="font-medium text-gray-900">{senderEmail}</span>
            </div>
            <div className="rounded-md border border-blue-100 bg-blue-50 px-3 py-2 text-sm text-blue-900">
              Preview recipient: <span className="font-medium">{selectedCandidate?.name || 'Candidate'} &lt;{emailForm.to}&gt;</span>
            </div>
            <div className="space-y-2">
              <Label>To</Label>
              <Input value={emailForm.to} onChange={(e) => setEmailForm({ ...emailForm, to: e.target.value })} />
            </div>

            <div className="space-y-2">
              <Label>Subject</Label>
              <Input value={emailForm.subject} onChange={(e) => setEmailForm({ ...emailForm, subject: e.target.value })} />
            </div>

            <div className="space-y-2">
              <Label>Message</Label>
              <textarea
                className="w-full min-h-72 resize-y rounded-md border border-gray-300 p-2 text-sm"
                value={emailForm.text}
                onChange={(e) => setEmailForm({ ...emailForm, text: e.target.value })}
              />
            </div>

            <EmailPreview subject={emailForm.subject} text={emailForm.text} />

            <div className="space-y-2">
              <Label>Attach Documents (Optional)</Label>
              <input
                ref={syllabusInputRef}
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = e.target.files;
                  if (files && files.length > 0) {
                    const newFiles: File[] = [];
                    for (let i = 0; i < files.length; i++) {
                      const file = files[i];
                      console.log('[EmailDialog] Selected file:', file.name, file.type, file.size);
                      newFiles.push(file);
                    }
                    setSyllabusFiles((prev) => [...prev, ...newFiles]);
                  }
                  if (syllabusInputRef.current) syllabusInputRef.current.value = '';
                }}
              />
              {syllabusFiles.length === 0 ? (
                <Button type="button" variant="outline" onClick={() => syllabusInputRef.current?.click()}>
                  Choose Files
                </Button>
              ) : (
                <>
                  <AttachmentList files={syllabusFiles} onRemove={(index) => setSyllabusFiles((prev) => prev.filter((_, i) => i !== index))} />
                  <Button type="button" variant="outline" size="sm" onClick={() => syllabusInputRef.current?.click()}>
                    Add More
                  </Button>
                </>
              )}
            </div>

            <div className="sticky bottom-0 flex justify-end gap-2 border-t border-gray-200 bg-background pt-3">
              <Button variant="outline" onClick={() => setEmailOpen(false)} disabled={sending}>
                Cancel
              </Button>
              <Button onClick={handleSendEmail} disabled={sending || !emailForm.to || !emailForm.text.trim()}>
                {sending ? 'Sending...' : 'Send Call Letter'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
