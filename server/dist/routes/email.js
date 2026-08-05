"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const nodemailer_1 = __importDefault(require("nodemailer"));
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
router.use(auth_1.authMiddleware);
router.post('/send', async (req, res) => {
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
        const transporter = nodemailer_1.default.createTransport({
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
    }
    catch (error) {
        res.status(500).json({ message: 'Failed to send email', error: error.message });
    }
});
exports.default = router;
