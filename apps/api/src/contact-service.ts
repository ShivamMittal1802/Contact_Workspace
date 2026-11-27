import { ObjectId, type ClientSession, type Filter, type Sort } from 'mongodb';
import {
  ACTIVITY_LIMIT,
  PAGE_SIZE,
  editableFields,
  type Activity,
  type BulkTagInput,
  type Contact,
  type ContactFields,
  type ContactList,
  type ContactQuery,
  type ContactUpdate,
  type FieldChange,
  type Tag,
} from '@contact-workspace/shared';
import { type ContactDocument, type Database, type TagDocument, transaction } from './database.js';
import { AppError } from './errors.js';

export const normalizeName = (value: string) => value.normalize('NFKC').toLowerCase();
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const serializeTag = (tag: TagDocument): Tag => ({ id: tag._id.toHexString(), name: tag.name });

export function contactStorageFields(fields: ContactFields) {
  return {
    ...fields,
    firstNameSort: normalizeName(fields.firstName),
    lastNameSort: normalizeName(fields.lastName ?? ''),
    ...(fields.email ? { emailNormalized: fields.email.toLowerCase() } : {}),
    ...(fields.phone ? { phoneDigits: fields.phone.replace(/\D/g, '') } : {}),
  };
}

export class ContactService {
  constructor(private database: Database) {}

  private async serialize(
    contacts: ContactDocument[],
    session?: ClientSession,
  ): Promise<Contact[]> {
    const tagIds = contacts.flatMap((contact) => contact.tagIds);
    const tags = await this.database.tags.find({ _id: { $in: tagIds } }, { session }).toArray();
    const byId = new Map(tags.map((tag) => [tag._id.toHexString(), serializeTag(tag)]));
    return contacts.map((contact) => ({
      id: contact._id.toHexString(),
      firstName: contact.firstName,
      lastName: contact.lastName,
      email: contact.email,
      phone: contact.phone,
      company: contact.company,
      tags: contact.tagIds
        .map((id) => byId.get(id.toHexString()))
        .filter((tag): tag is Tag => !!tag)
        .sort((a, b) => a.name.localeCompare(b.name)),
      version: contact.version,
      createdAt: contact.createdAt.toISOString(),
      updatedAt: contact.updatedAt.toISOString(),
    }));
  }

  private async requireContact(id: ObjectId, session?: ClientSession) {
    const contact = await this.database.contacts.findOne({ _id: id }, { session });
    if (!contact) throw new AppError(404, 'CONTACT_NOT_FOUND', 'This contact could not be found.');
    return contact;
  }

  private assertVersion(contact: ContactDocument, version: number) {
    if (contact.version !== version)
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        'This contact changed since you opened it. Your draft is safe. Load the latest contact to review and reapply your changes.',
      );
  }

  async list(query: ContactQuery): Promise<ContactList> {
    const filter: Filter<ContactDocument> = {};
    if (query.company) filter.company = query.company;
    if (query.tagId) filter.tagIds = new ObjectId(query.tagId);
    if (query.q) {
      const pattern = escapeRegex(query.q);
      filter.$or = [
        { firstName: { $regex: pattern, $options: 'i' } },
        { lastName: { $regex: pattern, $options: 'i' } },
        { email: { $regex: pattern, $options: 'i' } },
        {
          $expr: {
            $regexMatch: {
              input: { $concat: ['$firstName', ' ', { $ifNull: ['$lastName', ''] }] },
              regex: pattern,
              options: 'i',
            },
          },
        },
      ];
      const digits = query.q.replace(/\D/g, '');
      if (digits && /^[+\d\s().-]+$/.test(query.q))
        filter.$or.push({ phoneDigits: { $regex: digits } });
    }
    const direction = query.sort.endsWith('asc') ? 1 : -1;
    const sort: Sort = query.sort.startsWith('name')
      ? { firstNameSort: direction, lastNameSort: direction, _id: direction }
      : { createdAt: direction, _id: direction };
    const [total, contacts] = await Promise.all([
      this.database.contacts.countDocuments(filter, { maxTimeMS: 10_000 }),
      this.database.contacts
        .find(filter)
        .sort(sort)
        .skip((query.page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .maxTimeMS(10_000)
        .toArray(),
    ]);
    return {
      data: await this.serialize(contacts),
      pagination: {
        page: query.page,
        pageSize: PAGE_SIZE,
        total,
        totalPages: Math.ceil(total / PAGE_SIZE),
      },
    };
  }

  async get(id: string): Promise<Contact> {
    const contact = await this.requireContact(new ObjectId(id));
    return (await this.serialize([contact]))[0];
  }

  async update(id: string, input: ContactUpdate): Promise<Contact> {
    return transaction(this.database, async (session) => {
      const current = await this.requireContact(new ObjectId(id), session);
      this.assertVersion(current, input.version);
      const changes: FieldChange[] = editableFields.flatMap((field) =>
        (current[field] ?? null) === (input[field] ?? null)
          ? []
          : [{ field, before: current[field] ?? null, after: input[field] ?? null }],
      );
      if (!changes.length) return (await this.serialize([current], session))[0];

      const fields = Object.fromEntries(
        editableFields.map((field) => [field, input[field]]),
      ) as ContactFields;
      const storage = contactStorageFields(fields);
      const unset = Object.fromEntries(
        [...editableFields, 'emailNormalized', 'phoneDigits']
          .filter((field) => !storage[field as keyof typeof storage])
          .map((field) => [field, '' as const]),
      );
      const defined = Object.fromEntries(
        Object.entries(storage).filter(([, value]) => value !== undefined),
      );
      const now = new Date();
      const updated = await this.database.contacts.findOneAndUpdate(
        { _id: current._id, version: input.version },
        {
          $set: { ...defined, updatedAt: now },
          ...(Object.keys(unset).length ? { $unset: unset } : {}),
          $inc: { version: 1 },
        },
        { session, returnDocument: 'after' },
      );
      if (!updated)
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          'This contact has changed. Load the latest version and try again.',
        );
      await this.database.activities.insertOne(
        {
          _id: new ObjectId(),
          contactId: current._id,
          type: 'CONTACT_UPDATED',
          changes,
          createdAt: now,
        },
        { session },
      );
      return (await this.serialize([updated], session))[0];
    });
  }

  async listTags(): Promise<Tag[]> {
    return (await this.database.tags.find().sort({ normalizedName: 1 }).toArray()).map(
      serializeTag,
    );
  }

  async createTag(name: string): Promise<Tag> {
    const normalizedName = normalizeName(name);
    // Upsert makes repeated creation idempotent, including case variants.
    try {
      const tag = await this.database.tags.findOneAndUpdate(
        { normalizedName },
        {
          $setOnInsert: { _id: new ObjectId(), name, normalizedName },
        },
        { upsert: true, returnDocument: 'after' },
      );
      return serializeTag(tag!);
    } catch (error) {
      // Two concurrent upserts can race on the unique index. Return the winner.
      if (error instanceof Error && 'code' in error && error.code === 11000) {
        const existing = await this.database.tags.findOne({ normalizedName });
        if (existing) return serializeTag(existing);
      }
      throw error;
    }
  }

  async companies(): Promise<string[]> {
    return (await this.database.contacts.distinct('company', { company: { $type: 'string' } }))
      .filter((company): company is string => typeof company === 'string')
      .sort((a, b) => a.localeCompare(b));
  }

  private async changeTag(
    contact: ContactDocument,
    tag: TagDocument,
    add: boolean,
    session: ClientSession,
  ) {
    const hasTag = contact.tagIds.some((id) => id.equals(tag._id));
    if (hasTag === add) return contact;
    const now = new Date();
    const updated = await this.database.contacts.findOneAndUpdate(
      { _id: contact._id, version: contact.version },
      {
        ...(add ? { $addToSet: { tagIds: tag._id } } : { $pull: { tagIds: tag._id } }),
        $set: { updatedAt: now },
        $inc: { version: 1 },
      },
      { session, returnDocument: 'after' },
    );
    if (!updated)
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        'A selected contact has changed. Reload the contacts and try again.',
      );
    await this.database.activities.insertOne(
      {
        _id: new ObjectId(),
        contactId: contact._id,
        type: add ? 'TAG_ADDED' : 'TAG_REMOVED',
        tagName: tag.name,
        createdAt: now,
      },
      { session },
    );
    return updated;
  }

  async setTag(id: string, tagId: string, version: number, add: boolean): Promise<Contact> {
    return transaction(this.database, async (session) => {
      const contact = await this.requireContact(new ObjectId(id), session);
      this.assertVersion(contact, version);
      const tag = await this.database.tags.findOne({ _id: new ObjectId(tagId) }, { session });
      if (!tag) throw new AppError(404, 'TAG_NOT_FOUND', 'This tag could not be found.');
      return (await this.serialize([await this.changeTag(contact, tag, add, session)], session))[0];
    });
  }

  async bulkAssign(input: BulkTagInput): Promise<{ updatedCount: number; unchangedCount: number }> {
    return transaction(this.database, async (session) => {
      const tag = await this.database.tags.findOne({ _id: new ObjectId(input.tagId) }, { session });
      if (!tag) throw new AppError(404, 'TAG_NOT_FOUND', 'This tag could not be found.');
      let updatedCount = 0;
      // MongoDB sessions require sequential operations. Any failure aborts the entire batch.
      for (const item of input.contacts) {
        const contact = await this.requireContact(new ObjectId(item.id), session);
        this.assertVersion(contact, item.version);
        const updated = await this.changeTag(contact, tag, true, session);
        if (updated.version !== contact.version) updatedCount++;
      }
      return { updatedCount, unchangedCount: input.contacts.length - updatedCount };
    });
  }

  async activity(id: string): Promise<Activity[]> {
    const contact = await this.requireContact(new ObjectId(id));
    const entries = await this.database.activities
      .find({ contactId: contact._id })
      .sort({ createdAt: -1, _id: -1 })
      .limit(ACTIVITY_LIMIT)
      .toArray();
    return entries.map((entry) => ({
      id: entry._id.toHexString(),
      contactId: id,
      type: entry.type,
      createdAt: entry.createdAt.toISOString(),
      changes: entry.changes,
      tagName: entry.tagName,
    }));
  }
}
