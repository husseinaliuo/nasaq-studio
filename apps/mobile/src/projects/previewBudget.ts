import { useEffect, useRef, useState, type RefObject } from 'react';
import { Dimensions } from 'react-native';

/** What we use of a card's view: where it is on the screen. */
export type Measurable = {
  measureInWindow?: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
};

/**
 * How many project cards may hold a video player at once. Android phones decode only a few
 * videos side by side, so the cards near the screen share this many, and the rest keep the
 * frame they already drew (or the placeholder until they get their turn).
 */
export const PREVIEW_PLAYERS = 4;

/** How far outside the screen, in points, a card still counts as near it. */
const MARGIN = 160;

type Card = {
  ref: RefObject<Measurable | null>;
  set: (state: { granted: boolean }) => void;
  order: number;
  near: boolean;
  granted: boolean;
};

const cards = new Set<Card>();
let nextOrder = 0;
let scheduled: ReturnType<typeof setTimeout> | null = null;

function measure(card: Card): Promise<{ near: boolean; distance: number }> {
  return new Promise((resolve) => {
    const view = card.ref.current;
    if (!view || typeof view.measureInWindow !== 'function')
      return resolve({ near: false, distance: Infinity });
    const win = Dimensions.get('window');
    view.measureInWindow((x, y, w, h) => {
      if (!w && !h) return resolve({ near: false, distance: Infinity });
      const near =
        y + h > -MARGIN && y < win.height + MARGIN && x + w > -MARGIN && x < win.width + MARGIN;
      const distance = Math.abs(y + h / 2 - win.height / 2);
      resolve({ near, distance });
    });
  });
}

async function allocate() {
  scheduled = null;
  const list = [...cards];
  const seen = await Promise.all(list.map(measure));
  const near = list
    .map((card, i) => ({ card, ...seen[i]! }))
    .filter((c) => c.near)
    .sort((a, b) => a.distance - b.distance || a.card.order - b.card.order);
  const winners = new Set(near.slice(0, PREVIEW_PLAYERS).map((c) => c.card));
  for (const card of list) {
    const granted = winners.has(card);
    const isNear = near.some((c) => c.card === card);
    if (granted !== card.granted) {
      card.granted = granted;
      card.set({ granted });
    }
    card.near = isNear;
  }
}

/** Asks for the players to be shared out again, soon: after a scroll, a layout or a mount. */
export function refreshPreviews() {
  if (scheduled) return;
  scheduled = setTimeout(() => void allocate(), 80);
}

/** A card with a video asks to be considered for one of the players. */
export function usePreviewSlot(ref: RefObject<Measurable | null>, enabled: boolean): boolean {
  const [granted, setGranted] = useState(false);
  const card = useRef<Card | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const me: Card = {
      ref,
      set: ({ granted }) => setGranted(granted),
      order: nextOrder++,
      near: false,
      granted: false,
    };
    card.current = me;
    cards.add(me);
    refreshPreviews();
    return () => {
      cards.delete(me);
      card.current = null;
      refreshPreviews();
    };
  }, [enabled, ref]);
  return enabled && granted;
}
