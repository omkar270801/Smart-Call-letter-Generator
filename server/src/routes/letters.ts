import { Router, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import PDFDocument from 'pdfkit';
import { prisma } from '../lib/prisma';
import { AuthRequest, authMiddleware } from '../middleware/auth';

const router = Router();

const uploadDir = path.join(__dirname, '../../uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`),
});

const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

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
    res.status(500).json({ message: 'Failed to fetch letters' });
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
    res.status(500).json({ message: 'Failed to fetch letter' });
  }
});

router.post('/', async (req: AuthRequest, res: Response) => {
  try {
    const letter = await prisma.callLetter.create({ data: { ...(req.body as any), createdBy: req.userId as string } });
    res.status(201).json(letter);
  } catch (error) {
    res.status(500).json({ message: 'Failed to create letter', error: (error as Error).message });
  }
});

router.put('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const updated = await prisma.callLetter.updateMany({
      where: { id: String(req.params.id), createdBy: req.userId as string },
      data: req.body as any,
    });
    if (updated.count === 0) return res.status(404).json({ message: 'Letter not found' });

    const letter = await prisma.callLetter.findUnique({ where: { id: String(req.params.id) } });
    res.json(letter);
  } catch (error) {
    res.status(500).json({ message: 'Failed to update letter' });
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
    res.status(500).json({ message: 'Failed to duplicate letter' });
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
    res.status(500).json({ message: 'Failed to delete letter' });
  }
});

router.post('/upload-photo', upload.single('photo'), (req: AuthRequest, res: Response) => {
  if (!req.file) return res.status(400).json({ message: 'No file uploaded' });
  res.json({ url: `/uploads/${req.file.filename}` });
});

router.post('/generate-by-applications', async (req: AuthRequest, res: Response) => {
  try {
    const { applicationNumbers, template } = req.body as { applicationNumbers?: string[]; template?: any };
    if (!applicationNumbers || !Array.isArray(applicationNumbers) || applicationNumbers.length === 0) {
      return res.status(400).json({ message: 'applicationNumbers (string[]) required' });
    }

    const tpl = template || {};
    const clauseToggles = { ...CLAUSE_DEFAULTS, ...(tpl.clauseToggles || {}) };

    const created: any[] = [];
    for (const appNoRaw of applicationNumbers) {
      const appNo = String(appNoRaw || '').trim();
      if (!appNo) continue;

      const candidate = await prisma.candidate.findUnique({ where: { applicationNumber: appNo } });
      if (!candidate) continue;

      const existing = await prisma.callLetter.findFirst({
        where: { applicationNumber: appNo, createdBy: req.userId as string },
      });

      const baseData = {
        applicationNumber: candidate.applicationNumber,
        candidateName: candidate.name,
        position: candidate.position || tpl.position || 'Junior Assistant (Admin)',
        advertisementNumber: tpl.advertisementNumber || 'Admn/Rectt/2026/15',
        advertisementDate: tpl.advertisementDate || '27 May 2026',
        invitationDate: tpl.invitationDate || '',
        invitationDay: tpl.invitationDay || '',
        reportingTime: tpl.reportingTime || '09:00 AM',
        venue: tpl.venue || '',
        reportingLocation: tpl.reportingLocation || candidate.position || 'IIM Mumbai',
        officerName: tpl.officerName || '',
        officerDesignation: tpl.officerDesignation || 'Senior Executive Officer (Admin & HR)',
        attendanceDeadline: tpl.attendanceDeadline || '',
        email: candidate.email || tpl.email || '',
        mobileNumber: candidate.mobile || tpl.mobileNumber || '',
        selectionProcess: (tpl.selectionProcess && Array.isArray(tpl.selectionProcess))
          ? tpl.selectionProcess
          : ['Written Test', 'Computer Based Skill Test', 'Viva'],
        requiredDocuments: (tpl.requiredDocuments && Array.isArray(tpl.requiredDocuments))
          ? tpl.requiredDocuments
          : ['Marksheet', 'Degree Certificate', 'Identity Proof'],
        customDocuments: (tpl.customDocuments && Array.isArray(tpl.customDocuments))
          ? tpl.customDocuments
          : [],
        clauseToggles,
        paragraphOverrides: (tpl.paragraphOverrides && typeof tpl.paragraphOverrides === 'object')
          ? tpl.paragraphOverrides
          : {},
        isGovernmentEmployee: !!candidate.isGovernmentEmployee,
        hasDistanceEducation: !!candidate.hasDistanceEducation,
        hasCGPA: !!candidate.hasCGPA,
        candidateType: candidate.candidateType || 'experienced',
        status: 'generated',
        createdBy: req.userId,
      };

      if (existing) {
        const updated = await prisma.callLetter.update({
          where: { id: existing.id },
          data: baseData as any,
        });
        created.push(updated);
      } else {
        const letter = await prisma.callLetter.create({ data: baseData as any });
        created.push(letter);
      }
    }

    res.json({ message: `${created.length} letters generated`, letters: created });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Failed to generate letters', error: (error as Error).message });
  }
});

function drawLetterPDF(letter: any): Buffer {
  return new Promise<Buffer>((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 60, bufferPages: true });
      const chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const pageWidth = doc.page.width;
      const margin = doc.page.margins.left as number;
      const contentWidth = pageWidth - (doc.page.margins.left as number) - (doc.page.margins.right as number);

      const templateVars = buildTemplateVars(letter);
      const visibleParagraphs = getVisibleParagraphs(letter);
      const selectionText = formatSelectionProcess(letter.selectionProcess || []);
      const invitationDisplay = letter.invitationDay
        ? `${letter.invitationDate || ''} (${letter.invitationDay})`
        : letter.invitationDate || '';
      const venueFull = [letter.venue, letter.reportingLocation].filter(Boolean).join(', ');
      const candidateDisplayName = letter.candidateName || 'Applicant';

      const renderPageDecorations = () => {
        const pages = doc.bufferedPageRange();
        for (let i = 0; i < pages.count; i++) {
          doc.switchToPage(pages.start + i);
          doc.font('Helvetica').fontSize(9).fillColor('#888888');
          doc.text(
            `Page ${i + 1} of ${pages.count}`,
            doc.page.margins.left as number,
            doc.page.height - 40,
            { align: 'center', width: contentWidth }
          );
        }
      };

      const ensureSpace = (needed: number) => {
        const bottomMargin = 70;
        if (doc.y + needed > doc.page.height - bottomMargin) {
          doc.addPage();
        }
      };

      doc.font('Times-Roman').fontSize(11).fillColor('#222222');

      const greeting = `Dear ${candidateDisplayName},`;
      doc.font('Times-Roman').fontSize(11).fillColor('#222222').text(greeting, margin, doc.y);
      doc.moveDown(1.6);

      const intro1 = `With reference to your application for the position of `;
      const posBold = `${letter.position || ''}`;
      const intro2 = ` at ${letter.reportingLocation || ''} in response to the Institute Advertisement No. `;
      const advBold = `${letter.advertisementNumber || ''} dated ${letter.advertisementDate || ''}`;
      const intro3 = `, you are requested to appear for a ${selectionText} as per the following schedule:`;

      ensureSpace(60);
      doc.font('Times-Roman').fontSize(11).fillColor('#222222');
      doc.text(`1. `, { continued: true, indent: 0 });
      doc.text(intro1, { continued: true });
      doc.font('Times-Bold').text(posBold, { continued: true });
      doc.font('Times-Roman').text(intro2, { continued: true });
      doc.font('Times-Bold').text(advBold, { continued: true });
      doc.font('Times-Roman').text(intro3);

      doc.moveDown(1.2);

      // Build details table + photo
      const photoWidth = 108;
      const photoHeight = 130;
      const tableEndX = pageWidth - (doc.page.margins.right as number) - photoWidth - 16;
      const tableStartY = doc.y;

      const rows: [string, string][] = [
        ['Application No.', letter.applicationNumber || ''],
        ['Date of Invitation', invitationDisplay],
        ['Reporting Time', letter.reportingTime || ''],
        ['Venue for reporting', venueFull],
      ];
      const labelW = 140;
      const valueW = tableEndX - margin - labelW;
      const rowH = 30;

      // Outer border
      doc.lineWidth(1).strokeColor('#999999');
      doc.undash();
      doc.rect(margin, tableStartY, contentWidth, Math.max(photoHeight, rowH * rows.length)).stroke();

      // Vertical separator for photo
      doc.moveTo(tableEndX + 1, tableStartY)
        .lineTo(tableEndX + 1, tableStartY + Math.max(photoHeight, rowH * rows.length))
        .stroke();

      // Row lines and content
      for (let i = 0; i < rows.length; i++) {
        const y = tableStartY + i * rowH;
        // Horizontal row separator (except above first row)
        if (i > 0) {
          doc.moveTo(margin, y).lineTo(tableEndX, y).strokeColor('#cccccc').stroke();
        }
        // Label cell bg
        doc.save();
        doc.fillColor('#f4f6fa');
        doc.rect(margin, y, labelW, rowH).fill();
        doc.restore();

        // Label
        doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#333333');
        doc.text(rows[i][0], margin + 8, y + 9, { width: labelW - 16, lineGap: 2 });

        // Value
        doc.font('Times-Roman').fontSize(10.5).fillColor('#111111');
        doc.text(rows[i][1], margin + labelW + 8, y + 9, { width: valueW - 16, lineGap: 2 });
      }

      // Photo placeholder
      const photoX = tableEndX + 2;
      const photoY = tableStartY + 2;
      const innerW = photoWidth - 4;
      const innerH = photoHeight - 4;

      doc.save();
      doc.fillColor('#ffffff');
      doc.rect(photoX, photoY, innerW, innerH).fill();
      doc.strokeColor('#bbbbbb').lineWidth(0.5);
      doc.rect(photoX, photoY, innerW, innerH).stroke();
      doc.font('Helvetica').fontSize(8).fillColor('#666666');
      const photoText1 = 'Affix your recent colour';
      const photoText2 = 'passport size photograph';
      const photoText3 = '(35 mm x 45 mm)';
      const px = photoX + innerW / 2;
      doc.text(photoText1, photoX, photoY + innerH / 2 - 18, { align: 'center', width: innerW });
      doc.text(photoText2, { align: 'center', width: innerW });
      doc.text(photoText3, { align: 'center', width: innerW });
      doc.restore();

      doc.y = Math.max(tableStartY + photoHeight, tableStartY + rowH * rows.length) + 18;

      // Numbered paragraphs starting from 2
      let numIndex = 2;
      for (const para of visibleParagraphs) {
        ensureSpace(50);
        const plain = stripHtmlToPlain(para.content);
        const numLabel = `${numIndex}. `;
        doc.font('Times-Roman').fontSize(11).fillColor('#222222');
        if (para.bold) {
          doc.text(numLabel, { continued: true });
          doc.font('Times-Bold').text(plain);
        } else {
          doc.text(numLabel, { continued: true });
          doc.text(plain);
        }
        doc.moveDown(0.7);
        numIndex += 1;
      }

      doc.moveDown(2);

      // Signature block - align right
      ensureSpace(100);
      const sigWidth = 220;
      const sigX = pageWidth - (doc.page.margins.right as number) - sigWidth;
      doc.font('Times-Roman').fontSize(11).fillColor('#222222');
      doc.text('Yours sincerely,', sigX, doc.y, { width: sigWidth });
      doc.moveDown(0.4);
      doc.text('-SD-', sigX, doc.y, { width: sigWidth });
      doc.moveDown(1.2);
      if (letter.officerName) {
        doc.font('Times-Bold').fontSize(11).text(letter.officerName, sigX, doc.y, { width: sigWidth });
        doc.moveDown(0.2);
      }
      doc.font('Times-Bold').fontSize(11).text(letter.officerDesignation || '', sigX, doc.y, { width: sigWidth });
      doc.text(letter.reportingLocation || '', sigX, doc.y, { width: sigWidth });

      renderPageDecorations();
      doc.end();
    } catch (err) {
      reject(err);
    }
  }) as any;
}

router.get('/:id/pdf', async (req: AuthRequest, res: Response) => {
  try {
    const letter = await prisma.callLetter.findUnique({
      where: { id: String(req.params.id) },
    });
    if (!letter || letter.createdBy !== req.userId) return res.status(404).json({ message: 'Letter not found' });

    const buffer = await drawLetterPDF(letter);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="CallLetter_${letter.applicationNumber || letter.id}.pdf"`
    );
    res.setHeader('Content-Length', buffer.length);
    res.send(buffer);
  } catch (error) {
    console.error('PDF generation error:', error);
    res.status(500).json({
      message: 'Failed to generate PDF',
      error: (error as Error).message,
    });
  }
});

export default router;
