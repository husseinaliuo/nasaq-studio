import { PRICING } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HomePage } from './pages/HomePage';
import { cleanPages, serve } from './testing';

cleanPages();

describe('HomePage', () => {
  it('tells what the app does, with no box to write in and no call to the server', () => {
    const calls = serve({});
    render(<HomePage />);
    expect(screen.getByRole('heading', { level: 1, name: t('landing.heroTitle') })).toBeTruthy();
    // Videos are made in the app: nothing to write here, and no one is asked to sign in.
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('says the app is coming soon to both stores, with no link yet', () => {
    serve({});
    render(<HomePage />);
    const stores = screen.getByRole('list', { name: t('landing.stores.label') });
    expect(within(stores).getByText(t('landing.stores.apple.soon'))).toBeTruthy();
    expect(within(stores).getByText(t('landing.stores.google.soon'))).toBeTruthy();
    expect(within(stores).queryAllByRole('link')).toEqual([]);
  });

  it('shows the four templates, each with its clip', () => {
    serve({});
    const { container } = render(<HomePage />);
    for (const id of ['restaurant', 'coffee', 'lesson', 'greeting'] as const) {
      expect(screen.getByText(t(`homeTemplates.items.${id}.name`))).toBeTruthy();
    }
    // One clip at the top of the page, and one on each template.
    expect(container.querySelectorAll('video')).toHaveLength(5);
  });

  it('plays no clip for those who ask for less motion', () => {
    serve({});
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: query.includes('reduce'),
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    );
    const { container } = render(<HomePage />);
    expect(container.querySelectorAll('video')).toHaveLength(0);
    // The first frames still show.
    expect(container.querySelectorAll('img').length).toBeGreaterThanOrEqual(5);
  });

  it('gives the trial credits from the price list, and says the cost shows first', () => {
    serve({});
    render(<HomePage />);
    expect(
      screen.getByText(t('landing.credits.trial', { count: PRICING.trialCredits })),
    ).toBeTruthy();
    expect(screen.getByText(t('credits.how.see'))).toBeTruthy();
    expect(screen.getByText(t('credits.how.refund'))).toBeTruthy();
  });

  it('answers common questions, and links to the help page for the rest', () => {
    serve({});
    render(<HomePage />);
    expect(screen.getByText(t('help.questions.ads.q'))).toBeTruthy();
    expect(screen.getByText(t('help.questions.delete.a'))).toBeTruthy();
    expect(screen.getByRole('link', { name: t('landing.faq.all') }).getAttribute('href')).toBe(
      '/help',
    );
  });

  it('opens at the part named in the address', () => {
    serve({});
    window.history.replaceState(null, '', '/#faq');
    // The test browser cannot scroll, so the call is only recorded.
    const original = Element.prototype.scrollIntoView;
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      render(<HomePage />);
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll.mock.contexts[0]).toBe(document.getElementById('faq'));
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});
