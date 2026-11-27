import { MongoClient, ObjectId } from 'mongodb';
import { readConfig } from './config.js';
import {
  createDatabase,
  initializeDatabase,
  transaction,
  type ContactDocument,
  type TagDocument,
} from './database.js';
import { contactStorageFields, normalizeName } from './contact-service.js';

const firstNames = [
  'Aarav',
  'Amelia',
  'Arjun',
  'Ava',
  'Benjamin',
  'Charlotte',
  'Daniel',
  'Elena',
  'Ethan',
  'Fatima',
  'Gabriel',
  'Hana',
  'Isabella',
  'James',
  'Kai',
  'Layla',
  'Liam',
  'Meera',
  'Noah',
  'Olivia',
  'Priya',
  'Rohan',
  'Sofia',
  'Theo',
  'Zara',
];
const lastNames = [
  'Sharma',
  'Chen',
  'Patel',
  'Martinez',
  'Thompson',
  'Kim',
  'Dubois',
  'Wilson',
  'Singh',
  'Garcia',
  'Anderson',
  'Nakamura',
  'Brown',
  'Khan',
  'Silva',
  'Taylor',
  'Roy',
  'Lee',
  'Clark',
  'Nguyen',
];
const companyNames = [
  'Acme Studio',
  'Atlas Labs',
  'Brightside',
  'Evergreen Co.',
  'Fieldwork',
  'Forma Design',
  'Horizon Tech',
  'Luminary',
  'Northstar',
  'Orbit Digital',
  'Pine & Paper',
  'Summit Works',
];
const tagNames = ['Customer', 'Lead', 'Partner', 'Prospect', 'VIP'];

async function seed() {
  const config = readConfig();
  const client = new MongoClient(config.MONGODB_URI, {
    ignoreUndefined: true,
    serverSelectionTimeoutMS: 10_000,
  });
  try {
    await client.connect();
    const database = createDatabase(client, config.MONGODB_DATABASE);
    await initializeDatabase(database);
    const tags: TagDocument[] = tagNames.map((name) => ({
      _id: new ObjectId(),
      name,
      normalizedName: normalizeName(name),
    }));
    const now = Date.now();
    const contacts: ContactDocument[] = Array.from({ length: 200 }, (_, index) => {
      const firstName = firstNames[index % firstNames.length];
      const lastName =
        index % 13 === 0
          ? undefined
          : lastNames[Math.floor(index / firstNames.length) + (index % 7)];
      const createdAt = new Date(now - (index * 2 + 1) * 86_400_000);
      const tagIds = index % 11 === 0 ? [] : [tags[index % tags.length]._id];
      if (index % 4 === 0 && tagIds.length) tagIds.push(tags[(index + 2) % tags.length]._id);
      return {
        _id: new ObjectId(),
        ...contactStorageFields({
          firstName,
          lastName,
          email:
            index % 9 === 0
              ? undefined
              : `${firstName.toLowerCase()}.${(lastName ?? 'contact').toLowerCase()}.${index + 1}@example.com`,
          phone:
            index % 8 === 0
              ? undefined
              : index % 3 === 0
                ? `+91 90000 ${String(10000 + index)}`
                : `+1 (202) 555-${String(100 + index).padStart(4, '0')}`,
          company: index % 10 === 0 ? undefined : companyNames[index % companyNames.length],
        }),
        tagIds,
        createdAt,
        updatedAt: tagIds.length ? new Date(createdAt.getTime() + 3_600_000) : createdAt,
        version: tagIds.length ? 1 : 0,
      };
    });

    await transaction(database, async (session) => {
      if (
        (await database.contacts.countDocuments({}, { session })) ||
        (await database.tags.countDocuments({}, { session }))
      ) {
        throw new Error(
          'Seeding requires an empty database. Existing data has been preserved. Choose a different MONGODB_DATABASE for a fresh demo.',
        );
      }
      await database.tags.insertMany(tags, { session });
      await database.contacts.insertMany(contacts, { session });
      const activities = contacts.flatMap((contact) =>
        contact.tagIds.map((tagId) => ({
          _id: new ObjectId(),
          contactId: contact._id,
          type: 'TAG_ADDED' as const,
          tagName: tags.find((tag) => tag._id.equals(tagId))!.name,
          createdAt: contact.updatedAt,
        })),
      );
      if (activities.length) await database.activities.insertMany(activities, { session });
    });
    console.info(
      `Seeded 200 fictional contacts, ${tags.length} tags, and their initial tag activity.`,
    );
  } finally {
    await client.close();
  }
}

seed().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
