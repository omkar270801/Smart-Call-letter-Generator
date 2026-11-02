import { useEffect, useRef, useState } from 'react';
import { renderAsync } from 'docx-preview';
import { templatesApi } from '@/lib/api';

interface InlineDocxPreviewProps {
  documentUrl: string;
  fieldMapping: Record<string, string>;
  templateData: Record<string, unknown>;
}

function cssLengthToPixels(value: string): number {
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount)) return 0;
  if (value.endsWith('pt')) return amount * 96 / 72;
  if (value.endsWith('in')) return amount * 96;
  if (value.endsWith('mm')) return amount * 96 / 25.4;
  if (value.endsWith('cm')) return amount * 96 / 2.54;
  return amount;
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
        const pageSections = container.querySelectorAll<HTMLElement>('section.docx-preview-inline');
        pageSections.forEach((section) => {
          const sectionTop = section.getBoundingClientRect().top;
          const anchors = [...section.querySelectorAll<SVGSVGElement>('svg')]
            .filter((shape) => shape.querySelector('foreignObject'))
            .flatMap((shape) => {
              let paragraph = shape.parentElement;
              while (paragraph && paragraph !== section && paragraph.tagName !== 'P') {
                paragraph = paragraph.parentElement;
              }
              if (!paragraph || paragraph === section) return [];

              const style = shape.style;
              const paragraphTop = paragraph.getBoundingClientRect().top;
              const marginTop = cssLengthToPixels(style.marginTop);
              const height = shape.getBoundingClientRect().height || cssLengthToPixels(style.height);
              return [{
                shape,
                paragraph,
                left: style.marginLeft || '0px',
                top: paragraphTop - sectionTop + marginTop,
                reservedHeight: marginTop + height,
              }];
            });

          const paragraphHeights = new Map<HTMLElement, number>();
          anchors.forEach(({ paragraph, reservedHeight }) => {
            paragraphHeights.set(paragraph, Math.max(paragraphHeights.get(paragraph) || 0, reservedHeight));
          });
          paragraphHeights.forEach((height, paragraph) => {
            paragraph.style.minHeight = `${height}px`;
          });

          anchors.forEach(({ shape, left, top }) => {
            section.appendChild(shape);
            shape.style.setProperty('position', 'absolute', 'important');
            shape.style.setProperty('display', 'block');
            shape.style.setProperty('left', left, 'important');
            shape.style.setProperty('top', `${top}px`, 'important');
            shape.style.setProperty('margin', '0', 'important');
            shape.style.setProperty('z-index', '2', 'important');
          });
        });
        container.querySelectorAll<HTMLTableElement>('table').forEach((table) => {
          table.style.setProperty('float', 'none', 'important');
          table.style.setProperty('position', 'static', 'important');
          table.style.setProperty('clear', 'both');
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
  }, [documentUrl, mappingKey, dataKey, fieldMapping, templateData]);

  return (
    <div className="relative bg-white shadow min-h-[600px] w-full overflow-auto">
      {loading && <p className="text-sm text-muted-foreground p-4">Rendering preview…</p>}
      {error && <p className="text-sm text-destructive p-4">{error}</p>}
      <div ref={containerRef} className="docx-preview-container p-2" />
    </div>
  );
}
