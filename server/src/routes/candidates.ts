import { Router, Response } from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { prisma } from '../lib/prisma';
import { AuthRequest, authMiddleware } from '../middleware/auth';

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

      const sheet = workbook.Sheets[workbook.SheetNames[0]];

      const rows =
        XLSX.utils.sheet_to_json<Record<string, any>>(sheet);

      console.log(rows);

      const candidates = [];

      for (const row of rows) {
        const applicationNumber =
          row.applicationNumber ||
          row['Application Number'] ||
          row['Registration No'];

        if (!applicationNumber) {
          console.log('Skipped row:', row);
          continue;
        }

        const candidate = await prisma.candidate.upsert({
          where: {
            applicationNumber,
          },

          update: {
            applicationNumber,
            name:
              row.name ||
              row['Candidate Name'] ||
              row['Applicant Name'] ||
              '',

            email:
              row.email ||
              row['Email'] ||
              '',

            mobile:
              row.mobile ||
              row['Mobile Number'] ||
              '',

            position:
              row.position ||
              row['Position'] ||
              row['Area'] ||
              '',

            isGovernmentEmployee:
              String(
                row.isGovernmentEmployee ||
                row['Government Employee'] ||
                ''
              ).toLowerCase() === 'yes',

            hasDistanceEducation:
              String(
                row.hasDistanceEducation ||
                row['Distance Education'] ||
                ''
              ).toLowerCase() === 'yes',

            hasCGPA:
              String(
                row.hasCGPA ||
                row['CGPA'] ||
                ''
              ).toLowerCase() === 'yes',

            candidateType:
              (
                row.candidateType ||
                row['Candidate Type'] ||
                'experienced'
              ).toLowerCase(),
          },

          create: {
            applicationNumber,
            name:
              row.name ||
              row['Candidate Name'] ||
              row['Applicant Name'] ||
              '',

            email:
              row.email ||
              row['Email'] ||
              '',

            mobile:
              row.mobile ||
              row['Mobile Number'] ||
              '',

            position:
              row.position ||
              row['Position'] ||
              row['Area'] ||
              '',

            isGovernmentEmployee:
              String(
                row.isGovernmentEmployee ||
                row['Government Employee'] ||
                ''
              ).toLowerCase() === 'yes',

            hasDistanceEducation:
              String(
                row.hasDistanceEducation ||
                row['Distance Education'] ||
                ''
              ).toLowerCase() === 'yes',

            hasCGPA:
              String(
                row.hasCGPA ||
                row['CGPA'] ||
                ''
              ).toLowerCase() === 'yes',

            candidateType:
              (
                row.candidateType ||
                row['Candidate Type'] ||
                'experienced'
              ).toLowerCase(),
          },
        });

        candidates.push(candidate);
      }

      res.json({
        message: `${candidates.length} candidates uploaded successfully`,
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