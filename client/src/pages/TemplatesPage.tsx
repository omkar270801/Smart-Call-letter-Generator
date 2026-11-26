import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Copy, Edit, Pencil, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { DEFAULT_LETTER_DATA, SELECTION_PROCESS_OPTIONS, REQUIRED_DOCUMENTS } from '@/data/template';
import { templatesApi } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import type { RecruitmentTemplate } from '@/types';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { InlineDocxPreview } from '@/components/preview/InlineDocxPreview';

const MAPPABLE_FIELDS = ['name', 'candidateName', 'applicationNumber', 'email', 'mobile', 'mobileNumber', 'candidateType', 'isGovernmentEmployee', 'hasDistanceEducation', 'hasCGPA', 'position', 'advertisementNumber', 'advertisementDate', 'invitationDate', 'invitationDay', 'reportingTime', 'venue', 'reportingLocation', 'officerName', 'officerDesignation', 'attendanceDeadline', 'selectionProcess', 'requiredDocuments', 'customDocuments'];


export function TemplatesPage() {
  const [templates, setTemplates] = useState<RecruitmentTemplate[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [renameTarget, setRenameTarget] = useState<RecruitmentTemplate | null>(null);
  const [renameName, setRenameName] = useState('');
  const [renamePosition, setRenamePosition] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState<{ documentPath: string; placeholders: string[]; suggestedMapping: Record<string, string> } | null>(null);
  const [name, setName] = useState(''); const [description, setDescription] = useState(''); const [position, setPosition] = useState('');
  const [advertisementNumber, setAdvertisementNumber] = useState<string>(DEFAULT_LETTER_DATA.advertisementNumber);
  const [advertisementDate, setAdvertisementDate] = useState<string>(DEFAULT_LETTER_DATA.advertisementDate);
  const [invitationDate, setInvitationDate] = useState<string>(DEFAULT_LETTER_DATA.invitationDate);
  const [invitationDay, setInvitationDay] = useState<string>(DEFAULT_LETTER_DATA.invitationDay);
  const [reportingTime, setReportingTime] = useState<string>(DEFAULT_LETTER_DATA.reportingTime);
  const [venue, setVenue] = useState<string>(DEFAULT_LETTER_DATA.venue);
  const [reportingLocation, setReportingLocation] = useState<string>(DEFAULT_LETTER_DATA.reportingLocation);
  const [officerName, setOfficerName] = useState<string>(DEFAULT_LETTER_DATA.officerName);
  const [officerDesignation, setOfficerDesignation] = useState<string>(DEFAULT_LETTER_DATA.officerDesignation);
  const [attendanceDeadline, setAttendanceDeadline] = useState<string>(DEFAULT_LETTER_DATA.attendanceDeadline);
  const [email, setEmail] = useState<string>(DEFAULT_LETTER_DATA.email);
  const [selectionProcess, setSelectionProcess] = useState<string[]>([...DEFAULT_LETTER_DATA.selectionProcess]);
  const [requiredDocuments, setRequiredDocuments] = useState<string[]>([...DEFAULT_LETTER_DATA.requiredDocuments]);
  const toggleSel = (opt: string) => setSelectionProcess((p) => p.includes(opt) ? p.filter((x) => x !== opt) : [...p, opt]);
  const toggleDoc = (d: string) => setRequiredDocuments((p) => p.includes(d) ? p.filter((x) => x !== d) : [...p, d]);
  const resetRecruitmentFields = () => {
    setAdvertisementNumber(DEFAULT_LETTER_DATA.advertisementNumber);
    setAdvertisementDate(DEFAULT_LETTER_DATA.advertisementDate);
    setInvitationDate(DEFAULT_LETTER_DATA.invitationDate);
    setInvitationDay(DEFAULT_LETTER_DATA.invitationDay);
    setReportingTime(DEFAULT_LETTER_DATA.reportingTime);
    setVenue(DEFAULT_LETTER_DATA.venue);
    setReportingLocation(DEFAULT_LETTER_DATA.reportingLocation);
    setOfficerName(DEFAULT_LETTER_DATA.officerName);
    setOfficerDesignation(DEFAULT_LETTER_DATA.officerDesignation);
    setAttendanceDeadline(DEFAULT_LETTER_DATA.attendanceDeadline);
    setEmail(DEFAULT_LETTER_DATA.email);
    setSelectionProcess([...DEFAULT_LETTER_DATA.selectionProcess]);
    setRequiredDocuments([...DEFAULT_LETTER_DATA.requiredDocuments]);
  };
  const navigate = useNavigate(); const { loadLetterData, setActiveTemplateId } = useAppStore();
  const load = () => templatesApi.getAll().then((r) => setTemplates(r.data)).catch(() => setTemplates([]));
  useEffect(() => { load(); }, []);
  const open = (t: RecruitmentTemplate) => {
    if (t.type === 'WORD') {
      setActiveTemplateId(t.id);
      navigate('/candidates');
      return;
    }
    loadLetterData({ ...DEFAULT_LETTER_DATA, ...t.config, candidateName: '', applicationNumber: '' } as Parameters<typeof loadLetterData>[0]);
    setActiveTemplateId(t.id);
    navigate('/');
  };
  const upload = async (file: File) => {
    if (!/\.docx$/i.test(file.name)) {
      alert('Choose a .docx Word document. Legacy .doc files are not supported.');
      return;
    }
    setUploading(true);
    try {
      const { data } = await templatesApi.importWord(file);
      setDraft(data);
      setName(file.name.replace(/\.docx$/i, ''));
    } catch (e: any) {
      alert(e?.response?.data?.message || e?.message || 'Unable to import Word document.');
    } finally {
      setUploading(false);
    }
  };
  const save = async () => {
    if (!draft || !name.trim()) return;
    try {
    const templateData: Record<string, unknown> = {
      position,
      advertisementNumber,
      advertisementDate,
      invitationDate,
      invitationDay,
      reportingTime,
      venue,
      reportingLocation,
      officerName,
      officerDesignation,
      attendanceDeadline,
      email,
      selectionProcess,
      requiredDocuments,
      customDocuments: [],
      clauseToggles: { ...DEFAULT_LETTER_DATA.clauseToggles },
      paragraphOverrides: {},
      isGovernmentEmployee: false,
      hasDistanceEducation: false,
      hasCGPA: false,
      candidateType: 'experienced',
      status: 'draft',
    };
    await templatesApi.create(name.trim(), {}, {
      type: 'WORD',
      description,
      position,
      documentPath: draft.documentPath,
      fieldMapping: draft.suggestedMapping,
      templateData,
    });
    setDraft(null);
    setImportOpen(false);
    setName('');
    setDescription('');
    setPosition('');
    resetRecruitmentFields();
    load();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } }; message?: string };
      alert(err?.response?.data?.message || err?.message || 'Failed to save template.');
    }
  };
  const download = async (t: RecruitmentTemplate) => { const r = await templatesApi.downloadWord(t.id); const url = URL.createObjectURL(r.data); const a = document.createElement('a'); a.href = url; a.download = `${t.name}.docx`; a.click(); URL.revokeObjectURL(url); };
  const startRename = (t: RecruitmentTemplate) => {
    setRenameTarget(t);
    setRenameName(t.name);
    setRenamePosition(t.position || '');
  };
  const saveRename = async () => {
    if (!renameTarget || !renameName.trim()) return;
    setRenaming(true);
    try {
      const position = renamePosition.trim() || null;
      const positionChanged = position !== (renameTarget.position || null);
      const { data } = await templatesApi.update(renameTarget.id, {
        name: renameName.trim(),
        ...(positionChanged ? { position } : {}),
      });
      setRenameTarget(null);
      load();
      if (positionChanged) {
        alert(`Template updated. Position was synced to ${data.candidatesUpdated ?? 0} candidate(s).`);
      }
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } }; message?: string };
      alert(err?.response?.data?.message || err?.message || 'Failed to update template.');
    } finally {
      setRenaming(false);
    }
  };
  return <div className="p-6 h-full overflow-y-auto">
    <h2 className="text-2xl font-semibold mb-2">Recruitment Templates</h2>
    <div className="flex items-center justify-between gap-4 mb-6"><p className="text-sm text-muted-foreground">Application and Word templates share the existing Candidate Database.</p><Button onClick={() => setImportOpen(true)}><Upload className="h-4 w-4 mr-2" />Import Word Template</Button></div>
    {templates.length === 0 ? <Card><CardContent className="py-10 text-center text-muted-foreground">No saved templates yet. Create a letter or import a Word template.</CardContent></Card> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{templates.map((t) => <Card key={t.id}><CardHeader><CardTitle className="text-lg">{t.name}</CardTitle><CardDescription>{t.type === 'WORD' ? `Word Template${t.position ? ` · ${t.position}` : ''}` : 'Application Template'} · Updated {new Date(t.updatedAt).toLocaleDateString()}</CardDescription></CardHeader><CardContent className="flex flex-wrap gap-2"><Button size="sm" onClick={() => open(t)}><Edit className="h-3 w-3 mr-1" />Open</Button><Button size="sm" variant="outline" onClick={() => templatesApi.duplicate(t.id).then(load)}><Copy className="h-3 w-3 mr-1" />Duplicate</Button><Button size="sm" variant="outline" onClick={() => startRename(t)}><Pencil className="h-3 w-3 mr-1" />Edit</Button>{t.type === 'APPLICATION' && <Button size="sm" variant="outline" onClick={() => templatesApi.convertToWord(t.id).then(load)}>Convert to Word</Button>}{t.type === 'WORD' && <Button size="sm" variant="ghost" onClick={() => download(t)}>Word</Button>}<Button size="sm" variant="ghost" onClick={() => { if (confirm(`Delete template "${t.name}"?`)) templatesApi.delete(t.id).then(load); }}><Trash2 className="h-3 w-3 text-destructive" /></Button></CardContent></Card>)}</div>}
    <Dialog open={importOpen} onOpenChange={(v) => { setImportOpen(v); if (!v) setDraft(null); }}><DialogContent className="w-[96vw] max-w-[96vw] max-h-[94vh] overflow-y-auto"><DialogHeader><DialogTitle>Import and Edit Word Template</DialogTitle></DialogHeader>{!draft ? <div className="space-y-3"><p className="text-sm text-muted-foreground">Upload a .docx file up to 10 MB to preview it before saving.</p><Input type="file" accept=".docx" disabled={uploading} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />{uploading && <p className="text-sm">Reading placeholders…</p>}</div> : <div className="grid min-w-0 gap-6 lg:grid-cols-5"><div className="min-w-0 lg:col-span-2 space-y-5 max-h-[78vh] overflow-y-auto pr-2"><div className="grid grid-cols-2 gap-3"><div><Label>Template name *</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div><div><Label>Position</Label><Input value={position} onChange={(e) => setPosition(e.target.value)} /></div></div><div><Label>Description (optional)</Label><Input value={description} onChange={(e) => setDescription(e.target.value)} /></div><div className="rounded-md border p-3 space-y-3 bg-muted/30"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Recruitment Details</p><div className="grid grid-cols-2 gap-3"><div><Label>Advertisement Number</Label><Input value={advertisementNumber} onChange={(e) => setAdvertisementNumber(e.target.value)} /></div><div><Label>Advertisement Date</Label><Input value={advertisementDate} onChange={(e) => setAdvertisementDate(e.target.value)} /></div><div><Label>Invitation Date</Label><Input value={invitationDate} onChange={(e) => setInvitationDate(e.target.value)} /></div><div><Label>Invitation Day</Label><Input value={invitationDay} onChange={(e) => setInvitationDay(e.target.value)} /></div><div><Label>Reporting Time</Label><Input value={reportingTime} onChange={(e) => setReportingTime(e.target.value)} /></div><div><Label>Reporting Location</Label><Input value={reportingLocation} onChange={(e) => setReportingLocation(e.target.value)} /></div></div><div className="grid grid-cols-1 gap-3"><div><Label>Venue for Reporting</Label><Input value={venue} onChange={(e) => setVenue(e.target.value)} /></div></div><div className="grid grid-cols-3 gap-3"><div><Label>Officer Name</Label><Input value={officerName} onChange={(e) => setOfficerName(e.target.value)} /></div><div><Label>Officer Designation</Label><Input value={officerDesignation} onChange={(e) => setOfficerDesignation(e.target.value)} /></div><div><Label>Attendance Deadline</Label><Input value={attendanceDeadline} onChange={(e) => setAttendanceDeadline(e.target.value)} /></div></div><div className="grid grid-cols-1 gap-3"><div><Label>Contact Email (for attendance confirmation)</Label><Input value={email} onChange={(e) => setEmail(e.target.value)} /></div></div></div><div className="rounded-md border p-3 space-y-3 bg-muted/30"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Selection Process</p><div className="flex flex-wrap gap-2">{SELECTION_PROCESS_OPTIONS.map((opt) => (<label key={opt} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-sm cursor-pointer ${selectionProcess.includes(opt) ? 'bg-primary/10 border-primary text-primary' : 'bg-background'}`}><input type="checkbox" className="h-3.5 w-3.5" checked={selectionProcess.includes(opt)} onChange={() => toggleSel(opt)} /><span>{opt}</span></label>))}</div></div><div className="rounded-md border p-3 space-y-3 bg-muted/30"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Required Documents</p><div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-2">{REQUIRED_DOCUMENTS.map((doc) => (<label key={doc} className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-xs cursor-pointer ${requiredDocuments.includes(doc) ? 'bg-primary/10 border-primary text-primary' : 'bg-background'}`}><input type="checkbox" className="h-3 w-3" checked={requiredDocuments.includes(doc)} onChange={() => toggleDoc(doc)} /><span>{doc}</span></label>))}</div></div><div><Label>Placeholder mapping (Word template {'{{placeholders}}'} → candidate/template fields)</Label><div className="mt-2 space-y-2 max-h-64 overflow-auto border rounded-md p-3 bg-background">{draft.placeholders.length ? draft.placeholders.map((p) => <div key={p} className="grid grid-cols-2 gap-2 items-center"><code className="text-xs bg-muted px-2 py-1 rounded">{`{{${p}}}`}</code><select className="h-9 rounded border px-2 text-sm" value={draft.suggestedMapping[p] || ''} onChange={(e) => setDraft({ ...draft, suggestedMapping: { ...draft.suggestedMapping, [p]: e.target.value } })}><option value="">Leave blank</option>{MAPPABLE_FIELDS.map((f) => <option value={f} key={f}>{f}</option>)}</select></div>) : <p className="text-sm text-muted-foreground">No {'{{fieldName}}'} placeholders found in the Word document.</p>}</div></div><div className="flex justify-end gap-2 pt-2 border-t"><Button variant="outline" onClick={() => setDraft(null)}>Choose another file</Button><Button onClick={save} disabled={!name.trim()}>Save Template</Button></div></div><div className="min-w-0 lg:col-span-3 bg-slate-200 rounded-md p-4 max-h-[78vh] overflow-auto flex flex-col"><p className="text-xs font-medium text-slate-600 mb-3">LIVE A4 PREVIEW</p><div className="flex-1 min-h-0"><InlineDocxPreview documentUrl={draft.documentPath} fieldMapping={draft.suggestedMapping} templateData={{ position, advertisementNumber, advertisementDate, invitationDate, invitationDay, reportingTime, venue, reportingLocation, officerName, officerDesignation, attendanceDeadline, email, selectionProcess, requiredDocuments, customDocuments: [], clauseToggles: { ...DEFAULT_LETTER_DATA.clauseToggles }, paragraphOverrides: {}, isGovernmentEmployee: false, hasDistanceEducation: false, hasCGPA: false, candidateType: 'experienced' }} /></div></div></div>}</DialogContent></Dialog>
    <Dialog open={!!renameTarget} onOpenChange={(v) => { if (!v) setRenameTarget(null); }}><DialogContent className="max-w-md"><DialogHeader><DialogTitle>Edit Template</DialogTitle></DialogHeader><div className="space-y-3"><div><Label>Template name</Label><Input value={renameName} onChange={(e) => setRenameName(e.target.value)} disabled={renaming} autoFocus onKeyDown={(e) => { if (e.key === 'Enter') saveRename(); }} /></div><div><Label>Position</Label><Input value={renamePosition} onChange={(e) => setRenamePosition(e.target.value)} disabled={renaming} onKeyDown={(e) => { if (e.key === 'Enter') saveRename(); }} /></div><p className="text-sm text-muted-foreground">Changing the position also updates candidates generated from this template.</p><div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setRenameTarget(null)} disabled={renaming}>Cancel</Button><Button onClick={saveRename} disabled={renaming || !renameName.trim()}>{renaming ? 'Saving…' : 'Save'}</Button></div></div></DialogContent></Dialog>
  </div>;
}
