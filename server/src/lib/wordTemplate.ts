import PizZip from 'pizzip';

function replaceApplicationNumberInBlock(block: string): string {
  const paragraphRegex = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
  const textRegex = /(<w:t(?:\s[^>]*)?>)([\s\S]*?)(<\/w:t>)/g;
  const applicationNumberRegex =
    /\b(?:application|app\.?|registration)\s*(?:number|no\.?|#)\s*[^A-Z0-9\s]?\s*(?!\s*\{\{)(\[\s*\]|[A-Z0-9][A-Z0-9/_-]*\d[A-Z0-9/_-]*(?:\.[A-Z0-9/_-]+)*)?/i;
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

  const maximumReplacements = [...block.matchAll(/\b(?:application|app\.?|registration)\s*(?:number|no\.?|#)/gi)].length;
  let replacementsMade = 0;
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

    // Keep the first application-number placeholder and remove duplicate
    // placeholders plus a trailing quoted "App no." label from the same line.
    const applicationLabel = /\b(?:application|app\.?|registration)\s*(?:number|no\.?|#)/i.exec(combinedText);
    if (applicationLabel?.index !== undefined) {
      const placeholderPattern = /\{\{\s*applicationNumber\s*\}\}/gi;
      placeholderPattern.lastIndex = applicationLabel.index + applicationLabel[0].length;
      const firstPlaceholder = placeholderPattern.exec(combinedText);
      if (firstPlaceholder?.index !== undefined) {
        const tailStart = firstPlaceholder.index + firstPlaceholder[0].length;
        const tail = combinedText.slice(tailStart);
        const hasOpeningSquareBracket = combinedText[firstPlaceholder.index - 1] === '[';
        if (hasOpeningSquareBracket && !tail.includes(']')) {
          const insertion = segments.find((segment) => tailStart >= segment.start && tailStart <= segment.end);
          if (insertion) {
            const localIndex = tailStart - insertion.start;
            block = block.slice(0, insertion.contentStart) +
              encodeXml(insertion.text.slice(0, localIndex) + ']' + insertion.text.slice(localIndex)) +
              block.slice(insertion.contentEnd);
            continue;
          }
        }
        const duplicatePlaceholderTail = /^(?:[\s:;,#\-\u2013\u2014\[\]()\u201c\u201d"'\u2019]*\{\{\s*applicationNumber\s*\}\})+[\s:;,#\-\u2013\u2014\[\]()\u201c\u201d"'\u2019]*(?:\u201c?\s*app\s*no\.?\s*\u201d?[\s:;,#\-\u2013\u2014\[\]()\u201c\u201d"'\u2019]*)?$/i.test(tail);
        if (tail && duplicatePlaceholderTail) {
          const cleanup = segments.flatMap((segment) => {
            if (segment.end <= tailStart) return [];
            const localStart = Math.max(tailStart, segment.start) - segment.start;
            return [{
              start: segment.contentStart,
              end: segment.contentEnd,
              text: encodeXml(segment.text.slice(0, localStart)),
            }];
          });
          for (const replacement of cleanup.sort((left, right) => right.start - left.start)) {
            block = block.slice(0, replacement.start) + replacement.text + block.slice(replacement.end);
          }
          if (cleanup.length > 0) return block;
        }
        // Never run the literal-number normalizer against an already valid
        // placeholder line, even when there is nothing to clean after it.
        return block;
      }
    }

    const match = applicationNumberRegex.exec(combinedText);
    if (!match || match.index === undefined) return block;
    // A malformed or already-normalized label must never trap the API in an
    // unbounded loop while a candidate PDF is being generated.
    if (replacementsMade >= maximumReplacements) return block;

    const matchedValue = match[1] || '';
    const valueStart = match.index + match[0].length - matchedValue.length;
    const valueEnd = valueStart + matchedValue.length;
    // Some imported templates contain a fixed application number followed by
    // a colon and duplicate copies of that same number (sometimes bracketed).
    // When the remainder of the block is only those copies and separators,
    // discard it so rendering the placeholder cannot print the number again.
    const escapedValue = matchedValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const duplicateOnlyTail = matchedValue.length > 0
      // Only discard a tail when it actually contains a duplicate number.
      // A tail made solely of punctuation can be a closing bracket from the
      // template's `[{{applicationNumber}}]` wrapper and must be preserved.
      && new RegExp(`^(?:[\\s:\\uFF1A#\\-\\u2013\\u2014\\[\\]()]*${escapedValue})+[\\s:\\uFF1A#\\-\\u2013\\u2014\\[\\]()]*$`, 'i')
        .test(combinedText.slice(valueEnd));
    const replacementPlaceholder = matchedValue.startsWith('[')
      ? '[{{applicationNumber}}]'
      : '{{applicationNumber}}';
    let insertedPlaceholder = false;
    const replacements = segments.flatMap((segment) => {
      let replacementText = segment.text;
      if (duplicateOnlyTail && segment.end > valueEnd) {
        const overlapStart = Math.max(valueEnd, segment.start);
        const overlapEnd = segment.end;
        if (overlapStart < overlapEnd) {
          const localStart = overlapStart - segment.start;
          const localEnd = overlapEnd - segment.start;
          replacementText = replacementText.slice(0, localStart) + replacementText.slice(localEnd);
        }
      }
      if (!matchedValue && !insertedPlaceholder && valueStart >= segment.start && valueStart <= segment.end) {
        const localStart = valueStart - segment.start;
        const replacement = replacementText.slice(0, localStart) + replacementPlaceholder + replacementText.slice(localStart);
        insertedPlaceholder = true;
        return [{ start: segment.contentStart, end: segment.contentEnd, text: encodeXml(replacement) }];
      }
      const overlapStart = Math.max(valueStart, segment.start);
      const overlapEnd = Math.min(valueEnd, segment.end);
      if (overlapStart < overlapEnd) {
        const localStart = overlapStart - segment.start;
        const localEnd = overlapEnd - segment.start;
        const replacement =
          replacementText.slice(0, localStart) +
          (insertedPlaceholder ? '' : replacementPlaceholder) +
          replacementText.slice(localEnd);
        insertedPlaceholder = true;
        return [{
          start: segment.contentStart,
          end: segment.contentEnd,
          text: encodeXml(replacement),
        }];
      }
      if (replacementText !== segment.text) {
        return [{ start: segment.contentStart, end: segment.contentEnd, text: encodeXml(replacementText) }];
      }
      return [];
    });

    if (replacements.length === 0) return block;
    for (const replacement of replacements.sort((left, right) => right.start - left.start)) {
      block =
        block.slice(0, replacement.start) +
        replacement.text +
        block.slice(replacement.end);
    }
    replacementsMade += 1;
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
    let normalizedXml = originalXml.replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, (paragraph) => {
      const textRegex = /(<w:t(?:\s[^>]*)?>)([\s\S]*?)(<\/w:t>)/g;
      const segments: Array<{ contentStart: number; contentEnd: number }> = [];
      let combinedText = '';
      for (const textNode of paragraph.matchAll(textRegex)) {
        const textNodeOffset = textNode.index ?? 0;
        const text = textNode[2]
          .replace(/&amp;/gi, '&')
          .replace(/&lt;/gi, '<')
          .replace(/&gt;/gi, '>');
        combinedText += text;
        segments.push({
          contentStart: textNodeOffset + textNode[1].length,
          contentEnd: textNodeOffset + textNode[0].length - textNode[3].length,
        });
      }

      const labelMatch = /\b(?:Application\s*(?:No\.?|Number)|App\.?\s*(?:No\.?|Number)|Registration\s*(?:No\.?|Number))/i.exec(combinedText);
      if (!labelMatch) return paragraph;

      let prefix = labelMatch[0].replace(/\s+$/, '');
      if (/^App\b/i.test(prefix)) prefix = 'App no.';
      else if (/^Registration\b/i.test(prefix)) prefix = 'Registration No.';
      else prefix = /Number$/i.test(prefix) ? 'Application Number' : 'Application No.';
      const normalizedText = `${prefix} – {{applicationNumber}}`;
      if (segments.length === 0) return paragraph;

      let result = paragraph;
      const firstSegmentStart = Math.min(...segments.map((segment) => segment.contentStart));
      for (const segment of [...segments].sort((left, right) => right.contentStart - left.contentStart)) {
        if (segment.contentStart === firstSegmentStart) {
          const encoded = normalizedText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          result = result.slice(0, segment.contentStart) + encoded + result.slice(segment.contentEnd);
        } else {
          result = result.slice(0, segment.contentStart) + '' + result.slice(segment.contentEnd);
        }
      }
      return result;
    });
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

/** Convert the quoted labels used in legacy Word letters into template fields. */
export function normalizeCandidatePlaceholders(docxBuffer: Buffer): Buffer {
  const zip = new PizZip(docxBuffer);
  let changed = false;
  for (const name of Object.keys(zip.files).filter((entry) => /^word\/(document|header\d+|footer\d+)\.xml$/.test(entry))) {
    const file = zip.file(name);
    if (!file) continue;
    let fileChanged = false;
    let xml = file.asText();
    const textRegex = /(<w:t(?:\s[^>]*)?>)([\s\S]*?)(<\/w:t>)/g;
    const decodeXml = (text: string) =>
      text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, value: string) =>
        value[0] === '#'
          ? String.fromCodePoint(value[1].toLowerCase() === 'x'
            ? Number.parseInt(value.slice(2), 16)
            : Number.parseInt(value.slice(1), 10))
          : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[value.toLowerCase()] || entity));
    const encodeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const replacements: Array<[RegExp, string]> = [
      [/[\u201c\u201d"\u2018\u2019']\s*\{\{\s*candidateName\s*\}\}\s*[\u201c\u201d"\u2018\u2019']/gi, '{{candidateName}}'],
      [/[\u201c\u201d"\u2018\u2019']\s*candidate\s+name\s*[\u201c\u201d"\u2018\u2019']/gi, '{{candidateName}}'],
      [/[\u201c\u201d"\u2018\u2019']\s*(?:app\.?\s*no\.?|application\s+no\.?)\s*[\u201c\u201d"\u2018\u2019']/gi, '{{applicationNumber}}'],
      [/\bcandidate\s+name\b/gi, '{{candidateName}}'],
    ];
    for (const [pattern, replacement] of replacements) {
      const replacedXml = xml.replace(pattern, replacement);
      if (replacedXml !== xml) {
        xml = replacedXml;
        fileChanged = true;
        changed = true;
      }
    }
    xml = xml.replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, (paragraph) => {
      let combinedText = '';
      const segments: Array<{ start: number; end: number; contentStart: number; contentEnd: number; text: string }> = [];
      for (const textNode of paragraph.matchAll(textRegex)) {
        const text = decodeXml(textNode[2]);
        const start = combinedText.length;
        combinedText += text;
        const textNodeOffset = textNode.index ?? 0;
        segments.push({
          start,
          end: combinedText.length,
          contentStart: textNodeOffset + textNode[1].length,
          contentEnd: textNodeOffset + textNode[0].length - textNode[3].length,
          text,
        });
      }
      const applicationWithValue = combinedText.match(
        /^(.*?\b(?:Application\s*(?:No\.?|Number)|App\.?\s*(?:No\.?|Number)|Registration\s*(?:No\.?|Number)))(.*)$/i
      );
      if (applicationWithValue) {
        const label = applicationWithValue[1].match(
          /\b(?:Application\s*(?:No\.?|Number)|App\.?\s*(?:No\.?|Number)|Registration\s*(?:No\.?|Number))\s*$/i
        )?.[0] || applicationWithValue[1];
        const leadingText = applicationWithValue[1].slice(0, applicationWithValue[1].length - label.length);
        let prefix = label.replace(/\s+$/, '');
        if (/^App\b/i.test(prefix)) prefix = 'App no.';
        else if (/^Registration\b/i.test(prefix)) prefix = 'Registration No.';
        else prefix = /Number$/i.test(prefix) ? 'Application Number' : 'Application No.';
        const separator = combinedText.slice(applicationWithValue[1].length).match(/^\s*[-–—:]+\s*/)?.[0] || ' – ';
        const normalizedText = `${leadingText}${prefix}${separator}{{applicationNumber}}`;
        let textNodeIndex = 0;
        const replacedParagraph = paragraph.replace(textRegex, (_match, openTag: string, _text: string, closeTag: string) =>
          textNodeIndex++ === 0
            ? `${openTag}${encodeXml(normalizedText)}${closeTag}`
            : `${openTag}${closeTag}`
        );
        fileChanged = true;
        changed = true;
        return replacedParagraph;
      }
      if (/candidate\s+name/i.test(combinedText)) {
        const normalizedText = combinedText
          .replace(/[\u201c\u201d"\u2018\u2019']\s*candidate\s+name\s*[\u201c\u201d"\u2018\u2019']/gi, '{{candidateName}}')
          .replace(/\bcandidate\s+name\b/gi, '{{candidateName}}');
        if (normalizedText !== combinedText) {
          let textNodeIndex = 0;
          const replacedParagraph = paragraph.replace(textRegex, (_match, openTag: string, _text: string, closeTag: string) =>
            textNodeIndex++ === 0
              ? `${openTag}${encodeXml(normalizedText)}${closeTag}`
              : `${openTag}${closeTag}`
          );
          fileChanged = true;
          changed = true;
          return replacedParagraph;
        }
      }
      if (/[\u201c\u201d"\u2018\u2019']\s*\{\{\s*candidateName\s*\}\}\s*[\u201c\u201d"\u2018\u2019']/i.test(combinedText)) {
        const normalizedText = combinedText.replace(
          /[\u201c\u201d"\u2018\u2019']\s*\{\{\s*candidateName\s*\}\}\s*[\u201c\u201d"\u2018\u2019']/gi,
          '{{candidateName}}'
        );
        let textNodeIndex = 0;
        const replacedParagraph = paragraph.replace(textRegex, (_match, openTag: string, _text: string, closeTag: string) =>
          textNodeIndex++ === 0
            ? `${openTag}${encodeXml(normalizedText)}${closeTag}`
            : `${openTag}${closeTag}`
        );
        fileChanged = true;
        changed = true;
        return replacedParagraph;
      }
      const edits: Array<{ start: number; end: number; replacement: string }> = [];
      for (const [pattern, replacement] of replacements) {
        let searchFrom = 0;
        while (searchFrom < combinedText.length) {
          pattern.lastIndex = searchFrom;
          const match = pattern.exec(combinedText);
          if (!match || match.index === undefined) break;
          const valueStart = match.index;
          const valueEnd = valueStart + match[0].length;
          edits.push({ start: valueStart, end: valueEnd, replacement });
          searchFrom = valueEnd;
        }
        pattern.lastIndex = 0;
      }
      if (edits.length === 0) return paragraph;

      let result = paragraph;
      for (const segment of segments.sort((left, right) => right.contentStart - left.contentStart)) {
        let replacementText = segment.text;
        const segmentEdits = edits.filter((edit) =>
          edit.start < segment.end && edit.end > segment.start
        );
        for (const edit of segmentEdits.sort((left, right) => right.start - left.start)) {
          const overlapStart = Math.max(edit.start, segment.start);
          const overlapEnd = Math.min(edit.end, segment.end);
          const localStart = overlapStart - segment.start;
          const localEnd = overlapEnd - segment.start;
          const insert = edit.start >= segment.start && edit.start < segment.end
            ? edit.replacement
            : '';
          replacementText = replacementText.slice(0, localStart) + insert + replacementText.slice(localEnd);
        }
        if (replacementText !== segment.text) {
          result = result.slice(0, segment.contentStart) +
            encodeXml(replacementText) +
            result.slice(segment.contentEnd);
        }
      }
      fileChanged = true;
      changed = true;
      return result;
    });
    if (fileChanged) zip.file(name, xml);
  }
  return changed ? zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) : docxBuffer;
}
