import { Router, Response } from 'express';
import multer from 'multer';
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import { prisma } from '../lib/prisma';
import { AuthRequest, authMiddleware } from '../middleware/auth';
import { resolveTemplatePath } from '../lib/templatePath';
import {
  normalizeApplicationNumberPlaceholder,
  normalizeCandidatePlaceholders,
} from '../lib/wordTemplate';

const router = Router();

router.use(authMiddleware);

const documentDir = path.join(__dirname, '../../uploads/templates');

fs.mkdirSync(documentDir, { recursive: true });

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function plainText(value: unknown): string {
  if (Array.isArray(value)) return value.map((item) => plainText(item)).filter(Boolean).join(', ');
  if (value && typeof value === 'object') return Object.values(value as Record<string, unknown>).map(plainText).filter(Boolean).join(' ');
  return String(value ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function createApplicationWordTemplate(config: Record<string, unknown>): Buffer {
  const lines: Array<{ text: string; bold?: boolean }> = [
    { text: 'INDIAN INSTITUTE OF MANAGEMENT MUMBAI', bold: true },
    { text: 'CALL LETTER', bold: true },
    { text: '' },
    { text: 'Candidate Name: {{candidateName}}' },
    { text: 'Application Number: {{applicationNumber}}' },
  ];
  const fields: Array<[string, string]> = [
    ['Position', 'position'],
    ['Advertisement Number', 'advertisementNumber'],
    ['Advertisement Date', 'advertisementDate'],
    ['Invitation Date', 'invitationDate'],
    ['Invitation Day', 'invitationDay'],
    ['Reporting Time', 'reportingTime'],
    ['Reporting Location', 'reportingLocation'],
    ['Venue', 'venue'],
    ['Officer Name', 'officerName'],
    ['Officer Designation', 'officerDesignation'],
    ['Attendance Deadline', 'attendanceDeadline'],
    ['Contact Email', 'email'],
    ['Selection Process', 'selectionProcess'],
    ['Required Documents', 'requiredDocuments'],
  ];
  for (const [label, key] of fields) {
    const value = plainText(config[key]);
    if (value) lines.push({ text: `${label}: ${value}` });
  }
  const paragraphOverrides = config.paragraphOverrides;
  if (paragraphOverrides && typeof paragraphOverrides === 'object') {
    for (const value of Object.values(paragraphOverrides as Record<string, unknown>)) {
      const text = plainText(value);
      if (text) lines.push({ text });
    }
  }

  const body = lines.map(({ text, bold }) => `<w:p><w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`).join('');
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style></w:styles>`;
  const zip = new PizZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  zip.file('word/document.xml', documentXml);
  zip.file('word/styles.xml', stylesXml);
  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const wordUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, documentDir);
    },

    filename: (_req, file, cb) => {
      const safeName = file.originalname.replace(
        /[^a-zA-Z0-9._-]/g,
        '_'
      );

      cb(null, `${randomUUID()}-${safeName}`);
    },
  }),

  limits: {
    fileSize: 10 * 1024 * 1024,
  },

  fileFilter: (_req, file, cb) => {
    // The importer reads the OOXML ZIP package; legacy .doc files cannot be
    // parsed here. Some browsers report DOCX as application/zip or octet-stream,
    // so use the filename extension as the reliable format check.
    if (!/\.docx$/i.test(file.originalname)) {
      return cb(new Error('Please choose a .docx Word document. Legacy .doc files are not supported.'));
    }
    cb(null, true);
  },
});

function handleWordUpload(
  req: AuthRequest,
  res: Response,
  next: (error?: unknown) => void
) {
  wordUpload.single('document')(req, res, (error) => {
    if (error) {
      const message =
        (error as { code?: string }).code === 'LIMIT_FILE_SIZE'
          ? 'The uploaded file exceeds the 10 MB limit.'
          : error instanceof Error && error.message
            ? error.message
            : 'Unable to upload Word document.';
      return res.status(400).json({ message });
    }
    next();
  });
}

const FIELD_OPTIONS = [
  'candidateName',
  'applicationNumber',
  'email',
  'mobileNumber',
  'candidateType',
  'isGovernmentEmployee',
  'hasDistanceEducation',
  'hasCGPA',
  'position',
  'advertisementNumber',
  'advertisementDate',
  'invitationDate',
  'invitationDay',
  'reportingTime',
  'venue',
  'reportingLocation',
  'officerName',
  'officerDesignation',
  'attendanceDeadline',
  'selectionProcess',
  'requiredDocuments',
];

function inferCandidateField(placeholder: string): string {
  const normalized = placeholder.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (['candidatename', 'name'].includes(normalized)) return 'candidateName';
  if (['applicationno', 'applicationnumber', 'appno', 'registrationno', 'registrationnumber'].includes(normalized)) return 'applicationNumber';
  return '';
}

function detectPlaceholders(docxBuffer: Buffer): string[] {
  const zip = new PizZip(docxBuffer);

  const xml = Object.keys(zip.files)
    .filter((name) =>
      /^word\/(document|header\d+|footer\d+)\.xml$/.test(name)
    )
    .map((name) => zip.file(name)?.asText() || '')
    .join('');

  return [
    ...new Set(
      Array.from(
        xml.matchAll(/{{\s*([\w.-]+)\s*}}/g),
        (match) => match[1]
      )
    ),
  ];
}

/* =========================
   IMPORT WORD TEMPLATE
========================= */

router.post(
  '/word/import',
  handleWordUpload,
  async (req: AuthRequest, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({
          message: 'A .docx file is required (maximum 10 MB).',
        });
      }

      let placeholders: string[];
      let normalized: ReturnType<typeof normalizeApplicationNumberPlaceholder>;
      const uploadedBuffer = fs.readFileSync(req.file.path);

      try {
        normalized = normalizeApplicationNumberPlaceholder(uploadedBuffer);
        const candidateNormalized = normalizeCandidatePlaceholders(normalized.buffer);
        normalized = {
          buffer: candidateNormalized,
          changed: normalized.changed || candidateNormalized !== normalized.buffer,
        };
        placeholders = detectPlaceholders(normalized.buffer);
      } catch {
        fs.unlink(req.file.path, () => undefined);

        return res.status(400).json({
          message: 'The uploaded file is not a valid DOCX document.',
        });
      }

      if (normalized.changed) fs.writeFileSync(req.file.path, normalized.buffer);

      const documentPath =
        `/uploads/templates/${req.file.filename}`;

      const result: any = {
        documentPath,
        originalName: req.file.originalname,
        placeholders,

        suggestedMapping: Object.fromEntries(
          placeholders.map((field) => [
            field,
            FIELD_OPTIONS.includes(field) ? field : inferCandidateField(field),
          ])
        ),
      };

      const maybeName = req.body?.name;

      if (
        maybeName &&
        typeof maybeName === 'string' &&
        maybeName.trim().length > 0
      ) {
        try {
          const mapping = Object.fromEntries(
            placeholders.map((placeholder) => [
              placeholder,
              FIELD_OPTIONS.includes(placeholder)
                ? placeholder
                : inferCandidateField(placeholder),
            ])
          );

          const template =
            await prisma.recruitmentTemplate.create({
              data: {
                name: maybeName.trim(),

                description:
                  typeof req.body.description === 'string'
                    ? req.body.description
                    : null,

                type: 'WORD',

                position:
                  typeof req.body.position === 'string'
                    ? req.body.position
                    : null,

                documentPath,

                fieldMapping: mapping,

                templateData: {},

                config: {},

                createdBy: req.userId as string,
              },
            });

          result.template = template;
        } catch (err) {
          console.warn(
            'Failed to auto-create template:',
            err
          );
        }
      }

      return res.status(201).json(result);
    } catch (error) {
      return res.status(500).json({
        message: 'Unable to import Word template',
        error: (error as Error).message,
      });
    }
  }
);

/* =========================
   WORD TEMPLATE PREVIEW
========================= */

router.post(
  '/word/preview',
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        documentPath,
        fieldMapping = {},
        templateData = {},
      } = req.body || {};

      const filePath = typeof documentPath === 'string' ? resolveTemplatePath(documentPath) : null;
      if (!filePath) {
        return res.status(400).json({
          message: 'A valid imported document is required.',
        });
      }

      if (!fs.existsSync(filePath)) {
        return res.status(404).json({
          message: 'Word template file is unavailable.',
        });
      }

     const sample: Record<string, string> = {
  ...templateData,

  candidateName: String(templateData.candidateName || 'Aashesh Pareek'),
  // Show a representative value in the template editor so wrappers such as
  // `[{{applicationNumber}}]` are visible as a complete pair of brackets.
  applicationNumber: String(templateData.applicationNumber || 'IIMM-JA-GA-00126'),
  position: '',
  email: '',
  mobileNumber: '',
  candidatePhoto: '',
};

      const values = Object.fromEntries(
        Object.entries(
          fieldMapping as Record<string, string>
        ).map(([placeholder, source]) => [
          placeholder,
          String(sample[source] ?? ''),
        ])
      );

      const applicationNormalized = normalizeApplicationNumberPlaceholder(fs.readFileSync(filePath));
      const previewTemplateBuffer = normalizeCandidatePlaceholders(applicationNormalized.buffer);
      const doc = new Docxtemplater(
        new PizZip(previewTemplateBuffer),
        {
          paragraphLoop: true,
          linebreaks: true,
          delimiters: {
            start: '{{',
            end: '}}',
          },
          nullGetter: () => '',
        }
      );

      doc.render(values);

      const output = doc.getZip().generate({
        type: 'nodebuffer',
        compression: 'DEFLATE',
      });

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );

      return res.send(output);
    } catch (error) {
      return res.status(400).json({
        message: 'Unable to render Word preview',
        error: (error as Error).message,
      });
    }
  }
);

/* =========================
   DOWNLOAD WORD TEMPLATE
========================= */

router.get(
  '/:id/word/download',
  async (req: AuthRequest, res: Response) => {
    try {
      const template =
        await prisma.recruitmentTemplate.findFirst({
          where: {
            id: String(req.params.id),
            createdBy: req.userId as string,
          },
        });

      if (!template?.documentPath) {
        return res.status(404).json({
          message: 'Word template not found',
        });
      }

      const filePath = resolveTemplatePath(template.documentPath);

      if (!filePath || !fs.existsSync(filePath)) {
        return res.status(404).json({
          message: 'Word template file is unavailable',
        });
      }

      return res.download(filePath);
    } catch (error) {
      return res.status(500).json({
        message: 'Unable to download Word template',
        error: (error as Error).message,
      });
    }
  }
);

/* =========================
   GET ALL TEMPLATES
========================= */

router.get(
  '/',
  async (req: AuthRequest, res: Response) => {
    try {
      const templates =
        await prisma.recruitmentTemplate.findMany({
          where: {
            createdBy: req.userId as string,
          },

          orderBy: {
            updatedAt: 'desc',
          },
        });

      return res.json(templates);
    } catch (error) {
      return res.status(500).json({
        message: 'Failed to load templates',
        error: (error as Error).message,
      });
    }
  }
);

/* =========================
   CREATE TEMPLATE
========================= */

router.post(
  '/',
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        name,
        config,
        description,
        type,
        position,
        documentPath,
        fieldMapping,
        templateData,
      } = req.body || {};

      if (!name || typeof name !== 'string') {
        return res.status(400).json({
          message: 'Template name is required.',
        });
      }

      const isWordTemplate = type === 'WORD';
      const wordFilePath = isWordTemplate && typeof documentPath === 'string'
        ? resolveTemplatePath(documentPath)
        : null;

      if (
        !isWordTemplate &&
        (!config || typeof config !== 'object')
      ) {
        return res.status(400).json({
          message:
            'Template configuration is required for application templates.',
        });
      }

      if (
        isWordTemplate &&
        (!wordFilePath || !fs.existsSync(wordFilePath))
      ) {
        return res.status(400).json({
          message:
            'Import the Word document before saving the template.',
        });
      }

      const applicationConfig = config && typeof config === 'object'
        ? config as Record<string, unknown>
        : {};
      const generatedDocumentPath = !isWordTemplate
        ? `/uploads/templates/${randomUUID()}-application-template.docx`
        : null;
      if (generatedDocumentPath) {
        const generatedPath = resolveTemplatePath(generatedDocumentPath);
        if (!generatedPath) throw new Error('Unable to create the generated Word template.');
        fs.writeFileSync(generatedPath, createApplicationWordTemplate(applicationConfig));
      }

      const template =
        await prisma.recruitmentTemplate.create({
          data: {
            name: name.trim(),

            config:
              config && typeof config === 'object'
                ? config
                : {},

            description:
              typeof description === 'string'
                ? description
                : null,

            type: 'WORD',

            position:
              typeof position === 'string'
                ? position
                : null,

            documentPath: isWordTemplate ? documentPath : generatedDocumentPath,

            fieldMapping:
              fieldMapping &&
              typeof fieldMapping === 'object'
                ? fieldMapping
                : {},

            templateData: isWordTemplate
              ? templateData && typeof templateData === 'object' ? templateData : {}
              : { ...applicationConfig, __applicationPreview: true },

            createdBy: req.userId as string,
          },
        });

      return res.status(201).json(template);
    } catch (error) {
      return res.status(500).json({
        message: 'Failed to save template',
        error: (error as Error).message,
      });
    }
  }
);

/* =========================
   UPDATE TEMPLATE
========================= */

router.post(
  '/:id/convert-to-word',
  async (req: AuthRequest, res: Response) => {
    try {
      const existing = await prisma.recruitmentTemplate.findFirst({
        where: { id: String(req.params.id), createdBy: req.userId as string },
      });
      if (!existing) return res.status(404).json({ message: 'Template not found' });
      if (existing.type === 'WORD' && existing.documentPath) return res.json(existing);

      const documentPath = `/uploads/templates/${randomUUID()}-application-template.docx`;
      const filePath = resolveTemplatePath(documentPath);
      if (!filePath) throw new Error('Unable to create the generated Word template.');
      const config = existing.config && typeof existing.config === 'object'
        ? existing.config as Record<string, unknown>
        : {};
      fs.writeFileSync(filePath, createApplicationWordTemplate(config));

      const template = await prisma.recruitmentTemplate.update({
        where: { id: existing.id },
        data: {
          type: 'WORD',
          documentPath,
          templateData: { ...config, __applicationPreview: true } as any,
          fieldMapping: { candidateName: 'candidateName', applicationNumber: 'applicationNumber' },
        },
      });
      return res.json(template);
    } catch (error) {
      return res.status(500).json({ message: 'Failed to convert template to Word', error: (error as Error).message });
    }
  },
);

router.put(
  '/:id',
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        name,
        config,
        description,
        position,
        documentPath,
        fieldMapping,
        templateData,
      } = req.body || {};
      const positionProvided = Object.prototype.hasOwnProperty.call(req.body || {}, 'position');

      if (positionProvided && position !== null && typeof position !== 'string') {
        return res.status(400).json({ message: 'Position must be text or null.' });
      }

      if (documentPath !== undefined) {
        const filePath = typeof documentPath === 'string' ? resolveTemplatePath(documentPath) : null;
        if (!filePath || !fs.existsSync(filePath)) {
          return res.status(400).json({ message: 'A valid imported Word document is required.' });
        }
      }

      const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.recruitmentTemplate.findFirst({
          where: {
            id: String(req.params.id),
            createdBy: req.userId as string,
          },
        });
        if (!existing) return null;

        const template = await tx.recruitmentTemplate.update({
          where: { id: existing.id },
          data: {
            ...(typeof name === 'string'
              ? { name: name.trim() }
              : {}),

            ...(typeof description === 'string'
              ? { description }
              : {}),

            ...(positionProvided
              ? { position: typeof position === 'string' ? position.trim() || null : null }
              : {}),

            ...(typeof documentPath === 'string'
              ? { documentPath }
              : {}),

            ...(fieldMapping &&
            typeof fieldMapping === 'object'
              ? { fieldMapping }
              : {}),

            ...(templateData &&
            typeof templateData === 'object'
              ? { templateData }
              : {}),

            ...(config &&
            typeof config === 'object'
              ? { config }
              : {}),
          },
        });

        const candidatesUpdated = positionProvided
          ? await tx.candidate.updateMany({
              where: { callLetterTemplateId: existing.id },
              data: { position: typeof position === 'string' ? position.trim() || null : null },
            })
          : { count: 0 };

        return { template, candidatesUpdated: candidatesUpdated.count };
      });

      if (!result) {
        return res.status(404).json({
          message: 'Template not found',
        });
      }

      return res.json({ ...result.template, candidatesUpdated: result.candidatesUpdated });
    } catch (error) {
      return res.status(500).json({
        message: 'Failed to update template',
        error: (error as Error).message,
      });
    }
  }
);

/* =========================
   DUPLICATE TEMPLATE
========================= */

router.post(
  '/:id/duplicate',
  async (req: AuthRequest, res: Response) => {
    try {
      const original =
        await prisma.recruitmentTemplate.findFirst({
          where: {
            id: String(req.params.id),
            createdBy: req.userId as string,
          },
        });

      if (!original) {
        return res.status(404).json({
          message: 'Template not found',
        });
      }

      const duplicate =
        await prisma.recruitmentTemplate.create({
          data: {
            name: `${original.name} (Copy)`,

            config: original.config as any,

            description: original.description,

            type: original.type,

            position: original.position,

            documentPath: original.documentPath,

            fieldMapping:
              original.fieldMapping as any,

            templateData:
              original.templateData as any,

            createdBy: req.userId as string,
          },
        });

      return res.status(201).json(duplicate);
    } catch (error) {
      return res.status(500).json({
        message: 'Failed to duplicate template',
        error: (error as Error).message,
      });
    }
  }
);

/* =========================
   DELETE TEMPLATE
========================= */

router.delete(
  '/:id',
  async (req: AuthRequest, res: Response) => {
    try {
      const template = await prisma.recruitmentTemplate.findFirst({
        where: { id: String(req.params.id), createdBy: req.userId as string },
      });
      if (!template) {
        return res.status(404).json({
          message: 'Template not found',
        });
      }

      await prisma.$transaction(async (tx) => {
        await tx.candidate.updateMany({
          where: { callLetterTemplateId: template.id },
          data: { callLetterGenerated: false, callLetterTemplateId: null, emailSent: false },
        });
        await tx.recruitmentTemplate.delete({ where: { id: template.id } });
      });

      if (template.documentPath) {
        const otherReferences = await prisma.recruitmentTemplate.count({ where: { documentPath: template.documentPath } });
        const filePath = resolveTemplatePath(template.documentPath);
        if (!otherReferences && filePath) {
          try { fs.rmSync(filePath, { force: true }); } catch (error) { console.warn('Could not remove unused Word template file:', (error as Error).message); }
        }
      }

      return res.json({
        message: 'Template deleted',
      });
    } catch (error) {
      return res.status(500).json({
        message: 'Failed to delete template',
        error: (error as Error).message,
      });
    }
  }
);

export default router;
