import { Router, Response } from 'express';
import nodemailer from 'nodemailer';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import { AuthRequest, authMiddleware } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import { convertDocxToPdf } from '../lib/generator';

const router = Router();
router.use(authMiddleware);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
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

function resolveUploadPath(savedPath: string): string {
  return path.join(__dirname, '../..', savedPath.replace(/^[/\\]+/, ''));
}

router.post('/send-all', upload.array('syllabus'), async (req: AuthRequest, res: Response) => {
  try {
    const subject = typeof req.body.subject === 'string' ? req.body.subject.trim() : '';
    const html = typeof req.body.html === 'string' ? req.body.html.trim() : '';
    const syllabusFiles = (req as any).files as Express.Multer.File[] | undefined;

    const letters = await prisma.callLetter.findMany({
      where: {
        createdBy: req.userId as string,
        status: 'generated',
      },
      orderBy: { updatedAt: 'desc' },
    });

    const candidates = await prisma.candidate.findMany({
      where: {
        applicationNumber: { in: letters.map((letter) => letter.applicationNumber) },
      },
      select: { id: true, applicationNumber: true, email: true },
    });
    const candidateByApplicationNumber = new Map(
      candidates.map((candidate) => [candidate.applicationNumber, candidate])
    );

    const lettersWithEmail = letters.filter((letter) => {
      const candidate = candidateByApplicationNumber.get(letter.applicationNumber);
      return Boolean(String(candidate?.email || letter.email || '').trim());
    });

    if (!lettersWithEmail.length) {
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
          const tmpDir = path.join(__dirname, '../../uploads/tmp');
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

    for (const letter of lettersWithEmail) {
      try {
        const candidate = candidateByApplicationNumber.get(letter.applicationNumber);
        const recipient = String(candidate?.email || letter.email || '').trim();
        const generatedPdfPath = letter.generatedPdfPath || undefined;
        const resolvedPdfPath = generatedPdfPath ? path.join(__dirname, '../..', generatedPdfPath.replace(/^[/\\]+/, '')) : undefined;
        const attachments: { filename: string; content: Buffer; contentType?: string }[] = [...sharedAttachments];

        if (generatedPdfPath && resolvedPdfPath && fs.existsSync(resolvedPdfPath)) {
          attachments.push({
            filename: `CallLetter_${letter.applicationNumber || letter.id}.pdf`,
            content: fs.readFileSync(resolvedPdfPath),
            contentType: 'application/pdf',
          });
        } else if (letter.generatedDocxPath) {
          const docxPath = path.join(__dirname, '../..', letter.generatedDocxPath.replace(/^[/\\]+/, ''));
          if (fs.existsSync(docxPath)) {
            const tmpDir = path.join(__dirname, '../../uploads/tmp');
            if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
            const tmpPdf = path.join(tmpDir, `bulk-email-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`);
            try {
              await convertDocxToPdf(docxPath, tmpPdf);
              if (fs.existsSync(tmpPdf)) {
                attachments.push({
                  filename: `CallLetter_${letter.applicationNumber || letter.id}.pdf`,
                  content: fs.readFileSync(tmpPdf),
                  contentType: 'application/pdf',
                });
              }
            } finally {
              try { fs.unlinkSync(tmpPdf); } catch {}
            }
          }
        }

        if (attachments.length === 0) {
          failed.push(letter.applicationNumber || letter.id);
          continue;
        }

        const candidateName = String(letter.candidateName || 'Candidate').trim() || 'Candidate';
        const message = html || `<p>Dear ${candidateName},</p><p>Please find attached your call letter.</p><p>Regards,<br/>HR Team</p>`;

        await transporter.sendMail({
          from: process.env.SMTP_FROM || process.env.SMTP_USER,
          to: recipient,
          subject: subject || `Call Letter - ${letter.applicationNumber}`,
          html: message,
          attachments,
        });

        await prisma.callLetter.update({
          where: { id: letter.id },
          data: { status: 'sent', email: recipient },
        });

        if (candidate?.id) {
          await prisma.candidate.update({
            where: { id: candidate.id },
            data: { emailSent: true },
          });
        } else if (letter.candidateId) {
          await prisma.candidate.update({
            where: { id: letter.candidateId },
            data: { emailSent: true },
          });
        } else if (letter.applicationNumber) {
          await prisma.candidate.update({
            where: { applicationNumber: letter.applicationNumber },
            data: { emailSent: true },
          });
        }

        sentCount += 1;
      } catch (error) {
        console.error('BULK EMAIL FAILED FOR LETTER', letter.id, error);
        failed.push(letter.applicationNumber || letter.id);
      }
    }

    if (sentCount === 0) {
      return res.status(500).json({
        message: 'No emails were sent successfully.',
        failed,
      });
    }

    return res.json({
      message: `Email sent to ${sentCount} candidate${sentCount === 1 ? '' : 's'} successfully.`,
      sentCount,
      failed,
      attachments: sharedAttachments.map((attachment) => attachment.filename),
    });
  } catch (error) {
    console.error('BULK EMAIL SEND ERROR:', error);
    return res.status(500).json({ message: 'Failed to send bulk emails', error: (error as Error).message });
  }
});

router.post('/send', upload.array('syllabus'), async (req: AuthRequest, res: Response) => {
  try {
    const to = typeof req.body.to === 'string' ? req.body.to.trim() : '';
    const subject = typeof req.body.subject === 'string' ? req.body.subject.trim() : '';
    const html = typeof req.body.html === 'string' ? req.body.html.trim() : '';
    const letterId = typeof req.body.letterId === 'string' ? req.body.letterId.trim() : '';
    const syllabusFiles = (req as any).files as Express.Multer.File[] | undefined;

    console.log('EMAIL SEND START');
    console.log('letterId:', letterId);
    console.log('to:', to);

    if (!to) {
      return res.status(400).json({ message: 'A recipient email address is required' });
    }

    if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
      return res.status(503).json({
        message: 'Email is not configured. Add SMTP_USER and SMTP_PASS to server/.env and restart the server.',
      });
    }

    console.log('SMTP HOST:', process.env.SMTP_HOST);
    console.log('SMTP USER:', process.env.SMTP_USER);
    console.log('SMTP PASS LENGTH:', process.env.SMTP_PASS?.length);
    console.log('SMTP PORT:', process.env.SMTP_PORT);
    console.log('SMTP SECURE:', process.env.SMTP_SECURE);

    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'email-smtp.ap-south-1.amazonaws.com',
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === 'tls' || Number(process.env.SMTP_PORT) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });

    const attachments: { filename: string; content: Buffer; contentType?: string }[] = [];

    let generatedPdfPath: string | undefined;
    let resolvedPdfPath: string | undefined;
    let callLetterPdfExists = false;

    if (letterId) {
      try {
        const letter = await prisma.callLetter.findUnique({ where: { id: String(letterId) } });
        if (letter?.generatedPdfPath) {
          generatedPdfPath = letter.generatedPdfPath;
          resolvedPdfPath = resolveUploadPath(generatedPdfPath);
          if (fs.existsSync(resolvedPdfPath)) {
            callLetterPdfExists = true;
            attachments.push({
              filename: `CallLetter_${letter.applicationNumber || letter.id}.pdf`,
              content: fs.readFileSync(resolvedPdfPath),
              contentType: 'application/pdf',
            });
          }
        } else if (letter?.generatedDocxPath) {
          const docxPath = resolveUploadPath(letter.generatedDocxPath);
          if (fs.existsSync(docxPath)) {
            const tmpDir = path.join(__dirname, '../../uploads/tmp');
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

    if (letterId && !callLetterPdfExists) {
      return res.status(400).json({ message: 'Generated Call Letter PDF not found.' });
    }

    console.log('generatedPdfPath:', generatedPdfPath);
    console.log('resolved PDF path:', resolvedPdfPath);
    console.log('Call Letter PDF exists:', callLetterPdfExists);
    console.log('syllabus selected:', !!(syllabusFiles && syllabusFiles.length > 0));
    if (syllabusFiles && syllabusFiles.length > 0) {
      syllabusFiles.forEach((syllabus) => {
        console.log('syllabus filename:', syllabus.originalname);
        console.log('syllabus mimetype:', syllabus.mimetype);
        console.log('syllabus size:', syllabus.size);
      });
    }

    if (syllabusFiles && syllabusFiles.length > 0) {
      for (const syllabus of syllabusFiles) {
        const isDocx = syllabus.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || syllabus.originalname.toLowerCase().endsWith('.docx');
        if (isDocx) {
          const tmpDir = path.join(__dirname, '../../uploads/tmp');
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
              console.log('Converted DOCX to PDF:', syllabus.originalname);
            } else {
              console.warn('DOCX conversion finished but PDF not found:', syllabus.originalname);
            }
          } catch (convErr) {
            console.error('Failed to convert DOCX to PDF:', syllabus.originalname, convErr);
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
          console.log('Attached PDF directly:', syllabus.originalname);
        }
      }
    }

    if (attachments.length === 0) {
      return res.status(400).json({ message: 'No PDF attachment available to send. Ensure letter exists or provide a PDF.' });
    }

    console.log('total attachments:', attachments.length);

    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to,
      subject: subject || 'Call Letter - IIM Mumbai',
      html: html || '<p>Please find attached your call letter.</p>',
      attachments,
    });

    if (letterId) {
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
          await prisma.candidate.update({
            where: { id: letter.candidateId },
            data: { emailSent: true },
          });
        } else if (letter?.applicationNumber) {
          await prisma.candidate.update({
            where: { applicationNumber: letter.applicationNumber },
            data: { emailSent: true },
          });
        }
      } catch (markError) {
        console.warn('Email: failed to mark candidate as sent', markError);
      }
    }

    console.log('EMAIL SENT SUCCESSFULLY');
    res.json({ message: 'Email sent successfully' });
  } catch (error) {
    console.error('EMAIL SEND ERROR:', error);
    res.status(500).json({ message: 'Failed to send email', error: (error as Error).message });
  }
});

export default router;
