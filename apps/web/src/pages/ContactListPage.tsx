import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  ListFilter,
  RefreshCw,
  Search,
  Tag as TagIcon,
  UsersRound,
  X,
} from 'lucide-react';
import {
  contactQuerySchema,
  type Contact,
  type ContactList,
  type ContactSort,
  type Tag,
} from '@contact-workspace/shared';
import { api, ApiError } from '../api';
import { useResource } from '../hooks';
import {
  Avatar,
  Checkbox,
  errorMessage,
  Feedback,
  formatDate,
  fullName,
  Loading,
  TagChip,
} from '../components/Ui';
import { TagPicker } from '../components/TagPicker';
import styles from './ContactListPage.module.css';

export function ContactListPage() {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const parsed = contactQuerySchema.safeParse(Object.fromEntries(params));
  const query = parsed.success ? parsed.data : contactQuerySchema.parse({});
  const [search, setSearch] = useState(query.q);
  const queryString = new URLSearchParams({
    ...query,
    page: String(query.page),
    tagId: query.tagId ?? '',
  });
  if (!query.tagId) queryString.delete('tagId');
  const result = useResource<ContactList>(`/contacts?${queryString}`);
  const tags = useResource<{ data: Tag[] }>('/tags');
  const companies = useResource<{ data: string[] }>('/companies');
  const [selected, setSelected] = useState<Map<string, Contact>>(new Map());
  const [busy, setBusy] = useState(false);
  const [bulkError, setBulkError] = useState<unknown>(null);
  const [notice, setNotice] = useState('');
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Browser back/forward restores the input without creating a new debounced navigation.
  useEffect(() => {
    clearTimeout(searchTimer.current);
    setSearch(query.q);
    return () => clearTimeout(searchTimer.current);
  }, [query.q, location.key]);
  const key = queryString.toString();
  useEffect(() => {
    setSelected(new Map());
    setBulkError(null);
    setNotice('');
  }, [key]);

  function changeSearch(value: string) {
    setSearch(value);
    setSelected(new Map());
    setNotice('');
    clearTimeout(searchTimer.current);
    // Only user input schedules navigation. Restoring a URL never starts a new timer.
    searchTimer.current = setTimeout(() => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (value.trim()) next.set('q', value.trim());
          else next.delete('q');
          next.delete('page');
          return next;
        },
        { replace: true },
      );
    }, 300);
  }

  function changeQuery(field: string, value: string) {
    clearTimeout(searchTimer.current);
    setSelected(new Map());
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (search.trim()) next.set('q', search.trim());
      else next.delete('q');
      if (value) next.set(field, value);
      else next.delete(field);
      if (field !== 'page') next.delete('page');
      return next;
    });
  }

  function clearFilters() {
    setSearch('');
    clearTimeout(searchTimer.current);
    setSelected(new Map());
    setParams({});
  }

  async function assignTag(selection: { id: string } | { name: string }) {
    setBusy(true);
    setBulkError(null);
    setNotice('');
    try {
      const tag = 'id' in selection ? selection : await api.createTag(selection.name);
      if ('name' in selection) tags.reload();
      const summary = await api.bulkAssign({
        tagId: tag.id,
        contacts: [...selected.values()].map(({ id, version }) => ({ id, version })),
      });
      setNotice(
        summary.updatedCount
          ? `Tag assigned to ${summary.updatedCount} ${summary.updatedCount === 1 ? 'contact' : 'contacts'}.${summary.unchangedCount ? ` ${summary.unchangedCount} already had this tag.` : ''}`
          : 'All selected contacts already have this tag.',
      );
      setSelected(new Map());
      result.reload();
      return true;
    } catch (error) {
      setBulkError(error);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const contacts = result.data?.data ?? [];
  const pagination = result.data?.pagination;
  const allSelected = !!contacts.length && contacts.every((contact) => selected.has(contact.id));
  const filtering = !!(query.q || query.company || query.tagId);
  const waitingForSearch = search.trim() !== query.q;
  const disabled = busy || result.loading || waitingForSearch;
  const total = pagination?.total ?? 0;
  const first = total ? (query.page - 1) * 20 + 1 : 0;
  const activeTag = tags.data?.data.find((tag) => tag.id === query.tagId);

  return (
    <>
      <div className={styles.heading}>
        <div>
          <div className={styles.eyebrow}>YOUR PEOPLE, ORGANIZED</div>
          <h1>Contacts</h1>
          <p>Keep every relationship within reach.</p>
        </div>
        <span className={styles.headingIcon}>
          <UsersRound size={27} strokeWidth={1.5} />
        </span>
      </div>
      <section className={styles.card} aria-label="Contact directory">
        <div className={styles.cardHeading}>
          <div>
            <h2>All contacts {pagination && <span>{total.toLocaleString()}</span>}</h2>
            <p>Browse your contacts and keep their details up to date.</p>
          </div>
          <button
            type="button"
            className={styles.refresh}
            aria-label="Refresh contacts"
            title="Refresh contacts"
            onClick={() => {
              setSelected(new Map());
              setBulkError(null);
              result.reload();
              tags.reload();
              companies.reload();
            }}
            disabled={busy || result.loading}
          >
            <RefreshCw size={17} />
          </button>
        </div>
        <div className={styles.toolbar}>
          <div className={styles.search}>
            <Search size={17} />
            <input
              aria-label="Search by name, email, or phone"
              placeholder="Search by name, email or phone…"
              value={search}
              maxLength={200}
              disabled={busy}
              onChange={(event) => changeSearch(event.target.value)}
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => changeSearch('')}
                disabled={busy}
              >
                <X size={14} />
              </button>
            )}
          </div>
          <div className={styles.filter}>
            <Building2 size={15} />
            <select
              aria-label="Filter by company"
              value={query.company}
              disabled={busy || companies.loading || !!companies.error}
              onChange={(event) => changeQuery('company', event.target.value)}
            >
              <option value="">All companies</option>
              {companies.data?.data.map((company) => (
                <option key={company}>{company}</option>
              ))}
            </select>
          </div>
          <div className={styles.filter}>
            <TagIcon size={15} />
            <select
              aria-label="Filter by tag"
              value={query.tagId ?? ''}
              disabled={busy || tags.loading || !!tags.error}
              onChange={(event) => changeQuery('tagId', event.target.value)}
            >
              <option value="">All tags</option>
              {tags.data?.data.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
            </select>
          </div>
          <div className={`${styles.filter} ${styles.sort}`}>
            <ListFilter size={16} />
            <select
              aria-label="Sort contacts"
              value={query.sort}
              disabled={busy}
              onChange={(event) => changeQuery('sort', event.target.value as ContactSort)}
            >
              <option value="created_desc">Newest first</option>
              <option value="created_asc">Oldest first</option>
              <option value="name_asc">Name: A to Z</option>
              <option value="name_desc">Name: Z to A</option>
            </select>
          </div>
        </div>
        {(!parsed.success || tags.error || companies.error) && (
          <div className={styles.inlineFeedback}>
            <Feedback
              action={
                <button
                  onClick={() => {
                    if (!parsed.success) clearFilters();
                    tags.reload();
                    companies.reload();
                  }}
                >
                  Reset and retry
                </button>
              }
            >
              {!parsed.success
                ? 'Some URL filters are invalid. Showing the default view.'
                : 'Some filter options could not be loaded.'}
            </Feedback>
          </div>
        )}
        {filtering && (
          <div className={styles.activeFilters}>
            <span>Filtered by</span>
            {query.q && <span className={styles.filterChip}>Search: {query.q}</span>}
            {query.company && <span className={styles.filterChip}>{query.company}</span>}
            {query.tagId && (
              <span className={styles.filterChip}>{activeTag?.name ?? 'Selected tag'}</span>
            )}
            <button type="button" onClick={clearFilters} disabled={busy}>
              Clear filters
            </button>
          </div>
        )}
        {notice && (
          <div className={styles.inlineFeedback}>
            <Feedback success>{notice}</Feedback>
          </div>
        )}
        {selected.size > 0 && (
          <div className={styles.bulkBar}>
            <div className={styles.selectionText}>
              <span className={styles.selectionCount}>{selected.size}</span>
              <div>
                <strong>
                  {selected.size} {selected.size === 1 ? 'contact' : 'contacts'} selected
                </strong>
                <small>Selection applies to this page.</small>
              </div>
              <button
                aria-label="Clear selection"
                type="button"
                disabled={busy}
                onClick={() => {
                  setSelected(new Map());
                  setBulkError(null);
                }}
              >
                <X size={16} />
              </button>
            </div>
            <TagPicker
              tags={tags.data?.data ?? []}
              disabled={disabled || !!tags.error}
              onAssign={assignTag}
            />
          </div>
        )}
        {!!bulkError && (
          <div className={styles.inlineFeedback}>
            <Feedback
              action={
                bulkError instanceof ApiError && bulkError.code === 'VERSION_CONFLICT' ? (
                  <button
                    onClick={() => {
                      setSelected(new Map());
                      setBulkError(null);
                      result.reload();
                    }}
                  >
                    Reload contacts
                  </button>
                ) : undefined
              }
            >
              {errorMessage(bulkError)}
            </Feedback>
          </div>
        )}
        {result.loading || waitingForSearch ? (
          <Loading />
        ) : result.error ? (
          <div className={styles.state}>
            <Feedback action={<button onClick={result.reload}>Try again</button>}>
              {result.error.message}
            </Feedback>
          </div>
        ) : contacts.length ? (
          <>
            <div className={styles.tableScroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th className={styles.checkCell}>
                      <Checkbox
                        label="Select all contacts on this page"
                        checked={allSelected}
                        indeterminate={selected.size > 0 && !allSelected}
                        disabled={busy}
                        onChange={() =>
                          setSelected(
                            allSelected
                              ? new Map()
                              : new Map(contacts.map((contact) => [contact.id, contact])),
                          )
                        }
                      />
                    </th>
                    <th scope="col">Name</th>
                    <th scope="col">Company</th>
                    <th scope="col">Phone</th>
                    <th scope="col">Tags</th>
                    <th scope="col">Created</th>
                    <th scope="col">
                      <span className={styles.srOnly}>View contact</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {contacts.map((contact) => (
                    <tr
                      key={contact.id}
                      className={selected.has(contact.id) ? styles.selectedRow : ''}
                    >
                      <td className={styles.checkCell}>
                        <Checkbox
                          label={`Select ${fullName(contact)}`}
                          checked={selected.has(contact.id)}
                          disabled={busy}
                          onChange={() =>
                            setSelected((current) => {
                              const next = new Map(current);
                              if (next.has(contact.id)) next.delete(contact.id);
                              else next.set(contact.id, contact);
                              return next;
                            })
                          }
                        />
                      </td>
                      <td>
                        <div className={styles.person}>
                          <Avatar contact={contact} />
                          <div>
                            <Link
                              to={`/contacts/${contact.id}${params.size ? `?${params}` : ''}`}
                              className={styles.name}
                            >
                              {fullName(contact)}
                            </Link>
                            <span className={styles.email}>
                              {contact.email ?? 'No email address'}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className={contact.company ? styles.company : styles.missing}>
                          {contact.company ?? '—'}
                        </span>
                      </td>
                      <td className={styles.phone}>
                        {contact.phone ?? <span className={styles.missing}>—</span>}
                      </td>
                      <td>
                        <div className={styles.tagList}>
                          {contact.tags.length ? (
                            contact.tags.map((tag) => <TagChip key={tag.id} tag={tag} />)
                          ) : (
                            <span className={styles.missing}>No tags</span>
                          )}
                        </div>
                      </td>
                      <td className={styles.date}>{formatDate(contact.createdAt)}</td>
                      <td>
                        <Link
                          className={styles.openContact}
                          to={`/contacts/${contact.id}${params.size ? `?${params}` : ''}`}
                          aria-label={`View ${fullName(contact)}`}
                        >
                          <ChevronRight size={17} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className={styles.empty}>
            <span>
              <Search size={27} strokeWidth={1.4} />
            </span>
            <h2>
              {filtering
                ? 'No contacts match your search'
                : query.page > 1
                  ? 'No contacts on this page'
                  : 'Your contact directory is empty'}
            </h2>
            <p>
              {filtering
                ? 'Try another name or adjust your filters.'
                : query.page > 1
                  ? 'Return to the first page to see your contacts.'
                  : 'Your contacts will appear here when they are available.'}
            </p>
            {(filtering || query.page > 1) && (
              <button onClick={clearFilters}>Return to all contacts</button>
            )}
          </div>
        )}
        {pagination && (
          <div className={styles.pagination}>
            <span>
              {contacts.length
                ? `${first.toLocaleString()}–${Math.min(first + contacts.length - 1, total).toLocaleString()}`
                : '0'}{' '}
              of {total.toLocaleString()} contacts
            </span>
            <div>
              <span>20 per page</span>
              <button
                aria-label="Previous page"
                disabled={disabled || query.page <= 1}
                onClick={() => changeQuery('page', String(query.page - 1))}
              >
                <ChevronLeft size={16} />
              </button>
              <span className={styles.pageNumber}>
                Page {query.page} of {Math.max(1, pagination.totalPages)}
              </span>
              <button
                aria-label="Next page"
                disabled={disabled || query.page >= pagination.totalPages}
                onClick={() => changeQuery('page', String(query.page + 1))}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </section>
      <div className={styles.listHint}>
        <TagIcon size={14} />
        <span>A little organization goes a long way. Select contacts to assign a tag in bulk.</span>
      </div>
    </>
  );
}
