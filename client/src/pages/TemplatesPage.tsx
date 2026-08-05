import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/store/useAppStore';
import { DEFAULT_LETTER_DATA } from '@/data/template';
import { CallLetterPreview } from '@/components/preview/CallLetterPreview';

export function TemplatesPage() {
  const { loadLetterData } = useAppStore();

  const loadTemplate = () => {
    loadLetterData({ ...DEFAULT_LETTER_DATA } as Parameters<typeof loadLetterData>[0]);
  };

  return (
    <div className="p-6 h-full overflow-y-auto">
      <h2 className="text-2xl font-semibold mb-6">Templates</h2>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>IIM Mumbai - Official Call Letter</CardTitle>
            <CardDescription>
              Fixed official template matching the uploaded call letter format. Layout, fonts, spacing, and numbering remain unchanged.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={loadTemplate}>Use This Template</Button>
          </CardContent>
        </Card>
        <div className="overflow-auto max-h-[600px] border rounded-lg p-4 bg-neutral-100">
          <CallLetterPreview data={{ ...DEFAULT_LETTER_DATA } as Parameters<typeof CallLetterPreview>[0]['data']} />
        </div>
      </div>
    </div>
  );
}
