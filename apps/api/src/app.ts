import { randomUUID } from 'node:crypto';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Logger } from 'pino';
import {
  bulkTagSchema,
  contactQuerySchema,
  contactUpdateSchema,
  idSchema,
  tagCreateSchema,
  versionBodySchema,
} from '@contact-workspace/shared';
import type { Database } from './database.js';
import { ContactService } from './contact-service.js';
import { AppError, errorHandler } from './errors.js';

interface AppOptions {
  database: Database;
  logger: Logger;
  corsOrigin: string;
  staticDirectory?: string;
}

export function createApp({ database, logger, corsOrigin, staticDirectory }: AppOptions) {
  const app = express();
  const service = new ContactService(database);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: corsOrigin }));
  app.use(
    pinoHttp({
      logger,
      genReqId: () => randomUUID(),
      // Do not log request bodies, query strings, or contact identifiers.
      serializers: {
        req: (req) => ({ id: req.id, method: req.method }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use((req, res, next) => {
    res.setHeader('X-Request-Id', String(req.id));
    next();
  });
  app.use(express.json({ limit: '32kb' }));
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', async (_req, res) => {
    await database.db.command({ ping: 1 });
    res.json({ status: 'ok' });
  });
  app.get('/api/contacts', async (req, res) => {
    res.json(await service.list(contactQuerySchema.parse(req.query)));
  });
  app.get('/api/companies', async (_req, res) => {
    res.json({ data: await service.companies() });
  });
  app.get('/api/tags', async (_req, res) => {
    res.json({ data: await service.listTags() });
  });
  app.post('/api/tags', async (req, res) => {
    const input = tagCreateSchema.parse(req.body);
    res.status(200).json({ data: await service.createTag(input.name) });
  });
  app.post('/api/contacts/bulk-tags', async (req, res) => {
    res.json({ data: await service.bulkAssign(bulkTagSchema.parse(req.body)) });
  });
  app.get('/api/contacts/:id', async (req, res) => {
    res.json({ data: await service.get(idSchema.parse(req.params.id)) });
  });
  app.put('/api/contacts/:id', async (req, res) => {
    res.json({
      data: await service.update(
        idSchema.parse(req.params.id),
        contactUpdateSchema.parse(req.body),
      ),
    });
  });
  app.get('/api/contacts/:id/activity', async (req, res) => {
    res.json({ data: await service.activity(idSchema.parse(req.params.id)) });
  });
  app.put('/api/contacts/:id/tags/:tagId', async (req, res) => {
    const input = versionBodySchema.parse(req.body);
    res.json({
      data: await service.setTag(
        idSchema.parse(req.params.id),
        idSchema.parse(req.params.tagId),
        input.version,
        true,
      ),
    });
  });
  app.delete('/api/contacts/:id/tags/:tagId', async (req, res) => {
    const input = versionBodySchema.parse(req.body);
    res.json({
      data: await service.setTag(
        idSchema.parse(req.params.id),
        idSchema.parse(req.params.tagId),
        input.version,
        false,
      ),
    });
  });
  app.use('/api', () => {
    throw new AppError(404, 'ROUTE_NOT_FOUND', 'This API endpoint does not exist.');
  });
  if (staticDirectory) {
    app.use(express.static(staticDirectory));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(staticDirectory, 'index.html'));
    });
  }
  app.use(errorHandler(logger));
  return app;
}
