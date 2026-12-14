import type { ReactNode } from 'react';
import { cx } from '../cx';
import { IconAlert, IconCheck, IconInfo } from '../icons';
import styles from './Alert.module.css';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

export interface AlertProps {
  tone?: AlertTone;
  title?: string;
  /** What happened and what the person can do now. */
  children: ReactNode;
  /** Usually one button, for example "Try again". */
  action?: ReactNode;
}

const icons: Record<AlertTone, ReactNode> = {
  info: <IconInfo />,
  success: <IconCheck />,
  warning: <IconAlert />,
  danger: <IconAlert />,
};

export function Alert({ tone = 'info', title, children, action }: AlertProps) {
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cx(styles.alert, styles[tone])}>
      <span className={styles.icon}>{icons[tone]}</span>
      <div className={styles.body}>
        {title && <p className={styles.title}>{title}</p>}
        <div>{children}</div>
        {action && <div>{action}</div>}
      </div>
    </div>
  );
}
