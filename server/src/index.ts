import './lib/env';
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import authRoutes from './routes/auth';
import letterRoutes from './routes/letters';
import candidateRoutes from './routes/candidates';
import emailRoutes from './routes/email';
import templateRoutes from './routes/templates';
import emailDraftRoutes from './routes/emailDrafts';

const app = express();
const PORT = process.env.PORT || 5000;
const generatedOutputDir = path.join(__dirname, '../uploads/generated');

function clearLegacyGeneratedFiles(attempt = 0): void {
  if (!fs.existsSync(generatedOutputDir)) return;
  let lockedFilesRemain = false;
  for (const entry of fs.readdirSync(generatedOutputDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    try {
      fs.unlinkSync(path.join(generatedOutputDir, entry.name));
    } catch {
      lockedFilesRemain = true;
    }
  }
  if (lockedFilesRemain && attempt < 5) {
    setTimeout(() => clearLegacyGeneratedFiles(attempt + 1), 5000).unref();
  }
}

clearLegacyGeneratedFiles();

app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173', credentials: true }));
app.use(express.json({ limit: '50mb' }));
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

app.use('/api/auth', authRoutes);
app.use('/api/letters', letterRoutes);
app.use('/api/candidates', candidateRoutes);
app.use('/api/email', emailRoutes);
app.use('/api/templates', templateRoutes);
app.use('/api/email-drafts', emailDraftRoutes);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err?.message === 'Only PDF or Word document attachments are allowed.') {
    return res.status(400).json({ message: 'Only PDF or Word document attachments are allowed.' });
  }
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ message: 'File size exceeds 10MB limit.' });
  }
  console.error('Unhandled error:', err);
  res.status(500).json({ message: 'Internal server error' });
});

if (process.env.NODE_ENV === 'production') {
  const clientDistPath = path.join(__dirname, '..', '..', 'client', 'dist');
  app.use(express.static(clientDistPath));
  app.get('/{*path}', (_req, res) => {
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
