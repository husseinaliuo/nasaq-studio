/** Where people write to the team (his choice, 15 Dec 2026). Shown on the help page in the app and on the site. */
export const SUPPORT_EMAIL = 'team@medics.site';

/** A mailto link to the team with the subject filled in. */
export function supportMailto(subject: string): string {
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`;
}

/** The questions on the help page, in order. Their text lives in i18n under help.questions. */
export const HELP_QUESTIONS = ['make', 'ads', 'credits', 'ai', 'report', 'delete'] as const;
export type HelpQuestion = (typeof HELP_QUESTIONS)[number];
