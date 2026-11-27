import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useBeforeUnload, useBlocker, useLocation, useParams } from 'react-router-dom';
import {
  Building2,
  ChevronLeft,
  Clock3,
  History,
  Mail,
  PencilLine,
  Phone,
  Save,
  Tag as TagIcon,
  UserRound,
} from 'lucide-react';
import {
  contactFieldsSchema,
  editableFields,
  type Activity,
  type Contact,
  type EditableField,
  type Tag,
} from '@contact-workspace/shared';
import { api, ApiError, type ActivityResponse } from '../api';
import { useResource } from '../hooks';
import {
  Avatar,
  ConfirmDialog,
  errorMessage,
  Feedback,
  formatDate,
  formatDateTime,
  fullName,
  Loading,
  TagChip,
} from '../components/Ui';
import { TagPicker } from '../components/TagPicker';
import styles from './ContactDetailPage.module.css';

type Draft = Record<EditableField, string>;
const fieldLabels: Record<EditableField, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Email address',
  phone: 'Phone number',
  company: 'Company',
};
const toDraft = (contact: Contact): Draft =>
  Object.fromEntries(editableFields.map((field) => [field, contact[field] ?? ''])) as Draft;
const emptyDraft: Draft = { firstName: '', lastName: '', email: '', phone: '', company: '' };

function ActivityEntry({ entry }: { entry: Activity }) {
  const update = entry.type === 'CONTACT_UPDATED';
  return (
    <li className={styles.activityEntry}>
      <span className={styles.activityIcon}>
        {update ? <PencilLine size={14} /> : <TagIcon size={14} />}
      </span>
      <div className={styles.activityBody}>
        <strong>
          {update
            ? 'Contact details updated'
            : entry.type === 'TAG_ADDED'
              ? 'Tag added'
              : 'Tag removed'}
        </strong>
        {entry.tagName && <span className={styles.activityTag}>{entry.tagName}</span>}
        {entry.changes?.map((change) => (
          <div className={styles.change} key={change.field}>
            <span>{fieldLabels[change.field]}</span>
            <div>
              <del>{change.before ?? 'Empty'}</del>
              <span>to</span>
              <ins>{change.after ?? 'Empty'}</ins>
            </div>
          </div>
        ))}
        <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time>
      </div>
    </li>
  );
}

export function ContactDetailPage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const resource = useResource<{ data: Contact }>(`/contacts/${id}`);
  const activity = useResource<ActivityResponse>(`/contacts/${id}/activity`);
  const tags = useResource<{ data: Tag[] }>('/tags');
  const [contact, setContact] = useState<Contact | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (resource.data) {
      setContact(resource.data.data);
      setDraft(toDraft(resource.data.data));
      setFields({});
      setError(null);
    }
  }, [resource.data]);

  const dirty =
    !!contact &&
    contact.id === id &&
    editableFields.some((field) => draft[field] !== (contact[field] ?? ''));
  const blocker = useBlocker(dirty);
  useBeforeUnload(
    useCallback(
      (event) => {
        if (dirty) {
          event.preventDefault();
          event.returnValue = '';
        }
      },
      [dirty],
    ),
  );

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!contact || busy) return;
    setError(null);
    setNotice('');
    setFields({});
    const parsed = contactFieldsSchema.safeParse(draft);
    if (!parsed.success) {
      setFields(
        Object.fromEntries(
          parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message]),
        ),
      );
      setError(new Error('Please check the highlighted fields.'));
      return;
    }
    setBusy(true);
    try {
      const saved = await api.update(id, { ...parsed.data, version: contact.version });
      setContact(saved);
      setDraft(toDraft(saved));
      activity.reload();
      setNotice(
        saved.version === contact.version
          ? 'Your contact is already up to date.'
          : 'Contact details saved.',
      );
    } catch (cause) {
      setError(cause);
      if (cause instanceof ApiError && cause.fields) setFields(cause.fields);
    } finally {
      setBusy(false);
    }
  }

  async function loadLatest() {
    if (
      dirty &&
      !window.confirm(
        'Replace your unsaved draft with the latest contact? Copy any changes you want to keep before continuing.',
      )
    )
      return;
    setBusy(true);
    setNotice('');
    try {
      const latest = await api.contact(id);
      setContact(latest);
      setDraft(toDraft(latest));
      setFields({});
      setError(null);
      activity.reload();
      tags.reload();
      setNotice('Latest contact loaded. You can review and reapply your changes.');
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    if (!contact || (dirty && !window.confirm('Discard your unsaved changes?'))) return;
    setDraft(toDraft(contact));
    setFields({});
    setError(null);
    setNotice('');
  }

  async function assignTag(selection: { id: string } | { name: string }) {
    if (!contact || busy) return false;
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      const tag = 'id' in selection ? selection : await api.createTag(selection.name);
      if ('name' in selection) tags.reload();
      const updated = await api.setTag(id, tag.id, contact.version, true);
      setContact(updated);
      activity.reload();
      setNotice(
        updated.version === contact.version ? 'This tag is already assigned.' : 'Tag assigned.',
      );
      return true;
    } catch (cause) {
      setError(cause);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function removeTag(tag: Tag) {
    if (!contact || busy) return;
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      setContact(await api.setTag(id, tag.id, contact.version, false));
      activity.reload();
      setNotice(`“${tag.name}” removed from this contact.`);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  const backTo = `/contacts${location.search}`;
  if (resource.error)
    return (
      <div className={styles.errorPage}>
        <Link to={backTo} className={styles.back}>
          <ChevronLeft size={16} />
          Back to contacts
        </Link>
        <h1>
          {resource.error instanceof ApiError && resource.error.status === 404
            ? 'Contact not found'
            : 'Unable to load contact'}
        </h1>
        <Feedback action={<button onClick={resource.reload}>Try again</button>}>
          {resource.error.message}
        </Feedback>
      </div>
    );
  if (resource.loading || !contact || contact.id !== id)
    return <Loading label="Loading contact…" />;
  const availableTags = (tags.data?.data ?? []).filter(
    (tag) => !contact.tags.some((assigned) => assigned.id === tag.id),
  );
  const conflict = error instanceof ApiError && error.code === 'VERSION_CONFLICT';

  return (
    <>
      <Link to={backTo} className={styles.back}>
        <ChevronLeft size={16} />
        Back to contacts
      </Link>
      <div className={styles.heading}>
        <div>
          <h1>Contact details</h1>
          <p>A complete picture of your connection.</p>
        </div>
        <span className={styles.headingLabel}>
          <UserRound size={15} />
          Contact profile
        </span>
      </div>
      <div className={styles.feedbackStack}>
        {!!error && (
          <Feedback
            action={
              conflict ? (
                <button
                  type="button"
                  onClick={() => {
                    void loadLatest();
                  }}
                  disabled={busy}
                >
                  Load latest contact
                </button>
              ) : undefined
            }
          >
            {errorMessage(error)}
          </Feedback>
        )}
        {notice && <Feedback success>{notice}</Feedback>}
      </div>
      <div className={styles.layout}>
        <div className={styles.leftColumn}>
          <section className={`${styles.card} ${styles.profile}`} aria-label="Contact summary">
            <Avatar contact={contact} large />
            <div className={styles.profileInfo}>
              <h2>{fullName(contact)}</h2>
              <span>
                <Building2 size={14} />
                {contact.company ?? 'No company added'}
              </span>
              <div className={styles.profileLinks}>
                {contact.email && (
                  <a href={`mailto:${contact.email}`}>
                    <Mail size={14} />
                    {contact.email}
                  </a>
                )}
                {contact.phone && (
                  <a href={`tel:${contact.phone.replace(/[^+\d]/g, '')}`}>
                    <Phone size={14} />
                    {contact.phone}
                  </a>
                )}
              </div>
            </div>
          </section>
          <section className={styles.card} aria-labelledby="information-title">
            <div className={styles.sectionHeading}>
              <span className={styles.sectionIcon}>
                <UserRound size={17} />
              </span>
              <div>
                <h2 id="information-title">Contact information</h2>
                <p>Keep the details that matter up to date.</p>
              </div>
              {dirty && <span className={styles.unsaved}>Unsaved changes</span>}
            </div>
            <form
              onSubmit={(event) => {
                void save(event);
              }}
              noValidate
            >
              <fieldset disabled={busy} className={styles.formFields}>
                <legend className={styles.srOnly}>Edit contact information</legend>
                {editableFields.map((field) => (
                  <div key={field} className={field === 'company' ? styles.fullWidth : ''}>
                    <label htmlFor={field}>
                      {fieldLabels[field]}
                      {field === 'firstName' ? (
                        <span className={styles.required}> *</span>
                      ) : (
                        <span className={styles.optional}>Optional</span>
                      )}
                    </label>
                    <input
                      id={field}
                      name={field}
                      type={field === 'email' ? 'email' : field === 'phone' ? 'tel' : 'text'}
                      autoComplete={
                        {
                          firstName: 'given-name',
                          lastName: 'family-name',
                          email: 'email',
                          phone: 'tel',
                          company: 'organization',
                        }[field]
                      }
                      value={draft[field]}
                      maxLength={
                        field === 'email'
                          ? 254
                          : field === 'company'
                            ? 200
                            : field === 'phone'
                              ? 40
                              : 100
                      }
                      required={field === 'firstName'}
                      aria-invalid={!!fields[field]}
                      aria-describedby={fields[field] ? `${field}-error` : undefined}
                      placeholder={
                        {
                          firstName: 'First name',
                          lastName: 'Last name',
                          email: 'name@company.com',
                          phone: '+1 (555) 123-4567',
                          company: 'Company name',
                        }[field]
                      }
                      onChange={(event) => {
                        setDraft({ ...draft, [field]: event.target.value });
                        setFields((current) => ({ ...current, [field]: '' }));
                        setNotice('');
                      }}
                    />
                    {fields[field] && (
                      <p id={`${field}-error`} className="fieldError">
                        {fields[field]}
                      </p>
                    )}
                  </div>
                ))}
              </fieldset>
              <div className={styles.formFooter}>
                <span>
                  <Clock3 size={13} />
                  Updated {formatDate(contact.updatedAt)}
                </span>
                <div>
                  <button type="button" onClick={cancel} disabled={busy || !dirty}>
                    Cancel
                  </button>
                  <button type="submit" className="primary" disabled={busy || !dirty}>
                    <Save size={15} />
                    {busy ? 'Saving…' : 'Save changes'}
                  </button>
                </div>
              </div>
            </form>
          </section>
          <section className={styles.card} aria-labelledby="tags-title">
            <div className={styles.sectionHeading}>
              <span className={styles.sectionIcon}>
                <TagIcon size={17} />
              </span>
              <div>
                <h2 id="tags-title">Tags</h2>
                <p>A simple way to organize your relationships.</p>
              </div>
              <span className={styles.tagCount}>{contact.tags.length}</span>
            </div>
            <div className={styles.tagsBody}>
              <div className={styles.assignedTags}>
                {contact.tags.length ? (
                  contact.tags.map((tag) => (
                    <TagChip
                      key={tag.id}
                      tag={tag}
                      disabled={busy}
                      onRemove={() => {
                        void removeTag(tag);
                      }}
                    />
                  ))
                ) : (
                  <p>No tags assigned yet.</p>
                )}
              </div>
              {tags.error ? (
                <Feedback action={<button onClick={tags.reload}>Try again</button>}>
                  Could not load available tags.
                </Feedback>
              ) : (
                <TagPicker
                  tags={availableTags}
                  disabled={busy || tags.loading}
                  onAssign={assignTag}
                  label="Add tag"
                />
              )}
            </div>
          </section>
          <p className={styles.createdNote}>Contact created on {formatDate(contact.createdAt)}</p>
        </div>
        <section
          className={`${styles.card} ${styles.activityCard}`}
          aria-labelledby="activity-title"
        >
          <div className={styles.sectionHeading}>
            <span className={styles.sectionIcon}>
              <History size={17} />
            </span>
            <div>
              <h2 id="activity-title">Recent activity</h2>
              <p>The latest 20 changes to this contact.</p>
            </div>
          </div>
          {activity.loading ? (
            <Loading label="Loading activity…" />
          ) : activity.error ? (
            <div className={styles.activityError}>
              <Feedback action={<button onClick={activity.reload}>Try again</button>}>
                {activity.error.message}
              </Feedback>
            </div>
          ) : activity.data?.data.length ? (
            <ol className={styles.activityList}>
              {activity.data.data.map((entry) => (
                <ActivityEntry key={entry.id} entry={entry} />
              ))}
            </ol>
          ) : (
            <div className={styles.activityEmpty}>
              <History size={28} strokeWidth={1.3} />
              <h3>A fresh start</h3>
              <p>Updates and tag changes will appear here.</p>
            </div>
          )}
        </section>
      </div>
      {blocker.state === 'blocked' && (
        <ConfirmDialog
          title="Discard unsaved changes?"
          description="You have changes that haven’t been saved. Leaving this page will discard your draft."
          confirmLabel="Discard and leave"
          onCancel={() => blocker.reset()}
          onConfirm={() => blocker.proceed()}
        />
      )}
    </>
  );
}
