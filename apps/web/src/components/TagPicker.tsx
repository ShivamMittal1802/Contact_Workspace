import { useState, type FormEvent } from 'react';
import { Plus, Tag as TagIcon } from 'lucide-react';
import { tagCreateSchema, type Tag } from '@contact-workspace/shared';
import { errorMessage } from './Ui';
import styles from './TagPicker.module.css';

export function TagPicker({
  tags,
  disabled,
  onAssign,
  label = 'Assign tag',
}: {
  tags: Tag[];
  disabled: boolean;
  onAssign: (selection: { id: string } | { name: string }) => Promise<boolean>;
  label?: string;
}) {
  const [selected, setSelected] = useState('');
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (creating) {
      const parsed = tagCreateSchema.safeParse({ name });
      if (!parsed.success) {
        setError(parsed.error.issues[0].message);
        return;
      }
      try {
        if (await onAssign({ name: parsed.data.name })) {
          setName('');
          setCreating(false);
          setSelected('');
        }
      } catch (cause) {
        setError(errorMessage(cause));
      }
    } else if (selected) {
      try {
        if (await onAssign({ id: selected })) setSelected('');
      } catch (cause) {
        setError(errorMessage(cause));
      }
    }
  }
  return (
    <form
      className={styles.picker}
      onSubmit={(event) => {
        void submit(event);
      }}
    >
      <div className={styles.row}>
        {creating ? (
          <input
            aria-label="New tag name"
            placeholder="Enter a new tag name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            disabled={disabled}
            autoFocus
          />
        ) : (
          <select
            aria-label="Choose a tag"
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
            disabled={disabled}
          >
            <option value="">Choose a tag</option>
            {tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </select>
        )}
        <button type="submit" disabled={disabled || (creating ? !name.trim() : !selected)}>
          <TagIcon size={15} />
          {disabled ? 'Assigning…' : label}
        </button>
      </div>
      <button
        type="button"
        className={styles.create}
        onClick={() => {
          setCreating(!creating);
          setError('');
        }}
        disabled={disabled}
      >
        {!creating && <Plus size={14} />}
        {creating ? 'Choose an existing tag' : 'Create a new tag'}
      </button>
      {error && (
        <p className="fieldError" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
