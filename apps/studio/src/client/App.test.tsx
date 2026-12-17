import { t } from '@nasaq/i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { address, cleanPages, serve, SIGNED_IN, SIGNED_OUT, USER } from './testing';

cleanPages();

function open(path: string) {
  window.history.replaceState(null, '', path);
  return render(<App />);
}

describe('App', () => {
  it('sends a visitor who opens an account page to sign in, to come back after', async () => {
    serve(SIGNED_OUT);
    open('/account');
    await waitFor(() => expect(address()).toBe('/sign-in?next=%2Faccount'));
    expect(await screen.findByRole('heading', { level: 1, name: t('auth.title') })).toBeTruthy();
  });

  it('shows a signed-in user their balance and the main places', async () => {
    serve(SIGNED_IN);
    open('/');
    expect(await screen.findByText(t('credits.balanceValue', { count: 80 }))).toBeTruthy();
    // The same places in the header (computers) and in the bar at the bottom (phones).
    const [header, bar] = screen.getAllByRole('navigation', { name: t('tabs.nav') });
    expect(within(header!).getByRole('link', { name: t('tabs.account') })).toBeTruthy();
    const home = within(bar!).getByRole('link', { name: t('tabs.home') });
    expect(home.getAttribute('aria-current')).toBe('page');
    expect(
      within(bar!)
        .getByRole('link', { name: t('tabs.create') })
        .getAttribute('href'),
    ).toBe('/new');
  });

  it('offers a visitor to sign in where a user finds their account', async () => {
    serve(SIGNED_OUT);
    open('/');
    const [header] = screen.getAllByRole('navigation', { name: t('tabs.nav') });
    expect(await within(header!).findByRole('link', { name: t('web.signInLink') })).toBeTruthy();
  });

  it('moves between pages without reloading', async () => {
    serve(SIGNED_OUT);
    open('/');
    const [header] = screen.getAllByRole('navigation', { name: t('tabs.nav') });
    fireEvent.click(within(header!).getByRole('link', { name: t('help.title') }));
    expect(address()).toBe('/help');
    expect(await screen.findByRole('heading', { level: 1, name: t('help.heading') })).toBeTruthy();
  });

  it('signs out from the account page', async () => {
    serve({ ...SIGNED_IN, 'POST /api/auth/sign-out': { body: { signedOut: true } } });
    open('/account');
    expect(await screen.findByText(USER.phone)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('auth.signOut') }));
    await waitFor(() => expect(address()).toBe('/sign-in?next=%2Faccount'));
  });

  it('says so for an address that is not a page', async () => {
    serve(SIGNED_OUT);
    open('/nope');
    expect(await screen.findByText(t('errors.notFound'))).toBeTruthy();
  });
});
