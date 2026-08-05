import { useEffect, useState, useRef } from 'react';
import { Upload, Search, Users, FileSpreadsheet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { candidatesApi } from '@/lib/api';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogClose } from '@/components/ui/dialog';
import { getSheetHeaders, remapAndSerialize, TARGET_FIELDS } from '@/lib/excel';
import type { Candidate } from '@/types';

export function CandidatesPage() {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [search, setSearch] = useState('');
  const [positionFilter, setPositionFilter] = useState('');
  const [uploading, setUploading] = useState(false);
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

  useEffect(() => {
    loadCandidates();
  }, [search, positionFilter]);

  const handleBulkUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const headers = await getSheetHeaders(file);
      const initialMap: Record<string, string | null> = {};
      headers.forEach((h) => {
        // try to auto-match common names
        const found = TARGET_FIELDS.find((t) => t.label.toLowerCase().includes(h.toLowerCase()) || h.toLowerCase().includes(t.key.toLowerCase()));
        initialMap[h] = found ? found.key : null;
      });
      setMappingHeaders(headers);
      setHeaderMap(initialMap);
      setPendingFile(file);
      setShowMapping(true);
      // finished processing the file locally; re-enable upload UI
      setUploading(false);
    } catch (err) {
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
  console.log("Upload button clicked");

  if (!pendingFile) {
    console.log("No pending file");
    alert("No file selected");
    return;
  }

  console.log("Pending File:", pendingFile);
  console.log("Header Map:", headerMap);

  setUploading(true);

  try {
    console.log("Reading Excel...");

    const blob = await remapAndSerialize(pendingFile, headerMap);

    console.log("Excel converted successfully");

    const mappedFile = new File(
      [blob],
      `mapped-${pendingFile.name}`,
      { type: blob.type }
    );

    console.log("Uploading to server...");

    const res = await candidatesApi.bulkUpload(mappedFile);

    console.log("Server Response:", res);

    alert(res.data.message);

    loadCandidates();
  } catch (err) {
    console.error("Upload Error:", err);
    alert("Upload failed. Check browser console (F12).");
  } finally {
    setUploading(false);
    setShowMapping(false);
    setPendingFile(null);

    if (fileRef.current) {
      fileRef.current.value = "";
    }
  }
};

  const handleBulkGenerate = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const res = await candidatesApi.bulkGenerate(file, {
        position: 'Junior Assistant (Admin)',
        advertisementNumber: 'Admn/Rectt/2026/15',
        advertisementDate: '27 May 2026',
        reportingTime: '09:00 AM',
        venue: 'Syndicate-03 (2nd Floor, Admin Building)',
        reportingLocation: 'IIM Mumbai',
        selectionProcess: ['Written Test', 'Computer Based Skill Test', 'Viva'],
        requiredDocuments: ['Marksheet', 'Degree Certificate', 'Identity Proof'],
        clauseToggles: {},
      });
      alert(res.data.message);
    } catch {
      alert('Bulk generation failed');
    } finally {
      setUploading(false);
      if (bulkGenRef.current) bulkGenRef.current.value = '';
    }
  };

  const positions = [...new Set(candidates.map((c) => c.position).filter(Boolean))];
  const [appNumbersInput, setAppNumbersInput] = useState('');

  const generateByApplicationNumbers = async () => {
    const raw = appNumbersInput.split(',').map((s) => s.trim()).filter(Boolean);
    if (raw.length === 0) {
      alert('Enter one or more application numbers (comma-separated)');
      return;
    }
    setUploading(true);
    try {
      const res = await (await import('@/lib/api')).lettersApi.generateByApplications(raw);
      alert(res.data.message || 'Generated');
      loadCandidates();
      setAppNumbersInput('');
    } catch (err) {
      console.error(err);
      alert('Generation failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="p-6 h-full overflow-y-auto">
      <div className="flex items-center justify-between mb-6 flex-wrap gap-4">
        <h2 className="text-2xl font-semibold">Candidate Database</h2>
        <div className="flex gap-2 flex-wrap">
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="block" onChange={handleBulkUpload} />
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading}>
            <Upload className="h-4 w-4 mr-2" /> Bulk Excel Upload
          </Button>
          {/* Visible fallback button in case styles hide the primary button */}
          <Button variant="ghost" onClick={() => fileRef.current?.click()} disabled={uploading} className="min-w-[160px]">
            Show Upload Input
          </Button>
          <input ref={bulkGenRef} type="file" accept=".xlsx,.xls,.csv" className="block" onChange={handleBulkGenerate} />
          <Button onClick={() => bulkGenRef.current?.click()} disabled={uploading}>
            <FileSpreadsheet className="h-4 w-4 mr-2" /> Bulk PDF Generation
          </Button>
          <div className="flex items-center gap-2">
            <Input
              placeholder="App# or comma-separated list"
              value={appNumbersInput}
              onChange={(e) => setAppNumbersInput(e.target.value)}
              className="min-w-[220px]"
            />
            <Button onClick={generateByApplicationNumbers} disabled={uploading}>
              Generate
            </Button>
          </div>
        </div>
      </div>

        <Dialog open={showMapping} onOpenChange={(open) => { if (!open) setShowMapping(false); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Map Excel Columns</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 max-h-80 overflow-y-auto">
              <p className="text-sm text-muted-foreground">Map the columns from your Excel file to the target fields. Choose <strong>Ignore</strong> to skip a column.</p>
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
                          onChange={(e) => setHeaderMap({ ...headerMap, [h]: e.target.value === 'ignore' ? null : e.target.value })}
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
              <button
                type="button"
                className="px-3 py-2 rounded bg-primary text-white"
                disabled={uploading}
                onClick={() => confirmMappingAndUpload()}
              >
                Upload
              </button>
            </div>
          </DialogContent>
        </Dialog>

      <div className="flex gap-4 mb-6 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search candidate..." className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          value={positionFilter}
          onChange={(e) => setPositionFilter(e.target.value)}
        >
          <option value="">All Positions</option>
          {positions.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Users className="h-5 w-5" /> {candidates.length} Candidates
          </CardTitle>
        </CardHeader>
        <CardContent>
          {candidates.length === 0 ? (
            <p className="text-muted-foreground text-center py-8">
              No candidates yet. Upload an Excel file with columns: Application Number, Candidate Name, Email, Mobile, Position
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left p-3 font-medium">Application No.</th>
                    <th className="text-left p-3 font-medium">Name</th>
                    <th className="text-left p-3 font-medium">Email</th>
                    <th className="text-left p-3 font-medium">Position</th>
                    <th className="text-left p-3 font-medium">Type</th>
                  </tr>
                </thead>
                <tbody>
                  {candidates.map((c) => (
                    <tr key={c._id} className="border-b hover:bg-muted/50">
                      <td className="p-3">{c.applicationNumber}</td>
                      <td className="p-3">{c.name}</td>
                      <td className="p-3">{c.email}</td>
                      <td className="p-3">{c.position}</td>
                      <td className="p-3 capitalize">{c.candidateType}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
 