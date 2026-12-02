import fs from 'fs';
import path from 'path';
import os from 'os';
import { randomUUID } from 'crypto';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import puppeteer from 'puppeteer';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { prisma } from './prisma';
import { resolveTemplatePath } from './templatePath';
import { normalizeApplicationNumberPlaceholder, normalizeCandidatePlaceholders } from './wordTemplate';
import type { Candidate } from '@prisma/client';
const execFileAsync = promisify(execFile);

const possibleChromePaths = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  process.env.CHROME_PATH,
  process.env.CHROMIUM_PATH,
  process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe') : undefined,
  process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe') : undefined,
  process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'Google', 'Chrome', 'Application', 'chrome.exe') : undefined,
  process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : undefined,
  process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe') : undefined,
].filter(Boolean) as string[];

const possibleWordPaths = [
  process.env.WORD_EXECUTABLE_PATH,
  process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Microsoft Office', 'Office16', 'WINWORD.EXE') : undefined,
  process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Microsoft Office', 'root', 'Office16', 'WINWORD.EXE') : undefined,
  process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'Microsoft Office', 'Office16', 'WINWORD.EXE') : undefined,
  process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'Microsoft Office', 'root', 'Office16', 'WINWORD.EXE') : undefined,
].filter(Boolean) as string[];

function hasMicrosoftWord(): boolean {
  return possibleWordPaths.some((wordPath) => fs.existsSync(wordPath));
}

function getBrowserExecutablePath(): string | null {
  for (const execPath of possibleChromePaths) {
    if (execPath && fs.existsSync(execPath)) {
      return execPath;
    }
  }
  return null;
}

// lazy mammoth load
let _mammoth: any = null;
let _mammothLoadError: string | null = null;
try {
  _mammoth = require('mammoth');
} catch (e: any) {
  _mammothLoadError = String(e?.message || e || 'Failed to load mammoth');
  _mammoth = null;
}
const getMammoth = (): any => {
  if (!_mammoth) throw new Error(`Mammoth is unavailable (${_mammothLoadError || 'module not loaded'}). DOCX-to-PDF conversion cannot run.`);
  return _mammoth;
};

function renderString(v: any): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map((x) => String(x ?? '')).join(', ');
  if (typeof v === 'object') {
    try { return JSON.stringify(v); } catch { return ''; }
  }
  return String(v);
}

function cleanCandidateName(value: unknown): string {
  return String(value || '')
    .trim()
    .replace(/^[\u201c\u201d"'\u2018\u2019]+|[\u201c\u201d"'\u2018\u2019]+$/g, '')
    .trim();
}

function removeCandidateNameQuotes(xml: string, candidateName: string): string {
  if (!candidateName) return xml;
  const quoteCharacters = new Set(['"', "'", '\u201c', '\u201d', '\u2018', '\u2019']);
  const decodeXml = (text: string) => text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, value: string) => {
    if (value[0] === '#') {
      const codePoint = value[1].toLowerCase() === 'x'
        ? Number.parseInt(value.slice(2), 16)
        : Number.parseInt(value.slice(1), 10);
      return String.fromCodePoint(codePoint);
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[value.toLowerCase()] || entity;
  });
  const encodeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  return xml.replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, (paragraph) => {
    const textRegex = /(<w:t(?:\s[^>]*)?>)([\s\S]*?)(<\/w:t>)/g;
    const segments: Array<{ start: number; end: number; contentStart: number; contentEnd: number; text: string }> = [];
    let combinedText = '';
    for (const textNode of paragraph.matchAll(textRegex)) {
      const text = decodeXml(textNode[2]);
      const start = combinedText.length;
      combinedText += text;
      const offset = textNode.index ?? 0;
      segments.push({
        start,
        end: combinedText.length,
        contentStart: offset + textNode[1].length,
        contentEnd: offset + textNode[0].length - textNode[3].length,
        text,
      });
    }

    const quoteOffsets = new Set<number>();
    let searchFrom = 0;
    const normalizedText = combinedText.toLocaleLowerCase();
    const normalizedName = candidateName.toLocaleLowerCase();
    while (searchFrom < normalizedText.length) {
      const nameStart = normalizedText.indexOf(normalizedName, searchFrom);
      if (nameStart < 0) break;
      const nameEnd = nameStart + candidateName.length;
      let left = nameStart - 1;
      let right = nameEnd;
      while (left >= 0 && /\s/.test(combinedText[left])) left--;
      while (right < combinedText.length && /\s/.test(combinedText[right])) right++;
      if (left >= 0 && quoteCharacters.has(combinedText[left])) quoteOffsets.add(left);
      if (right < combinedText.length && quoteCharacters.has(combinedText[right])) quoteOffsets.add(right);
      searchFrom = nameEnd;
    }
    if (!quoteOffsets.size) return paragraph;

    let result = paragraph;
    for (const segment of [...segments].sort((a, b) => b.contentStart - a.contentStart)) {
      const localOffsets = [...quoteOffsets]
        .filter((offset) => offset >= segment.start && offset < segment.end)
        .map((offset) => offset - segment.start)
        .sort((a, b) => b - a);
      if (!localOffsets.length) continue;
      let text = segment.text;
      for (const offset of localOffsets) text = text.slice(0, offset) + text.slice(offset + 1);
      result = result.slice(0, segment.contentStart) + encodeXml(text) + result.slice(segment.contentEnd);
    }
    return result;
  });
}

function toSnakeCase(value: string): string {
  return String(value)
    .replace(/([A-Z])/g, '_$1')
    .replace(/^-/, '')
    .toLowerCase();
}

function toKebabCase(value: string): string {
  return String(value)
    .replace(/([A-Z])/g, '-$1')
    .replace(/^-/, '')
    .toLowerCase();
}

function toPascalCase(value: string): string {
  return String(value)
    .replace(/(?:^|[_-])(\w)/g, (_, chr) => String(chr).toUpperCase());
}

function addPlaceholderVariants(target: Record<string, string>, key: string, value: string): void {
  const variants = new Set([
    key,
    key.toLowerCase(),
    key.toUpperCase(),
    toSnakeCase(key),
    toKebabCase(key),
    toPascalCase(key),
  ]);

  for (const variant of variants) {
    if (!(variant in target)) {
      target[variant] = value;
    }
  }
}

function buildPlaceholderValues(values: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    addPlaceholderVariants(result, key, value);
  }
  return result;
}

/**
 * Mammoth preserves table content and merges, but not DOCX's tblGrid column
 * widths. Add those widths back when its HTML fallback is used so a saved
 * template's fixed columns do not become equally sized in the attached PDF.
 */
function restoreDocxTableGrids(docxBuffer: Buffer, html: string): string {
  try {
    const documentXml = new PizZip(docxBuffer).file('word/document.xml')?.asText() || '';
    const tables = [...documentXml.matchAll(/<w:tbl\b[\s\S]*?<\/w:tbl>/g)].map((tableMatch) => {
      const tableXml = tableMatch[0];
      const tableWidth = Number(tableXml.match(/<w:tblW\b[^>]*\bw:w="(\d+)"/)?.[1] || 0);
      const gridXml = tableXml.match(/<w:tblGrid>([\s\S]*?)<\/w:tblGrid>/)?.[1] || '';
      const columns = [...gridXml.matchAll(/<w:gridCol\s+w:w="(\d+)"\s*\/?\s*>/g)].map((column) => Number(column[1]));
      const isCallLetterDetails = columns.length === 4 && /Application No\./i.test(tableXml) && /passport size photograph/i.test(tableXml);
      const rowHeights = [...tableXml.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].map((rowMatch) => {
        const height = rowMatch[0].match(/<w:trHeight\b[^>]*\bw:val="(\d+)"/);
        return height ? Number(height[1]) : undefined;
      });
      return { tableWidth, columns, isCallLetterDetails, rowHeights };
    });
    let tableIndex = 0;
    return html.replace(/<table(\s[^>]*)?>([\s\S]*?)<\/table>/g, (_tableMatch, attributes = '', tableBody = '') => {
      const { tableWidth = 0, columns: grid = [], isCallLetterDetails = false, rowHeights = [] } = tables[tableIndex++] || {};
      const total = grid.reduce((sum, width) => sum + width, 0);
      if (!total) return `<table${attributes}>${tableBody}</table>`;
      const columns = grid
        .map((width) => `<col style="width:${(width * 25.4 / 1440).toFixed(3)}mm">`)
        .join('');
      const fixedWidth = tableWidth > 0 ? tableWidth : total;
      const style = `width:${(fixedWidth * 25.4 / 1440).toFixed(3)}mm;table-layout:fixed`;
      const className = isCallLetterDetails ? 'call-letter-details-table' : '';
      let rowIndex = 0;
      const bodyWithRowHeights = tableBody.replace(/<tr(\s[^>]*)?>/g, (rowTag: string) => {
        const height = rowHeights[rowIndex++];
        if (!height) return rowTag;
        const heightStyle = `height:${(height * 25.4 / 1440).toFixed(3)}mm`;
        if (/\sstyle="[^"]*"/.test(rowTag)) {
          return rowTag.replace(/\sstyle="([^"]*)"/, (_match, style) => ` style="${style};${heightStyle}"`);
        }
        return rowTag.replace(/>$/, ` style="${heightStyle}">`);
      });
      let tableAttributes = attributes || '';
      if (className) {
        if (/\sclass="[^"]*"/.test(tableAttributes)) {
          tableAttributes = tableAttributes.replace(/\sclass="([^"]*)"/, (_match: string, existing: string) => ` class="${existing} ${className}"`);
        } else {
          tableAttributes += ` class="${className}"`;
        }
      }
      if (/\sstyle="[^"]*"/.test(tableAttributes)) {
        tableAttributes = tableAttributes.replace(/\sstyle="([^"]*)"/, (_match: string, existing: string) => ` style="${existing};${style}"`);
      } else {
        tableAttributes += ` style="${style}"`;
      }
      return `<table${tableAttributes}><colgroup>${columns}</colgroup>${bodyWithRowHeights}</table>`;
    });
  } catch (error) {
    console.warn('Could not restore DOCX table column widths:', (error as Error).message);
    return html;
  }
}

function getDocxPageCss(docxBuffer: Buffer): { size: string; margin: string } {
  const documentXml = new PizZip(docxBuffer).file('word/document.xml')?.asText() || '';
  const section = documentXml.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/)?.[0] || '';
  const pageSize = section.match(/<w:pgSz\b([^>]*)\/?\s*>/)?.[1] || '';
  const pageMargins = section.match(/<w:pgMar\b([^>]*)\/?\s*>/)?.[1] || '';
  const attr = (source: string, name: string): number | undefined => {
    const value = source.match(new RegExp(`(?:^|\\s)w:${name}="(\\d+)"`))?.[1];
    return value ? Number(value) : undefined;
  };
  const twipsToMm = (twips: number) => `${(twips * 25.4 / 1440).toFixed(2)}mm`;
  const width = attr(pageSize, 'w');
  const height = attr(pageSize, 'h');
  const orientation = pageSize.match(/(?:^|\s)w:orient="([^"]+)"/)?.[1];
  const size = width && height
    ? orientation === 'landscape' && width < height
      ? `${twipsToMm(height)} ${twipsToMm(width)}`
      : `${twipsToMm(width)} ${twipsToMm(height)}`
    : 'A4';
  const top = attr(pageMargins, 'top');
  const right = attr(pageMargins, 'right');
  const bottom = attr(pageMargins, 'bottom');
  const left = attr(pageMargins, 'left');
  const margin = top !== undefined && right !== undefined && bottom !== undefined && left !== undefined
    ? `${twipsToMm(top)} ${twipsToMm(right)} ${twipsToMm(bottom)} ${twipsToMm(left)}`
    : '25.4mm 20.8mm 25.4mm 30mm';
  return { size, margin };
}

export async function convertDocxToPdf(docxPath: string, pdfPath: string): Promise<void> {
  // Use Word itself whenever it is installed. Unlike HTML conversion, Word
  // preserves fixed table widths, merged cells, images, and page layout from
  // the saved DOCX template.
  const wordAvailable = process.platform === 'win32' && hasMicrosoftWord();
  if (wordAvailable) {
    const psString = (value: string) => `'${value.replace(/'/g, "''")}'`;
    const script = [
      "$ErrorActionPreference = 'Stop'",
      '$word = $null',
      '$document = $null',
      'try {',
      '  $word = New-Object -ComObject Word.Application',
      '  $word.Visible = $false',
      '  $word.DisplayAlerts = 0',
      `  $document = $word.Documents.Open(${psString(docxPath)}, $false, $true, $false)`,
      `  $document.ExportAsFixedFormat(${psString(pdfPath)}, 17)`,
      '} finally {',
      '  if ($document -ne $null) { $document.Close(0) }',
      '  if ($word -ne $null) { $word.Quit() }',
      '}',
    ].join('\n');
    try {
      await execFileAsync('powershell.exe', ['-Sta', '-NoProfile', '-NonInteractive', '-Command', script], {
        windowsHide: true,
        timeout: 120000,
        maxBuffer: 1024 * 1024,
      });
      if (fs.existsSync(pdfPath) && fs.statSync(pdfPath).size > 0) return;
      throw new Error('Microsoft Word did not create a PDF file.');
    } catch (error) {
      try { fs.unlinkSync(pdfPath); } catch {}
      console.warn('Microsoft Word PDF export failed; using table-layout compatibility fallback:', (error as Error).message);
    }
  }

  const docxBuffer = fs.readFileSync(docxPath);
  const { value: mammothHtml } = await getMammoth().convertToHtml({ buffer: docxBuffer });
  const htmlContent = restoreDocxTableGrids(docxBuffer, mammothHtml);
  const pageCss = getDocxPageCss(docxBuffer);

  const htmlDoc = `
<!doctype html>
<html>
<head>
<meta charset="utf-8"/>

<style>

@page {
  size: ${pageCss.size};
  margin: ${pageCss.margin};
}

html,
body {
  margin: 0;
  padding: 0;
  color: #000;
  background: #fff;
  font-family: "Times New Roman", serif;
  font-size: 12pt;
  line-height: 1.15;
}

body {
  width: 100%;
}

table {
  border-collapse: collapse;
  width: 100%;
  table-layout: fixed;
}

td,
th {
  border: 1px solid #000;
  padding: 8px;
  vertical-align: middle;
  overflow-wrap: break-word;
}

.call-letter-details-table td:nth-child(3) {
  border: 0;
  padding: 0;
}

.call-letter-details-table td {
  padding: 0.26mm;
}

.call-letter-details-table td p {
  margin: 0;
}

/* ONLY Application Number */
.application-number {
  letter-spacing: 5px;
  white-space: nowrap;
}

img {
  max-width: 100%;
  height: auto;
}

p {
  margin: 0 0 8pt 0;
}

h1,
h2,
h3,
h4,
h5,
h6 {
  font-family: "Times New Roman", serif;
}

ul,
ol {
  margin: 0.5em 0;
  padding-left: 2em;
}

</style>

</head>

<body>
${htmlContent}
</body>
</html>
`;
  const executablePath = getBrowserExecutablePath();
  const launchOptions: any = {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  };
  if (executablePath) {
    launchOptions.executablePath = executablePath;
  }

  const browser = await puppeteer.launch({ ...launchOptions, timeout: 60000 });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 794, height: 1123, deviceScaleFactor: 1 });
    await page.setContent(htmlDoc, { waitUntil: 'load', timeout: 60000 });
    await page.emulateMediaType('print');
    await page.pdf({
      path: pdfPath,
      printBackground: true,
      preferCSSPageSize: true,
    });
  } finally {
    await browser.close();
  }
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatList(values: unknown[], conjunction: string): string {
  const items = values.map((value) => String(value ?? '').trim().toLowerCase()).filter(Boolean);
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} ${conjunction} ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} ${conjunction} ${items[items.length - 1]}`;
}

const applicationParagraphs = [
  ['subjectToEligibility', 'The {{selectionProcessText}} is completely <strong>provisional</strong> and subject to fulfilment of all requirements of eligibility, experience and other terms and conditions as per IIM ACT &amp; STATUTES/GOI Norms currently applicable.'],
  ['selfAttestedCopies', 'You are requested to bring this call letter along with self-attested copies of all relevant documents, including {{documentsList}}, as well as the original identity proof for verification at the time of the {{selectionProcessShort}}. The documents should be arranged strictly as per the checklist attached. In case any required document is not produced or is found incomplete, the candidature will not be considered for the selection process. Your cooperation in this regard is highly appreciated.'],
  ['originalDocumentsRequired', 'You are provisionally eligible for the position, subject to verification of documents. In case you are found ineligible during document verification, your candidature shall be treated as null and void.'],
  ['nocRequired', 'If you are currently working in Govt./Autonomous Bodies, and not applied through proper channel, in such case you are required to produce "No Objection Certificate" from your current employer at the time of written test. Otherwise, your candidature will not be considered further.'],
  ['distanceEducationClause', 'In case, you have acquired any educational qualification through Distance Education, you must submit evidence in support of such course/programme that it was <strong>recognized</strong> through Distance Education Council (DEC), Govt. of India.'],
  ['cgpaConversionClause', 'If grading (CGPA etc.) is awarded in any examination, equivalent marks and percentage is to be submitted at the time of document verification along with proof of conversion formula.'],
  ['experienceCertificateClause', 'The experience certificate should contain the designation, post, pay level, nature of appointment, duration of service and brief job profile.'],
  ['computerSkillTestQualifying', 'The Computer-Based Skill Test shall be qualifying in nature, and candidates will be required to secure the minimum qualifying marks as prescribed by the Institute.'],
  ['finalSelectionClause', 'The final selection will be based on the combined performance in the written test and post-related Viva, subject to qualifying the computer based skill test'],
  ['noTADA', 'No TA/DA will be provided for attending the selection process.'],
  ['attendanceConfirmation', 'You may confirm your acceptance for attending the selection process by e-mail to <a href="mailto:{{email}}">{{email}}</a> at the earliest.'],
  ['canvassingDisqualification', 'Canvassing in any form by any candidate will lead to disqualification of candidature of such candidate.'],
  ['attendanceConfirmation', 'Please confirm your attendance for examination, in response to this email, by {{attendanceDeadline}}.'],
] as const;

function renderApplicationTemplateHtml(candidate: Candidate, config: Record<string, any>): string {
  const selectionProcess = Array.isArray(config.selectionProcess) ? config.selectionProcess : [];
  const requiredDocuments = Array.isArray(config.requiredDocuments) ? config.requiredDocuments : [];
  const customDocuments = Array.isArray(config.customDocuments) ? config.customDocuments : [];
  const values: Record<string, string> = {
    candidateName: escapeHtml(candidate.name || ''),
    applicationNumber: escapeHtml(candidate.applicationNumber || ''),
    position: escapeHtml(candidate.position || config.position || ''),
    reportingLocation: escapeHtml(config.reportingLocation),
    advertisementNumber: escapeHtml(config.advertisementNumber),
    advertisementDate: escapeHtml(config.advertisementDate),
    invitationDate: escapeHtml(config.invitationDate),
    invitationDay: escapeHtml(config.invitationDay),
    reportingTime: escapeHtml(config.reportingTime),
    venue: escapeHtml(config.venue),
    officerDesignation: escapeHtml(config.officerDesignation),
    email: escapeHtml(config.email),
    attendanceDeadline: escapeHtml(config.attendanceDeadline),
    selectionProcessText: escapeHtml(formatList(selectionProcess, '&')),
    selectionProcessShort: escapeHtml(formatList(selectionProcess, '&')),
    documentsList: escapeHtml(formatList([...requiredDocuments, ...customDocuments], 'and')),
  };
  const replaceVars = (text: string) => text.replace(/\{\{(\w+)\}\}/g, (_match, key) => values[key] ?? '');
  const toggles = { ...(config.clauseToggles || {}) };
  if (candidate.isGovernmentEmployee) toggles.nocRequired = true;
  if (candidate.hasDistanceEducation) toggles.distanceEducationClause = true;
  if (candidate.hasCGPA) toggles.cgpaConversionClause = true;
  const overrides = config.paragraphOverrides && typeof config.paragraphOverrides === 'object' ? config.paragraphOverrides : {};
  const paragraphs = applicationParagraphs.map(([clauseId, content], index) => ({
    id: `para${index + 2}`,
    clauseId,
    content,
  })).filter(({ clauseId, id, content }) => {
    if (clauseId === 'experienceCertificateClause' && candidate.candidateType === 'fresher') return false;
    return toggles[clauseId] !== false && (overrides[id] || content);
  }).map(({ clauseId, id, content }) => {
    const override = overrides[id];
    return `<li${clauseId === 'subjectToEligibility' ? ' class="bold-provisional"' : ''}>${replaceVars(String(override || content))}</li>`;
  }).join('');
  const invitation = `${values.invitationDate}${values.invitationDay ? ` (${values.invitationDay})` : ''}`;
  return `<div class="call-letter-page">
    <p class="letter-greeting">Dear ${values.candidateName || 'Applicant'},</p>
    <ol class="numbered-list" start="1"><li>With reference to your application for the position of <strong>${values.position}</strong> at ${values.reportingLocation} in response to the Institute Advertisement No. <strong>${values.advertisementNumber} dated ${values.advertisementDate}</strong>, you are requested to appear for a ${values.selectionProcessText || 'selection process'} as per the following schedule:</li></ol>
    <p>&nbsp;</p>
    <table class="details-table"><tbody>
      <tr><td class="label-cell">Application No.</td><td class="value-cell">${values.applicationNumber}</td><td class="photo-cell" rowspan="4"><div class="photo-placeholder"><span>Affix your recent<br/>colour passport size<br/>photograph<br/>(35 mm x 45 mm)</span></div></td></tr>
      <tr><td class="label-cell">Date of Invitation</td><td class="value-cell">${invitation}</td></tr>
      <tr><td class="label-cell">Reporting Time</td><td class="value-cell">${values.reportingTime}</td></tr>
      <tr><td class="label-cell">Venue for reporting</td><td class="value-cell">${values.venue}, ${values.reportingLocation}</td></tr>
    </tbody></table>
    <p>&nbsp;</p>
    <ol class="numbered-list" start="2">${paragraphs}</ol>
    <div class="signature-block"><p>Yours sincerely,</p><p class="sd-line">-SD-</p><p class="officer-designation">${values.officerDesignation}</p></div>
  </div>`;
}

async function renderHtmlToPdf(htmlContent: string): Promise<Buffer> {
  const tempDir = path.join(os.tmpdir(), 'call-letter-generator');
  fs.mkdirSync(tempDir, { recursive: true });
  const pdfPath = path.join(tempDir, `${randomUUID()}.pdf`);
  const htmlDoc = `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: A4; margin: 0; }
    html, body { margin: 0; padding: 0; background: #fff; color: #000; font-family: 'Times New Roman', Times, serif; font-size: 12pt; line-height: 1.15; }
    .call-letter-page { box-sizing: border-box; width: 210mm; min-height: 297mm; padding: 25.4mm 20.8mm 25.4mm 30mm; position: relative; background: #fff; }
    .letter-greeting { margin: 0 0 8pt; }
    .numbered-list { list-style: decimal; padding-left: .49in; margin: 0; }
    .numbered-list > li { margin: 0; text-align: justify; }
    .call-letter-page strong { font-weight: bold; }
    .details-table { width: 100%; border-collapse: collapse; margin: 12pt 0; table-layout: fixed; }
    .details-table tr { height: 13mm; }
    .details-table td { border: 1px solid #000; padding: 4pt 8pt; vertical-align: middle; font-size: 12pt; }
    .details-table .label-cell { width: 28%; font-weight: bold; }
    .details-table .value-cell { width: 38%; font-weight: bold; }
    .details-table .photo-cell { width: 34%; text-align: center; vertical-align: middle; font-size: 12pt; font-weight: normal; }
    .photo-placeholder { box-sizing: border-box; width: 35mm; height: 45mm; border: 1px dashed #999; margin: 4pt auto; display: flex; align-items: center; justify-content: center; overflow: hidden; }
    .photo-placeholder span { font-size: 10pt; padding: 8px; text-align: center; }
    .signature-block { margin-top: 18pt; text-align: right; }
    .signature-block p { margin: 0; }
    .signature-block .sd-line { padding-right: 72pt; margin: 12pt 0 4pt; }
    .signature-block .officer-designation { font-weight: bold; }
  </style></head><body>${htmlContent}</body></html>`;
  const executablePath = getBrowserExecutablePath();
  const launchOptions: any = { headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] };
  if (executablePath) launchOptions.executablePath = executablePath;
  const browser = await puppeteer.launch({ ...launchOptions, timeout: 60000 });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 794, height: 1123, deviceScaleFactor: 1 });
    await page.setContent(htmlDoc, { waitUntil: 'load', timeout: 60000 });
    await page.emulateMediaType('print');
    await page.pdf({ path: pdfPath, printBackground: true, preferCSSPageSize: true });
    return fs.readFileSync(pdfPath);
  } finally {
    await browser.close();
    try { fs.unlinkSync(pdfPath); } catch {}
  }
}

async function renderCandidateDocx(candidate: Candidate, templateId: string, userId: string): Promise<Buffer> {
  const savedTemplate = await prisma.recruitmentTemplate.findFirst({ where: { id: templateId, createdBy: userId } });
  if (!savedTemplate) throw new Error('Template not found');
  if (savedTemplate.type !== 'WORD' || !savedTemplate.documentPath) throw new Error('Select a saved Word template to generate call letters.');

  const sourcePath = resolveTemplatePath(savedTemplate.documentPath);
  if (!sourcePath || !fs.existsSync(sourcePath)) throw new Error('Selected template file unavailable');

  const templateData = (savedTemplate.templateData || {}) as Record<string, any>;
  const fieldMapping = (savedTemplate.fieldMapping || {}) as Record<string, string>;
  const cleanName = cleanCandidateName(candidate.name);
  const candidateValues: Record<string, any> = {
    candidateName: cleanName,
    name: cleanName,
    applicationNumber: String(candidate.applicationNumber || '').trim(),
    appNo: String(candidate.applicationNumber || '').trim(),
    appNumber: String(candidate.applicationNumber || '').trim(),
    position: String(candidate.position || '').trim(),
    email: String(candidate.email || '').trim(),
    mobile: String(candidate.mobile || '').trim(),
    mobileNumber: String(candidate.mobile || '').trim(),
    candidateType: String(candidate.candidateType || 'experienced'),
    isGovernmentEmployee: Boolean(candidate.isGovernmentEmployee),
    hasDistanceEducation: Boolean(candidate.hasDistanceEducation),
    hasCGPA: Boolean(candidate.hasCGPA),
  };
  const sourceValues = { ...templateData, ...candidateValues };
  const rawValues: Record<string, string> = {
    ...Object.fromEntries(Object.entries(fieldMapping).map(([placeholder, source]) => [placeholder, renderString(sourceValues[source])])),
    ...Object.fromEntries(Object.entries(candidateValues).map(([key, value]) => [key, renderString(value)])),
  };
  const normalizedTemplate = normalizeApplicationNumberPlaceholder(fs.readFileSync(sourcePath));
  const candidateTemplate = normalizeCandidatePlaceholders(normalizedTemplate.buffer);
  const doc = new Docxtemplater(new PizZip(candidateTemplate), {
    paragraphLoop: true,
    linebreaks: true,
    delimiters: { start: '{{', end: '}}' },
    nullGetter: () => '',
  });
  doc.render(buildPlaceholderValues(rawValues));
  const renderedZip = doc.getZip();
  for (const name of Object.keys(renderedZip.files).filter((entry) =>
    /^word\/(document|header\d+|footer\d+)\.xml$/.test(entry)
  )) {
    const xml = renderedZip.file(name)?.asText() || '';
    const normalizedXml = removeCandidateNameQuotes(xml, cleanName);
    if (normalizedXml !== xml) renderedZip.file(name, normalizedXml);
  }
  return renderedZip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function generateCandidatePdfBuffer(applicationNumber: string, userId: string): Promise<Buffer> {
  const candidate = await prisma.candidate.findUnique({ where: { applicationNumber } }) as
    (Candidate & { callLetterGenerated: boolean; callLetterTemplateId: string | null }) | null;
  if (!candidate?.callLetterGenerated || !candidate.callLetterTemplateId) throw new Error('Generate the call letter from the Candidate Database first.');

  const savedTemplate = await prisma.recruitmentTemplate.findFirst({
    where: { id: candidate.callLetterTemplateId, createdBy: userId },
  });
  if (!savedTemplate) throw new Error('Template not found');
  const templateData = (savedTemplate.templateData || {}) as Record<string, any>;
  if (templateData.__applicationPreview || savedTemplate.documentPath?.endsWith('-application-template.docx')) {
    return renderHtmlToPdf(renderApplicationTemplateHtml(candidate, templateData));
  }

  const docxBuffer = await renderCandidateDocx(candidate, candidate.callLetterTemplateId, userId);
  const tempDir = path.join(os.tmpdir(), 'call-letter-generator');
  fs.mkdirSync(tempDir, { recursive: true });
  const tempId = randomUUID();
  const tempDocxPath = path.join(tempDir, `${tempId}.docx`);
  const tempPdfPath = path.join(tempDir, `${tempId}.pdf`);
  try {
    fs.writeFileSync(tempDocxPath, docxBuffer);
    await convertDocxToPdf(tempDocxPath, tempPdfPath);
    return fs.readFileSync(tempPdfPath);
  } finally {
    try { fs.unlinkSync(tempDocxPath); } catch {}
    try { fs.unlinkSync(tempPdfPath); } catch {}
  }
}

export async function generateLettersByApplications(applicationNumbers: string[], templateId: string, userId: string) {
  const uniqueApplicationNumbers = [...new Set(
    applicationNumbers.map((applicationNumber) => String(applicationNumber || '').trim()).filter(Boolean)
  )];
  if (uniqueApplicationNumbers.length === 0) return { count: 0, applicationNumbers: [] as string[] };

  const savedTemplate = await prisma.recruitmentTemplate.findFirst({ where: { id: templateId, createdBy: userId } });
  if (!savedTemplate) throw new Error('Template not found');
  if (savedTemplate.type !== 'WORD' || !savedTemplate.documentPath) throw new Error('Select a saved Word template to generate call letters.');
  const sourcePath = resolveTemplatePath(savedTemplate.documentPath);
  if (!sourcePath || !fs.existsSync(sourcePath)) throw new Error('Selected template file unavailable');

  const candidates = await prisma.candidate.findMany({
    where: { applicationNumber: { in: uniqueApplicationNumbers } },
  });
  if (candidates.length) {
    for (const candidate of candidates) {
      await renderCandidateDocx(candidate, savedTemplate.id, userId);
    }
    await prisma.candidate.updateMany({
      where: { id: { in: candidates.map((candidate) => candidate.id) } },
      data: { callLetterGenerated: true, callLetterTemplateId: savedTemplate.id, emailSent: false },
    });
  }
  return { count: candidates.length, applicationNumbers: candidates.map((candidate) => candidate.applicationNumber) };
}

export default generateLettersByApplications;
