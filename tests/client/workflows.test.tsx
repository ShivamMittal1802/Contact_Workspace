import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type { Contact, ContactList, Tag } from '../../src/shared/index';
import { ContactListPage } from '../../src/client/pages/ContactListPage';
import { ContactDetailPage } from '../../src/client/pages/ContactDetailPage';

const ava: Contact = {
  id: '000000000000000000000001',
  firstName: 'Ava',
  lastName: 'Chen',
  email: 'ava@example.com',
  company: 'Atlas Labs',
  tags: [],
  version: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const milo: Contact = {
  ...ava,
  id: '000000000000000000000002',
  firstName: 'Milo',
  lastName: 'Roy',
  email: 'milo@example.com',
};
const vip: Tag = { id: '000000000000000000000003', name: 'VIP' };
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const directory = (data = [ava, milo]): ContactList => ({
  data,
  pagination: { page: 1, pageSize: 20, total: data.length, totalPages: 1 },
});
type Handler = (url: URL, options?: RequestInit) => Response | Promise<Response> | undefined;
let handler: Handler;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  handler = () => undefined;
  fetchMock = vi.fn(async (input: string, options?: RequestInit) => {
    const url = new URL(input, 'http://localhost');
    const custom = handler(url, options);
    if (custom) return custom;
    if (url.pathname === '/api/tags') return json({ data: [vip] });
    if (url.pathname === '/api/companies') return json({ data: ['Atlas Labs', 'Brightside'] });
    if (url.pathname.endsWith('/activity')) return json({ data: [] });
    if (url.pathname === `/api/contacts/${ava.id}`) return json({ data: ava });
    if (url.pathname === '/api/contacts') return json(directory());
    throw new Error(`Unhandled request: ${url.pathname}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(entry = '/contacts') {
  const router = createMemoryRouter(
    [
      { path: '/contacts', element: <ContactListPage /> },
      { path: '/contacts/:id', element: <ContactDetailPage /> },
    ],
    { initialEntries: [entry] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe('directory interactions', () => {
  it('debounces searches and ignores an outdated response after a newer query', async () => {
    const user = userEvent.setup();
    let resolveOld: ((response: Response) => void) | undefined;
    handler = (url) => {
      if (url.pathname !== '/api/contacts') return;
      if (url.searchParams.get('q') === 'old')
        return new Promise((resolve) => {
          resolveOld = resolve;
        });
      if (url.searchParams.get('q') === 'Milo') return json(directory([milo]));
    };
    open();
    await screen.findByRole('link', { name: 'Ava Chen' });
    const input = screen.getByRole('textbox', { name: 'Search by name, email, or phone' });
    await user.type(input, 'old');
    expect(resolveOld).toBeUndefined();
    await waitFor(() => expect(resolveOld).toBeDefined());
    await user.clear(input);
    await user.type(input, 'Milo');
    await screen.findByRole('link', { name: 'Milo Roy' });
    await act(async () => {
      resolveOld!(json(directory([ava])));
    });
    expect(screen.queryByRole('link', { name: 'Ava Chen' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Milo Roy' })).toBeTruthy();
  });

  it('clears page-only selection when filters, sorting, or the page change', async () => {
    const user = userEvent.setup();
    handler = (url) =>
      url.pathname === '/api/contacts'
        ? json({
            ...directory(),
            pagination: {
              page: Number(url.searchParams.get('page') ?? 1),
              pageSize: 20,
              total: 40,
              totalPages: 2,
            },
          })
        : undefined;
    open();
    await screen.findByRole('link', { name: 'Ava Chen' });
    await user.click(screen.getByRole('checkbox', { name: 'Select all contacts on this page' }));
    expect(screen.getByText('2 contacts selected')).toBeTruthy();
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Filter by company' }),
      'Atlas Labs',
    );
    await screen.findByRole('link', { name: 'Ava Chen' });
    expect(screen.queryByText('2 contacts selected')).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'Select Ava Chen' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort contacts' }), 'name_asc');
    await screen.findByRole('link', { name: 'Ava Chen' });
    expect(screen.queryByText('1 contact selected')).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'Select Ava Chen' }));
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    await screen.findByText('Page 2 of 2');
    expect(screen.queryByText('1 contact selected')).toBeNull();
  });

  it('retains selection after a bulk failure and clears it after a successful retry', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    handler = (url) => {
      if (url.pathname === '/api/contacts/bulk-tags') {
        attempts++;
        return attempts === 1
          ? json(
              { error: { code: 'INTERNAL_ERROR', message: 'Please retry this assignment.' } },
              500,
            )
          : json({ data: { updatedCount: 1, unchangedCount: 0 } });
      }
    };
    open();
    await screen.findByRole('link', { name: 'Ava Chen' });
    await user.click(screen.getByRole('checkbox', { name: 'Select Ava Chen' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Choose a tag' }), vip.id);
    await user.click(screen.getByRole('button', { name: 'Assign tag' }));
    await screen.findByText('Please retry this assignment.');
    expect(screen.getByText('1 contact selected')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Assign tag' }));
    await screen.findByText('Tag assigned to 1 contact.');
    expect(screen.queryByText('1 contact selected')).toBeNull();
  });

  it('preserves a newly chosen filter when a search debounce is pending', async () => {
    const user = userEvent.setup();
    const router = open();
    await screen.findByRole('link', { name: 'Ava Chen' });
    await user.type(
      screen.getByRole('textbox', { name: 'Search by name, email, or phone' }),
      'Ava',
    );
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Filter by company' }),
      'Atlas Labs',
    );
    await screen.findByRole('link', { name: 'Ava Chen' });
    const query = new URLSearchParams(router.state.location.search);
    expect(query.get('q')).toBe('Ava');
    expect(query.get('company')).toBe('Atlas Labs');
    await waitFor(() =>
      expect(
        (
          screen.getByRole('textbox', {
            name: 'Search by name, email, or phone',
          }) as HTMLInputElement
        ).value,
      ).toBe('Ava'),
    );
  });

  it('restores URL search state when returning through browser history', async () => {
    const user = userEvent.setup();
    const router = open('/contacts?q=Ava');
    await screen.findByRole('link', { name: 'Ava Chen' });
    await act(async () => {
      await router.navigate('/contacts?q=Milo');
    });
    await waitFor(() =>
      expect(
        (
          screen.getByRole('textbox', {
            name: 'Search by name, email, or phone',
          }) as HTMLInputElement
        ).value,
      ).toBe('Milo'),
    );
    await act(async () => {
      await router.navigate(-1);
    });
    await waitFor(() =>
      expect(
        (
          screen.getByRole('textbox', {
            name: 'Search by name, email, or phone',
          }) as HTMLInputElement
        ).value,
      ).toBe('Ava'),
    );
    // A subsequent keystroke must still update the URL after a history restoration.
    const input = screen.getByRole('textbox', { name: 'Search by name, email, or phone' });
    await user.clear(input);
    await user.type(input, 'Chen');
    await waitFor(() => expect(router.state.location.search).toBe('?q=Chen'));
  });
});

describe('draft protection', () => {
  it('preserves a conflicting draft and confirms before replacing it with the latest contact', async () => {
    const user = userEvent.setup();
    let reads = 0;
    handler = (url, options) => {
      if (url.pathname !== `/api/contacts/${ava.id}`) return;
      if (options?.method === 'PUT')
        return json(
          {
            error: {
              code: 'VERSION_CONFLICT',
              message: 'This contact changed. Your draft is safe.',
            },
          },
          409,
        );
      reads++;
      return json({ data: reads > 1 ? { ...ava, firstName: 'Latest', version: 1 } : ava });
    };
    open(`/contacts/${ava.id}`);
    const input = await screen.findByRole('textbox', { name: /First name/ });
    await user.clear(input);
    await user.type(input, 'My draft');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('This contact changed. Your draft is safe.');
    expect((input as HTMLInputElement).value).toBe('My draft');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await user.click(screen.getByRole('button', { name: 'Load latest contact' }));
    expect(confirm).toHaveBeenCalledOnce();
    expect((input as HTMLInputElement).value).toBe('My draft');
    confirm.mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: 'Load latest contact' }));
    await waitFor(() => expect((input as HTMLInputElement).value).toBe('Latest'));
    expect(screen.queryByText('This contact changed. Your draft is safe.')).toBeNull();
  });

  it('blocks navigation with an unsaved draft and lets the user keep editing or discard', async () => {
    const user = userEvent.setup();
    const router = open(`/contacts/${ava.id}`);
    const input = await screen.findByRole('textbox', { name: /First name/ });
    await user.type(input, ' draft');
    const unload = new Event('beforeunload', { cancelable: true });
    fireEvent(window, unload);
    expect(unload.defaultPrevented).toBe(true);
    await user.click(screen.getByRole('link', { name: 'Back to contacts' }));
    await screen.findByRole('dialog', { name: 'Discard unsaved changes?' });
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect((input as HTMLInputElement).value).toBe('Ava draft');
    expect(router.state.location.pathname).toBe(`/contacts/${ava.id}`);
    await user.click(screen.getByRole('link', { name: 'Back to contacts' }));
    await user.click(await screen.findByRole('button', { name: 'Discard and leave' }));
    await screen.findByRole('link', { name: 'Ava Chen' });
    expect(router.state.location.pathname).toBe('/contacts');
  });
});
