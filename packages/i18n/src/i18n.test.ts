import { describe, expect, it } from 'vitest';
import { formatDate, formatNumber, hasMessage, messages, t, type MessageKey } from './index';

describe('t()', () => {
  it('returns the Arabic text for a key', () => {
    expect(t('app.name')).toBe('نسق ستوديو');
  });

  it('fills placeholders and writes numbers with Western digits', () => {
    expect(t('home.migrations', { count: 1234 })).toBe('تحديثات قاعدة البيانات المطبّقة: 1,234');
  });

  it('throws on a missing key so a typo never reaches the user as a raw key', () => {
    expect(() => t('app.nope' as MessageKey)).toThrow('Missing translation key');
  });

  it('knows which keys exist', () => {
    expect(hasMessage('errors.network')).toBe(true);
    expect(hasMessage('errors.unknownCode')).toBe(false);
  });
});

describe('formatting', () => {
  it('uses Western digits', () => {
    expect(formatNumber(2026)).toBe('2,026');
  });

  it('shows dates in Baghdad time, in Arabic', () => {
    // 21:30 UTC on 31 Dec is already 1 January in Baghdad (UTC+3).
    // Iraqi Arabic names the months كانون الثاني, شباط, آذار... not يناير, فبراير.
    const text = formatDate(Date.UTC(2026, 11, 31, 21, 30));
    expect(text).toBe('1 كانون الثاني 2027');
    expect(text).toContain('2027');
    expect(text).not.toMatch(/[٠-٩]/);
  });
});

describe('strings file', () => {
  it('has no empty strings', () => {
    const walk = (node: unknown, path: string): string[] => {
      if (typeof node === 'string') return node.trim() === '' ? [path] : [];
      return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) =>
        walk(v, path ? `${path}.${k}` : k),
      );
    };
    expect(walk(messages, '')).toEqual([]);
  });
});
