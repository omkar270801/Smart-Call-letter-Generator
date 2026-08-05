import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useAppStore } from '@/store/useAppStore';

export function SettingsPage() {
  const { theme, toggleTheme } = useAppStore();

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
            <CardTitle>Digital Signature</CardTitle>
            <CardDescription>Upload officer digital signature for call letters (coming soon)</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Configure SMTP settings in server .env for email delivery.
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
      </div>
    </div>
  );
}
