import { SUPPORT_EMAIL } from '@nasaq/api';
import { messages, t } from '@nasaq/i18n';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { address, cleanPages, serve, SIGNED_OUT } from './testing';

cleanPages();

function open(path: string) {
  window.history.replaceState(null, '', path);
  return render(<App />);
}

const header = () => screen.getByRole('navigation', { name: t('tabs.nav') });
const footer = () => screen.getByRole('navigation', { name: t('landing.footer.nav') });

describe('App', () => {
  it("opens on home, with the page's parts in the header, and asks the server nothing", () => {
    const calls = serve({});
    open('/');
    expect(screen.getByRole('heading', { level: 1, name: t('landing.heroTitle') })).toBeTruthy();
    const link = (name: string) =>
      within(header()).getByRole('link', { name }).getAttribute('href');
    expect(link(t('landing.nav.how'))).toBe('#how');
    expect(link(t('landing.nav.templates'))).toBe('#templates');
    expect(link(t('landing.nav.faq'))).toBe('#faq');
    expect(calls).toEqual([]);
  });

  it("links home's parts from another page", () => {
    serve({});
    open('/help');
    const how = within(header()).getByRole('link', { name: t('landing.nav.how') });
    expect(how.getAttribute('href')).toBe('/#how');
    const help = within(header()).getByRole('link', { name: t('help.title') });
    expect(help.getAttribute('aria-current')).toBe('page');
  });

  it('moves between pages without reloading', async () => {
    serve({});
    open('/');
    fireEvent.click(within(footer()).getByRole('link', { name: t('help.title') }));
    expect(address()).toBe('/help');
    expect(await screen.findByRole('heading', { level: 1, name: t('help.heading') })).toBeTruthy();
  });

  it('links the footer to deleting the account, which asks a visitor to sign in first', async () => {
    serve(SIGNED_OUT);
    open('/');
    fireEvent.click(within(footer()).getByRole('link', { name: t('landing.footer.delete') }));
    expect(address()).toBe('/delete-account');
    expect(await screen.findByText(t('deleteAccount.signInFirst'))).toBeTruthy();
  });

  it('writes to the team from the footer, with the subject filled in', () => {
    serve({});
    open('/');
    const contact = within(footer()).getByRole('link', { name: t('landing.footer.contact') });
    expect(contact.getAttribute('href')).toBe(
      `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(messages.help.mailSubject)}`,
    );
  });

  it('says so for an address that is not a page, such as the old video pages', () => {
    serve({});
    open('/new');
    expect(screen.getByText(t('errors.notFound'))).toBeTruthy();
  });
});
