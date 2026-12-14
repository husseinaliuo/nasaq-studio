import type { ReactNode } from 'react';
import { cx } from '../cx';
import styles from './Card.module.css';

export interface CardProps {
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

export function Card({ title, children, footer, className }: CardProps) {
  return (
    <section className={cx(styles.card, className)}>
      {title && <h3 className={styles.title}>{title}</h3>}
      <div>{children}</div>
      {footer && <div className={styles.footer}>{footer}</div>}
    </section>
  );
}
