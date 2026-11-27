import type {
  Activity,
  ApiErrorBody,
  BulkTagInput,
  Contact,
  ContactList,
  ContactUpdate,
  Tag,
} from '@contact-workspace/shared';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Could not reach the server. Check your connection and try again.',
    );
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(
      response.status,
      body?.error.code ?? 'REQUEST_FAILED',
      body?.error.message ?? 'The request failed. Please try again.',
      body?.error.fields,
    );
  }
  return response.json() as Promise<T>;
}

const body = (value: unknown) => JSON.stringify(value);
export const api = {
  contacts: (query: string, signal?: AbortSignal) =>
    request<ContactList>(`/contacts?${query}`, { signal }),
  contact: async (id: string, signal?: AbortSignal) =>
    (await request<{ data: Contact }>(`/contacts/${id}`, { signal })).data,
  update: async (id: string, input: ContactUpdate) =>
    (await request<{ data: Contact }>(`/contacts/${id}`, { method: 'PUT', body: body(input) }))
      .data,
  createTag: async (name: string) =>
    (await request<{ data: Tag }>('/tags', { method: 'POST', body: body({ name }) })).data,
  setTag: async (id: string, tagId: string, version: number, add: boolean) =>
    (
      await request<{ data: Contact }>(`/contacts/${id}/tags/${tagId}`, {
        method: add ? 'PUT' : 'DELETE',
        body: body({ version }),
      })
    ).data,
  bulkAssign: async (input: BulkTagInput) =>
    (
      await request<{ data: { updatedCount: number; unchangedCount: number } }>(
        '/contacts/bulk-tags',
        { method: 'POST', body: body(input) },
      )
    ).data,
};

export type ActivityResponse = { data: Activity[] };
