import { useEffect, useState, useRef, useMemo } from 'react';
import { Upload, Search, FileText, Mail, Edit, Eye, FileDown, ChevronDown, Filter, FileSpreadsheet, Sparkles, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { candidatesApi, lettersApi, emailApi } from '@/lib/api';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogClose } from '@/components/ui/dialog';
import { getSheetHeaders, remapAndSerialize, TARGET_FIELDS } from '@/lib/excel';
import type { Candidate, CallLetterData, LetterStatus } from '@/types';
import { Label } from '@/components/ui/label';

interface TemplateConfig {
  position: string;
  advertisementNumber: string;
  advertisementDate: string;
  invitationDate: string;
  invitationDay: string;
  reportingTime: string;
  venue: string;
  reportingLocation: string;
  officerName: string;
  officerDesignation: string;
  attendanceDeadline: string;
  selectionProcess: string;
  requiredDocuments: string;
}

const DEFAULT_TEMPLATE: TemplateConfig = {
  position: 'Junior Assistant (Admin)',
  advertisementNumber: 'Admn/Rectt/2026/15',
  advertisementDate: '27 May 2026',
  invitationDate: '15 August 2026',
  invitationDay: 'Saturday',
  reportingTime: '09:00 AM',
  venue: 'Syndicate-03 (2nd Floor, Admin Building)',
  reportingLocation: 'IIM Mumbai',
  officerName: 'Dr. R.K. Sharma',
  officerDesignation: 'Registrar',
  attendanceDeadline: '30th July 2026',
  selectionProcess: 'Written Test, Computer Based Skill Test, Viva',
  requiredDocuments: 'Marksheet, Degree Certificate, Identity Proof, Address Proof, Recent Photographs',
};

export function CandidatesPage() {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [letters, setLetters] = useState<CallLetterData[]>([]);
  const [search, setSearch] = useState('');
  const [positionFilter, setPositionFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const bulkGenRef = useRef<HTMLInputElement>(null);

  const loadCandidates = () => {
    const params: Record<string, string> = {};
    if (search) params.search = search;
    if (positionFilter) params.position = positionFilter;
    candidatesApi
      .getAll(params)
      .then((res) => setCandidates(res.data))
      .catch(() => setCandidates([]));
  };

  const loadLetters = () => {
    lettersApi
      .getAll()
      .then((res) => setLetters(res.data))
      .catch(() => setLetters([]));
  };

  useEffect(() => {
    loadCandidates();
    loadLetters();
  }, [search, positionFilter]);

  const letterByApp = useMemo(() => {
    const map = new Map<string, CallLetterData>();
    letters.forEach((l) => {
      if (l.applicationNumber) map.set(l.applicationNumber, l);
    });
    return map;
  }, [letters]);

  const getCandidateStatus = (c: Candidate): LetterStatus | 'none' => {
    const l = letterByApp.get(c.applicationNumber);
    return l?.status ?? 'none';
  };

  const filteredCandidates = useMemo(() => {
    if (!statusFilter) return candidates;
    return candidates.filter((c) => getCandidateStatus(c) === statusFilter);
  }, [candidates, statusFilter, letterByApp]);

  const generatedCount = useMemo(
    () => candidates.filter((c) => {
      const s = getCandidateStatus(c);
      return s === 'generated' || s === 'sent';
    }).length,
    [candidates, letterByApp]
  );

  const positions = [...new Set(candidates.map((c) => c.position).filter(Boolean))];

  const handleBulkUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const headers = await getSheetHeaders(file);
      const initialMap: Record<string, string | null> = {};
      headers.forEach((h) => {
        const found = TARGET_FIELDS.find(
          (t) => t.label.toLowerCase().includes(h.toLowerCase()) || h.toLowerCase().includes(t.key.toLowerCase())
        );
        initialMap[h] = found ? found.key : null;
      });
      setMappingHeaders(headers);
      setHeaderMap(initialMap);
      setPendingFile(file);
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
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  const confirmMappingAndUpload = async () => {
    if (!pendingFile) {
      alert('No file selected');
      return;
    }
    setUploading(true);
    try {
      const blob = await remapAndSerialize(pendingFile, headerMap);
      const mappedFile = new File([blob], `mapped-${pendingFile.name}`, { type: blob.type });
      const res = await candidatesApi.bulkUpload(mappedFile);
      alert(res.data.message);
      loadCandidates();
    } catch {
      alert('Upload failed. Check browser console (F12).');
    } finally {
      setUploading(false);
      setShowMapping(false);
      setPendingFile(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const [showBulkGenDialog, setShowBulkGenDialog] = useState(false);
  const [bulkGenScope, setBulkGenScope] = useState<'all' | 'notGenerated' | 'filtered'>('notGenerated');
  const [appNumbersInput, setAppNumbersInput] = useState('');
  const [template, setTemplate] = useState<TemplateConfig>(DEFAULT_TEMPLATE);

  const buildTemplateObject = (cfg: TemplateConfig, overridePosition?: string) => ({
    position: overridePosition || cfg.position,
    advertisementNumber: cfg.advertisementNumber,
    advertisementDate: cfg.advertisementDate,
    invitationDate: cfg.invitationDate,
    invitationDay: cfg.invitationDay,
    reportingTime: cfg.reportingTime,
    venue: cfg.venue,
    reportingLocation: cfg.reportingLocation,
    officerName: cfg.officerName,
    officerDesignation: cfg.officerDesignation,
    selectionProcess: cfg.selectionProcess.split(',').map((s) => s.trim()).filter(Boolean),
    requiredDocuments: cfg.requiredDocuments.split(',').map((s) => s.trim()).filter(Boolean),
    clauseToggles: {},
  });

  const generateForApplications = async (appNos: string[], cfg: TemplateConfig) => {
    if (appNos.length === 0) return;
    setGenerating(true);
    try {
      const templateObj: any = {
        position: cfg.position,
        advertisementNumber: cfg.advertisementNumber,
        advertisementDate: cfg.advertisementDate,
        invitationDate: cfg.invitationDate,
        invitationDay: cfg.invitationDay,
        reportingTime: cfg.reportingTime,
        venue: cfg.venue,
        reportingLocation: cfg.reportingLocation,
        officerName: cfg.officerName,
        officerDesignation: cfg.officerDesignation,
        attendanceDeadline: cfg.attendanceDeadline,
        email: 'career.support@iimmumbai.ac.in',
        selectionProcess: cfg.selectionProcess.split(',').map((s) => s.trim()).filter(Boolean),
        requiredDocuments: cfg.requiredDocuments.split(',').map((s) => s.trim()).filter(Boolean),
        clauseToggles: {},
      };
      const res = await lettersApi.generateByApplications(appNos, templateObj);
      alert(res.data.message || `Generated ${appNos.length} letters`);
      loadLetters();
      loadCandidates();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Generation failed.';
      alert(msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleBulkGenerateByFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkGenScope('filtered');
    setShowBulkGenDialog(true);
    setPendingFileForGen(file);
  };

  const [pendingFileForGen, setPendingFileForGen] = useState<File | null>(null);

  const runBulkGenerate = async () => {
    let appNos: string[] = [];

    if (bulkGenScope === 'all') {
      appNos = candidates.map((c) => c.applicationNumber);
    } else if (bulkGenScope === 'notGenerated') {
      appNos = candidates
        .filter((c) => getCandidateStatus(c) === 'none' || getCandidateStatus(c) === 'draft')
        .map((c) => c.applicationNumber);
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

    if (!confirm(`Generate call letters for ${appNos.length} candidate(s)?`)) return;
    setShowBulkGenDialog(false);
    await generateForApplications(appNos, template);
    setAppNumbersInput('');
    setPendingFileForGen(null);
    if (bulkGenRef.current) bulkGenRef.current.value = '';
  };

  const [previewLetter, setPreviewLetter] = useState<CallLetterData | null>(null);
  const [editCandidate, setEditCandidate] = useState<Candidate | null>(null);
  const [editForm, setEditForm] = useState<Partial<Candidate>>({});

  const handlePreview = (c: Candidate) => {
    const letter = letterByApp.get(c.applicationNumber);
    if (!letter) {
      if (confirm('No call letter generated yet. Generate one now?')) {
        setShowBulkGenDialog(true);
        setBulkGenScope('filtered');
        setAppNumbersInput(c.applicationNumber);
      }
      return;
    }
    setPreviewLetter(letter);
  };

  const getLetterId = (l: CallLetterData): string => {
    return (l as any).id || l._id || '';
  };

  const handleDownloadPDF = async (c: Candidate) => {
    const letter = letterByApp.get(c.applicationNumber);
    if (!letter) {
      if (confirm('No call letter generated yet. Generate one now?')) {
        setShowBulkGenDialog(true);
        setBulkGenScope('filtered');
        setAppNumbersInput(c.applicationNumber);
      }
      return;
    }
    const letterId = getLetterId(letter);
    if (!letterId) {
      alert('Letter ID not found.');
      return;
    }
    try {
      const res = await fetch(`/api/letters/${letterId}/pdf`, {
        headers: {
          Authorization: `Bearer ${localStorage.getItem('token')}`,
        },
      });
      if (!res.ok) {
        let detail = '';
        try {
          const errJson = await res.json();
          detail = errJson?.error || errJson?.message || `HTTP ${res.status}`;
        } catch {
          detail = `HTTP ${res.status}`;
        }
        throw new Error(detail);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `CallLetter_${c.applicationNumber}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      alert(`PDF download failed:\n${err.message || 'Unknown error'}`);
    }
  };

  const handleEmail = async (c: Candidate) => {
    const letter = letterByApp.get(c.applicationNumber);
    if (!letter) {
      if (confirm('No call letter generated yet. Generate one now?')) {
        setShowBulkGenDialog(true);
        setBulkGenScope('filtered');
        setAppNumbersInput(c.applicationNumber);
      }
      return;
    }
    const letterId = getLetterId(letter);
    if (!c.email) {
      alert('Candidate has no email address.');
      return;
    }
    if (!confirm(`Send call letter email to ${c.email}?`)) return;
    try {
      let pdfBase64 = '';
      try {
        const res = await fetch(`/api/letters/${letterId}/pdf`, {
          headers: {
            Authorization: `Bearer ${localStorage.getItem('token')}`,
          },
        });
        if (res.ok) {
          const blob = await res.blob();
          const reader = new FileReader();
          pdfBase64 = await new Promise((resolve) => {
            reader.onloadend = () => resolve((reader.result as string).split(',')[1] || '');
            reader.readAsDataURL(blob);
          });
        }
      } catch {}
      await emailApi.send({
        to: c.email,
        subject: `Call Letter - ${c.applicationNumber} - ${c.position}`,
        html: `<p>Dear ${c.name},</p><p>Please find attached your call letter for the position of ${c.position}.</p><p>Application Number: ${c.applicationNumber}</p><p>Regards,<br/>HR Team</p>`,
        pdfBase64,
      });
      alert('Email sent successfully!');
      loadLetters();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to send email.';
      alert(msg);
    }
  };

  const getCandidateId = (c: Candidate): string => {
    return (c as any).id || c._id || '';
  };

  const handleEdit = (c: Candidate) => {
    setEditCandidate(c);
    setEditForm({ ...c });
  };

  const handleGenerateOne = (c: Candidate) => {
    setShowBulkGenDialog(true);
    setBulkGenScope('filtered');
    setAppNumbersInput(c.applicationNumber);
  };

  const saveEdit = async () => {
    if (!editCandidate) return;
    const id = getCandidateId(editCandidate);
    if (!id) return;
    try {
      await candidatesApi.update(id, editForm);
      alert('Candidate updated successfully.');
      setEditCandidate(null);
      loadCandidates();
    } catch {
      alert('Update failed.');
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
              variant="outline"
              onClick={() => { setShowBulkGenDialog(true); setBulkGenScope('filtered'); setAppNumbersInput(''); }}
              disabled={uploading || generating}
              className="gap-2"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Bulk PDF Generate
            </Button>
            <Button
              onClick={() => { setShowBulkGenDialog(true); setBulkGenScope('notGenerated'); }}
              disabled={uploading || generating || notGenCount === 0}
              className="gap-2"
            >
              <Sparkles className="h-4 w-4" />
              Generate All ({notGenCount})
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

            <div className="relative">
              <select
                className="h-10 rounded-md border border-gray-300 bg-white pl-3 pr-10 text-sm appearance-none cursor-pointer hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-200"
                value={positionFilter}
                onChange={(e) => setPositionFilter(e.target.value)}
              >
                <option value="">Position</option>
                {positions.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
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

            <div className="flex items-center gap-2 ml-auto">
              <Input
                placeholder="App# or comma-separated list"
                value={appNumbersInput}
                onChange={(e) => setAppNumbersInput(e.target.value)}
                className="min-w-[220px]"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setShowBulkGenDialog(true);
                    setBulkGenScope('filtered');
                  }
                }}
              />
              <Button
                variant="outline"
                onClick={() => { setShowBulkGenDialog(true); setBulkGenScope('filtered'); }}
                disabled={uploading || generating}
              >
                Generate
              </Button>
            </div>
          </div>
        </div>

        <div className="px-6 py-3 border-b border-gray-200 bg-white">
          <div className="flex gap-8 text-sm">
            <div className="flex items-center gap-2">
              <span className="text-gray-500">Total Candidates:</span>
              <span className="font-semibold text-gray-900">{candidates.length}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-gray-500">Generated Letters:</span>
              <span className="font-semibold text-green-700">{generatedCount}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-gray-500">Pending:</span>
              <span className="font-semibold text-amber-700">{notGenCount}</span>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50 text-gray-700">
                <th className="text-left px-6 py-3 font-semibold">Application</th>
                <th className="text-left px-6 py-3 font-semibold">Candidate</th>
                <th className="text-left px-6 py-3 font-semibold">Position</th>
                <th className="text-left px-6 py-3 font-semibold">Status</th>
                <th className="text-left px-6 py-3 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredCandidates.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-gray-500">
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
                      <td className="px-6 py-3 text-gray-700">{c.position}</td>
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
                            onClick={() => handleEmail(c)}
                          >
                            <Mail className="h-3.5 w-3.5" />
                            Email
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
              {bulkGenScope === 'all' && <p>Will generate for <strong>all {candidates.length} candidates</strong> (including already generated).</p>}
              {bulkGenScope === 'notGenerated' && <p>Will generate for <strong>{notGenCount} pending candidates</strong> (Not Generated or Draft only).</p>}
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
                  variant={bulkGenScope === 'all' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setBulkGenScope('all')}
                  disabled={generating}
                >
                  All ({candidates.length})
                </Button>
                <Button
                  variant={bulkGenScope === 'notGenerated' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setBulkGenScope('notGenerated')}
                  disabled={generating}
                >
                  Pending Only ({notGenCount})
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
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">Position</Label>
                  <Input value={template.position} onChange={(e) => setTemplate({ ...template, position: e.target.value })} />
                </div>
                <div>
                  <Label className="text-xs">Advertisement Number</Label>
                  <Input value={template.advertisementNumber} onChange={(e) => setTemplate({ ...template, advertisementNumber: e.target.value })} />
                </div>
                <div>
                  <Label className="text-xs">Advertisement Date</Label>
                  <Input value={template.advertisementDate} onChange={(e) => setTemplate({ ...template, advertisementDate: e.target.value })} />
                </div>
                <div>
                  <Label className="text-xs">Reporting Location</Label>
                  <Input value={template.reportingLocation} onChange={(e) => setTemplate({ ...template, reportingLocation: e.target.value })} />
                </div>
                <div>
                  <Label className="text-xs">Invitation Date</Label>
                  <Input value={template.invitationDate} onChange={(e) => setTemplate({ ...template, invitationDate: e.target.value })} />
                </div>
                <div>
                  <Label className="text-xs">Invitation Day</Label>
                  <Input value={template.invitationDay} onChange={(e) => setTemplate({ ...template, invitationDay: e.target.value })} />
                </div>
                <div>
                  <Label className="text-xs">Reporting Time</Label>
                  <Input value={template.reportingTime} onChange={(e) => setTemplate({ ...template, reportingTime: e.target.value })} />
                </div>
                <div>
                  <Label className="text-xs">Venue</Label>
                  <Input value={template.venue} onChange={(e) => setTemplate({ ...template, venue: e.target.value })} />
                </div>
              </div>
              <div>
                <Label className="text-xs">Selection Process (comma-separated)</Label>
                <Input value={template.selectionProcess} onChange={(e) => setTemplate({ ...template, selectionProcess: e.target.value })} />
              </div>
              <div>
                <Label className="text-xs">Required Documents (comma-separated)</Label>
                <Input value={template.requiredDocuments} onChange={(e) => setTemplate({ ...template, requiredDocuments: e.target.value })} />
              </div>
              <div>
                <Label className="text-xs">Attendance Confirmation Deadline</Label>
                <Input value={template.attendanceDeadline} onChange={(e) => setTemplate({ ...template, attendanceDeadline: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">Officer Name</Label>
                  <Input value={template.officerName} onChange={(e) => setTemplate({ ...template, officerName: e.target.value })} />
                </div>
                <div>
                  <Label className="text-xs">Officer Designation</Label>
                  <Input value={template.officerDesignation} onChange={(e) => setTemplate({ ...template, officerDesignation: e.target.value })} />
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => setShowBulkGenDialog(false)} disabled={generating}>
              Cancel
            </Button>
            <Button onClick={runBulkGenerate} disabled={generating} className="gap-2">
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {generating ? 'Generating...' : 'Generate Letters'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showMapping} onOpenChange={(open) => { if (!open) setShowMapping(false); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Map Excel Columns</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 max-h-80 overflow-y-auto">
            <p className="text-sm text-gray-500">
              Map the columns from your Excel file to the target fields. Choose <strong>Ignore</strong> to skip a column.
            </p>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  <th className="p-2 text-left">Source Column</th>
                  <th className="p-2 text-left">Map To</th>
                </tr>
              </thead>
              <tbody>
                {mappingHeaders.map((h) => (
                  <tr key={h} className="border-b">
                    <td className="p-2 align-top">{h}</td>
                    <td className="p-2">
                      <select
                        className="w-full rounded-md border px-2 py-1"
                        value={headerMap[h] ?? 'ignore'}
                        onChange={(e) =>
                          setHeaderMap({ ...headerMap, [h]: e.target.value === 'ignore' ? null : e.target.value })
                        }
                      >
                        <option value="ignore">Ignore</option>
                        {TARGET_FIELDS.map((t) => (
                          <option key={t.key} value={t.key}>{t.label}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => setShowMapping(false)} disabled={uploading}>
              Cancel
            </Button>
            <Button disabled={uploading} onClick={() => confirmMappingAndUpload()}>
              {uploading ? 'Uploading...' : 'Upload'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!previewLetter} onOpenChange={(open) => { if (!open) setPreviewLetter(null); }}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Call Letter Preview - {previewLetter?.applicationNumber}</DialogTitle>
          </DialogHeader>
          {previewLetter && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-gray-500 text-xs">Candidate Name</p>
                  <p className="font-medium">{previewLetter.candidateName}</p>
                </div>
                <div>
                  <p className="text-gray-500 text-xs">Position</p>
                  <p className="font-medium">{previewLetter.position}</p>
                </div>
                <div>
                  <p className="text-gray-500 text-xs">Advertisement No.</p>
                  <p className="font-medium">{previewLetter.advertisementNumber}</p>
                </div>
                <div>
                  <p className="text-gray-500 text-xs">Advertisement Date</p>
                  <p className="font-medium">{previewLetter.advertisementDate}</p>
                </div>
                <div>
                  <p className="text-gray-500 text-xs">Reporting Time</p>
                  <p className="font-medium">{previewLetter.reportingTime}</p>
                </div>
                <div>
                  <p className="text-gray-500 text-xs">Venue</p>
                  <p className="font-medium">{previewLetter.venue}</p>
                </div>
                <div>
                  <p className="text-gray-500 text-xs">Reporting Location</p>
                  <p className="font-medium">{previewLetter.reportingLocation}</p>
                </div>
                <div>
                  <p className="text-gray-500 text-xs">Status</p>
                  <StatusBadge status={previewLetter.status} />
                </div>
              </div>
              <div>
                <p className="text-gray-500 text-xs mb-1">Selection Process</p>
                <div className="flex flex-wrap gap-1">
                  {previewLetter.selectionProcess.map((s, i) => (
                    <span key={i} className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 text-xs">{s}</span>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-gray-500 text-xs mb-1">Required Documents</p>
                <ul className="list-disc list-inside text-gray-700 space-y-0.5">
                  {previewLetter.requiredDocuments.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2 mt-4">
            <DialogClose asChild>
              <Button variant="outline">Close</Button>
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editCandidate} onOpenChange={(open) => { if (!open) setEditCandidate(null); }}>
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
                />
              </div>
              <div>
                <Label className="text-sm font-medium text-gray-700 block mb-1">Name</Label>
                <Input
                  value={editForm.name ?? ''}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-sm font-medium text-gray-700 block mb-1">Email</Label>
                <Input
                  type="email"
                  value={editForm.email ?? ''}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-sm font-medium text-gray-700 block mb-1">Mobile</Label>
                <Input
                  value={editForm.mobile ?? ''}
                  onChange={(e) => setEditForm({ ...editForm, mobile: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-sm font-medium text-gray-700 block mb-1">Position</Label>
                <Input
                  value={editForm.position ?? ''}
                  onChange={(e) => setEditForm({ ...editForm, position: e.target.value })}
                />
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => setEditCandidate(null)}>Cancel</Button>
            <Button onClick={saveEdit}>Save</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
