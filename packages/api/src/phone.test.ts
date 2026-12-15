import { describe, expect, it } from 'vitest';
import { displayPhone, normalizeCode, normalizeIraqiMobile, phoneInputValue } from './phone';

describe('Iraqi mobile numbers', () => {
  it.each([
    ['07701234567', '9647701234567'],
    ['7701234567', '9647701234567'],
    ['+964 770 123 4567', '9647701234567'],
    ['00964-780-123-4567', '9647801234567'],
    ['٠٧٧٠١٢٣٤٥٦٧', '9647701234567'],
    ['۰۷۵۰۱۲۳۴۵۶۷', '9647501234567'],
    ['⁦+964 770 123 4567⁩', '9647701234567'],
  ])('reads %s', (input, phone) => expect(normalizeIraqiMobile(input)).toBe(phone));

  it.each(['0770123456', '06701234567', '+1 202 555 0100', 'abc', ''])('refuses %s', (input) =>
    expect(normalizeIraqiMobile(input)).toBeNull(),
  );

  it('shows a number the way people write it', () => {
    expect(displayPhone('9647701234567')).toBe('0770 123 4567');
  });
});

describe('typing a number', () => {
  it.each([
    ['0770', '0770'],
    ['0770 123 4567', '07701234567'],
    ['٠٧٧٠-١٢٣', '0770123'],
    ['+964 770 123 4567', '+9647701234567'],
    ['abc07', '07'],
    ['077012345678999999', '077012345678999'],
  ])('%s is kept as %s', (input, kept) => expect(phoneInputValue(input)).toBe(kept));

  it('keeps what it shows valid for the server', () => {
    expect(normalizeIraqiMobile(phoneInputValue('0770 123 4567'))).toBe('9647701234567');
  });
});

describe('sign-in codes', () => {
  it('keeps 6 western digits from anything pasted', () => {
    expect(normalizeCode('١٢٣ ٤٥٦')).toBe('123456');
    expect(normalizeCode('Your code: 123456 7')).toBe('123456');
  });
});
