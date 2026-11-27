// @vitest-environment node
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient, ObjectId } from 'mongodb';
import request from 'supertest';
import pino from 'pino';
import type { Express } from 'express';
import { createApp } from '../../src/server/app.js';
import { createDatabase, initializeDatabase, type Database } from '../../src/server/database.js';
import { contactStorageFields } from '../../src/server/contact-service.js';

let replica: MongoMemoryReplSet;
let client: MongoClient;
let database: Database;
let app: Express;

beforeAll(async () => {
  const systemBinary =
    process.env.MONGOMS_SYSTEM_BINARY ??
    (existsSync('/opt/homebrew/bin/mongod') ? '/opt/homebrew/bin/mongod' : undefined);
  replica = await MongoMemoryReplSet.create({
    binary: { systemBinary, ...(systemBinary ? { version: '6.0.10' } : {}) },
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  client = await new MongoClient(replica.getUri(), { ignoreUndefined: true }).connect();
  database = createDatabase(client, 'contact_workspace_test');
  await initializeDatabase(database);
  app = createApp({
    database,
    logger: pino({ level: 'silent' }),
    corsOrigin: 'http://localhost:5173',
  });
});
beforeEach(async () => {
  await database.activities.deleteMany({});
  await database.contacts.deleteMany({});
  await database.tags.deleteMany({});
});
afterAll(async () => {
  await client?.close();
  await replica?.stop();
});

async function contact(overrides: Record<string, unknown> = {}) {
  const document = {
    _id: new ObjectId(),
    ...contactStorageFields({
      firstName: 'Amelia',
      lastName: 'Chen',
      email: `amelia.${new ObjectId()}@example.com`,
      phone: '+1 (202) 555-0101',
      company: 'Atlas Labs',
    }),
    tagIds: [] as ObjectId[],
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    version: 0,
    ...overrides,
  };
  await database.contacts.insertOne(document);
  return document;
}
async function tag(name = 'VIP') {
  const response = await request(app).post('/api/tags').send({ name }).expect(200);
  return response.body.data as { id: string; name: string };
}
const update = (overrides = {}) => ({
  firstName: 'Amelia',
  lastName: 'Chen',
  email: '',
  phone: '+1 (202) 555-0101',
  company: 'Atlas Labs',
  version: 0,
  ...overrides,
});

describe('contact integrity and activity', () => {
  it('validates IDs, fields, unsupported fields, query bounds, and request sizes', async () => {
    const entry = await contact();
    await request(app).get('/api/contacts/not-an-id').expect(400);
    await request(app).get(`/api/contacts/${new ObjectId()}`).expect(404);
    await request(app)
      .put(`/api/contacts/${entry._id}`)
      .send(update({ firstName: '   ' }))
      .expect(400);
    await request(app)
      .put(`/api/contacts/${entry._id}`)
      .send(update({ email: 'invalid' }))
      .expect(400);
    await request(app)
      .put(`/api/contacts/${entry._id}`)
      .send(update({ phone: 'abc' }))
      .expect(400);
    await request(app)
      .put(`/api/contacts/${entry._id}`)
      .send(update({ tagIds: [] }))
      .expect(400);
    await request(app).get('/api/contacts?page=0').expect(400);
    await request(app).get('/api/contacts?page=100001').expect(400);
    await request(app).get('/api/contacts?sort=unsupported').expect(400);
    await request(app).get('/api/contacts?company[$ne]=x').expect(400);
    await request(app)
      .put(`/api/contacts/${entry._id}`)
      .send({ firstName: 'a'.repeat(40_000) })
      .expect(413);
  });

  it('normalizes values, allows missing email, and persists one activity per save', async () => {
    const entry = await contact();
    await contact({ email: undefined, emailNormalized: undefined });
    await contact({ email: undefined, emailNormalized: undefined });
    const response = await request(app)
      .put(`/api/contacts/${entry._id}`)
      .send(
        update({
          firstName: '  Ava  ',
          lastName: ' ',
          company: ' Brightside ',
          email: ' AVA@Example.COM ',
          phone: '',
        }),
      )
      .expect(200);
    expect(response.body.data).toMatchObject({
      firstName: 'Ava',
      company: 'Brightside',
      email: 'ava@example.com',
      version: 1,
    });
    expect(response.body.data.lastName).toBeUndefined();
    expect(response.body.data.phone).toBeUndefined();
    const events = await database.activities.find({ contactId: entry._id }).toArray();
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('CONTACT_UPDATED');
    expect(events[0].changes?.find((change) => change.field === 'firstName')).toEqual({
      field: 'firstName',
      before: 'Amelia',
      after: 'Ava',
    });
    const stored = await database.contacts.findOne({ _id: entry._id });
    expect(stored).not.toHaveProperty('lastName');
    expect(stored).not.toHaveProperty('phoneDigits');
  });

  it('enforces email uniqueness regardless of case, including simultaneous writes', async () => {
    const first = await contact();
    const second = await contact();
    const results = await Promise.all([
      request(app)
        .put(`/api/contacts/${first._id}`)
        .send(update({ email: 'Same@example.com' })),
      request(app)
        .put(`/api/contacts/${second._id}`)
        .send(update({ email: 'SAME@EXAMPLE.COM' })),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(results.find((result) => result.status === 409)?.body.error.code).toBe('EMAIL_EXISTS');
    expect(await database.activities.countDocuments()).toBe(1);
  });

  it('rejects stale and simultaneous edits without losing the winning update', async () => {
    const entry = await contact();
    const results = await Promise.all([
      request(app)
        .put(`/api/contacts/${entry._id}`)
        .send(update({ firstName: 'Ava' })),
      request(app)
        .put(`/api/contacts/${entry._id}`)
        .send(update({ firstName: 'Elena' })),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(results.find((result) => result.status === 409)?.body.error.code).toBe(
      'VERSION_CONFLICT',
    );
    await request(app).put(`/api/contacts/${entry._id}`).send(update()).expect(409);
    expect(await database.activities.countDocuments()).toBe(1);
    expect((await database.contacts.findOne({ _id: entry._id }))?.version).toBe(1);
  });

  it('keeps versions, timestamps, and activity unchanged for a no-op save', async () => {
    const entry = await contact({ email: undefined, emailNormalized: undefined });
    const response = await request(app)
      .put(`/api/contacts/${entry._id}`)
      .send(update())
      .expect(200);
    expect(response.body.data.version).toBe(0);
    expect(response.body.data.updatedAt).toBe(entry.updatedAt.toISOString());
    expect(await database.activities.countDocuments()).toBe(0);
  });

  it('returns the latest 20 activity entries in stable descending order', async () => {
    const entry = await contact();
    await database.activities.insertMany(
      Array.from({ length: 25 }, (_, index) => ({
        _id: new ObjectId(),
        contactId: entry._id,
        type: 'TAG_ADDED' as const,
        tagName: `Tag ${index}`,
        createdAt: new Date(1000 + index),
      })),
    );
    const result = await request(app).get(`/api/contacts/${entry._id}/activity`).expect(200);
    expect(result.body.data).toHaveLength(20);
    expect(result.body.data[0].tagName).toBe('Tag 24');
    expect(result.body.data[19].tagName).toBe('Tag 5');
  });
});

describe('backend directory queries', () => {
  it('serves frontend assets and contact deep links while preserving API errors', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'contact-workspace-static-'));
    try {
      const html = '<!doctype html><html><body>Contact Workspace SPA</body></html>';
      await mkdir(join(directory, 'assets'));
      await writeFile(join(directory, 'index.html'), html);
      await writeFile(join(directory, 'assets', 'app.css'), 'body { color: purple; }');
      const productionApp = createApp({
        database,
        logger: pino({ level: 'silent' }),
        corsOrigin: 'https://contacts.example.com',
        staticDirectory: directory,
      });
      for (const path of ['/', '/contacts', '/contacts/000000000000000000000000']) {
        const response = await request(productionApp).get(path).expect(200);
        expect(response.headers['content-type']).toContain('text/html');
        expect(response.text).toBe(html);
      }
      const asset = await request(productionApp).get('/assets/app.css').expect(200);
      expect(asset.headers['content-type']).toContain('text/css');
      expect(asset.text).toBe('body { color: purple; }');
      const missing = await request(productionApp).get('/api/missing').expect(404);
      expect(missing.body.error.code).toBe('ROUTE_NOT_FOUND');
      const contacts = await request(productionApp).get('/api/contacts').expect(200);
      expect(contacts.body.data).toEqual([]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('supports partial names, full names, email, normalized phones, and literal regex characters', async () => {
    await contact({
      firstName: 'Amelia',
      lastName: 'Chen',
      email: 'amelia+sales@example.com',
      emailNormalized: 'amelia+sales@example.com',
    });
    await contact({
      firstName: 'Other',
      firstNameSort: 'other',
      email: 'other@example.com',
      emailNormalized: 'other@example.com',
      phone: undefined,
      phoneDigits: undefined,
    });
    for (const q of ['aMeL', 'amelia ch', '+sales', '202555', '+1 (202) 555']) {
      const response = await request(app).get('/api/contacts').query({ q }).expect(200);
      expect(response.body.pagination.total).toBe(1);
    }
    const literal = await request(app).get('/api/contacts').query({ q: '.*' }).expect(200);
    expect(literal.body.pagination.total).toBe(0);
  });

  it('combines filters, sorts both ways, and paginates with a stable tie-breaker', async () => {
    const vip = await tag();
    const tagId = new ObjectId(vip.id);
    for (let index = 0; index < 45; index++) {
      await contact({
        firstName: `Name ${String(index).padStart(2, '0')}`,
        firstNameSort: `name ${String(index).padStart(2, '0')}`,
        company: index < 40 ? 'Atlas Labs' : 'Other',
        tagIds: index % 2 === 0 ? [tagId] : [],
      });
    }
    const one = await request(app).get('/api/contacts?sort=name_asc').expect(200);
    const two = await request(app).get('/api/contacts?sort=name_asc&page=2').expect(200);
    expect(one.body.data).toHaveLength(20);
    expect(two.body.data).toHaveLength(20);
    expect(one.body.data[0].firstName).toBe('Name 00');
    expect(two.body.data[0].firstName).toBe('Name 20');
    expect(
      new Set([...one.body.data, ...two.body.data].map((item: { id: string }) => item.id)).size,
    ).toBe(40);
    const reverse = await request(app).get('/api/contacts?sort=name_desc').expect(200);
    expect(reverse.body.data[0].firstName).toBe('Name 44');
    const filtered = await request(app)
      .get('/api/contacts')
      .query({ q: 'name', company: 'Atlas Labs', tagId: vip.id })
      .expect(200);
    expect(filtered.body.pagination.total).toBe(20);
    const newest = await request(app).get('/api/contacts?sort=created_desc').expect(200);
    const oldest = await request(app).get('/api/contacts?sort=created_asc').expect(200);
    expect(newest.body.data[0].id).not.toBe(oldest.body.data[0].id);
    const repeat = await request(app).get('/api/contacts?sort=created_desc').expect(200);
    expect(repeat.body.data.map((item: { id: string }) => item.id)).toEqual(
      newest.body.data.map((item: { id: string }) => item.id),
    );
  });
});

describe('tag consistency', () => {
  it('deduplicates tag names and assignments and retains globally available tags', async () => {
    const [vip, duplicate] = await Promise.all([tag(' VIP '), tag('vip')]);
    expect(vip.id).toBe(duplicate.id);
    expect(await database.tags.countDocuments()).toBe(1);
    await request(app).post('/api/tags').send({ name: '  ' }).expect(400);
    const entry = await contact();
    const add = await request(app)
      .put(`/api/contacts/${entry._id}/tags/${vip.id}`)
      .send({ version: 0 })
      .expect(200);
    expect(add.body.data.tags).toHaveLength(1);
    expect(add.body.data.version).toBe(1);
    const noOp = await request(app)
      .put(`/api/contacts/${entry._id}/tags/${vip.id}`)
      .send({ version: 1 })
      .expect(200);
    expect(noOp.body.data.version).toBe(1);
    await request(app)
      .delete(`/api/contacts/${entry._id}/tags/${vip.id}`)
      .send({ version: 0 })
      .expect(409);
    await request(app)
      .delete(`/api/contacts/${entry._id}/tags/${vip.id}`)
      .send({ version: 1 })
      .expect(200);
    const events = await database.activities
      .find({ contactId: entry._id })
      .sort({ createdAt: 1, _id: 1 })
      .toArray();
    expect(events.map((event) => event.type)).toEqual(['TAG_ADDED', 'TAG_REMOVED']);
    expect(await database.tags.countDocuments()).toBe(1);
  });

  it('adds tags without replacing fields or existing tags and records only changed contacts', async () => {
    const existing = await tag('Customer');
    const vip = await tag();
    const first = await contact({ tagIds: [new ObjectId(existing.id)] });
    const second = await contact({ tagIds: [new ObjectId(vip.id)] });
    const result = await request(app)
      .post('/api/contacts/bulk-tags')
      .send({
        tagId: vip.id,
        contacts: [
          { id: first._id.toHexString(), version: 0 },
          { id: second._id.toHexString(), version: 0 },
        ],
      })
      .expect(200);
    expect(result.body.data).toEqual({ updatedCount: 1, unchangedCount: 1 });
    const stored = await database.contacts.findOne({ _id: first._id });
    expect(stored?.tagIds).toHaveLength(2);
    expect(stored?.firstName).toBe('Amelia');
    expect(stored?.version).toBe(1);
    expect(await database.activities.countDocuments()).toBe(1);
    expect((await database.contacts.findOne({ _id: second._id }))?.version).toBe(0);
  });

  it('rolls back the entire batch and its activity when a later contact is stale or missing', async () => {
    const vip = await tag();
    const first = await contact();
    const stale = await contact({ version: 1 });
    await request(app)
      .post('/api/contacts/bulk-tags')
      .send({
        tagId: vip.id,
        contacts: [
          { id: first._id.toHexString(), version: 0 },
          { id: stale._id.toHexString(), version: 0 },
        ],
      })
      .expect(409);
    expect((await database.contacts.findOne({ _id: first._id }))?.tagIds).toHaveLength(0);
    expect(await database.activities.countDocuments()).toBe(0);
    await request(app)
      .post('/api/contacts/bulk-tags')
      .send({
        tagId: vip.id,
        contacts: [
          { id: first._id.toHexString(), version: 0 },
          { id: new ObjectId().toHexString(), version: 0 },
        ],
      })
      .expect(404);
    expect((await database.contacts.findOne({ _id: first._id }))?.version).toBe(0);
    expect(await database.activities.countDocuments()).toBe(0);
  });

  it('bounds bulk size and rejects duplicate contacts or unknown tags', async () => {
    const vip = await tag();
    const entry = await contact();
    const item = { id: entry._id.toHexString(), version: 0 };
    await request(app)
      .post('/api/contacts/bulk-tags')
      .send({ tagId: vip.id, contacts: [item, item] })
      .expect(400);
    await request(app)
      .post('/api/contacts/bulk-tags')
      .send({
        tagId: vip.id,
        contacts: Array.from({ length: 21 }, () => ({
          id: new ObjectId().toHexString(),
          version: 0,
        })),
      })
      .expect(400);
    await request(app)
      .post('/api/contacts/bulk-tags')
      .send({ tagId: new ObjectId().toHexString(), contacts: [item] })
      .expect(404);
  });
});
