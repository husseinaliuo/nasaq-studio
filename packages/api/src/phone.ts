/*
 * Iraqi mobile numbers, shared by the API and every client so they always agree on what a
 * valid number is and how it is shown.
 */

/** Arabic-Indic and Persian digits as western digits; everything else as it is. */
export const toWesternDigits = (input: string) =>
  input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

/**
 * An Iraqi mobile number in the form OTPIQ takes: 964 then 10 digits starting with 7, no plus.
 * Accepts what people type: 07701234567, 7701234567, +964 770 123 4567, 00964…, Arabic digits.
 */
export function normalizeIraqiMobile(input: string): string | null {
  let digits = toWesternDigits(input).replace(/[\s\-().‎‏⁦-⁩]/g, '');
  if (!/^\+?\d+$/.test(digits)) return null;
  digits = digits.replace(/^\+/, '').replace(/^00/, '');
  if (digits.startsWith('964')) digits = digits.slice(3);
  if (digits.startsWith('0')) digits = digits.slice(1);
  return /^7[3-9]\d{8}$/.test(digits) ? `964${digits}` : null;
}

/** The number as the user sees it: 0770 123 4567. */
export const displayPhone = (phone: string) =>
  `0${phone.slice(3, 6)} ${phone.slice(6, 9)} ${phone.slice(9)}`;

/**
 * What a phone field keeps while the number is typed: western digits, and a leading + if the
 * user wrote one. No spaces: in a right-to-left screen, digit groups split by spaces are laid
 * out in reverse order, so the field keeps one unbroken run of digits.
 */
export function phoneInputValue(input: string): string {
  const western = toWesternDigits(input).trimStart();
  const digits = western.replace(/\D/g, '');
  return western.startsWith('+') ? `+${digits.slice(0, 13)}` : digits.slice(0, 15);
}

/** The digits of a sign-in code, from western or Arabic digits, at most 6. */
export const normalizeCode = (input: string) =>
  toWesternDigits(input).replace(/\D/g, '').slice(0, 6);

export const CODE_LENGTH = 6;
