import { cx } from '../cx';
import styles from './Spinner.module.css';

export interface SpinnerProps {
  size?: 'sm' | 'md';
  /** Read out by screen readers. Leave empty when the text around it already says it. */
  label?: string;
}

export function Spinner({ size = 'md', label }: SpinnerProps) {
  const ring = <span className={cx(styles.spinner, styles[size])} aria-hidden="true" />;
  if (!label) return ring;
  return (
    <span role="status" className={styles.status}>
      {ring}
      <span>{label}</span>
    </span>
  );
}
