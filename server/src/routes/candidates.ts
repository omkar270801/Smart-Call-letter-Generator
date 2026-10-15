import { Router, Response } from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { prisma } from '../lib/prisma';
import { generateLettersByApplications } from '../lib/generator';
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
  applicationNumber: ['application number', 'app number', 'app no', 'appno', 'application no', 'applicationnumber', 'registration no', 'registration number', 'reg no', 'regno', 'application #', 'app #', 'application no.'],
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
  return String(value || '').trim().toLowerCase() === 'yes';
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
const upload = multer({ storage: multer.memoryStorage() });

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

router.post('/', async (req: AuthRequest, res: Response) => {
  try {
    const candidate = await prisma.candidate.create({
      data: req.body,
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

router.put('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const candidate = await prisma.candidate.update({
      where: { id: String(req.params.id) },
      data: req.body,
    });

    res.json(candidate);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Failed to update candidate' });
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

console.log('====================================');
console.log('BULK UPLOAD STARTED');
console.log('Sheet:', sheetName);
console.log('Actual Excel rows:', rows.length);
console.log('FIRST ROW:', rows[0]);
console.log('====================================');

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
          console.log('Skipped row:', row);
          skippedRows++;
          continue;
        }
        seenApplicationNumbers.add(applicationNumber);

        const candidate = await prisma.candidate.upsert({
          where: {
            applicationNumber,
          },

          update: {
            applicationNumber,
            name:
              String(findRowValue(row, 'name') ?? findRowValue(row, 'Candidate Name') ?? findRowValue(row, 'Applicant Name') ?? '').trim(),

            email:
              String(findRowValue(row, 'email') ?? findRowValue(row, 'Email') ?? '').trim(),

            mobile,

            position:
              String(findRowValue(row, 'position') ?? findRowValue(row, 'Position') ?? findRowValue(row, 'Area') ?? '').trim(),

            isGovernmentEmployee: parseBoolean(findRowValue(row, 'isGovernmentEmployee') ?? findRowValue(row, 'Government Employee')),

            hasDistanceEducation: parseBoolean(findRowValue(row, 'hasDistanceEducation') ?? findRowValue(row, 'Distance Education')),

            hasCGPA: parseBoolean(findRowValue(row, 'hasCGPA') ?? findRowValue(row, 'CGPA')),

            candidateType:
              String(findRowValue(row, 'candidateType') ?? findRowValue(row, 'Candidate Type') ?? 'experienced').trim().toLowerCase(),
          },

          create: {
            applicationNumber,

            name:
              String(findRowValue(row, 'name') ?? findRowValue(row, 'Candidate Name') ?? findRowValue(row, 'Applicant Name') ?? '').trim(),

            email:
              String(findRowValue(row, 'email') ?? findRowValue(row, 'Email') ?? '').trim(),

            mobile,

            position:
              String(findRowValue(row, 'position') ?? findRowValue(row, 'Position') ?? findRowValue(row, 'Area') ?? '').trim(),

            isGovernmentEmployee: parseBoolean(findRowValue(row, 'isGovernmentEmployee') ?? findRowValue(row, 'Government Employee')),

            hasDistanceEducation: parseBoolean(findRowValue(row, 'hasDistanceEducation') ?? findRowValue(row, 'Distance Education')),

            hasCGPA: parseBoolean(findRowValue(row, 'hasCGPA') ?? findRowValue(row, 'CGPA')),

            candidateType:
              String(findRowValue(row, 'candidateType') ?? findRowValue(row, 'Candidate Type') ?? 'experienced').trim().toLowerCase(),
          },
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

const LETTER_CLAUSE_DEFAULTS: Record<string, boolean> = {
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
  })
  .filter((row) =>
    Object.values(row).some(
      (value) => String(value ?? '').trim() !== ''
    )
  );

console.log('====================================');
console.log('BULK UPLOAD STARTED');
console.log('Sheet:', sheetName);
console.log('Actual non-empty Excel rows:', rows.length);
console.log('====================================');

      console.log('====================================');
      console.log('BULK UPLOAD STARTED');
      console.log('Sheet:', sheetName);
      console.log('Excel rows:', rows.length);
      console.log('====================================');

      const candidates = [];

      for (const row of rows) {
        const applicationNumber = String(
          findRowValue(row, 'applicationNumber') ??
          findRowValue(row, 'Application Number') ??
          findRowValue(row, 'Application No') ??
          findRowValue(row, 'Application No.') ??
          findRowValue(row, 'Application No. / Registration No.') ??
          findRowValue(row, 'Registration Number') ??
          findRowValue(row, 'Registration No') ??
          findRowValue(row, 'Registration No.') ??
          findRowValue(row, 'App No') ??
          findRowValue(row, 'App No.') ??
          findRowValue(row, 'AppNumber') ??
          findRowValue(row, 'regNo') ??
          findRowValue(row, 'Reg No') ??
          findRowValue(row, 'Reg No.') ??
          ''
        ).trim();

        console.log(
          'Processing application:',
          applicationNumber || '[EMPTY]'
        );

        // IMPORTANT:
        // Do not create a candidate if there is no application number.
        if (!applicationNumber) {
          console.log('Skipped row:', row);
          continue;
        }

        const mobileValue =
          findRowValue(row, 'mobile') ??
          findRowValue(row, 'Mobile Number');

        const mobile =
          mobileValue === undefined ||
          mobileValue === null ||
          mobileValue === ''
            ? null
            : String(mobileValue).trim();

        const name = String(
          findRowValue(row, 'name') ??
          findRowValue(row, 'Candidate Name') ??
          findRowValue(row, 'Applicant Name') ??
          ''
        ).trim();

        const email = String(
          findRowValue(row, 'email') ??
          findRowValue(row, 'Email') ??
          ''
        ).trim();

        const position = String(
          findRowValue(row, 'position') ??
          findRowValue(row, 'Position') ??
          findRowValue(row, 'Area') ??
          ''
        ).trim();

        const candidateType = String(
          findRowValue(row, 'candidateType') ??
          findRowValue(row, 'Candidate Type') ??
          'experienced'
        )
          .trim()
          .toLowerCase();

        const candidate = await prisma.candidate.upsert({
          where: {
            applicationNumber,
          },

          update: {
            name,
            email,
            mobile,
            position,

            isGovernmentEmployee: parseBoolean(
              findRowValue(row, 'isGovernmentEmployee') ??
              findRowValue(row, 'Government Employee')
            ),

            hasDistanceEducation: parseBoolean(
              findRowValue(row, 'hasDistanceEducation') ??
              findRowValue(row, 'Distance Education')
            ),

            hasCGPA: parseBoolean(
              findRowValue(row, 'hasCGPA') ??
              findRowValue(row, 'CGPA')
            ),

            candidateType,
          },

          create: {
            applicationNumber,
            name,
            email,
            mobile,
            position,

            isGovernmentEmployee: parseBoolean(
              findRowValue(row, 'isGovernmentEmployee') ??
              findRowValue(row, 'Government Employee')
            ),

            hasDistanceEducation: parseBoolean(
              findRowValue(row, 'hasDistanceEducation') ??
              findRowValue(row, 'Distance Education')
            ),

            hasCGPA: parseBoolean(
              findRowValue(row, 'hasCGPA') ??
              findRowValue(row, 'CGPA')
            ),

            candidateType,
          },
        });

        candidates.push(candidate);
      }

      console.log('====================================');
      console.log('BULK UPLOAD FINISHED');
      console.log('Excel rows:', rows.length);
      console.log('Candidates processed:', candidates.length);
      console.log('====================================');

      return res.json({
        message: `${candidates.length} candidates processed`,
        excelRows: rows.length,
        candidatesProcessed: candidates.length,
        candidates,
      });
    } catch (err: any) {
      console.error('BULK UPLOAD ERROR:', err);

      return res.status(500).json({
        message: 'Bulk upload failed',
        error: err?.message || String(err),
      });
    }
  }
);

export default router;
