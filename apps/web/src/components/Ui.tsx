import { useEffect, useRef, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, LoaderCircle, X } from 'lucide-react';
import type { Contact, Tag } from '@contact-workspace/shared';
import styles from './Ui.module.css';

export const fullName = (contact: Pick<Contact, 'firstName' | 'lastName'>) =>
  `${contact.firstName} ${contact.lastName ?? ''}`.trim();
export const formatDate = (value: string) =>
  new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(
    new Date(value),
  );
export const formatDateTime = (value: string) =>
  new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Please try again.';

export function Avatar({
  contact,
  large = false,
}: {
  contact: Pick<Contact, 'firstName' | 'lastName'>;
  large?: boolean;
}) {
  const initials = `${contact.firstName[0] ?? ''}${contact.lastName?.[0] ?? ''}`.toUpperCase();
  const color = [...contact.firstName].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % 5;
  return (
    <span
      aria-hidden="true"
      className={`${styles.avatar} ${large ? styles.avatarLarge : ''}`}
      data-color={color}
    >
      {initials}
    </span>
  );
}

export function TagChip({
  tag,
  onRemove,
  disabled,
}: {
  tag: Tag;
  onRemove?: () => void;
  disabled?: boolean;
}) {
  const color = [...tag.name].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % 5;
  return (
    <span className={styles.tag} data-color={color}>
      {tag.name}
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove ${tag.name} tag`}
          onClick={onRemove}
          disabled={disabled}
        >
          <X size={13} />
        </button>
      )}
    </span>
  );
}

export function Feedback({
  children,
  success = false,
  action,
}: {
  children: ReactNode;
  success?: boolean;
  action?: ReactNode;
}) {
  return (
    <div
      className={`${styles.feedback} ${success ? styles.success : ''}`}
      role={success ? 'status' : 'alert'}
    >
      {success ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
      <div>
        {children}
        {action && <div className={styles.feedbackAction}>{action}</div>}
      </div>
    </div>
  );
}

export function Loading({ label = 'Loading contacts…' }: { label?: string }) {
  return (
    <div className={styles.loading} role="status">
      <LoaderCircle size={22} className={styles.spin} />
      {label}
    </div>
  );
}

export function Checkbox({
  checked,
  indeterminate = false,
  label,
  onChange,
  disabled = false,
}: {
  checked: boolean;
  indeterminate?: boolean;
  label: string;
  onChange: () => void;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={checked}
      onChange={onChange}
      disabled={disabled}
    />
  );
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      aria-labelledby="confirm-title"
      aria-describedby="confirm-description"
    >
      <h2 id="confirm-title">{title}</h2>
      <p id="confirm-description">{description}</p>
      <div className={styles.dialogActions}>
        <button type="button" onClick={onCancel} autoFocus>
          Keep editing
        </button>
        <button type="button" className="primary" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
