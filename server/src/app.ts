import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import multer from 'multer';
import { config } from './config.js';
import { csrfGuard } from './middleware/auth.js';
import { globalRateLimiter } from './middleware/rateLimit.js';
import { getPool, getRuntimeProfile } from './db/postgres.js';
import { authRouter } from './routes/auth.js';
import { courtsRouter } from './routes/courts.js';
import { usersRouter } from './routes/users.js';
import { casesRouter } from './routes/cases.js';
import { documentsRouter } from './routes/documents.js';
import { hearingsRouter } from './routes/hearings.js';
import { judgmentsRouter } from './routes/judgments.js';
import { appealsRouter } from './routes/appeals.js';
import { archivesRouter } from './routes/archives.js';
import { auditRouter } from './routes/audit.js';
import { reportsRouter } from './routes/reports.js';
import { settingsRouter } from './routes/settings.js';

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  // Configurable proxy trust: never trust arbitrary X-Forwarded-For in production.
  app.set('trust proxy', config.trustProxy);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
    })
  );
  // Credentialed CORS is same-origin only by default. Additional trusted origins must be
  // explicitly listed in CORS_ALLOWED_ORIGINS (comma-separated) — no origin reflection.
  const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        callback(null, allowedOrigins.includes(origin));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false, limit: '512kb' }));
  app.use(cookieParser());
  app.use(csrfGuard);
  // Global API rate limit (all API routes; health checks are exempt).
  app.use('/api/v1', (req, res, next) => (req.path === '/health' ? next() : globalRateLimiter.middleware(req, res, next)));

  const api = express.Router();

  api.get('/health', async (_req: Request, res: Response) => {
    try {
      const pool = getPool();
      const ver = await pool.query('SELECT version() AS version');
      const runtime = getRuntimeProfile();
      res.json({
        status: 'ok',
        service: 'RCMS Sool Region — API',
        database: 'postgresql',
        database_version: String(ver.rows[0].version),
        runtime_role: runtime
          ? {
              role: runtime.role,
              least_privilege:
                !runtime.superuser && !runtime.tableOwner && !runtime.canUpdateAudit && !runtime.canDeleteAudit && !runtime.canTruncateAudit && !runtime.canAlterAudit,
              superuser: runtime.superuser,
              owns_tables: runtime.tableOwner,
            }
          : { role: 'initializing', least_privilege: false },
        demo_data: true,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(503).json({ status: 'error', service: 'RCMS Sool Region — API', database: 'unavailable', error: String(err) });
    }
  });

  api.use('/auth', authRouter);
  api.use('/courts', courtsRouter);
  api.use('/users', usersRouter);
  api.use('/cases', casesRouter);
  api.use('/documents', documentsRouter);
  api.use('/hearings', hearingsRouter);
  api.use('/judgments', judgmentsRouter);
  api.use('/appeals', appealsRouter);
  api.use('/archives', archivesRouter);
  api.use('/audit-logs', auditRouter);
  api.use('/reports', reportsRouter);
  api.use('/settings', settingsRouter);

  app.use('/api/v1', api);
  app.use('/api', api);

  // Unknown API routes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'NOT_FOUND', message: 'API route not found.' });
  });

  // Serve built React client (production unified deployment)
  const clientDist = config.clientDistDir;
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, { maxAge: '1h', index: false }));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      const indexHtml = path.join(clientDist, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        next();
      }
    });
  } else {
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.status(200).type('text/plain').send('RCMS API is running. Client build not found — run: npm run build');
    });
  }

  // Central error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? `Uploaded file exceeds the maximum size of ${Math.round(config.storage.maxUploadBytes / (1024 * 1024))} MB.`
          : err.message;
      res.status(400).json({ error: 'UPLOAD_ERROR', message });
      return;
    }
    const parseErr = err as { type?: string; status?: number };
    if (parseErr.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'INVALID_JSON', message: 'The request body is not valid JSON.' });
      return;
    }
    if (parseErr.type === 'entity.too.large') {
      res.status(413).json({ error: 'PAYLOAD_TOO_LARGE', message: 'The request body exceeds the permitted size.' });
      return;
    }
    const pgErr = err as { code?: string; message?: string };
    if (pgErr.code === '23505') {
      res.status(409).json({ error: 'CONFLICT', message: 'A record with the same unique value already exists.' });
      return;
    }
    if (pgErr.code === '23503') {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Related record does not exist (referential integrity).' });
      return;
    }
    if (pgErr.code === '22P02') {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid identifier format.' });
      return;
    }
    console.error('[RCMS API Error]', err);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'An internal server error occurred.' });
  });

  return app;
}
