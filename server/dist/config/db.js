"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importDefault(require("mongoose"));
const connectDB = async () => {
    const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/call-letter-generator';
    try {
        await mongoose_1.default.connect(uri);
        console.log('MongoDB connected');
    }
    catch (error) {
        console.warn('MongoDB connection failed, running with in-memory fallback:', error.message);
    }
};
exports.default = connectDB;
