import type { AspectRatio } from '@nasaq/api';
import { useSyncExternalStore } from 'react';

/*
 * What the user is making, kept in this tab while they move between pages: the scenario they
 * wrote on the home page (it survives signing in and a reload) and the video's shape. The tab
 * forgets both when it is closed, and the text goes once the scenario is saved.
 */
const TEXT = 'utu.draft.text';
const SHAPE = 'utu.draft.shape';
const RESUME = 'utu.draft.resume';
const SHAPES: readonly AspectRatio[] = ['9:16', '1:1', '16:9'];

function read(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    // Storage off (private mode): the draft lives only on this page.
  }
}

export const readDraft = () => read(TEXT) ?? '';
export const saveDraft = (text: string) => write(TEXT, text.trim() ? text : null);
export const clearDraft = () => write(TEXT, null);

/**
 * The scenario page sent the user to the consent page: once they agree and come back, it
 * carries on writing by itself.
 */
export const markResume = () => write(RESUME, '1');
export function takeResume(): boolean {
  const on = read(RESUME) === '1';
  write(RESUME, null);
  return on;
}

const listeners = new Set<() => void>();

export function pickShape(ratio: AspectRatio) {
  write(SHAPE, ratio);
  listeners.forEach((l) => l());
}

function pickedShape(): AspectRatio {
  const saved = read(SHAPE) as AspectRatio | null;
  return saved && SHAPES.includes(saved) ? saved : '9:16';
}

/** The shape picked last: on the home page, it is already chosen when the video is made. */
export function usePickedShape(): AspectRatio {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, pickedShape);
}
