import { useEffect, useState, useRef } from 'react';
import { Search, Download, Eye, Printer, Mail, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { lettersApi, emailApi } from '@/lib/api';
import type { CallLetterData } from '@/types';

interface LettersListPageProps { status: 'draft' | 'generated'; title: string; }
export function LettersListPage({ status, title }: LettersListPageProps) {
  const [letters, setLetters] = useState<CallLetterData[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [emailOpen, setEmailOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [syllabusFiles, setSyllabusFiles] = useState<File[]>([]);
  const [emailForm, setEmailForm] = useState({ to: '', subject: '', html: '' });
  const [selectedLetter, setSelectedLetter] = useState<CallLetterData | null>(null);
  const syllabusInputRef = useRef<HTMLInputElement>(null);

  const load = () => {
    setLoading(true);
    lettersApi.getAll({ status, search })
      .then((r) => setLetters([...r.data].sort((a, b) => String(a.applicationNumber).localeCompare(String(b.applicationNumber)))))
      .catch(() => setLetters([]))
      .finally(() => setLoading(false));
  };

  useEffect(load, [status, search]);
  const idOf = (l: CallLetterData) => (l as any).id || l._id || '';
  const hasWord = (l: CallLetterData) => Boolean((l as any).generatedDocxPath);
  const download = async (l: CallLetterData, view = false, format: 'pdf' | 'docx' = 'pdf') => {
    // Open the preview synchronously from the click handler so the browser
    // does not treat it as a popup after the API request completes.
    const previewWindow = view && format === 'pdf' ? window.open('about:blank', '_blank') : null;
    try {
      const blob = format === 'docx' && hasWord(l)
        ? (await lettersApi.downloadDocx(idOf(l))).data
        : (await lettersApi.downloadPdf(idOf(l))).data;
      const url = URL.createObjectURL(blob);
      const ext = format === 'docx' && hasWord(l) ? 'docx' : 'pdf';
      if (previewWindow) {
        previewWindow.opener = null;
        previewWindow.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = `CallLetter_${l.applicationNumber}.${ext}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (error: any) {
      previewWindow?.close();
      const message = error?.response?.data?.message || error?.message || 'Unable to retrieve the call letter.';
      alert(`PDF ${view ? 'preview' : 'download'} failed: ${message}`);
    }
  };

  const openEmailDialog = (l: CallLetterData) => {
    if (!l.email) return alert('Candidate has no email address.');
    setSelectedLetter(l);
    setEmailForm({
      to: l.email,
      subject: `Call Letter - ${l.position}`,
      html: `<p>Dear ${l.candidateName},</p><p>Your call letter is attached.</p>`,
    });
    setSyllabusFiles([]);
    setEmailOpen(true);
  };

  const handleSendEmail = async () => {
    if (!selectedLetter) return;
    setSending(true);
    try {
      await emailApi.send({
        to: emailForm.to,
        subject: emailForm.subject,
        html: emailForm.html,
        letterId: idOf(selectedLetter),
        syllabus: syllabusFiles.length > 0 ? syllabusFiles : undefined,
      });
      alert('Email sent.');
      setEmailOpen(false);
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to send email.';
      alert(msg);
    } finally {
      setSending(false);
    }
  };

  const deleteLetter = async (letter: CallLetterData) => {
    if (!confirm(`Delete the ${status} letter for ${letter.candidateName}?`)) return;
    try { await lettersApi.delete(idOf(letter)); load(); } catch (error: any) { alert(error?.response?.data?.message || 'Unable to delete the letter.'); }
  };
  const deleteAllGenerated = async () => {
    if (!confirm(`Delete all ${letters.length} generated letter(s)? This cannot be undone.`)) return;
    try { const { data } = await lettersApi.deleteAllByStatus('generated'); alert(data.message); load(); } catch (error: any) { alert(error?.response?.data?.message || 'Unable to delete generated letters.'); }
  };
  return (
    <div className="p-6 h-full overflow-y-auto">
      <div className="flex items-center justify-between gap-4 mb-6">
        <h2 className="text-2xl font-semibold">{title}</h2>
        <div className="flex gap-2">
          <div className="relative w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search Application Number" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {status === 'generated' && (
            <Button variant="destructive" onClick={deleteAllGenerated} disabled={!letters.length}>
              <Trash2 className="h-4 w-4 mr-1" />Delete All
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <p className="text-muted-foreground">Loading...</p>
      ) : letters.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">No {status} letters found.</CardContent>
        </Card>
      ) : (
        <div className="border rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted">
              <tr>
                <th className="p-3 text-left">Application Number</th>
                <th className="p-3 text-left">Candidate Name</th>
                <th className="p-3 text-left">Position</th>
                <th className="p-3 text-left">Template</th>
                <th className="p-3 text-left">Generated Date</th>
                <th className="p-3 text-left">Status</th>
                <th className="p-3 text-left">Actions</th>
              </tr>
            </thead>
            <tbody>
              {letters.map((l) => (
                <tr key={idOf(l)} className="border-t">
                  <td className="p-3 font-mono">{l.applicationNumber}</td>
                  <td className="p-3">{l.candidateName}</td>
                  <td className="p-3">{l.position}</td>
                  <td className="p-3 text-xs text-muted-foreground">{(l.templateSnapshot as any)?.name || (hasWord(l) ? 'Word Template' : 'Manual')}</td>
                  <td className="p-3">{new Date((l as any).updatedAt).toLocaleString()}</td>
                  <td className="p-3">
                    <span className="px-2 py-1 rounded bg-green-100 text-green-800">{l.status}</span>
                  </td>
                  <td className="p-3">
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" title="View PDF" onClick={() => download(l, true)}>
                        <Eye className="h-4 w-4" />
                      </Button>
                      <Button size="sm" variant="ghost" title="Download PDF" onClick={() => download(l, false)}>
                        <Download className="h-4 w-4" />
                      </Button>
                      <Button size="sm" variant="ghost" title="Print" onClick={() => download(l, true)}>
                        <Printer className="h-4 w-4" />
                      </Button>
                      {status === 'generated' && (
                        <Button size="sm" variant="ghost" title="Send Call Letter" onClick={() => openEmailDialog(l)}>
                          <Mail className="h-4 w-4" />
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" title="Delete" onClick={() => deleteLetter(l)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={emailOpen} onOpenChange={(v) => { if (!v && !sending) setEmailOpen(false); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Send Call Letter Email</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label>To</Label>
              <Input value={emailForm.to} onChange={(e) => setEmailForm({ ...emailForm, to: e.target.value })} />
            </div>

            <div className="space-y-2">
              <Label>Subject</Label>
              <Input value={emailForm.subject} onChange={(e) => setEmailForm({ ...emailForm, subject: e.target.value })} />
            </div>

            <div className="space-y-2">
              <Label>Message (HTML)</Label>
              <textarea
                className="w-full h-32 rounded-md border border-gray-300 p-2 text-sm"
                value={emailForm.html}
                onChange={(e) => setEmailForm({ ...emailForm, html: e.target.value })}
              />
            </div>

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
                <div className="space-y-2">
                  {syllabusFiles.map((f, idx) => (
                    <div key={`${f.name}-${idx}`} className="flex items-center gap-2">
                      <span className="text-sm text-gray-600 truncate max-w-[260px]">{f.name}</span>
                      <Button type="button" variant="ghost" size="sm" onClick={() => setSyllabusFiles((prev) => prev.filter((_, i) => i !== idx))}>
                        Remove
                      </Button>
                    </div>
                  ))}
                  <Button type="button" variant="outline" size="sm" onClick={() => syllabusInputRef.current?.click()}>
                    Add More
                  </Button>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setEmailOpen(false)} disabled={sending}>
                Cancel
              </Button>
              <Button onClick={handleSendEmail} disabled={sending || !emailForm.to}>
                {sending ? 'Sending...' : 'Send Call Letter'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
