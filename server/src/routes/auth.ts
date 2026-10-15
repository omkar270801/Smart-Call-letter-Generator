import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { randomInt, randomUUID } from 'crypto';
import jwt, { SignOptions } from 'jsonwebtoken';
import { AuthRequest, authMiddleware } from '../middleware/auth';
import { prisma } from '../lib/prisma';

const router = Router();
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@iimmumbai.ac.in';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const ADMIN_USER_ID = 'admin-fallback';
const JWT_SECRET: string = process.env.JWT_SECRET || 'secret';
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
    const { email, password, captchaId, captchaCode } = req.body;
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

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    let user = await prisma.user.findUnique({ where: { email } });

    if (!user && email === ADMIN_EMAIL && password === ADMIN_PASSWORD) {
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
    }

    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    let isMatch = false;

    if (user && typeof user.password === 'string') {
      isMatch = await bcrypt.compare(password, user.password);
    }

    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN as any });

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

    const [candidates, callLetters, templates] = await prisma.$transaction([
      prisma.candidate.count(),
      prisma.callLetter.count(),
      prisma.recruitmentTemplate.count(),
    ]);

    res.json({ candidates, callLetters, templates });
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

    const { candidates = false, callLetters = false, templates = false } = req.body || {};
    if (!candidates && !callLetters && !templates) {
      return res.status(400).json({ message: 'Choose at least one type of data to delete.' });
    }

    const deleted = await prisma.$transaction(async (tx) => ({
      candidates: candidates ? (await tx.candidate.deleteMany()).count : 0,
      callLetters: callLetters ? (await tx.callLetter.deleteMany()).count : 0,
      templates: templates ? (await tx.recruitmentTemplate.deleteMany()).count : 0,
    }));

    res.json({
      message: 'Selected database data cleared successfully.',
      deleted,
    });
  } catch (error) {
    res.status(500).json({ message: 'Failed to clear database data.', error: (error as Error).message });
  }
});

export default router;
