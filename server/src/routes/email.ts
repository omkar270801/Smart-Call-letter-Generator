import { Router, Response } from 'express';
import nodemailer from 'nodemailer';
import addressparser from 'nodemailer/lib/addressparser';
import os from 'os';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import { AuthRequest, authMiddleware } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import { convertDocxToPdf, generateCandidatePdfBuffer } from '../lib/generator';

const router = Router();
router.use(authMiddleware);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    const lowerName = file.originalname.toLowerCase();
    const isPdf = file.mimetype === 'application/pdf' && lowerName.endsWith('.pdf');
    const isDocx =
      (file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
        file.mimetype === 'application/octet-stream' ||
        file.mimetype === 'application/zip') &&
      lowerName.endsWith('.docx');
    if (isPdf || isDocx) {
      cb(null, true);
    } else {
      const err = new Error('Only PDF or Word document attachments are allowed.') as any;
      err.status = 400;
      cb(err);
    }
  },
});

function resolveUploadPath(savedPath: string): string | null {
  const normalizedPath = savedPath.replace(/\\/g, '/');
  if (!normalizedPath.startsWith('/uploads/')) return null;
  const uploadRoot = path.resolve(__dirname, '../../uploads');
  const resolvedPath = path.resolve(__dirname, '../..', normalizedPath.slice(1));
  const relativePath = path.relative(uploadRoot, resolvedPath);
  if (!relativePath || relativePath === '..' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) return null;
  return resolvedPath;
}

function safeFileToken(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'CallLetter';
}

function wasRecipientAccepted(accepted: unknown, recipient: string): boolean {
  if (!Array.isArray(accepted)) return false;

  const expectedAddress = recipient.trim().toLowerCase();
  return accepted.some((entry: unknown) => {
    const address = typeof entry === 'string'
      ? entry
      : entry && typeof entry === 'object' && 'address' in entry && typeof entry.address === 'string'
        ? entry.address
        : '';
    return address.trim().toLowerCase() === expectedAddress;
  });
}

router.get('/sender', (_req, res) => {
  const configuredFrom = process.env.SMTP_FROM || process.env.SMTP_USER;
  if (!configuredFrom) return res.json({ sender: null });

  const senderAddresses = addressparser(configuredFrom, { flatten: true })
    .map(({ address }) => address)
    .filter(Boolean);
  if (senderAddresses.length === 0) {
    return res.status(500).json({ message: 'The configured SMTP_FROM value does not contain a valid email address.' });
  }

  return res.json({ sender: senderAddresses.join(', ') });
});

router.post('/send-all', upload.array('syllabus'), async (req: AuthRequest, res: Response) => {
  try {
    const subject = typeof req.body.subject === 'string' ? req.body.subject.trim() : '';
    const html = typeof req.body.html === 'string' ? req.body.html.trim() : '';
    const text = typeof req.body.text === 'string' ? req.body.text : '';
    const hasText = typeof req.body.text === 'string';
    if (hasText && !text.trim()) {
      return res.status(400).json({ message: 'An email message is required.' });
    }
    const syllabusFiles = (req as any).files as Express.Multer.File[] | undefined;
    const resendAll = req.body.resendAll === 'true';
    let applicationNumbers: unknown = req.body.applicationNumbers;
    if (typeof applicationNumbers === 'string') {
      try { applicationNumbers = JSON.parse(applicationNumbers); } catch { applicationNumbers = null; }
    }
    if (!Array.isArray(applicationNumbers) || applicationNumbers.length === 0 || applicationNumbers.length > 1000
      || applicationNumbers.some((number) => typeof number !== 'string' || !number.trim())) {
      return res.status(400).json({ message: 'Select at least one candidate with a generated call letter to email.' });
    }
    const selectedApplicationNumbers = [...new Set(applicationNumbers.map((number: string) => number.trim()))];

    const candidates = await prisma.candidate.findMany({
      where: {
        callLetterGenerated: true,
        email: { not: null },
        ...(resendAll ? {} : { emailSent: false }),
        applicationNumber: { in: selectedApplicationNumbers },
      },
      orderBy: { updatedAt: 'desc' },
    }).then((rows) => rows.filter((candidate) => Boolean(String(candidate.email || '').trim())));
    if (!candidates.length) {
      return res.status(400).json({ message: 'No generated call letters with email addresses are available to send.' });
    }

    if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
      return res.status(503).json({
        message: 'Email is not configured. Add SMTP_USER and SMTP_PASS to server/.env and restart the server.',
      });
    }

    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'email-smtp.ap-south-1.amazonaws.com',
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === 'tls' || Number(process.env.SMTP_PORT) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });

    const sharedAttachments: { filename: string; content: Buffer; contentType?: string }[] = [];
    if (syllabusFiles && syllabusFiles.length > 0) {
      for (const syllabus of syllabusFiles) {
        const isDocx = syllabus.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          || syllabus.originalname.toLowerCase().endsWith('.docx');
        if (isDocx) {
          const tmpDir = path.join(os.tmpdir(), 'call-letter-generator');
          if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
          const tmpDocx = path.join(tmpDir, `bulk-upload-${Date.now()}-${Math.random().toString(36).slice(2)}.docx`);
          const tmpPdf = tmpDocx.replace(/\.docx$/i, '.pdf');
          fs.writeFileSync(tmpDocx, syllabus.buffer);
          try {
            await convertDocxToPdf(tmpDocx, tmpPdf);
            if (fs.existsSync(tmpPdf)) {
              sharedAttachments.push({
                filename: `${path.basename(syllabus.originalname, '.docx')}.pdf`,
                content: fs.readFileSync(tmpPdf),
                contentType: 'application/pdf',
              });
            }
          } finally {
            try { fs.unlinkSync(tmpDocx); } catch {}
            try { fs.unlinkSync(tmpPdf); } catch {}
          }
        } else {
          sharedAttachments.push({
            filename: syllabus.originalname,
            content: syllabus.buffer,
            contentType: 'application/pdf',
          });
        }
      }
    }

    let sentCount = 0;
    const failed: string[] = [];
    const statusUpdateFailed: string[] = [];

    for (const candidate of candidates) {
      const recipient = String(candidate.email || '').trim();
      try {
        const attachments: { filename: string; content: Buffer; contentType?: string }[] = [...sharedAttachments, {
          filename: `CallLetter_${safeFileToken(candidate.applicationNumber)}.pdf`,
          content: await generateCandidatePdfBuffer(candidate.applicationNumber, req.userId as string),
          contentType: 'application/pdf',
        }];
        const candidateName = String(candidate.name || 'Candidate').trim() || 'Candidate';
        const message = html || `<p>Dear ${candidateName},</p><p>Please find attached your call letter.</p><p>Regards,<br/>HR Team</p>`;

        const delivery = await transporter.sendMail({
          from: process.env.SMTP_FROM || process.env.SMTP_USER,
          to: recipient,
          subject: subject || `Call Letter - ${candidate.applicationNumber}`,
          ...(hasText ? { text } : { html: html || message }),
          attachments,
        });

        if (!wasRecipientAccepted(delivery.accepted, recipient)) {
          throw new Error('The SMTP server did not accept the candidate recipient.');
        }
      } catch (error) {
        console.error('Bulk call-letter email failed for one candidate.', {
          applicationNumber: candidate.applicationNumber,
          error: error instanceof Error ? error.message : String(error),
        });
        failed.push(candidate.applicationNumber);
        continue;
      }

      sentCount += 1;
      try {
        await prisma.candidate.update({ where: { id: candidate.id }, data: { emailSent: true } });
      } catch (error) {
        console.error('Email was accepted, but the candidate status could not be updated.', {
          applicationNumber: candidate.applicationNumber,
          error: error instanceof Error ? error.message : String(error),
        });
        statusUpdateFailed.push(candidate.applicationNumber);
      }
    }

    if (sentCount === 0) {
      return res.status(500).json({
        message: 'No emails were accepted by the mail server.',
        failed,
      });
    }

    return res.json({
      message: `Email accepted by the mail server for ${sentCount} candidate${sentCount === 1 ? '' : 's'}${failed.length ? `; ${failed.length} failed` : ''}${statusUpdateFailed.length ? `; status could not be updated for ${statusUpdateFailed.length}` : ''}.`,
      sentCount,
      failed,
      statusUpdateFailed,
      attachments: sharedAttachments.map((attachment) => attachment.filename),
    });
  } catch (error) {
    console.error('Bulk call-letter email request failed.', error instanceof Error ? error.message : String(error));
    return res.status(500).json({ message: 'Failed to send bulk emails', error: (error as Error).message });
  }
});

router.post('/send', upload.array('syllabus'), async (req: AuthRequest, res: Response) => {
  try {
    const to = typeof req.body.to === 'string' ? req.body.to.trim() : '';
    const subject = typeof req.body.subject === 'string' ? req.body.subject.trim() : '';
    const html = typeof req.body.html === 'string' ? req.body.html.trim() : '';
    const text = typeof req.body.text === 'string' ? req.body.text : '';
    const hasText = typeof req.body.text === 'string';
    if (hasText && !text.trim()) {
      return res.status(400).json({ message: 'An email message is required.' });
    }
    const letterId = typeof req.body.letterId === 'string' ? req.body.letterId.trim() : '';
    const applicationNumber = typeof req.body.applicationNumber === 'string' ? req.body.applicationNumber.trim() : '';
    const syllabusFiles = (req as any).files as Express.Multer.File[] | undefined;

    if (!to) {
      return res.status(400).json({ message: 'A recipient email address is required' });
    }

    if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
      return res.status(503).json({
        message: 'Email is not configured. Add SMTP_USER and SMTP_PASS to server/.env and restart the server.',
      });
    }

    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'email-smtp.ap-south-1.amazonaws.com',
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === 'tls' || Number(process.env.SMTP_PORT) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });

    const attachments: { filename: string; content: Buffer; contentType?: string }[] = [];

    let generatedPdfPath: string | undefined;
    let resolvedPdfPath: string | null | undefined;
    let callLetterPdfExists = false;

    if (applicationNumber) {
      try {
        const candidate = await prisma.candidate.findUnique({ where: { applicationNumber } });
        if (candidate?.callLetterGenerated) {
          attachments.push({
            filename: `CallLetter_${safeFileToken(applicationNumber)}.pdf`,
            content: await generateCandidatePdfBuffer(applicationNumber, req.userId as string),
            contentType: 'application/pdf',
          });
          callLetterPdfExists = true;
        }
      } catch (e) {
        console.warn('Email: failed to generate call letter PDF', e);
      }
    }

    if (!applicationNumber && letterId) {
      try {
        const letter = await prisma.callLetter.findFirst({ where: { id: String(letterId), createdBy: req.userId as string } });
        if (letter?.generatedPdfPath) {
          generatedPdfPath = letter.generatedPdfPath;
          resolvedPdfPath = resolveUploadPath(generatedPdfPath);
          if (resolvedPdfPath && fs.existsSync(resolvedPdfPath)) {
            callLetterPdfExists = true;
            attachments.push({
              filename: `CallLetter_${letter.applicationNumber || letter.id}.pdf`,
              content: fs.readFileSync(resolvedPdfPath),
              contentType: 'application/pdf',
            });
          }
        } else if (letter?.generatedDocxPath) {
          const docxPath = resolveUploadPath(letter.generatedDocxPath);
          if (docxPath && fs.existsSync(docxPath)) {
            const tmpDir = path.join(os.tmpdir(), 'call-letter-generator');
            if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
            const tmpPdf = path.join(tmpDir, `email-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`);
            try {
              await convertDocxToPdf(docxPath, tmpPdf);
              if (fs.existsSync(tmpPdf)) {
                callLetterPdfExists = true;
                attachments.push({
                  filename: `CallLetter_${letter.applicationNumber || letter.id}.pdf`,
                  content: fs.readFileSync(tmpPdf),
                  contentType: 'application/pdf',
                });
              }
            } finally {
              try { fs.unlinkSync(tmpPdf); } catch { /* ignore */ }
            }
          }
        }
      } catch (e) {
        console.warn('Email: failed to attach letterId PDF', e);
      }
    }

    if ((letterId || applicationNumber) && !callLetterPdfExists) {
      return res.status(400).json({ message: 'Generated Call Letter PDF not found.' });
    }

    if (syllabusFiles && syllabusFiles.length > 0) {
      for (const syllabus of syllabusFiles) {
        const isDocx = syllabus.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || syllabus.originalname.toLowerCase().endsWith('.docx');
        if (isDocx) {
          const tmpDir = path.join(os.tmpdir(), 'call-letter-generator');
          if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
          const tmpDocx = path.join(tmpDir, `upload-${Date.now()}-${Math.random().toString(36).slice(2)}.docx`);
          const tmpPdf = tmpDocx.replace(/\.docx$/i, '.pdf');
          fs.writeFileSync(tmpDocx, syllabus.buffer);
          try {
            await convertDocxToPdf(tmpDocx, tmpPdf);
            if (fs.existsSync(tmpPdf)) {
              attachments.push({
                filename: `${path.basename(syllabus.originalname, '.docx')}.pdf`,
                content: fs.readFileSync(tmpPdf),
                contentType: 'application/pdf',
              });
            }
          } catch (convErr) {
            console.error('An email attachment could not be converted to PDF.');
          } finally {
            try { fs.unlinkSync(tmpDocx); } catch {}
            try { fs.unlinkSync(tmpPdf); } catch {}
          }
        } else {
          attachments.push({
            filename: syllabus.originalname,
            content: syllabus.buffer,
            contentType: 'application/pdf',
          });
        }
      }
    }

    if (attachments.length === 0) {
      return res.status(400).json({ message: 'No PDF attachment available to send. Ensure letter exists or provide a PDF.' });
    }

    const delivery = await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to,
      subject: subject || 'Call Letter - IIM Mumbai',
      ...(hasText ? { text } : { html: html || '<p>Please find attached your call letter.</p>' }),
      attachments,
    });

    if (!wasRecipientAccepted(delivery.accepted, to)) {
      return res.status(502).json({ message: 'The SMTP server did not accept the recipient. The candidate was not marked as sent.' });
    }

    let candidateStatusWarning: string | undefined;
    if (applicationNumber) {
      try {
        const candidate = await prisma.candidate.findUnique({
          where: { applicationNumber },
          select: { id: true, email: true },
        });
        if (candidate && candidate.email?.trim().toLowerCase() === to.toLowerCase()) {
          await prisma.candidate.update({ where: { id: candidate.id }, data: { emailSent: true } });
        } else if (candidate) {
          candidateStatusWarning = ' The candidate was not marked as sent because the recipient does not match the saved email address.';
        }
      } catch (markError) {
        console.error('Email was accepted, but the candidate status could not be updated.', markError);
        candidateStatusWarning = ' The candidate email status could not be updated.';
      }
    } else if (letterId) {
      try {
        const letter = await prisma.callLetter.findUnique({
          where: { id: String(letterId) },
          select: { candidateId: true, applicationNumber: true },
        });

        await prisma.callLetter.update({
          where: { id: String(letterId) },
          data: { status: 'sent' },
        });

        if (letter?.candidateId) {
          const candidate = await prisma.candidate.findUnique({
            where: { id: letter.candidateId },
            select: { id: true, email: true },
          });
          if (candidate && candidate.email?.trim().toLowerCase() === to.toLowerCase()) {
            await prisma.candidate.update({ where: { id: candidate.id }, data: { emailSent: true } });
          } else if (candidate) {
            candidateStatusWarning = ' The candidate was not marked as sent because the recipient does not match the saved email address.';
          }
        } else if (letter?.applicationNumber) {
          const candidate = await prisma.candidate.findUnique({
            where: { applicationNumber: letter.applicationNumber },
            select: { id: true, email: true },
          });
          if (candidate && candidate.email?.trim().toLowerCase() === to.toLowerCase()) {
            await prisma.candidate.update({ where: { id: candidate.id }, data: { emailSent: true } });
          } else if (candidate) {
            candidateStatusWarning = ' The candidate was not marked as sent because the recipient does not match the saved email address.';
          }
        }
      } catch (markError) {
        console.error('Email was accepted, but the candidate status could not be updated.', markError);
        candidateStatusWarning = ' The candidate email status could not be updated.';
      }
    }

    res.json({ message: `Email accepted by the mail server.${candidateStatusWarning || ''}` });
  } catch (error) {
    console.error('Email send failed.', error instanceof Error ? error.message : String(error));
    res.status(500).json({ message: 'Failed to send email', error: (error as Error).message });
  }
});

export default router;
