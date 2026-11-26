import './lib/env';
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import type { AddressInfo } from 'net';
import { prisma } from './lib/prisma';
import authRoutes from './routes/auth';
import letterRoutes from './routes/letters';
import candidateRoutes from './routes/candidates';
import emailRoutes from './routes/email';
import templateRoutes from './routes/templates';
import emailDraftRoutes from './routes/emailDrafts';

const app = express();
const isProduction = process.env.NODE_ENV === 'production';
const clientDistPath = path.resolve(__dirname, '../../client/dist');
const uploadsPath = path.resolve(__dirname, '../uploads');
const generatedOutputDir = path.join(uploadsPath, 'generated');
const port = Number(process.env.PORT || 5000);
const host = process.env.HOST || (isProduction ? '127.0.0.1' : '0.0.0.0');
const allowedOrigins = new Set<string>();

function getAllowedOrigins(): Set<string> {
  const configuredOrigins = process.env.CLIENT_URL || 'http://localhost:5174';
  const origins = configuredOrigins.split(',').map((value) => value.trim()).filter(Boolean);

  if (!origins.length) {
    throw new Error('CLIENT_URL must contain at least one browser origin.');
  }

  const parsedOrigins = origins.map((origin) => {
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      throw new Error(`CLIENT_URL contains an invalid origin: ${origin}`);
    }

    if (url.origin !== origin.replace(/\/$/, '')) {
      throw new Error(`CLIENT_URL must contain origins only, without paths: ${origin}`);
    }
    if (isProduction && url.protocol !== 'https:') {
      throw new Error(`Production CLIENT_URL origins must use HTTPS: ${origin}`);
    }
    if (!isProduction && !['http:', 'https:'].includes(url.protocol)) {
      throw new Error(`CLIENT_URL must use HTTP or HTTPS: ${origin}`);
    }

    return url.origin;
  });

  if (!isProduction) {
    parsedOrigins.push('http://localhost:5174', 'http://127.0.0.1:5174');
  }
  return new Set(parsedOrigins);
}

function validateConfiguration(): Set<string> {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  const allowedOrigins = getAllowedOrigins();
  if (!isProduction) return allowedOrigins;

  for (const name of ['DATABASE_URL', 'JWT_SECRET', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'] as const) {
    if (!process.env[name]?.trim()) {
      throw new Error(`${name} must be set in production.`);
    }
  }
  if (!/^postgres(?:ql)?:\/\//i.test(process.env.DATABASE_URL || '')) {
    throw new Error('DATABASE_URL must be a PostgreSQL connection URL.');
  }
  const jwtSecret = process.env.JWT_SECRET || '';
  if (Buffer.byteLength(jwtSecret, 'utf8') < 32 || /^(replace|change|your-)/i.test(jwtSecret)) {
    throw new Error('JWT_SECRET must be a non-placeholder secret of at least 32 bytes in production.');
  }
  const adminPassword = process.env.ADMIN_PASSWORD || '';
  if (Buffer.byteLength(adminPassword, 'utf8') < 12 || Buffer.byteLength(adminPassword, 'utf8') > 72
    || /^(replace|change|your-)/i.test(adminPassword)) {
    throw new Error('ADMIN_PASSWORD must be a non-placeholder password between 12 and 72 bytes in production.');
  }
  if (!fs.existsSync(path.join(clientDistPath, 'index.html'))) {
    throw new Error(`Production frontend build not found at ${clientDistPath}. Run the root build first.`);
  }

  return allowedOrigins;
}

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

app.disable('x-powered-by');
if (isProduction) app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
app.use(cors({
  origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)),
  credentials: true,
}));
app.use(express.json({ limit: '50mb' }));
app.use('/uploads', express.static(uploadsPath, {
  dotfiles: 'deny',
  index: false,
  setHeaders: (res) => res.setHeader('Cache-Control', 'private, no-store'),
}));

app.use('/api/auth', authRoutes);
app.use('/api/letters', letterRoutes);
app.use('/api/candidates', candidateRoutes);
app.use('/api/email', emailRoutes);
app.use('/api/templates', templateRoutes);
app.use('/api/email-drafts', emailDraftRoutes);

app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', database: 'ok', timestamp: new Date().toISOString() });
  } catch {
    res.status(503).json({ status: 'error', database: 'unavailable', timestamp: new Date().toISOString() });
  }
});

app.use('/api', (_req, res) => {
  res.status(404).json({ message: 'API route not found' });
});

if (isProduction) {
  app.use(express.static(clientDistPath, {
    index: false,
    setHeaders: (res, filePath) => {
      res.setHeader(
        'Cache-Control',
        filePath.includes(`${path.sep}assets${path.sep}`)
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      );
    },
  }));
  app.get('/{*path}', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

app.use((error: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) return next(error);

  const failure = error && typeof error === 'object'
    ? error as { code?: string; message?: string; status?: number; statusCode?: number }
    : {};
  if (failure.message === 'Only PDF or Word document attachments are allowed.') {
    return res.status(400).json({ message: failure.message });
  }
  if (failure.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ message: 'File size exceeds the upload limit.' });
  }
  if (failure.status === 400 || failure.statusCode === 400) {
    return res.status(400).json({ message: 'Invalid request.' });
  }

  console.error('Unhandled error:', error);
  return res.status(500).json({ message: 'Internal server error' });
});

async function startServer(): Promise<void> {
  for (const origin of validateConfiguration()) allowedOrigins.add(origin);
  await prisma.$connect();
  clearLegacyGeneratedFiles();

  const server = app.listen(port, host, () => {
    const address = server.address();
    if (!address) {
      console.log(`Server listening on configured host ${host} and port ${port}`);
      return;
    }
    if (typeof address === 'string') {
      console.log(`Server listening on ${address}`);
      return;
    }
    const tcpAddress = address as AddressInfo;
    console.log(`Server listening on http://${tcpAddress.address}:${tcpAddress.port}`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received; shutting down.`);

    const forceExit = setTimeout(() => {
      console.error('Graceful shutdown timed out.');
      server.closeAllConnections();
      process.exit(1);
    }, 10000);
    forceExit.unref();

    server.close((error) => {
      clearTimeout(forceExit);
      if (error) {
        console.error('HTTP server shutdown failed:', error);
        process.exitCode = 1;
      }
      void prisma.$disconnect().catch((disconnectError: unknown) => {
        console.error('Database disconnect failed:', disconnectError);
        process.exitCode = 1;
      });
    });
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  server.once('error', (error) => {
    console.error('HTTP server failed:', error);
    server.closeAllConnections();
    void prisma.$disconnect()
      .catch((disconnectError: unknown) => {
        console.error('Database disconnect failed:', disconnectError);
      })
      .finally(() => process.exit(1));
  });
}

void startServer().catch(async (error: unknown) => {
  console.error('Unable to start server:', error);
  try {
    await prisma.$disconnect();
  } catch (disconnectError) {
    console.error('Database disconnect failed:', disconnectError);
  }
  process.exitCode = 1;
});
