/**
 * Consent to send the user's words to AI providers (plan section 10, Apple's rule 5.1.2(i)):
 * asked once before the first idea is sent, and asked again when the text it shows changes.
 */

/** Raise this when the consent screen says something new; everyone is asked again. */
export const AI_CONSENT_VERSION = 1;

export interface ConsentsResponse {
  aiProcessing: {
    /** Agreed to the current version and not taken back. */
    granted: boolean;
    version: number;
  };
}
