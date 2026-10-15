import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  Printer,
  Save,
  FileDown,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LetterForm } from '@/components/form/LetterForm';
import { CallLetterPreview } from '@/components/preview/CallLetterPreview';
import { useAppStore } from '@/store/useAppStore';
import { lettersApi, templatesApi } from '@/lib/api';

export function CreateLetterPage() {
  const { letterData, setLetterData, setLastSaved, isDirty, lastSaved, activeTemplateId, setActiveTemplateId } = useAppStore();
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);

  const getLetterId = (letter: typeof letterData) => letter._id || letter.id;

  const saveLetter = useCallback(async (status: 'draft' | 'generated' = 'draft') => {
    const letterId = getLetterId(letterData);
    const { id: _id, _id: _legacyId, photoPreview: _photoPreview, ...data } = letterData;
    const payload = { ...data, status };

    if (letterId) {
      await lettersApi.update(letterId, payload);
      setLetterData({ _id: letterId, status });
      setLastSaved(new Date().toLocaleTimeString());
      return letterId;
    }

    const res = await lettersApi.create(payload);
    const savedId = res.data.id || res.data._id;
    if (!savedId) throw new Error('The server did not return a letter ID.');
    setLetterData({ _id: savedId, status });
    setLastSaved(new Date().toLocaleTimeString());
    return savedId;
  }, [letterData, setLetterData, setLastSaved]);

  const autoSave = useCallback(async () => {
    if (!isDirty || !letterData.applicationNumber || saving || generating) return;
    try {
      await saveLetter('draft');
    } catch {
      /* Auto-save will try again after the next edit or interval. */
    }
  }, [isDirty, letterData.applicationNumber, saving, generating, saveLetter]);

  useEffect(() => {
    const interval = setInterval(autoSave, 30000);
    return () => clearInterval(interval);
  }, [autoSave]);

  const handleDownloadPDF = async () => {
    setGenerating(true);
    try {
      const letterId = await saveLetter(letterData.status === 'generated' ? 'generated' : 'draft');
      const response = await lettersApi.downloadPdf(letterId);
      const url = URL.createObjectURL(response.data);
      const downloadLink = document.createElement('a');
      downloadLink.href = url;
      downloadLink.download = `CallLetter-${letterData.applicationNumber || 'draft'}.pdf`;
      document.body.appendChild(downloadLink);
      downloadLink.click();
      downloadLink.remove();
      URL.revokeObjectURL(url);
    } catch (error: any) {
      const detail = error?.response?.data?.message || error?.message || 'Please try again.';
      alert(`PDF download failed: ${detail}`);
    } finally {
      setGenerating(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveLetter('draft');
    } catch (error: any) {
      alert(`Save failed: ${error?.response?.data?.message || error?.message || 'Check if the server is running.'}`);
    } finally {
      setSaving(false);
    }
  };

  const getTemplateConfig = () => {
    const { id: _id, _id: _legacyId, candidateName: _candidateName, applicationNumber: _applicationNumber, photoPreview: _photoPreview, photoUrl: _photoUrl, ...config } = letterData;
    return config;
  };

  const handleSaveAsTemplate = async () => {
    const name = activeTemplateId
      ? undefined
      : window.prompt('Enter a name for this recruitment template:');
    if (name === null) return;
    if (!activeTemplateId && !name?.trim()) {
      alert('A template name is required.');
      return;
    }

    setSaving(true);
    try {
      if (activeTemplateId) {
        await templatesApi.update(activeTemplateId, { config: getTemplateConfig() });
        alert('Recruitment template updated.');
      } else {
        const res = await templatesApi.create(name!.trim(), getTemplateConfig());
        setActiveTemplateId(res.data.id);
        alert('Recruitment template saved.');
      }
    } catch (error: any) {
      alert(`Template save failed: ${error?.response?.data?.message || error?.message || 'Please try again.'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleGenerate = async () => {
    setSaving(true);
    try {
      await saveLetter('generated');
      setLetterData({ qrCode: undefined, status: 'generated' });
      setLastSaved(new Date().toLocaleTimeString());
    } catch (error: any) {
      alert(`Generate failed: ${error?.response?.data?.message || error?.message || 'Please try again.'}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-full">
      <header className="border-b bg-card px-6 py-4 flex items-center justify-between shrink-0">
        <div>
          <h2 className="text-xl font-semibold">Create Call Letter</h2>
          <p className="text-sm text-muted-foreground">
            {lastSaved ? `Last saved: ${lastSaved}` : 'Unsaved changes'}
            {isDirty && ' • Auto-save enabled'}
          </p>
        </div>
        <div className="flex items-center gap-2"></div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={handleSaveAsTemplate} disabled={saving}>
            <Save className="h-4 w-4 mr-1" /> Save as Template
          </Button>
          <Button variant="outline" size="sm" onClick={handleGenerate} disabled={saving}>
            <FileDown className="h-4 w-4 mr-1" /> Generate
          </Button>
          <Button variant="outline" size="sm" onClick={handlePrint}>
            <Printer className="h-4 w-4 mr-1" /> Print
          </Button>
          <Button variant="outline" size="sm" onClick={handleDownloadPDF} disabled={generating}>
            <Download className="h-4 w-4 mr-1" /> PDF
          </Button>
        </div>
      </header>

        <div className="flex flex-1 min-h-0 overflow-hidden">
        <div className="w-[45%] min-w-[360px] border-r overflow-y-auto p-6 bg-muted/30">
          <LetterForm onSave={handleSave} />
        </div>
        <div className="flex-1 min-w-0 overflow-auto p-6 bg-neutral-100 dark:bg-neutral-900">
          <div className="sticky top-0 z-10 mb-4 flex items-center justify-between">
            <h3 className="text-sm font-medium text-muted-foreground">Live Preview — A4 Format</h3>
          </div>
          <div className="preview-paper-frame"><CallLetterPreview data={letterData} /></div>
        </div>
      </div>
    </div>
  );
}
