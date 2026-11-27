import { z } from 'zod';

export const PAGE_SIZE = 20;
export const MAX_BULK_SIZE = PAGE_SIZE;
export const ACTIVITY_LIMIT = 20;
export const editableFields = ['firstName', 'lastName', 'email', 'phone', 'company'] as const;
export type EditableField = (typeof editableFields)[number];

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || undefined)
    .optional();

export const contactFieldsSchema = z.strictObject({
  firstName: z.string().trim().min(1, 'First name is required.').max(100),
  lastName: optionalText(100),
  email: z
    .string()
    .trim()
    .max(254)
    .refine((value) => !value || z.email().safeParse(value).success, 'Enter a valid email address.')
    .transform((value) => value.toLowerCase() || undefined)
    .optional(),
  phone: z
    .string()
    .trim()
    .max(40)
    .refine(
      (value) =>
        !value || (/^[+\d\s().-]+$/.test(value) && /^\d{7,15}$/.test(value.replace(/\D/g, ''))),
      'Enter a phone number with 7–15 digits; spaces, +, (), dots, and hyphens are allowed.',
    )
    .transform((value) => value || undefined)
    .optional(),
  company: optionalText(200),
});

export const idSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid identifier.');
export const versionSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const contactUpdateSchema = contactFieldsSchema.extend({ version: versionSchema });
export const versionBodySchema = z.strictObject({ version: versionSchema });
export const tagCreateSchema = z.strictObject({
  name: z.string().normalize('NFKC').trim().min(1, 'Tag name is required.').max(80),
});
export const bulkTagSchema = z.strictObject({
  tagId: idSchema,
  contacts: z
    .array(z.strictObject({ id: idSchema, version: versionSchema }))
    .min(1)
    .max(MAX_BULK_SIZE)
    .refine(
      (items) => new Set(items.map((item) => item.id.toLowerCase())).size === items.length,
      'A contact can only appear once in a batch.',
    ),
});
export const sortSchema = z.enum(['created_desc', 'created_asc', 'name_asc', 'name_desc']);
export const contactQuerySchema = z.strictObject({
  q: z.string().trim().max(200).default(''),
  company: z.string().trim().max(200).default(''),
  tagId: idSchema.optional(),
  sort: sortSchema.default('created_desc'),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

export type ContactFields = z.infer<typeof contactFieldsSchema>;
export type ContactUpdate = z.infer<typeof contactUpdateSchema>;
export type ContactQuery = z.infer<typeof contactQuerySchema>;
export type ContactSort = z.infer<typeof sortSchema>;
export type BulkTagInput = z.infer<typeof bulkTagSchema>;

export interface Tag {
  id: string;
  name: string;
}
export interface Contact extends ContactFields {
  id: string;
  tags: Tag[];
  createdAt: string;
  updatedAt: string;
  version: number;
}
export interface FieldChange {
  field: EditableField;
  before: string | null;
  after: string | null;
}
export interface Activity {
  id: string;
  contactId: string;
  createdAt: string;
  type: 'CONTACT_UPDATED' | 'TAG_ADDED' | 'TAG_REMOVED';
  changes?: FieldChange[];
  tagName?: string;
}
export interface ContactList {
  data: Contact[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}
export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string>; requestId?: string };
}
