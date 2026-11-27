import { MongoClient, type ObjectId, type ClientSession } from 'mongodb';
import type { Activity, ContactFields, FieldChange } from '@contact-workspace/shared';

export interface ContactDocument extends ContactFields {
  _id: ObjectId;
  emailNormalized?: string;
  phoneDigits?: string;
  firstNameSort: string;
  lastNameSort: string;
  tagIds: ObjectId[];
  createdAt: Date;
  updatedAt: Date;
  version: number;
}
export interface TagDocument {
  _id: ObjectId;
  name: string;
  normalizedName: string;
}
export interface ActivityDocument {
  _id: ObjectId;
  contactId: ObjectId;
  type: Activity['type'];
  createdAt: Date;
  changes?: FieldChange[];
  tagName?: string;
}

export function createDatabase(client: MongoClient, name: string) {
  const db = client.db(name);
  return {
    client,
    db,
    contacts: db.collection<ContactDocument>('contacts'),
    tags: db.collection<TagDocument>('tags'),
    activities: db.collection<ActivityDocument>('activities'),
  };
}
export type Database = ReturnType<typeof createDatabase>;

export async function initializeDatabase(database: Database) {
  // A partial unique index allows multiple contacts without an email.
  await database.contacts.createIndexes([
    {
      key: { emailNormalized: 1 },
      unique: true,
      partialFilterExpression: { emailNormalized: { $type: 'string' } },
      name: 'email_unique_when_present',
    },
    { key: { createdAt: -1, _id: -1 }, name: 'created_order' },
    { key: { firstNameSort: 1, lastNameSort: 1, _id: 1 }, name: 'name_order' },
    { key: { company: 1, createdAt: -1, _id: -1 }, name: 'company_created_order' },
    { key: { tagIds: 1, createdAt: -1, _id: -1 }, name: 'tag_created_order' },
  ]);
  await database.tags.createIndex({ normalizedName: 1 }, { unique: true, name: 'tag_name_unique' });
  await database.activities.createIndex(
    { contactId: 1, createdAt: -1, _id: -1 },
    { name: 'recent_contact_activity' },
  );

  const topology = await database.db.admin().command({ hello: 1 });
  if (!topology.setName && topology.msg !== 'isdbgrid') {
    throw new Error(
      'MongoDB transactions require Atlas or a replica set. Run npm run db:local for local development.',
    );
  }
}

export async function transaction<T>(
  database: Database,
  operation: (session: ClientSession) => Promise<T>,
): Promise<T> {
  return database.client.withSession((session) =>
    session.withTransaction(() => operation(session), {
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority' },
      readPreference: 'primary',
      maxCommitTimeMS: 10_000,
    }),
  );
}
