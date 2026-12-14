import type { SVGProps } from 'react';
import { cx } from './cx';
import styles from './icons.module.css';

type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'>;

function Svg({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cx(styles.icon, className)}
      {...props}
    />
  );
}

/** Points back. Drawn for left-to-right and mirrored in Arabic, so it points right there. */
export function IconBack({ className, ...props }: IconProps) {
  return (
    <Svg {...props} className={cx(styles.directional, className)}>
      <path d="M15 18l-6-6 6-6" />
    </Svg>
  );
}

/** Points forward. Mirrored in Arabic, so it points left there. */
export function IconNext({ className, ...props }: IconProps) {
  return (
    <Svg {...props} className={cx(styles.directional, className)}>
      <path d="M9 18l6-6-6-6" />
    </Svg>
  );
}

export function IconCheck(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M20 6L9 17l-5-5" />
    </Svg>
  );
}

export function IconAlert(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5" />
      <path d="M12 16.5h.01" />
    </Svg>
  );
}

export function IconInfo(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 7.5h.01" />
    </Svg>
  );
}
