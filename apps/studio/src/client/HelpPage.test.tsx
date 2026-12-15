import { HELP_QUESTIONS, SUPPORT_EMAIL } from '@nasaq/api';
import { messages, t } from '@nasaq/i18n';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HelpPage } from './pages/HelpPage';

afterEach(cleanup);

describe('HelpPage', () => {
  it('answers every common question in Arabic', () => {
    render(<HelpPage />);
    for (const q of HELP_QUESTIONS) {
      expect(screen.getByText(messages.help.questions[q].q)).toBeTruthy();
      expect(screen.getByText(messages.help.questions[q].a)).toBeTruthy();
    }
  });

  it('links to the team email with the subject filled in', () => {
    render(<HelpPage />);
    const link = screen.getByRole('link', { name: t('help.email', { email: SUPPORT_EMAIL }) });
    expect(link.getAttribute('href')).toBe(
      `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(messages.help.mailSubject)}`,
    );
  });
});
