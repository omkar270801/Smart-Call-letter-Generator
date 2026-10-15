import { useEffect, useRef, useState } from 'react';
import { renderAsync } from 'docx-preview';
import { templatesApi } from '@/lib/api';

interface InlineDocxPreviewProps {
  documentUrl: string;
  fieldMapping: Record<string, string>;
  templateData: Record<string, unknown>;
}

export function InlineDocxPreview({ documentUrl, fieldMapping, templateData }: InlineDocxPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mappingKey = JSON.stringify(fieldMapping);
  const dataKey = JSON.stringify(templateData);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !documentUrl) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const { data } = await templatesApi.previewWord({ documentPath: documentUrl, fieldMapping, templateData });
        if (cancelled) return;
        container.innerHTML = '';
        await renderAsync(data, container, container, {
          className: 'docx-preview-inline',
          inWrapper: true,
          breakPages: true,
          ignoreWidth: false,
          ignoreHeight: false,
        });
      } catch (e: unknown) {
        if (cancelled) return;
        const err = e as { response?: { data?: Blob | { message?: string } }; message?: string };
        if (err.response?.data instanceof Blob) {
          try {
            const text = await err.response.data.text();
            const parsed = JSON.parse(text) as { message?: string; error?: string };
            setError(parsed.message || parsed.error || 'Preview unavailable');
          } catch {
            setError('Preview unavailable');
          }
        } else {
          const data = err.response?.data as { message?: string } | undefined;
          setError(data?.message || err.message || 'Preview unavailable');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [documentUrl, mappingKey, dataKey]);

  return (
    <div className="relative bg-white shadow min-h-[600px] w-full overflow-auto">
      {loading && <p className="text-sm text-muted-foreground p-4">Rendering preview…</p>}
      {error && <p className="text-sm text-destructive p-4">{error}</p>}
      <div ref={containerRef} className="docx-preview-container p-2" />
    </div>
  );
}
