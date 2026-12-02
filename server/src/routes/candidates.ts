import { Router, Response } from 'express';
import path from 'path';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { prisma } from '../lib/prisma';
import { AuthRequest, authMiddleware } from '../middleware/auth';

function normalizeKey(key: string): string {
  return String(key || '')
    .trim()
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[\u00A0\s_.\-#\/\\]+/g, ' ')
    .replace(/[^a-z0-9 ]+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const FIELD_ALIASES: Record<string, string[]> = {
  applicationNumber: ['application number', 'app number', 'app no', 'appno', 'application no', 'applicationnumber', 'registration no', 'registration number', 'reg no', 'regno', 'application #', 'app #', 'application no.', 'app no.', 'registration no.'],
  name: ['candidate name', 'applicant name', 'full name', 'name'],
  email: ['email', 'email address', 'email id', 'emailid', 'e-mail', 'e-mail id'],
  mobile: ['mobile number', 'mobile', 'mobile no', 'phone', 'phone number', 'contact number'],
  position: ['position', 'area', 'role', 'job title', 'designation', 'post applied'],
  isGovernmentEmployee: ['government employee', 'govt employee', 'is government employee'],
  hasDistanceEducation: ['distance education', 'has distance education'],
  hasCGPA: ['cgpa', 'has cgpa'],
  candidateType: ['candidate type', 'type', 'fresher/experienced'],
};

const NORMALIZED_FIELD_ALIASES: Record<string, string[]> = {};
for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
  const normalizedField = normalizeKey(field);
  NORMALIZED_FIELD_ALIASES[normalizedField] = [
    normalizedField,
    ...aliases.map(normalizeKey),
  ];
}

function findRowValue(row: Record<string, any>, target: string): any {
  const normalizedTarget = normalizeKey(target);
  if (Object.prototype.hasOwnProperty.call(row, target)) return row[target];
  const aliases = NORMALIZED_FIELD_ALIASES[normalizedTarget] || [];
  for (const key of Object.keys(row)) {
    const normalizedKey = normalizeKey(key);
    if (normalizedKey === normalizedTarget || aliases.includes(normalizedKey)) return row[key];
  }
  return undefined;
}

function parseBoolean(value: any): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  return ['yes', 'y', 'true', '1'].includes(String(value ?? '').trim().toLowerCase());
}

function parseCandidateType(value: unknown): 'fresher' | 'experienced' {
  return String(value ?? '').trim().toLowerCase() === 'fresher' ? 'fresher' : 'experienced';
}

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
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    const allowed = ['.csv', '.xls', '.xlsx'].includes(path.extname(file.originalname).toLowerCase());
    callback(null, allowed);
  },
});

router.use(authMiddleware);

router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const { search, position } = req.query;

    const where: any = {};

    if (position) {
      where.position = String(position);
    }

    if (search) {
      where.OR = [
        {
          name: {
            contains: String(search),
            mode: 'insensitive',
          },
        },
        {
          applicationNumber: {
            contains: String(search),
            mode: 'insensitive',
          },
        },
      ];
    }

    const candidates = await prisma.candidate.findMany({
      where,
      orderBy: {
        name: 'asc',
      },
    });

    res.json(candidates);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Failed to fetch candidates' });
  }
});

router.get('/position-summary', async (req: AuthRequest, res: Response) => {
  try {
    const position = typeof req.query.position === 'string' ? req.query.position.trim() : '';
    if (!position) {
      return res.status(400).json({ message: 'A position is required.' });
    }

    const [total, generatedLetters, pending] = await prisma.$transaction([
      prisma.candidate.count({ where: { position } }),
      prisma.candidate.count({
        where: {
          position,
          OR: [{ callLetterGenerated: true }, { emailSent: true }],
        },
      }),
      prisma.candidate.count({
        where: { position, callLetterGenerated: false, emailSent: false },
      }),
    ]);

    return res.json({ position, total, generatedLetters, pending });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to load position counts.' });
  }
});

router.post('/', async (req: AuthRequest, res: Response) => {
  try {
    const { id: _id, _id: _legacyId, callLetterGenerated: _generated, callLetterTemplateId: _templateId, emailSent: _emailSent, createdAt: _createdAt, updatedAt: _updatedAt, ...input } = req.body || {};
    if (typeof input.applicationNumber !== 'string' || !input.applicationNumber.trim() || typeof input.name !== 'string' || !input.name.trim()) {
      return res.status(400).json({ message: 'Application number and candidate name are required.' });
    }
    const candidate = await prisma.candidate.create({
      data: {
        ...input,
        applicationNumber: input.applicationNumber.trim(),
        name: input.name.trim(),
        email: typeof input.email === 'string' ? input.email.trim() : null,
        mobile: typeof input.mobile === 'string' ? input.mobile.trim() : null,
        callLetterGenerated: false,
        callLetterTemplateId: null,
        emailSent: false,
      },
    });

    res.status(201).json(candidate);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Failed to create candidate' });
  }
});

router.delete('/', async (_req: AuthRequest, res: Response) => {
  try {
    const deleted = await prisma.candidate.deleteMany();
    res.json({ message: `${deleted.count} candidate records removed`, count: deleted.count });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Failed to remove candidate records' });
  }
});

router.delete('/by-position', async (req: AuthRequest, res: Response) => {
  try {
    const position = typeof req.query.position === 'string' ? req.query.position.trim() : '';
    if (!position) {
      return res.status(400).json({ message: 'A position is required.' });
    }

    const deleted = await prisma.candidate.deleteMany({ where: { position } });
    return res.json({
      message: `${deleted.count} candidate record(s) for ${position} removed.`,
      count: deleted.count,
      position,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to remove candidates for this position.' });
  }
});

router.delete('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const existing = await prisma.candidate.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ message: 'Candidate not found.' });

    await prisma.candidate.delete({ where: { id } });
    return res.json({ message: 'Candidate deleted successfully.' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to delete candidate.' });
  }
});

router.put('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const existing = await prisma.candidate.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ message: 'Candidate not found.' });

    const body = req.body || {};
    const data: Record<string, unknown> = {};
    for (const key of ['applicationNumber', 'name', 'email', 'mobile', 'position'] as const) {
      if (Object.prototype.hasOwnProperty.call(body, key)) {
        const value = body[key];
        if (value !== null && typeof value !== 'string') {
          return res.status(400).json({ message: `${key} must be text.` });
        }
        data[key] = typeof value === 'string' ? value.trim() : null;
      }
    }
    if (typeof data.applicationNumber === 'string' && !data.applicationNumber) {
      return res.status(400).json({ message: 'Application number cannot be empty.' });
    }
    if (typeof data.name === 'string' && !data.name) {
      return res.status(400).json({ message: 'Candidate name cannot be empty.' });
    }
    if ('email' in data && String(data.email || '').toLowerCase() !== String(existing.email || '').toLowerCase()) {
      data.emailSent = false;
    }

    const candidate = await prisma.candidate.update({
      where: { id },
      data: data as any,
    });

    res.json(candidate);
  } catch (err) {
    console.error(err);
    const error = err as { code?: string };
    res.status(error.code === 'P2002' ? 409 : 500).json({ message: error.code === 'P2002' ? 'Application number is already in use.' : 'Failed to update candidate' });
  }
});

router.post(
  '/bulk-upload',
  upload.single('file'),
  async (req: AuthRequest, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({
          message: 'No file uploaded',
        });
      }

      if (req.body.positionOverride !== undefined && typeof req.body.positionOverride !== 'string') {
        return res.status(400).json({ message: 'Position must be text.' });
      }
      const positionOverride = typeof req.body.positionOverride === 'string'
        ? req.body.positionOverride.trim()
        : '';

     const workbook = XLSX.read(req.file.buffer, {
  type: 'buffer',
});

if (!workbook.SheetNames.length) {
  return res.status(400).json({
    message: 'Excel file contains no sheets',
  });
}

const sheetName = workbook.SheetNames[0];
const sheet = workbook.Sheets[sheetName];

const rows = XLSX.utils
  .sheet_to_json<Record<string, any>>(sheet, {
    defval: '',
    raw: false,
    blankrows: false,
    // Do not import rows hidden by an Excel filter. This lets a filtered
    // spreadsheet with 8 visible candidates import only those 8 candidates.
    skipHidden: true,
  })
  .filter((row) => {
    return Object.values(row).some(
      (value) => String(value ?? '').trim() !== ''
    );
  });

console.info(`Bulk candidate upload started. Sheet: ${sheetName}; rows: ${rows.length}.`);

      const candidates = [];
      const seenApplicationNumbers = new Set<string>();
      let skippedRows = 0;

      for (const row of rows) {
        const applicationNumber = String(
          findRowValue(row, 'applicationNumber') ??
          findRowValue(row, 'Application Number') ??
          findRowValue(row, 'Registration No') ??
          findRowValue(row, 'App No') ??
          findRowValue(row, 'AppNumber') ??
          findRowValue(row, 'regNo') ??
          findRowValue(row, 'Reg No') ??
          ''
        ).trim();

        const mobileValue = findRowValue(row, 'mobile') ?? findRowValue(row, 'Mobile Number');
        const mobile = mobileValue === undefined || mobileValue === null || mobileValue === ''
          ? null
          : String(mobileValue).trim();

        if (!applicationNumber || seenApplicationNumbers.has(applicationNumber)) {
          skippedRows++;
          continue;
        }
        seenApplicationNumbers.add(applicationNumber);

        const candidateData = {
          applicationNumber,
          name: String(findRowValue(row, 'name') ?? findRowValue(row, 'Candidate Name') ?? findRowValue(row, 'Applicant Name') ?? '').trim(),
          email: String(findRowValue(row, 'email') ?? findRowValue(row, 'Email') ?? '').trim(),
          mobile,
          position: positionOverride || String(findRowValue(row, 'position') ?? findRowValue(row, 'Position') ?? findRowValue(row, 'Area') ?? '').trim(),
          isGovernmentEmployee: parseBoolean(findRowValue(row, 'isGovernmentEmployee') ?? findRowValue(row, 'Government Employee')),
          hasDistanceEducation: parseBoolean(findRowValue(row, 'hasDistanceEducation') ?? findRowValue(row, 'Distance Education')),
          hasCGPA: parseBoolean(findRowValue(row, 'hasCGPA') ?? findRowValue(row, 'CGPA')),
          candidateType: parseCandidateType(findRowValue(row, 'candidateType') ?? findRowValue(row, 'Candidate Type')),
        };
        const existing = await prisma.candidate.findUnique({
          where: { applicationNumber },
          select: { email: true },
        });
        const emailChanged = String(existing?.email || '').toLowerCase() !== candidateData.email.toLowerCase();
        const candidate = await prisma.candidate.upsert({
          where: { applicationNumber },
          update: { ...candidateData, ...(emailChanged ? { emailSent: false } : {}) },
          create: candidateData,
        });

        candidates.push(candidate);
      }

      res.json({
        message: `${candidates.length} candidates processed`,
        excelRows: rows.length,
        skippedRows,
        candidates,
      });
    } catch (err: any) {
      console.error(err);

      res.status(500).json({
        message: 'Bulk upload failed',
        error: err.message,
      });
    }
  }
);

export default router;
