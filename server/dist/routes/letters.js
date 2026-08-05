"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const prisma_1 = require("../lib/prisma");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
const uploadDir = path_1.default.join(__dirname, '../../uploads');
if (!fs_1.default.existsSync(uploadDir))
    fs_1.default.mkdirSync(uploadDir, { recursive: true });
const storage = multer_1.default.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`),
});
const upload = (0, multer_1.default)({ storage, limits: { fileSize: 5 * 1024 * 1024 } });
router.use(auth_1.authMiddleware);
router.get('/', async (req, res) => {
    try {
        const { status, position, search } = req.query;
        const where = { createdBy: req.userId };
        if (status)
            where.status = String(status);
        if (position)
            where.position = String(position);
        if (search) {
            where.OR = [
                { candidateName: { contains: String(search), mode: 'insensitive' } },
                { applicationNumber: { contains: String(search), mode: 'insensitive' } },
            ];
        }
        const letters = await prisma_1.prisma.callLetter.findMany({
            where,
            orderBy: { updatedAt: 'desc' },
        });
        res.json(letters);
    }
    catch (error) {
        res.status(500).json({ message: 'Failed to fetch letters' });
    }
});
router.get('/:id', async (req, res) => {
    try {
        const letter = await prisma_1.prisma.callLetter.findUnique({
            where: { id: req.params.id },
        });
        if (!letter || letter.createdBy !== req.userId)
            return res.status(404).json({ message: 'Letter not found' });
        res.json(letter);
    }
    catch (error) {
        res.status(500).json({ message: 'Failed to fetch letter' });
    }
});
router.post('/', async (req, res) => {
    try {
        const letter = await prisma_1.prisma.callLetter.create({ data: { ...req.body, createdBy: req.userId } });
        res.status(201).json(letter);
    }
    catch (error) {
        res.status(500).json({ message: 'Failed to create letter', error: error.message });
    }
});
router.put('/:id', async (req, res) => {
    try {
        const updated = await prisma_1.prisma.callLetter.updateMany({
            where: { id: req.params.id, createdBy: req.userId },
            data: req.body,
        });
        if (updated.count === 0)
            return res.status(404).json({ message: 'Letter not found' });
        const letter = await prisma_1.prisma.callLetter.findUnique({ where: { id: req.params.id } });
        res.json(letter);
    }
    catch (error) {
        res.status(500).json({ message: 'Failed to update letter' });
    }
});
router.post('/:id/duplicate', async (req, res) => {
    try {
        const original = await prisma_1.prisma.callLetter.findUnique({ where: { id: req.params.id } });
        if (!original || original.createdBy !== req.userId)
            return res.status(404).json({ message: 'Letter not found' });
        const { id, createdAt, updatedAt, ...data } = original;
        const duplicate = await prisma_1.prisma.callLetter.create({
            data: {
                ...data,
                status: 'draft',
                applicationNumber: `${original.applicationNumber}-COPY`,
                createdBy: req.userId,
            },
        });
        res.status(201).json(duplicate);
    }
    catch (error) {
        res.status(500).json({ message: 'Failed to duplicate letter' });
    }
});
router.delete('/:id', async (req, res) => {
    try {
        const deleted = await prisma_1.prisma.callLetter.deleteMany({
            where: { id: req.params.id, createdBy: req.userId },
        });
        if (deleted.count === 0)
            return res.status(404).json({ message: 'Letter not found' });
        res.json({ message: 'Letter deleted' });
    }
    catch (error) {
        res.status(500).json({ message: 'Failed to delete letter' });
    }
});
router.post('/upload-photo', upload.single('photo'), (req, res) => {
    if (!req.file)
        return res.status(400).json({ message: 'No file uploaded' });
    res.json({ url: `/uploads/${req.file.filename}` });
});
exports.default = router;
