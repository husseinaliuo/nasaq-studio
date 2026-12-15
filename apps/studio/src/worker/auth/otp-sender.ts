/** Sends a sign-in code. An adapter, so the SMS provider can change (plan, section 6). */
export interface OtpSender {
  send(phone: string, code: string): Promise<void>;
}

/** The provider refused or could not be reached. status is 0 when no answer came. */
export class OtpSendError extends Error {
  constructor(
    readonly status: number,
    readonly providerMessage: string,
  ) {
    super(`OTPIQ answered HTTP ${status}: ${providerMessage}`);
  }
}

/** The provider's own words, short, with any long number hidden (a phone or a code). */
export function cleanProviderMessage(text: string): string {
  let message = text.trim();
  try {
    const body = JSON.parse(message) as Record<string, unknown>;
    const said = body.message ?? body.error ?? body.errors;
    if (said !== undefined) message = typeof said === 'string' ? said : JSON.stringify(said);
  } catch {
    // Not JSON: keep the text.
  }
  return message.replace(/\d{5,}/g, '…').slice(0, 300) || '(no message)';
}

/** OTPIQ: one request; "auto" lets OTPIQ choose WhatsApp or SMS and fall back between them. */
export function otpiqSender(apiKey: string, fetchImpl: typeof fetch = fetch): OtpSender {
  return {
    async send(phone, code) {
      let res: Response;
      try {
        res = await fetchImpl('https://api.otpiq.com/api/sms', {
          method: 'POST',
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            phoneNumber: phone,
            smsType: 'verification',
            verificationCode: code,
            provider: 'auto',
          }),
        });
      } catch (err) {
        throw new OtpSendError(0, err instanceof Error ? err.message : 'no answer');
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new OtpSendError(res.status, cleanProviderMessage(text));
      }
    },
  };
}

/** For tests and local runs: keeps the last code per number instead of sending it. */
export class MemoryOtpSender implements OtpSender {
  readonly sent = new Map<string, string>();
  async send(phone: string, code: string) {
    this.sent.set(phone, code);
  }
}
