import '../lib/env';
import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { randomInt, randomUUID } from 'crypto';
import fs from 'fs';
import jwt, { SignOptions } from 'jsonwebtoken';
import { AuthRequest, authMiddleware } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import { resolveTemplatePath } from '../lib/templatePath';

const router = Router();
const ADMIN_EMAIL = process.env.ADMIN_EMAIL?.trim().toLowerCase() || '';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';
const CAPTCHA_TTL_MS = 5 * 60 * 1000;

type CaptchaEntry = {
  captchaCode: string;
  expiresAt: number;
};

const captchaStore = new Map<string, CaptchaEntry>();

const removeExpiredCaptchas = (exceptCaptchaId?: string) => {
  const now = Date.now();
  for (const [captchaId, captcha] of captchaStore) {
    if (captchaId !== exceptCaptchaId && captcha.expiresAt <= now) {
      captchaStore.delete(captchaId);
    }
  }
};

router.get('/captcha', (req: Request, res: Response) => {
  removeExpiredCaptchas();

  const replacedCaptchaId = typeof req.query.replaceCaptchaId === 'string'
    ? req.query.replaceCaptchaId
    : undefined;
  if (replacedCaptchaId) {
    captchaStore.delete(replacedCaptchaId);
  }

  const captchaId = randomUUID();
  const captchaCode = randomInt(100000, 1000000).toString();
  captchaStore.set(captchaId, {
    captchaCode,
    expiresAt: Date.now() + CAPTCHA_TTL_MS,
  });

  res.json({ captchaId, captchaCode });
});

router.post('/login', async (req: Request, res: Response) => {
  try {
    const { captchaId, captchaCode } = req.body || {};
    removeExpiredCaptchas(typeof captchaId === 'string' ? captchaId : undefined);

    const captcha = typeof captchaId === 'string' ? captchaStore.get(captchaId) : undefined;
    if (!captcha) {
      return res.status(400).json({ message: 'Invalid CAPTCHA' });
    }
    if (captcha.expiresAt <= Date.now()) {
      captchaStore.delete(captchaId);
      return res.status(400).json({ message: 'CAPTCHA expired. Please refresh the CAPTCHA.' });
    }
    if (typeof captchaCode !== 'string' || captchaCode !== captcha.captchaCode) {
      return res.status(400).json({ message: 'Invalid CAPTCHA' });
    }
    captchaStore.delete(captchaId);

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }
    if (Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({ message: 'Password must be 72 bytes or fewer.' });
    }

    const isConfiguredAdminLogin =
      Boolean(ADMIN_EMAIL && ADMIN_PASSWORD) &&
      email === ADMIN_EMAIL &&
      password === ADMIN_PASSWORD;
    let user: Awaited<ReturnType<typeof prisma.user.findFirst>> = null;

    if (isConfiguredAdminLogin) {
      const hashedPassword = await bcrypt.hash(ADMIN_PASSWORD, 10);
      user = await prisma.user.upsert({
        where: { email: ADMIN_EMAIL },
        update: {
          password: hashedPassword,
          name: 'Administrator',
          role: 'admin',
        },
        create: {
          email: ADMIN_EMAIL,
          password: hashedPassword,
          name: 'Administrator',
          role: 'admin',
        },
      });
    } else {
      user = await prisma.user.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
      });
    }

    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    if (!isConfiguredAdminLogin && !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) return res.status(503).json({ message: 'Authentication is not configured. Set JWT_SECRET and restart the server.' });
    const token = jwt.sign({ userId: user.id }, jwtSecret, { expiresIn: JWT_EXPIRES_IN as any });

    res.json({
      token,
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    });
  } catch (error) {
    res.status(500).json({ message: 'Login failed', error: (error as Error).message });
  }
});

router.get('/me', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, email: true, name: true, role: true },
    });
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.json(user);
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch user', error: (error as Error).message });
  }
});

const requireAdmin = async (userId?: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  return user?.role === 'admin';
};

// Scans operational records without exposing their contents.
router.get('/database-summary', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    if (!await requireAdmin(req.userId)) {
      return res.status(403).json({ message: 'Only an administrator can scan the database.' });
    }

    const [candidates, legacyCallLetters, generatedCandidates, templates] = await prisma.$transaction([
      prisma.candidate.count(),
      prisma.callLetter.count(),
      prisma.candidate.count({ where: { callLetterGenerated: true } }),
      prisma.recruitmentTemplate.count(),
    ]);

    res.json({ candidates, callLetters: legacyCallLetters + generatedCandidates, templates });
  } catch (error) {
    res.status(500).json({ message: 'Failed to scan database data.', error: (error as Error).message });
  }
});

// Removes only the selected operational records. User accounts are retained so
// the administrator can continue using the application after the cleanup.
router.delete('/cleanup-database', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    if (!await requireAdmin(req.userId)) {
      return res.status(403).json({ message: 'Only an administrator can clear the database.' });
    }

    const input = req.body || {};
    for (const key of ['candidates', 'callLetters', 'templates'] as const) {
      if (input[key] !== undefined && typeof input[key] !== 'boolean') {
        return res.status(400).json({ message: 'Cleanup selections must be true or false.' });
      }
    }
    const { candidates = false, callLetters = false, templates = false } = input;
    if (!candidates && !callLetters && !templates) {
      return res.status(400).json({ message: 'Choose at least one type of data to delete.' });
    }

    const templateDocumentPaths = templates
      ? [...new Set((await prisma.recruitmentTemplate.findMany({ select: { documentPath: true } }))
        .map((template) => template.documentPath)
        .filter((documentPath): documentPath is string => Boolean(documentPath)))]
      : [];

    const deleted = await prisma.$transaction(async (tx) => {
      const generatedCandidateCount = (callLetters || candidates || templates)
        ? await tx.candidate.count({ where: { callLetterGenerated: true } })
        : 0;
      const legacyCallLetterCount = callLetters
        ? await tx.callLetter.count()
        : 0;
      const templateCandidateCount = templates && !callLetters && !candidates
        ? await tx.candidate.count({ where: { callLetterTemplateId: { not: null } } })
        : 0;
      const deletedCandidates = candidates ? (await tx.candidate.deleteMany()).count : 0;
      if (callLetters) {
        await tx.candidate.updateMany({
          where: { callLetterGenerated: true },
          data: { callLetterGenerated: false, callLetterTemplateId: null, emailSent: false },
        });
      } else if (templates) {
        await tx.candidate.updateMany({
          where: { callLetterTemplateId: { not: null } },
          data: { callLetterGenerated: false, callLetterTemplateId: null, emailSent: false },
        });
      }
      const deletedLegacyCallLetters = callLetters ? (await tx.callLetter.deleteMany()).count : 0;
      const deletedTemplates = templates ? (await tx.recruitmentTemplate.deleteMany()).count : 0;
      return {
        candidates: deletedCandidates,
        callLetters: generatedCandidateCount + templateCandidateCount + Math.max(legacyCallLetterCount, deletedLegacyCallLetters),
        templates: deletedTemplates,
      };
    });

    for (const documentPath of templateDocumentPaths) {
      const filePath = resolveTemplatePath(documentPath);
      if (!filePath) continue;
      const stillReferenced = await prisma.recruitmentTemplate.count({ where: { documentPath } });
      if (!stillReferenced) {
        try { fs.rmSync(filePath, { force: true }); } catch (error) { console.warn('Could not remove unused Word template file:', (error as Error).message); }
      }
    }

    res.json({
      message: 'Selected database data cleared successfully.',
      deleted,
    });
  } catch (error) {
    res.status(500).json({ message: 'Failed to clear database data.', error: (error as Error).message });
  }
});

export default router;
