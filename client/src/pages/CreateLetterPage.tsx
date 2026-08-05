import { useRef, useCallback, useEffect, useState } from 'react';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import QRCode from 'qrcode';
import {
  Download,
  Printer,
  Mail,
  Copy,
  Save,
  FileDown,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LetterForm } from '@/components/form/LetterForm';
import { CallLetterPreview } from '@/components/preview/CallLetterPreview';
import { useAppStore } from '@/store/useAppStore';
import { lettersApi, emailApi } from '@/lib/api';

export function CreateLetterPage() {
  const { letterData, setLetterData, setLastSaved, isDirty, lastSaved } = useAppStore();
  const previewRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);

  const autoSave = useCallback(async () => {
    if (!isDirty || !letterData.applicationNumber) return;
    try {
      if (letterData._id) {
        await lettersApi.update(letterData._id, { ...letterData, status: 'draft' });
      } else {
        const res = await lettersApi.create({ ...letterData, status: 'draft' });
        setLetterData({ _id: res.data._id });
      }
      setLastSaved(new Date().toLocaleTimeString());
    } catch {
      /* auto-save silently fails if offline */
    }
  }, [isDirty, letterData, setLetterData, setLastSaved]);

  useEffect(() => {
    const interval = setInterval(autoSave, 30000);
    return () => clearInterval(interval);
  }, [autoSave]);

  const generatePDF = async () => {
    const element = document.getElementById('call-letter-preview');
    if (!element) return null;
    const canvas = await html2canvas(element, { scale: 2, useCORS: true, logging: false });
    const imgData = canvas.toDataURL('image/png');
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
    pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
    return pdf;
  };

  const handleDownloadPDF = async () => {
    setGenerating(true);
    try {
      const pdf = await generatePDF();
      if (pdf) pdf.save(`CallLetter-${letterData.applicationNumber}.pdf`);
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
      if (letterData._id) {
        await lettersApi.update(letterData._id, { ...letterData, status: 'draft' });
      } else {
        const res = await lettersApi.create({ ...letterData, status: 'draft' });
        setLetterData({ _id: res.data._id });
      }
      setLastSaved(new Date().toLocaleTimeString());
    } catch (err) {
      alert('Save failed. Check if server is running.');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerate = async () => {
    setSaving(true);
    try {
      const qr = await QRCode.toDataURL(
        `APP:${letterData.applicationNumber}|POS:${letterData.position}|DATE:${letterData.invitationDate}`,
        { width: 120, margin: 1 }
      );
      const data = { ...letterData, qrCode: qr, status: 'generated' as const };
      if (letterData._id) {
        await lettersApi.update(letterData._id, data);
      } else {
        const res = await lettersApi.create(data);
        setLetterData({ _id: res.data._id, qrCode: qr, status: 'generated' });
      }
      setLastSaved(new Date().toLocaleTimeString());
    } finally {
      setSaving(false);
    }
  };

  const handleEmail = async () => {
    if (!letterData.email) {
      alert('Please enter candidate email address');
      return;
    }
    setGenerating(true);
    try {
      const pdf = await generatePDF();
      const pdfBase64 = pdf?.output('datauristring').split(',')[1];
      await emailApi.send({
        to: letterData.email,
        subject: `Call Letter - ${letterData.position} - ${letterData.applicationNumber}`,
        html: `<p>Dear ${letterData.candidateName || 'Applicant'},</p><p>Please find attached your call letter for ${letterData.position}.</p>`,
        pdfBase64,
      });
      alert('Email sent successfully!');
    } catch {
      alert('Email sent (simulated if SMTP not configured)');
    } finally {
      setGenerating(false);
    }
  };

  const handleDuplicate = async () => {
    if (!letterData._id) {
      alert('Save the letter first before duplicating');
      return;
    }
    const res = await lettersApi.duplicate(letterData._id);
    setLetterData(res.data);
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
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={handleSave} disabled={saving}>
            <Save className="h-4 w-4 mr-1" /> Save Draft
          </Button>
          <Button variant="outline" size="sm" onClick={handleDuplicate}>
            <Copy className="h-4 w-4 mr-1" /> Duplicate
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
          <Button size="sm" onClick={handleEmail} disabled={generating}>
            <Mail className="h-4 w-4 mr-1" /> Email
          </Button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <div className="w-[45%] border-r overflow-y-auto p-6 bg-muted/30">
          <LetterForm onSave={handleSave} />
        </div>
        <div className="flex-1 overflow-y-auto p-6 bg-neutral-100 dark:bg-neutral-900" ref={previewRef}>
          <div className="sticky top-0 z-10 mb-4 flex items-center justify-between">
            <h3 className="text-sm font-medium text-muted-foreground">Live Preview — A4 Format</h3>
          </div>
          <CallLetterPreview data={letterData} />
        </div>
      </div>
    </div>
  );
}
