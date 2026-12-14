/** Sends a sign-in code. An adapter, so the SMS provider can change (plan, section 6). */
export interface OtpSender {
  send(phone: string, code: string): Promise<void>;
}

export class OtpSendError extends Error {}

/** OTPIQ: one request; "auto" lets OTPIQ choose WhatsApp or SMS and fall back between them. */
export function otpiqSender(apiKey: string, fetchImpl: typeof fetch = fetch): OtpSender {
  return {
    async send(phone, code) {
      const res = await fetchImpl('https://api.otpiq.com/api/sms', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: phone,
          smsType: 'verification',
          verificationCode: code,
          provider: 'auto',
        }),
      });
      if (!res.ok) throw new OtpSendError(`OTPIQ answered HTTP ${res.status}`);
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
