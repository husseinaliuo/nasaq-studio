import { useId, type InputHTMLAttributes } from 'react';
import { cx } from '../cx';
import { IconAlert } from '../icons';
import styles from './TextField.module.css';

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'dir'> {
  /** Always visible above the field. Placeholders are only for examples. */
  label: string;
  hint?: string;
  /** Shown under the field and read out by screen readers. */
  error?: string;
  /** For phone numbers and codes: typed left to right inside the Arabic page. */
  ltr?: boolean;
}

export function TextField({
  label,
  hint,
  error,
  ltr = false,
  id,
  className,
  ...rest
}: TextFieldProps) {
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
      <input
        id={inputId}
        dir={ltr ? 'ltr' : undefined}
        className={cx(styles.input, ltr && styles.ltr)}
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
