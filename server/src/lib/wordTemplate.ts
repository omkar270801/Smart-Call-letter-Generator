import PizZip from 'pizzip';

function replaceApplicationNumberInBlock(block: string): string {
  const paragraphRegex = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
  const textRegex = /(<w:t(?:\s[^>]*)?>)([\s\S]*?)(<\/w:t>)/g;
  const applicationNumberRegex =
    /\b(?:application|app\.?|registration)\s*(?:number|no\.?|#)\s*[:：#-]?\s*([A-Z0-9][A-Z0-9/_-]*\d[A-Z0-9/_-]*(?:\.[A-Z0-9/_-]+)*)/i;
  const decodeXml = (text: string) =>
    text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, value: string) => {
      if (value[0] === '#') {
        const codePoint = value[1].toLowerCase() === 'x'
          ? Number.parseInt(value.slice(2), 16)
          : Number.parseInt(value.slice(1), 10);
        return String.fromCodePoint(codePoint);
      }
      return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[value.toLowerCase()] || entity;
    });
  const encodeXml = (text: string) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  while (true) {
    const segments: Array<{
      start: number;
      end: number;
      contentStart: number;
      contentEnd: number;
      text: string;
    }> = [];
    let combinedText = '';

    for (const paragraph of block.matchAll(paragraphRegex)) {
      if (combinedText.length > 0) combinedText += ' ';
      const paragraphOffset = paragraph.index ?? 0;
      for (const textNode of paragraph[0].matchAll(textRegex)) {
        const text = decodeXml(textNode[2]);
        const start = combinedText.length;
        combinedText += text;
        const textNodeOffset = textNode.index ?? 0;
        segments.push({
          start,
          end: combinedText.length,
          contentStart: paragraphOffset + textNodeOffset + textNode[1].length,
          contentEnd: paragraphOffset + textNodeOffset + textNode[0].length - textNode[3].length,
          text,
        });
      }
    }

    const match = applicationNumberRegex.exec(combinedText);
    if (!match || match.index === undefined) return block;

    const valueStart = match.index + match[0].length - match[1].length;
    const valueEnd = valueStart + match[1].length;
    let insertedPlaceholder = false;
    const replacements = segments.flatMap((segment) => {
      const overlapStart = Math.max(valueStart, segment.start);
      const overlapEnd = Math.min(valueEnd, segment.end);
      if (overlapStart >= overlapEnd) return [];

      const localStart = overlapStart - segment.start;
      const localEnd = overlapEnd - segment.start;
      const replacement =
        segment.text.slice(0, localStart) +
        (insertedPlaceholder ? '' : '{{applicationNumber}}') +
        segment.text.slice(localEnd);
      insertedPlaceholder = true;
      return [{
        start: segment.contentStart,
        end: segment.contentEnd,
        text: encodeXml(replacement),
      }];
    });

    if (replacements.length === 0) return block;
    for (const replacement of replacements.sort((left, right) => right.start - left.start)) {
      block =
        block.slice(0, replacement.start) +
        replacement.text +
        block.slice(replacement.end);
    }
  }
}

export function normalizeApplicationNumberPlaceholder(docxBuffer: Buffer): {
  buffer: Buffer;
  changed: boolean;
} {
  const zip = new PizZip(docxBuffer);
  let changed = false;

  for (const name of Object.keys(zip.files).filter((entry) =>
    /^word\/(document|header\d+|footer\d+)\.xml$/.test(entry)
  )) {
    const originalXml = zip.file(name)?.asText() || '';
    const normalizedXml = originalXml
      .replace(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g, replaceApplicationNumberInBlock)
      .replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, replaceApplicationNumberInBlock);
    if (normalizedXml !== originalXml) {
      zip.file(name, normalizedXml);
      changed = true;
    }
  }

  return {
    buffer: changed
      ? zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' })
      : docxBuffer,
    changed,
  };
}
