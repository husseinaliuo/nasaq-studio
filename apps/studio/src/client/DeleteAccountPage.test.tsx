import { t } from '@nasaq/i18n';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DeleteAccountPage } from './pages/DeleteAccountPage';
import { cleanPages, renderAt, serve, SIGNED_IN, SIGNED_OUT, USER } from './testing';

cleanPages();

const deleteButton = () => screen.getByRole('button', { name: t('auth.deleteAccount') });

describe('DeleteAccountPage', () => {
  it('asks a visitor to sign in first and come back here, and says what goes', async () => {
    serve(SIGNED_OUT);
    renderAt('/delete-account', <DeleteAccountPage />);
    expect(await screen.findByText(t('deleteAccount.signInFirst'))).toBeTruthy();
    expect(screen.getByRole('link', { name: t('deleteAccount.signIn') }).getAttribute('href')).toBe(
      '/sign-in?next=%2Fdelete-account',
    );
    // The stores ask that the page say what is deleted, and what is kept.
    expect(screen.getByText(t('deleteAccount.body'))).toBeTruthy();
    expect(screen.getByText(t('deleteAccount.kept'))).toBeTruthy();
  });

  it('deletes the account once the user confirms, and says so', async () => {
    const calls = serve({ ...SIGNED_IN, 'DELETE /api/auth/account': { body: { deleted: true } } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderAt('/delete-account', <DeleteAccountPage />);
    expect(await screen.findByText(t('start.signedInAs', { phone: USER.phone }))).toBeTruthy();
    fireEvent.click(deleteButton());

    expect(await screen.findByText(t('auth.deleted'))).toBeTruthy();
    expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/auth/account')).toBe(true);
  });

  it('deletes nothing when the user does not confirm', async () => {
    const calls = serve(SIGNED_IN);
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderAt('/delete-account', <DeleteAccountPage />);
    fireEvent.click(await screen.findByRole('button', { name: t('auth.deleteAccount') }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(deleteButton()).toBeTruthy();
  });

  it('signs out, to delete the account of another number', async () => {
    serve({ ...SIGNED_IN, 'POST /api/auth/sign-out': { body: { signedOut: true } } });
    renderAt('/delete-account', <DeleteAccountPage />);
    fireEvent.click(await screen.findByRole('button', { name: t('deleteAccount.signOut') }));
    expect(await screen.findByText(t('deleteAccount.signInFirst'))).toBeTruthy();
  });

  it('asks to sign in again when the session ended before the delete', async () => {
    serve({
      ...SIGNED_IN,
      'DELETE /api/auth/account': { status: 401, body: { error: { code: 'SIGNED_OUT' } } },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderAt('/delete-account', <DeleteAccountPage />);
    fireEvent.click(await screen.findByRole('button', { name: t('auth.deleteAccount') }));
    expect(await screen.findByText(t('auth.sessionExpired'))).toBeTruthy();
    expect(screen.getByRole('link', { name: t('deleteAccount.signIn') })).toBeTruthy();
  });

  it('offers to try again without a connection', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    renderAt('/delete-account', <DeleteAccountPage />);
    expect(await screen.findByText(t('auth.errors.network'))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('common.retry') }));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  });
});
