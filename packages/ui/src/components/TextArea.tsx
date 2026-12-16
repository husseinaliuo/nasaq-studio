import { useId, type TextareaHTMLAttributes } from 'react';
import { cx } from '../cx';
import { IconAlert } from '../icons';
import styles from './TextField.module.css';

export interface TextAreaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'dir'> {
  /** Always visible above the field. Placeholders are only for examples. */
  label: string;
  hint?: string;
  /** Shown under the field and read out by screen readers. */
  error?: string;
}

/** A text field of several lines, with the same label, hint and error as TextField. */
export function TextArea({ label, hint, error, id, className, rows = 3, ...rest }: TextAreaProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cx(styles.field, className)}>
      <label htmlFor={inputId} className={styles.label}>
        {label}
      </label>
      {hint && (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      )}
      <textarea
        id={inputId}
        rows={rows}
        className={cx(styles.input, styles.multiline)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...rest}
      />
      {error && (
        <p id={errorId} className={styles.error}>
          <IconAlert />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
