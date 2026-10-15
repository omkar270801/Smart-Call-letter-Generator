import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useAppStore } from '@/store/useAppStore';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { authApi } from '@/lib/api';

export function SettingsPage() {
  const { theme, toggleTheme, resetLetterData, setActiveTemplateId } = useAppStore();
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [cleaning, setCleaning] = useState(false);
  const [cleanupMessage, setCleanupMessage] = useState('');
  const [summary, setSummary] = useState<{ candidates: number; callLetters: number; templates: number } | null>(null);
  const [selection, setSelection] = useState({ candidates: true, callLetters: true, templates: true });

  const scanDatabase = async () => {
    setScanning(true);
    setCleanupMessage('');
    try {
      const { data } = await authApi.getDatabaseSummary();
      setSummary(data);
      setSelection({ candidates: true, callLetters: true, templates: true });
      setConfirmation('');
      setCleanupOpen(true);
    } catch (error: unknown) {
      const message = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setCleanupMessage(message || 'Database scan failed. Please try again.');
    } finally {
      setScanning(false);
    }
  };

  const clearDatabase = async () => {
    if (confirmation !== 'CLEAR' || !Object.values(selection).some(Boolean)) return;
    setCleaning(true);
    setCleanupMessage('');
    try {
      const { data } = await authApi.cleanupDatabase(selection);
      resetLetterData();
      setActiveTemplateId(null);
      setCleanupMessage(`Cleared ${data.deleted.callLetters} call letters, ${data.deleted.templates} templates, and ${data.deleted.candidates} candidates.`);
      setConfirmation('');
      setCleanupOpen(false);
    } catch (error: unknown) {
      const message = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setCleanupMessage(message || 'Database cleanup failed. Please try again.');
    } finally {
      setCleaning(false);
    }
  };

  return (
    <div className="p-6 h-full overflow-y-auto max-w-2xl">
      <h2 className="text-2xl font-semibold mb-6">Settings</h2>
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>Appearance</CardTitle>
            <CardDescription>Toggle between light and dark mode</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between">
              <Label>Dark Mode</Label>
              <Switch checked={theme === 'dark'} onCheckedChange={toggleTheme} />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Email delivery</CardTitle>
            <CardDescription>Send generated call letters directly to candidates</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Configure your sender account in <code>server/.env</code> using SMTP_USER, SMTP_PASS, and SMTP_FROM,
              then restart the server. Keep the password out of this browser and source control.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Default Template Values</CardTitle>
            <CardDescription>Official IIM Mumbai call letter template is fixed and cannot be redesigned</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="text-sm text-muted-foreground space-y-1 list-disc pl-4">
              <li>Font: Times New Roman, 12pt</li>
              <li>Paper: A4 (210mm × 297mm)</li>
              <li>Numbered paragraphs with official clause text</li>
              <li>Fixed header table with photo placement</li>
            </ul>
          </CardContent>
        </Card>
        <Card className="border-destructive/50">
          <CardHeader>
            <CardTitle className="text-destructive">Database cleanup</CardTitle>
            <CardDescription>Scan records, choose what to delete, then permanently remove only that data.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              This cannot be undone. Your administrator account and appearance preference are kept so you can continue using the application.
            </p>
            <Button variant="destructive" onClick={scanDatabase} disabled={scanning}>
              {scanning ? 'Scanning database…' : 'Scan and clean database'}
            </Button>
            {cleanupMessage && <p className="text-sm" role="status">{cleanupMessage}</p>}
          </CardContent>
        </Card>
      </div>
      <Dialog open={cleanupOpen} onOpenChange={(open) => { if (!cleaning) setCleanupOpen(open); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Clear all application data?</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">Choose the records to permanently delete. Type <strong>CLEAR</strong> to confirm.</p>
            {summary && <div className="space-y-2 rounded-md border p-3">
              {([
                ['candidates', 'Candidates', summary.candidates],
                ['callLetters', 'Call letters', summary.callLetters],
                ['templates', 'Saved templates', summary.templates],
              ] as const).map(([key, label, count]) => (
                <label key={key} className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex items-center gap-2"><input type="checkbox" checked={selection[key]} onChange={(event) => setSelection((current) => ({ ...current, [key]: event.target.checked }))} disabled={cleaning} />{label}</span>
                  <strong>{count}</strong>
                </label>
              ))}
            </div>}
            <Input
              autoFocus
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              placeholder="Type CLEAR"
              disabled={cleaning}
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCleanupOpen(false)} disabled={cleaning}>Cancel</Button>
              <Button variant="destructive" onClick={clearDatabase} disabled={confirmation !== 'CLEAR' || cleaning || !Object.values(selection).some(Boolean)}>
                {cleaning ? 'Deleting…' : 'Permanently delete selected data'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
