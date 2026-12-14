import styles from './Skeleton.module.css';

export interface SkeletonProps {
  /** Width, for example "60%" or "8rem". */
  inlineSize?: string;
  /** Height, for example "1rem". */
  blockSize?: string;
}

/** A grey placeholder shown while content that takes over a second is loading. */
export function Skeleton({ inlineSize = '100%', blockSize = '1rem' }: SkeletonProps) {
  return <span className={styles.skeleton} style={{ inlineSize, blockSize }} aria-hidden="true" />;
}
