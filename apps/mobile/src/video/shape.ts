import type { AspectRatio } from '@nasaq/api';
import { useSyncExternalStore } from 'react';
import type { IconName } from '@/components';

/** The three shapes a video can have, in the order they are offered. */
export const SHAPES: { ratio: AspectRatio; key: 'tall' | 'square' | 'wide'; icon: IconName }[] = [
  { ratio: '9:16', key: 'tall', icon: 'crop-portrait' },
  { ratio: '1:1', key: 'square', icon: 'crop-square' },
  { ratio: '16:9', key: 'wide', icon: 'crop-landscape' },
];

export const shapeOf = (ratio: AspectRatio = '9:16') =>
  SHAPES.find((s) => s.ratio === ratio) ?? SHAPES[0]!;

/** Width over height: 9:16 is 0.5625. */
export const ratioNumber = (ratio: AspectRatio = '9:16') => {
  const [w, h] = ratio.split(':').map(Number) as [number, number];
  return w / h;
};

/*
 * The shape the user picked last, kept while the app is open: picked on the home screen, it is
 * already chosen when the scenario is ready to become a video, and they can change it there.
 */
let picked: AspectRatio = '9:16';
const listeners = new Set<() => void>();

export function pickShape(ratio: AspectRatio) {
  picked = ratio;
  listeners.forEach((l) => l());
}

export function usePickedShape(): AspectRatio {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => picked,
  );
}
