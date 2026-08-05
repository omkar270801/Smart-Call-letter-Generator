"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const auth_1 = require("../middleware/auth");
const prisma_1 = require("../lib/prisma");
const router = (0, express_1.Router)();
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@iimmumbai.ac.in';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const ADMIN_USER_ID = 'admin-fallback';
const JWT_SECRET = process.env.JWT_SECRET || 'secret';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';
router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }
        let user = await prisma_1.prisma.user.findUnique({ where: { email } });
        if (!user && email === ADMIN_EMAIL && password === ADMIN_PASSWORD) {
            const hashedPassword = await bcryptjs_1.default.hash(ADMIN_PASSWORD, 10);
            user = await prisma_1.prisma.user.upsert({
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
            isMatch = await bcryptjs_1.default.compare(password, user.password);
        }
        if (!isMatch) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }
        const token = jsonwebtoken_1.default.sign({ userId: user.id }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
        res.json({
            token,
            user: { id: user.id, email: user.email, name: user.name, role: user.role },
        });
    }
    catch (error) {
        res.status(500).json({ message: 'Login failed', error: error.message });
    }
});
router.get('/me', auth_1.authMiddleware, async (req, res) => {
    try {
        const user = await prisma_1.prisma.user.findUnique({
            where: { id: req.userId },
            select: { id: true, email: true, name: true, role: true },
        });
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        res.json(user);
    }
    catch (error) {
        res.status(500).json({ message: 'Failed to fetch user', error: error.message });
    }
});
exports.default = router;
