import fs from 'fs';
import path from 'path';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import puppeteer from 'puppeteer';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { prisma } from './prisma';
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
    const tableGrids = [...documentXml.matchAll(/<w:tblGrid>([\s\S]*?)<\/w:tblGrid>/g)].map((match) =>
      [...match[1].matchAll(/<w:gridCol\s+w:w="(\d+)"\s*\/?\s*>/g)].map((column) => Number(column[1]))
    );
    let tableIndex = 0;
    return html.replace(/<table(\s[^>]*)?>/g, (tableTag) => {
      const grid = tableGrids[tableIndex++] || [];
      const total = grid.reduce((sum, width) => sum + width, 0);
      if (!total) return tableTag;
      const columns = grid
        .map((width) => `<col style="width:${((width / total) * 100).toFixed(4)}%">`)
        .join('');
      return `${tableTag}<colgroup>${columns}</colgroup>`;
    });
  } catch (error) {
    console.warn('Could not restore DOCX table column widths:', (error as Error).message);
    return html;
  }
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
      "  try { $word = [Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application') } catch { $word = New-Object -ComObject Word.Application }",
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
      if (fs.existsSync(pdfPath)) return;
      throw new Error('Microsoft Word did not create a PDF file.');
    } catch (error) {
      console.warn('Microsoft Word PDF export failed; using table-layout compatibility fallback:', (error as Error).message);
    }
  }

  const docxBuffer = fs.readFileSync(docxPath);
  const { value: mammothHtml } = await getMammoth().convertToHtml({ buffer: docxBuffer });
  const htmlContent = restoreDocxTableGrids(docxBuffer, mammothHtml);

  const styledHtmlContent = htmlContent.replace(
    /\bIIMM-[A-Z0-9]+-[A-Z0-9]+-\d{5}\b/g,
    (match) =>
      `<span style="display:inline-block; margin-left:110px; white-space:nowrap;">${match}</span>`
  );  const htmlDoc = `
<!doctype html>
<html>
<head>
<meta charset="utf-8"/>

<style>

@page {
  size: A4;
  margin: 25.4mm 20.8mm 25.4mm 30mm;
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
${styledHtmlContent}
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
      format: 'A4',
      margin: { top: '25.4mm', right: '20.8mm', bottom: '25.4mm', left: '30mm' },
      printBackground: true,
      preferCSSPageSize: true,
    });
  } finally {
    await browser.close();
  }
}

export async function generateLettersByApplications(applicationNumbers: string[], templateId: string, userId: string) {  console.log("======================================");
console.log("generateLettersByApplications CALLED");
console.log("Total applicationNumbers:", applicationNumbers.length);
console.log("Application numbers:", applicationNumbers);
console.log("======================================");
  const uniqueApplicationNumbers = [...new Set(
    applicationNumbers.map((applicationNumber) => String(applicationNumber || '').trim()).filter(Boolean)
  )];
  if (uniqueApplicationNumbers.length === 0) return [];
  const generatedDocumentDir = path.join(__dirname, '../../uploads/generated');
  if (!fs.existsSync(generatedDocumentDir)) fs.mkdirSync(generatedDocumentDir, { recursive: true });

  const savedTemplate = await prisma.recruitmentTemplate.findFirst({ where: { id: templateId, createdBy: userId } });
  if (!savedTemplate) throw new Error('Template not found');
  if (savedTemplate.type !== 'WORD' || !savedTemplate.documentPath) throw new Error('Select a saved Word template to generate call letters.');

 const sourcePath = path.join(
  __dirname,
  '../..',
  savedTemplate.documentPath.replace(/^[/\\]+/, '')
);
  if (!fs.existsSync(sourcePath)) throw new Error('Selected template file unavailable');

  const templateData = (savedTemplate.templateData || {}) as Record<string, any>;
  const fieldMapping = (savedTemplate.fieldMapping || {}) as Record<string, string>;

  const created: any[] = [];
  for (const appNoRaw of uniqueApplicationNumbers) {
    const appNo = String(appNoRaw || '').trim();
    if (!appNo) continue;
   const candidate = await prisma.candidate.findUnique({
  where: {
    applicationNumber: appNo,
  },
});

if (!candidate) {
  console.log(
    `Candidate NOT FOUND: ${appNo}`
  );
  continue;
}

console.log(
  `Generating letter: ${candidate.applicationNumber} - ${candidate.name}`
);

    const existing = await prisma.callLetter.findFirst({ where: { applicationNumber: appNo, createdBy: userId } });

    const candidateValues: Record<string, any> = {
      candidateName: String(candidate.name || '').trim(),
      name: String(candidate.name || '').trim(),
      applicationNumber: String(candidate.applicationNumber || '').trim(),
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
      ...Object.fromEntries(
        Object.entries(fieldMapping).map(([placeholder, source]) => [
          placeholder,
          renderString(sourceValues[source]),
        ])
      ),

      // Always use actual candidate database values
      candidateName: renderString(candidateValues.candidateName),
      name: renderString(candidateValues.name),
      applicationNumber: renderString(candidateValues.applicationNumber),
      position: renderString(candidateValues.position),
      email: renderString(candidateValues.email),
      mobile: renderString(candidateValues.mobile),
      mobileNumber: renderString(candidateValues.mobileNumber),
      candidateType: renderString(candidateValues.candidateType),
      isGovernmentEmployee: renderString(candidateValues.isGovernmentEmployee),
      hasDistanceEducation: renderString(candidateValues.hasDistanceEducation),
      hasCGPA: renderString(candidateValues.hasCGPA),
    };

    const values = buildPlaceholderValues(rawValues);

    const zip = new PizZip(fs.readFileSync(sourcePath));
    const doc = new Docxtemplater(zip, { paragraphLoop: true, linebreaks: true, delimiters: { start: '{{', end: '}}' }, nullGetter: () => '' });
    doc.render(values);
    const docxFilename = `${Date.now()}-${candidate.applicationNumber.replace(/[^a-zA-Z0-9._-]/g, '_')}.docx`;
    const generatedDocxPath = path.join(generatedDocumentDir, docxFilename);
    fs.writeFileSync(generatedDocxPath, doc.getZip().generate({ type: 'nodebuffer', compression: 'DEFLATE' }));

    const pdffilename = `${Date.now()}-${candidate.applicationNumber.replace(/[^a-zA-Z0-9._-]/g, '_')}.pdf`;
    const generatedPdfPath = path.join(generatedDocumentDir, pdffilename);
    try { await convertDocxToPdf(generatedDocxPath, generatedPdfPath); } catch (e) { console.warn('PDF conversion failed for', candidate.applicationNumber, e); }

    const tplStr = (key: string, fallback = ''): string => {
      const v = templateData?.[key];
      return typeof v === 'string' && v.length > 0 ? v : fallback;
    };
    const tplArr = (key: string): string[] => {
      const v = templateData?.[key];
      return Array.isArray(v) ? v.map((x) => String(x ?? '')) : [];
    };
    const tplObj = (key: string, def: any = {}): any => {
      const v = templateData?.[key];
      return v && typeof v === 'object' && !Array.isArray(v) ? v : def;
    };

    const resolvedCandidateType = (String(candidate.candidateType || 'experienced').toLowerCase() === 'fresher') ? 'fresher' : 'experienced';

    const baseData: any = {
      applicationNumber: String(candidate.applicationNumber || '').trim(),
      candidateName: String(candidate.name || '').trim(),
      position: String(candidate.position || '').trim(),
      advertisementNumber: tplStr('advertisementNumber'),
      advertisementDate: tplStr('advertisementDate'),
      invitationDate: tplStr('invitationDate'),
      invitationDay: tplStr('invitationDay'),
      reportingTime: tplStr('reportingTime'),
      venue: tplStr('venue'),
      reportingLocation: tplStr('reportingLocation'),
      officerName: tplStr('officerName', ''),
      officerDesignation: tplStr('officerDesignation', 'Senior Executive Officer (Admin & HR)'),
      attendanceDeadline: tplStr('attendanceDeadline', ''),
      email: String(candidate.email || '').trim(),
      mobileNumber: String(candidate.mobile || '').trim(),
      photoUrl: typeof templateData?.photoUrl === 'string' ? templateData.photoUrl : null,
      selectionProcess: tplArr('selectionProcess'),
      requiredDocuments: tplArr('requiredDocuments'),
      customDocuments: tplArr('customDocuments'),
      clauseToggles: tplObj('clauseToggles', {}),
      paragraphOverrides: tplObj('paragraphOverrides', {}),
      isGovernmentEmployee: Boolean(candidate.isGovernmentEmployee),
      hasDistanceEducation: Boolean(candidate.hasDistanceEducation),
      hasCGPA: Boolean(candidate.hasCGPA),
      candidateType: resolvedCandidateType,
      status: 'generated',
      qrCode: typeof templateData?.qrCode === 'string' ? templateData.qrCode : null,
      digitalSignature: typeof templateData?.digitalSignature === 'string' ? templateData.digitalSignature : null,
      templateSnapshot: {
        id: savedTemplate.id,
        name: savedTemplate.name,
        type: savedTemplate.type,
        documentPath: savedTemplate.documentPath,
        fieldMapping: savedTemplate.fieldMapping,
        templateData: savedTemplate.templateData,
      },
      generatedDocxPath: `/uploads/generated/${docxFilename}`,
      generatedPdfPath: fs.existsSync(generatedPdfPath) ? `/uploads/generated/${pdffilename}` : null,
      templateId: savedTemplate.id,
      candidateId: candidate.id,
      createdBy: userId
    };

    if (existing) {
      const { createdBy: _createdBy, ...updateData } = baseData;
      const updated = await prisma.callLetter.update({ where: { id: existing.id }, data: updateData as any });
      created.push(updated);
    } else {
      const letter = await prisma.callLetter.create({ data: baseData as any });
      created.push(letter);
    }
  }

  return created;
}

export default generateLettersByApplications;
