import { Router, Response } from 'express';
import { randomUUID } from 'crypto';
import os from 'os';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import PDFDocument from 'pdfkit';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import type mammothType from 'mammoth';
// Lazy-load mammoth (and its transitive deps like underscore).
// If mammoth cannot be resolved at server-boot time (package install issues),
// the server still starts, and Word template upload/import still works.
// Only DOCX->PDF conversion will error at call time.
let _mammoth: typeof mammothType | null = null;
let _mammothLoadError: string | null = null;
try {
  _mammoth = require('mammoth') as typeof mammothType;
} catch (e: any) {
  _mammothLoadError = String(e?.message || e || 'Failed to load mammoth');
  _mammoth = null;
}
const getMammoth = (): typeof mammothType => {
  if (!_mammoth) throw new Error(`Mammoth is unavailable (${_mammothLoadError || 'module not loaded'}). DOCX-to-PDF conversion cannot run.`);
  return _mammoth;
};
import puppeteer from 'puppeteer';
import { prisma } from '../lib/prisma';
import { AuthRequest, authMiddleware } from '../middleware/auth';
import { generateCandidatePdfBuffer, generateLettersByApplications, convertDocxToPdf } from '../lib/generator';

function serializeError(error: unknown): string {
  try {
    if (error === null || error === undefined) return 'Unknown error';
    if (typeof error === 'string') return error;
    const e: any = error;
    const parts: string[] = [];
    if (e.message) parts.push(String(e.message));
    if (e.code) parts.push(`[Code: ${e.code}]`);
    if (e.meta && typeof e.meta === 'object') parts.push(`Meta: ${JSON.stringify(e.meta)}`);
    if (e.target) parts.push(`Target: ${String(e.target)}`);
    if (Array.isArray(e.issues) && e.issues.length > 0) {
      parts.push(`Issues: ${e.issues.map((i: any) => JSON.stringify(i)).join(' | ')}`);
    }
    if (parts.length === 0) parts.push(JSON.stringify(error).slice(0, 1000));
    return parts.join(' ');
  } catch {
    try { return String((error as any)?.message || error); } catch { return 'Unknown error'; }
  }
}

const router = Router();

const uploadDir = path.join(__dirname, '../../uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

function resolveUploadPath(savedPath: string): string | null {
  const normalizedPath = savedPath.replace(/\\/g, '/');
  if (!normalizedPath.startsWith('/uploads/')) return null;
  const root = path.resolve(uploadDir);
  const resolved = path.resolve(__dirname, '../..', normalizedPath.slice(1));
  const relative = path.relative(root, resolved);
  return !relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) ? null : resolved;
}

function safeFileToken(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'CallLetter';
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => cb(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.webp'].includes(path.extname(file.originalname).toLowerCase())
      && ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype);
    cb(null, allowed);
  },
});

router.use(authMiddleware);

const CLAUSE_DEFAULTS: Record<string, boolean> = {
  subjectToEligibility: true,
  originalDocumentsRequired: true,
  selfAttestedCopies: true,
  nocRequired: true,
  distanceEducationClause: false,
  cgpaConversionClause: false,
  experienceCertificateClause: true,
  computerSkillTestQualifying: true,
  finalSelectionClause: true,
  noTADA: true,
  attendanceConfirmation: true,
  canvassingDisqualification: true,
};

type ParagraphTemplate = {
  id: string;
  clauseId: string;
  defaultContent: string;
  editable: boolean;
  hideForFresher?: boolean;
  bold?: boolean;
};

const PARAGRAPH_TEMPLATES: ParagraphTemplate[] = [
  { id: 'para1', clauseId: 'intro', defaultContent: '', editable: false },
  {
    id: 'para2',
    clauseId: 'subjectToEligibility',
    bold: true,
    defaultContent:
      'The {{selectionProcessText}} is completely provisional and subject to fulfilment of all requirements of eligibility, experience and other terms and conditions as per IIM ACT & STATUTES/GOI Norms currently applicable.',
    editable: true,
  },
  {
    id: 'para3',
    clauseId: 'selfAttestedCopies',
    defaultContent:
      'You are requested to bring this call letter along with self-attested copies of all relevant documents, including {{documentsList}}, as well as the original identity proof for verification at the time of the {{selectionProcessShort}}. The documents should be arranged strictly as per the checklist attached. In case any required document is not produced or is found incomplete, the candidature will not be considered for the selection process. Your cooperation in this regard is highly appreciated.',
    editable: true,
  },
  {
    id: 'para4',
    clauseId: 'originalDocumentsRequired',
    defaultContent:
      'You are provisionally eligible for the position, subject to verification of documents. In case you are found ineligible during document verification, your candidature shall be treated as null and void.',
    editable: true,
  },
  {
    id: 'para5',
    clauseId: 'nocRequired',
    defaultContent:
      'If you are currently working in Govt./Autonomous Bodies, and not applied through proper channel, in such case you are required to produce "No Objection Certificate" from your current employer at the time of written test. Otherwise, your candidature will not be considered further.',
    editable: true,
  },
  {
    id: 'para6',
    clauseId: 'distanceEducationClause',
    defaultContent:
      'In case, you have acquired any educational qualification through Distance Education, you must submit evidence in support of such course/programme that it was recognized through Distance Education Council (DEC), Govt. of India.',
    editable: true,
  },
  {
    id: 'para7',
    clauseId: 'cgpaConversionClause',
    defaultContent:
      'If grading (CGPA etc.) is awarded in any examination, equivalent marks and percentage is to be submitted at the time of document verification along with proof of conversion formula.',
    editable: true,
  },
  {
    id: 'para8',
    clauseId: 'experienceCertificateClause',
    defaultContent:
      'The experience certificate should contain the designation, post, pay level, nature of appointment, duration of service and brief job profile.',
    editable: true,
    hideForFresher: true,
  },
  {
    id: 'para9',
    clauseId: 'computerSkillTestQualifying',
    defaultContent:
      'The Computer-Based Skill Test shall be qualifying in nature, and candidates will be required to secure the minimum qualifying marks as prescribed by the Institute.',
    editable: true,
  },
  {
    id: 'para10',
    clauseId: 'finalSelectionClause',
    defaultContent:
      'The final selection will be based on the combined performance in the written test and post-related Viva, subject to qualifying the computer based skill test.',
    editable: true,
  },
  {
    id: 'para11',
    clauseId: 'noTADA',
    defaultContent: 'No TA/DA will be provided for attending the selection process.',
    editable: true,
  },
  {
    id: 'para12',
    clauseId: 'attendanceConfirmation',
    defaultContent:
      'You may confirm your acceptance for attending the selection process by e-mail to {{email}} at the earliest.',
    editable: true,
  },
  {
    id: 'para13',
    clauseId: 'canvassingDisqualification',
    defaultContent:
      'Canvassing in any form by any candidate will lead to disqualification of candidature of such candidate.',
    editable: true,
  },
  {
    id: 'para14',
    clauseId: 'attendanceConfirmation',
    defaultContent:
      'Please confirm your attendance for examination, in response to this email, by {{attendanceDeadline}}.',
    editable: true,
  },
];

function formatSelectionProcess(selected: string[]): string {
  if (!selected || selected.length === 0) return 'selection process';
  const lower = selected.map((s) => s.toLowerCase());
  if (lower.length === 1) return lower[0];
  if (lower.length === 2) return `${lower[0]} & ${lower[1]}`;
  return `${lower.slice(0, -1).join(', ')} & ${lower[lower.length - 1]}`;
}

function formatDocumentsList(documents: string[]): string {
  if (!documents || documents.length === 0) return 'all relevant documents';
  const lower = documents.map((d) => d.toLowerCase());
  if (lower.length <= 2) return lower.join(', ');
  return `${lower.slice(0, -1).join(', ')}, and ${lower[lower.length - 1]}`;
}

function replaceTemplateVars(content: string, vars: Record<string, string>): string {
  return content.replace(/\{\{(\w+)\}\}/g, (_m, key) => vars[key] ?? '');
}

function getEffectiveClauses(data: {
  clauseToggles?: Record<string, boolean> | null;
  isGovernmentEmployee: boolean;
  hasDistanceEducation: boolean;
  hasCGPA: boolean;
}): Record<string, boolean> {
  const toggles = { ...CLAUSE_DEFAULTS, ...(data.clauseToggles || {}) } as Record<string, boolean>;
  if (data.isGovernmentEmployee) toggles.nocRequired = true;
  if (data.hasDistanceEducation) toggles.distanceEducationClause = true;
  if (data.hasCGPA) toggles.cgpaConversionClause = true;
  return toggles;
}

function buildTemplateVars(data: any): Record<string, string> {
  const allDocs = [...(data.requiredDocuments || []), ...(data.customDocuments || [])];
  return {
    selectionProcessText: formatSelectionProcess(data.selectionProcess || []),
    selectionProcessShort: formatSelectionProcess(data.selectionProcess || []),
    documentsList: formatDocumentsList(allDocs),
    email: data.email || '',
    attendanceDeadline: data.attendanceDeadline || '',
    position: data.position || '',
    applicationNumber: data.applicationNumber || '',
    candidateName: data.candidateName || '',
    invitationDate: data.invitationDate || '',
    reportingTime: data.reportingTime || '',
    venue: data.venue || '',
    officerName: data.officerName || '',
    officerDesignation: data.officerDesignation || '',
    advertisementNumber: data.advertisementNumber || '',
    advertisementDate: data.advertisementDate || '',
    reportingLocation: data.reportingLocation || '',
  };
}

function stripHtmlToPlain(text: string): string {
  if (!text) return '';
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ');
}

function getVisibleParagraphs(data: any): { id: string; content: string; bold?: boolean }[] {
  const effectiveClauses = getEffectiveClauses({
    clauseToggles: data.clauseToggles as any,
    isGovernmentEmployee: !!data.isGovernmentEmployee,
    hasDistanceEducation: !!data.hasDistanceEducation,
    hasCGPA: !!data.hasCGPA,
  });
  const templateVars = buildTemplateVars(data);
  const overrides = (data.paragraphOverrides && typeof data.paragraphOverrides === 'object')
    ? (data.paragraphOverrides as Record<string, string>)
    : {};

  const result: { id: string; content: string; bold?: boolean }[] = [];
  for (const para of PARAGRAPH_TEMPLATES) {
    if (para.id === 'para1') continue;
    if (para.hideForFresher && String(data.candidateType || '').toLowerCase() === 'fresher') continue;
    if (effectiveClauses[para.clauseId] === false) continue;
    const content = overrides[para.id] || para.defaultContent;
    const replaced = replaceTemplateVars(content, templateVars);
    result.push({ id: para.id, content: replaced, bold: para.bold });
  }
  return result;
}

// DOCX->PDF conversion logic moved to `server/src/lib/generator.ts` and imported above.

router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const { status, position, search } = req.query;
    const where: Record<string, any> = { createdBy: req.userId };
    if (status) where.status = String(status);
    if (position) where.position = String(position);
    if (search) {
      where.OR = [
        { candidateName: { contains: String(search), mode: 'insensitive' } },
        { applicationNumber: { contains: String(search), mode: 'insensitive' } },
      ];
    }
    const letters = await prisma.callLetter.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
    });
    res.json(letters);
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch letters', error: serializeError(error) });
  }
});

router.delete('/', async (req: AuthRequest, res: Response) => {
  try {
    const status = String(req.query.status || '');
    if (status !== 'generated') {
      return res.status(400).json({ message: 'Only generated letters can be deleted in bulk' });
    }

    const deleted = await prisma.callLetter.deleteMany({
      where: { createdBy: req.userId as string, status: 'generated' },
    });
    res.json({ message: `${deleted.count} generated letters deleted`, count: deleted.count });
  } catch (error) {
    res.status(500).json({ message: 'Failed to delete generated letters', error: serializeError(error) });
  }
});

router.get('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const letter = await prisma.callLetter.findUnique({
      where: { id: String(req.params.id) },
    });
    if (!letter || letter.createdBy !== req.userId) return res.status(404).json({ message: 'Letter not found' });
    res.json(letter);
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch letter', error: serializeError(error) });
  }
});

router.post('/', async (req: AuthRequest, res: Response) => {
  try {
    const {
      id: _id,
      _id: _legacyId,
      photoPreview: _photoPreview,
      generatedDocxPath: _generatedDocxPath,
      generatedPdfPath: _generatedPdfPath,
      templateSnapshot: _templateSnapshot,
      ...body
    } = req.body as any;
    const data = {
      ...body,
      status: 'draft',
      createdBy: req.userId as string,
      selectionProcess: Array.isArray(body.selectionProcess) ? body.selectionProcess : [],
      requiredDocuments: Array.isArray(body.requiredDocuments) ? body.requiredDocuments : [],
      customDocuments: Array.isArray(body.customDocuments) ? body.customDocuments : [],
      clauseToggles: body.clauseToggles && typeof body.clauseToggles === 'object'
        ? body.clauseToggles
        : { ...CLAUSE_DEFAULTS },
      paragraphOverrides: body.paragraphOverrides && typeof body.paragraphOverrides === 'object'
        ? body.paragraphOverrides
        : {},
    };
    const letter = await prisma.callLetter.create({ data });
    res.status(201).json(letter);
  } catch (error) {
    res.status(500).json({ message: 'Failed to create letter', error: serializeError(error) });
  }
});

router.put('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const body = req.body as any;
    const {
      createdBy: _createdBy,
      id: _id,
      _id: _legacyId,
      photoPreview: _photoPreview,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      generatedDocxPath: _generatedDocxPath,
      generatedPdfPath: _generatedPdfPath,
      templateSnapshot: _templateSnapshot,
      ...rest
    } = body;
    const data: any = { ...rest };
    delete data.status;
    if (Array.isArray(body.selectionProcess)) data.selectionProcess = body.selectionProcess;
    if (Array.isArray(body.requiredDocuments)) data.requiredDocuments = body.requiredDocuments;
    if (Array.isArray(body.customDocuments)) data.customDocuments = body.customDocuments;
    if (body.clauseToggles && typeof body.clauseToggles === 'object') data.clauseToggles = body.clauseToggles;
    if (body.paragraphOverrides && typeof body.paragraphOverrides === 'object') data.paragraphOverrides = body.paragraphOverrides;

    const updated = await prisma.callLetter.updateMany({
      where: { id: String(req.params.id), createdBy: req.userId as string },
      data,
    });
    if (updated.count === 0) return res.status(404).json({ message: 'Letter not found' });

    const letter = await prisma.callLetter.findUnique({ where: { id: String(req.params.id) } });
    res.json(letter);
  } catch (error) {
    res.status(500).json({ message: 'Failed to update letter', error: serializeError(error) });
  }
});

router.post('/:id/duplicate', async (req: AuthRequest, res: Response) => {
  try {
    const original = await prisma.callLetter.findUnique({ where: { id: String(req.params.id) } });
    if (!original || original.createdBy !== req.userId) return res.status(404).json({ message: 'Letter not found' });

    const { id, createdAt, updatedAt, ...data } = original;
    const duplicate = await prisma.callLetter.create({
      data: {
        ...(data as any),
        status: 'draft',
        applicationNumber: `${original.applicationNumber}-COPY`,
        createdBy: req.userId as string,
      },
    });
    res.status(201).json(duplicate);
  } catch (error) {
    res.status(500).json({ message: 'Failed to duplicate letter', error: serializeError(error) });
  }
});

router.delete('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const deleted = await prisma.callLetter.deleteMany({
      where: { id: String(req.params.id), createdBy: req.userId as string },
    });
    if (deleted.count === 0) return res.status(404).json({ message: 'Letter not found' });
    res.json({ message: 'Letter deleted' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to delete letter', error: serializeError(error) });
  }
});

router.post('/upload-photo', upload.single('photo'), (req: AuthRequest, res: Response) => {
  if (!req.file) return res.status(400).json({ message: 'No file uploaded' });
  res.json({ url: `/uploads/${req.file.filename}` });
});

router.post('/candidate-pdfs/download-all', async (req: AuthRequest, res: Response) => {
  const applicationNumbers: unknown = req.body?.applicationNumbers;
  if (!Array.isArray(applicationNumbers) || applicationNumbers.length === 0 || applicationNumbers.length > 1000
    || applicationNumbers.some((applicationNumber) => typeof applicationNumber !== 'string' || !applicationNumber.trim())) {
    return res.status(400).json({ message: 'Select generated candidate call letters to download.' });
  }

  try {
    const selectedApplicationNumbers = [...new Set(applicationNumbers.map((applicationNumber: string) => applicationNumber.trim()))];
    const candidates = await prisma.candidate.findMany({
      where: {
        applicationNumber: { in: selectedApplicationNumbers },
        callLetterGenerated: true,
      },
      orderBy: { applicationNumber: 'asc' },
      select: { applicationNumber: true },
    });
    if (candidates.length === 0) {
      return res.status(400).json({ message: 'No generated call letters are available to download.' });
    }

    const archive = new PizZip();
    // PDF conversion is expensive (it starts Word or Chromium), so process a
    // small batch concurrently instead of making users wait for every letter
    // to finish one by one. Keep the limit low to avoid exhausting the host.
    const concurrency = Math.min(2, candidates.length);
    for (let start = 0; start < candidates.length; start += concurrency) {
      const batch = candidates.slice(start, start + concurrency);
      const pdfs = await Promise.all(batch.map((candidate) =>
        generateCandidatePdfBuffer(candidate.applicationNumber, req.userId as string)
      ));
      batch.forEach((candidate, index) => {
        archive.file(`CallLetter_${safeFileToken(candidate.applicationNumber)}.pdf`, pdfs[index]);
      });
    }

    const zipBuffer = archive.generate({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="Candidate_Call_Letters.zip"');
    res.setHeader('Content-Length', zipBuffer.length);
    return res.send(zipBuffer);
  } catch (error) {
    console.error('Failed to prepare candidate call-letter download.', serializeError(error));
    return res.status(500).json({ message: 'Failed to download candidate call letters.', error: serializeError(error) });
  }
});

router.post('/generate-by-applications', async (req: AuthRequest, res: Response) => {
  try {
    const { applicationNumbers, templateId } = req.body as { applicationNumbers?: string[]; templateId?: string };
    if (!applicationNumbers || !Array.isArray(applicationNumbers) || applicationNumbers.length === 0) {
      return res.status(400).json({ message: 'applicationNumbers (string[]) required' });
    }
    if (!templateId || typeof templateId !== 'string') {
      return res.status(400).json({ message: 'Select a saved recruitment template before generating letters.' });
    }

    const generated = await generateLettersByApplications(applicationNumbers, templateId, req.userId as string);
    res.json({ message: `${generated.count} letters generated for candidates`, count: generated.count, applicationNumbers: generated.applicationNumbers });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Failed to generate letters', error: serializeError(error) });
  }
});

router.get('/candidate/:applicationNumber/pdf', async (req: AuthRequest, res: Response) => {
  try {
    const applicationNumber = String(req.params.applicationNumber || '').trim();
    const buffer = await generateCandidatePdfBuffer(applicationNumber, req.userId as string);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="CallLetter_${safeFileToken(applicationNumber)}.pdf"`);
    res.setHeader('Content-Length', buffer.length);
    return res.send(buffer);
  } catch (error) {
    return res.status(500).json({ message: 'Failed to generate call letter PDF', error: serializeError(error) });
  }
});

router.get('/:id/docx', async (req: AuthRequest, res: Response) => {
  const letter = await prisma.callLetter.findFirst({ where: { id: String(req.params.id), createdBy: req.userId as string } });
  if (!letter?.generatedDocxPath) return res.status(404).json({ message: 'Generated Word letter not found.' });
  const filePath = resolveUploadPath(letter.generatedDocxPath);
  if (!filePath || !fs.existsSync(filePath)) return res.status(404).json({ message: 'Generated Word letter file is unavailable.' });
  res.download(filePath, `CallLetter_${letter.applicationNumber}.docx`);
});

// Legacy PDF renderer removed — generation is fully template-driven.

router.get('/:id/pdf', async (req: AuthRequest, res: Response) => {
  try {
    const letter = await prisma.callLetter.findUnique({
      where: { id: String(req.params.id) },
    });
    if (!letter || letter.createdBy !== req.userId) return res.status(404).json({ message: 'Letter not found' });
    // Only allow Word-template driven generation. If the letter already has generated PDF/Docx, serve it.
    if (!letter.templateId) {
      return res.status(400).json({ message: 'This letter was not generated from a Word template. Generate using a saved template first.' });
    }

    // Ensure template exists and regenerate if generated files are missing
    const template = await prisma.recruitmentTemplate.findFirst({ where: { id: letter.templateId, createdBy: req.userId as string } });
    if (!template) return res.status(404).json({ message: 'Associated template not found' });

    // A generated DOCX is the layout source of truth. Re-export it so older
    // letters also benefit from the table-width preserving PDF converter.
    if (letter.generatedPdfPath && !letter.generatedDocxPath) {
      const pdfFilePath = resolveUploadPath(letter.generatedPdfPath);
      if (pdfFilePath && fs.existsSync(pdfFilePath)) {
        const buffer = fs.readFileSync(pdfFilePath);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="CallLetter_${letter.applicationNumber || letter.id}.pdf"`);
        res.setHeader('Content-Length', buffer.length);
        return res.send(buffer);
      }
    }

    // If a generated DOCX exists, convert it on-the-fly and return
    if (letter.generatedDocxPath) {
      const docxFilePath = resolveUploadPath(letter.generatedDocxPath);
      if (docxFilePath && fs.existsSync(docxFilePath)) {
        const tempPdfPath = path.join(os.tmpdir(), `call-letter-${Date.now()}-${letter.id}.pdf`);
        try {
          await convertDocxToPdf(docxFilePath, tempPdfPath);
          const buffer = fs.readFileSync(tempPdfPath);
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', `attachment; filename="CallLetter_${letter.applicationNumber || letter.id}.pdf"`);
          res.setHeader('Content-Length', buffer.length);
          res.send(buffer);
          fs.unlink(tempPdfPath, () => undefined);
          return;
        } catch (pdfErr) {
          console.warn('DOCX-to-PDF conversion failed:', pdfErr);
          return res.status(500).json({ message: 'Failed to convert DOCX to PDF', error: String(pdfErr) });
        }
      }
    }

    // As a last step, regenerate the letter using the saved template and serve the newly created file
    try {
      const buffer = await generateCandidatePdfBuffer(letter.applicationNumber, req.userId as string);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="CallLetter_${letter.applicationNumber || letter.id}.pdf"`);
      res.setHeader('Content-Length', buffer.length);
      return res.send(buffer);
    } catch (err) {
      console.error('Regeneration error:', err);
      return res.status(500).json({ message: 'Failed to regenerate letter from template', error: String(err) });
    }
  } catch (error) {
    console.error('PDF generation error:', error);
    res.status(500).json({
      message: 'Failed to generate PDF',
      error: serializeError(error),
    });
  }
});

export default router;
