import { Router, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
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
        ...data,
        status: 'draft',
        applicationNumber: `${original.applicationNumber}-COPY`,
        createdBy: req.userId as string,
      } as any,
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

    const created: any[] = [];
    for (const appNoRaw of applicationNumbers) {
      const appNo = String(appNoRaw || '').trim();
      if (!appNo) continue;

      const candidate = await prisma.candidate.findUnique({ where: { applicationNumber: appNo } });
      if (!candidate) {
        // skip missing candidates
        continue;
      }

      const letterData = {
        applicationNumber: candidate.applicationNumber,
        candidateName: candidate.name,
        position: candidate.position || (template?.position || ''),
        advertisementNumber: template?.advertisementNumber || '',
        advertisementDate: template?.advertisementDate || '',
        invitationDate: template?.invitationDate || '',
        invitationDay: template?.invitationDay || '',
        reportingTime: template?.reportingTime || '',
        venue: template?.venue || '',
        reportingLocation: template?.reportingLocation || '',
        email: candidate.email || '',
        mobileNumber: candidate.mobile || '',
        selectionProcess: (template?.selectionProcess || []) as string[],
        requiredDocuments: (template?.requiredDocuments || []) as string[],
        clauseToggles: (template?.clauseToggles || {}) as any,
        isGovernmentEmployee: candidate.isGovernmentEmployee || false,
        hasDistanceEducation: candidate.hasDistanceEducation || false,
        hasCGPA: candidate.hasCGPA || false,
        candidateType: candidate.candidateType || 'experienced',
        status: 'generated',
        createdBy: req.userId,
      };

      const letter = await prisma.callLetter.create({ data: letterData as any });
      created.push(letter);
    }

    res.json({ message: `${created.length} letters generated`, letters: created });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Failed to generate letters', error: (error as Error).message });
  }
});

export default router;
