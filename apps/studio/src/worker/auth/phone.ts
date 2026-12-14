/**
 * An Iraqi mobile number in the form OTPIQ takes: 964 then 10 digits starting with 7, no plus.
 * Accepts what people type: 07701234567, 7701234567, +964 770 123 4567, 00964…, Arabic digits.
 */
export function normalizeIraqiMobile(input: string): string | null {
  const western = input.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  let digits = western.replace(/[\s\-().]/g, '');
  if (!/^\+?\d+$/.test(digits)) return null;
  digits = digits.replace(/^\+/, '').replace(/^00/, '');
  if (digits.startsWith('964')) digits = digits.slice(3);
  if (digits.startsWith('0')) digits = digits.slice(1);
  return /^7[3-9]\d{8}$/.test(digits) ? `964${digits}` : null;
}

/** The number as the user sees it: 0770 123 4567. */
export const displayPhone = (phone: string) =>
  `0${phone.slice(3, 6)} ${phone.slice(6, 9)} ${phone.slice(9)}`;
