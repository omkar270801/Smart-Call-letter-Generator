"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const XLSX = __importStar(require("xlsx"));
const prisma_1 = require("../lib/prisma");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
const upload = (0, multer_1.default)({ storage: multer_1.default.memoryStorage() });
router.use(auth_1.authMiddleware);
router.get('/', async (req, res) => {
    try {
        const { search, position } = req.query;
        const where = {};
        if (position)
            where.position = String(position);
        if (search) {
            where.OR = [
                { name: { contains: String(search), mode: 'insensitive' } },
                { applicationNumber: { contains: String(search), mode: 'insensitive' } },
            ];
        }
        const candidates = await prisma_1.prisma.candidate.findMany({
            where,
            orderBy: { name: 'asc' },
        });
        res.json(candidates);
    }
    catch (error) {
        res.status(500).json({ message: 'Failed to fetch candidates' });
    }
});
router.post('/', async (req, res) => {
    try {
        const candidate = await prisma_1.prisma.candidate.create({ data: req.body });
        res.status(201).json(candidate);
    }
    catch (error) {
        res.status(500).json({ message: 'Failed to create candidate' });
    }
});
router.post('/bulk-upload', upload.single('file'), async (req, res) => {
    try {
        if (!req.file)
            return res.status(400).json({ message: 'No file uploaded' });
        const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet);
        const created = [];
        for (const row of rows) {
            const candidate = await prisma_1.prisma.candidate.upsert({
                where: { applicationNumber: row.applicationNumber || row['Application Number'] || '' },
                update: {
                    applicationNumber: row.applicationNumber || row['Application Number'],
                    name: row.name || row['Candidate Name'] || row.candidateName,
                    email: row.email || row['Email'] || '',
                    mobile: row.mobile || row['Mobile Number'] || row.mobileNumber || '',
                    position: row.position || row['Position'] || '',
                    isGovernmentEmployee: ['yes', 'true', '1'].includes(String(row.isGovernmentEmployee || row['Government Employee'] || '').toLowerCase()),
                    hasDistanceEducation: ['yes', 'true', '1'].includes(String(row.hasDistanceEducation || row['Distance Education'] || '').toLowerCase()),
                    hasCGPA: ['yes', 'true', '1'].includes(String(row.hasCGPA || row['CGPA'] || '').toLowerCase()),
                    candidateType: (row.candidateType || row['Candidate Type'] || 'experienced').toLowerCase(),
                },
                create: {
                    applicationNumber: row.applicationNumber || row['Application Number'],
                    name: row.name || row['Candidate Name'] || row.candidateName,
                    email: row.email || row['Email'] || '',
                    mobile: row.mobile || row['Mobile Number'] || row.mobileNumber || '',
                    position: row.position || row['Position'] || '',
                    isGovernmentEmployee: ['yes', 'true', '1'].includes(String(row.isGovernmentEmployee || row['Government Employee'] || '').toLowerCase()),
                    hasDistanceEducation: ['yes', 'true', '1'].includes(String(row.hasDistanceEducation || row['Distance Education'] || '').toLowerCase()),
                    hasCGPA: ['yes', 'true', '1'].includes(String(row.hasCGPA || row['CGPA'] || '').toLowerCase()),
                    candidateType: (row.candidateType || row['Candidate Type'] || 'experienced').toLowerCase(),
                },
            });
            created.push(candidate);
        }
        res.json({ message: `${created.length} candidates processed`, candidates: created });
    }
    catch (error) {
        res.status(500).json({ message: 'Bulk upload failed', error: error.message });
    }
});
router.post('/bulk-generate', upload.single('file'), async (req, res) => {
    try {
        if (!req.file)
            return res.status(400).json({ message: 'No file uploaded' });
        const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet);
        const template = req.body.template ? JSON.parse(req.body.template) : {};
        const letters = [];
        for (const row of rows) {
            const letterData = {
                applicationNumber: row.applicationNumber || row['Application Number'],
                candidateName: row.name || row['Candidate Name'] || row.candidateName,
                position: row.position || row['Position'] || template.position,
                advertisementNumber: row.advertisementNumber || template.advertisementNumber,
                advertisementDate: row.advertisementDate || template.advertisementDate,
                invitationDate: row.invitationDate || row['Invitation Date'] || template.invitationDate,
                invitationDay: row.invitationDay || template.invitationDay,
                reportingTime: row.reportingTime || row['Reporting Time'] || template.reportingTime,
                venue: row.venue || row['Venue'] || template.venue,
                reportingLocation: row.reportingLocation || template.reportingLocation,
                email: row.email || row['Email'] || '',
                mobileNumber: row.mobile || row['Mobile Number'] || '',
                selectionProcess: template.selectionProcess || [],
                requiredDocuments: template.requiredDocuments || [],
                clauseToggles: template.clauseToggles || {},
                isGovernmentEmployee: ['yes', 'true', '1'].includes(String(row.isGovernmentEmployee || '').toLowerCase()),
                hasDistanceEducation: ['yes', 'true', '1'].includes(String(row.hasDistanceEducation || '').toLowerCase()),
                hasCGPA: ['yes', 'true', '1'].includes(String(row.hasCGPA || '').toLowerCase()),
                candidateType: (row.candidateType || 'experienced').toLowerCase(),
                status: 'generated',
                createdBy: req.userId,
            };
            const letter = await prisma_1.prisma.callLetter.create({ data: letterData });
            letters.push(letter);
        }
        res.json({ message: `${letters.length} letters generated`, letters });
    }
    catch (error) {
        res.status(500).json({ message: 'Bulk generation failed', error: error.message });
    }
});
exports.default = router;
