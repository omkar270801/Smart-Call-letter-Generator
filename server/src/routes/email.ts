import { Router, Response } from 'express';
import nodemailer from 'nodemailer';
import { AuthRequest, authMiddleware } from '../middleware/auth';

const router = Router();
router.use(authMiddleware);

router.post('/send', async (req: AuthRequest, res: Response) => {
  try {
    const { to, subject, html, pdfBase64 } = req.body;

    if (!process.env.SMTP_USER) {
      return res.json({
        message: 'Email simulated (SMTP not configured)',
        simulated: true,
        to,
        subject,
      });
    }

    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: false,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });

    const attachments = pdfBase64
      ? [{ filename: 'call-letter.pdf', content: Buffer.from(pdfBase64, 'base64'), contentType: 'application/pdf' }]
      : [];

    await transporter.sendMail({
      from: process.env.SMTP_USER,
      to,
      subject: subject || 'Call Letter - IIM Mumbai',
      html: html || '<p>Please find attached your call letter.</p>',
      attachments,
    });

    res.json({ message: 'Email sent successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to send email', error: (error as Error).message });
  }
});

export default router;
