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
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importStar(require("mongoose"));
const callLetterSchema = new mongoose_1.Schema({
    applicationNumber: { type: String, required: true },
    candidateName: { type: String, required: true },
    position: { type: String, required: true },
    advertisementNumber: { type: String, default: 'Admn/Rectt/2026/15' },
    advertisementDate: { type: String, default: '27 May 2026' },
    invitationDate: { type: String, required: true },
    invitationDay: { type: String, default: '' },
    reportingTime: { type: String, required: true },
    venue: { type: String, required: true },
    reportingLocation: { type: String, default: 'IIM Mumbai' },
    officerName: { type: String, default: '' },
    officerDesignation: { type: String, default: 'Senior Executive Officer (Admin & HR)' },
    email: { type: String, default: '' },
    mobileNumber: { type: String, default: '' },
    photoUrl: { type: String },
    selectionProcess: [{ type: String }],
    requiredDocuments: [{ type: String }],
    customDocuments: [{ type: String }],
    clauseToggles: { type: mongoose_1.Schema.Types.Mixed, default: {} },
    paragraphOverrides: { type: mongoose_1.Schema.Types.Mixed, default: {} },
    isGovernmentEmployee: { type: Boolean, default: false },
    hasDistanceEducation: { type: Boolean, default: false },
    hasCGPA: { type: Boolean, default: false },
    candidateType: { type: String, enum: ['fresher', 'experienced'], default: 'experienced' },
    attendanceDeadline: { type: String, default: '30th July 2026' },
    status: { type: String, enum: ['draft', 'generated', 'sent'], default: 'draft' },
    qrCode: { type: String },
    digitalSignature: { type: String },
    createdBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
exports.default = mongoose_1.default.models.CallLetter || mongoose_1.default.model('CallLetter', callLetterSchema);
