import { t } from '@nasaq/i18n';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SignInPage } from './pages/SignInPage';
import { address, cleanPages, renderAt, serve, SIGNED_OUT, USER } from './testing';

cleanPages();

const signIn = {
  ...SIGNED_OUT,
  'POST /api/auth/code': { body: { sent: true, phone: '0770 123 4567' } },
  'POST /api/auth/verify': { body: { user: USER, isNew: false } },
};

function typePhone(value = '07701234567') {
  fireEvent.change(screen.getByLabelText(t('auth.phoneLabel')), { target: { value } });
}

describe('SignInPage', () => {
  it('signs in with the code, asks no AI consent, and goes back to where the user was', async () => {
    const calls = serve(signIn);
    renderAt('/sign-in?next=%2Fdelete-account', <SignInPage />);
    // Nothing is made on the site, so there is nothing to consent to here.
    expect(screen.queryByRole('checkbox')).toBeNull();
    typePhone();
    fireEvent.click(screen.getByRole('button', { name: t('auth.sendCode') }));

    const code = await screen.findByLabelText(t('auth.codeFieldLabel'));
    expect(screen.getByText(t('auth.codeSent', { phone: '0770 123 4567' }))).toBeTruthy();
    // The code goes in by itself once the sixth digit is typed.
    fireEvent.change(code, { target: { value: '123456' } });

    await waitFor(() => expect(address()).toBe('/delete-account'));
    const verify = calls.find((c) => c.path === '/api/auth/verify');
    expect(verify?.body).toEqual({ phone: '07701234567', code: '123456' });
  });

  it('checks the number before any code is sent', async () => {
    const calls = serve(signIn);
    renderAt('/sign-in', <SignInPage />);
    typePhone('0770');
    fireEvent.click(screen.getByRole('button', { name: t('auth.sendCode') }));
    expect(await screen.findByText(t('auth.errors.INVALID_PHONE'))).toBeTruthy();
    expect(calls.some((c) => c.path === '/api/auth/code')).toBe(false);
  });

  it('says so when the code is wrong, and lets the user type it again', async () => {
    serve({
      ...signIn,
      'POST /api/auth/verify': { status: 400, body: { error: { code: 'WRONG_CODE' } } },
    });
    renderAt('/sign-in', <SignInPage />);
    typePhone();
    fireEvent.click(screen.getByRole('button', { name: t('auth.sendCode') }));
    fireEvent.change(await screen.findByLabelText(t('auth.codeFieldLabel')), {
      target: { value: '000000' },
    });

    expect(await screen.findByText(t('auth.errors.WRONG_CODE'))).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(t('auth.codeFieldLabel')).value).toBe('');
    expect(address()).toBe('/sign-in');
  });

  it('sends a user who is already signed in on to the page they asked for', async () => {
    serve({ ...signIn, '/api/auth/me': { body: { user: USER } } });
    renderAt('/sign-in?next=%2Fadmin', <SignInPage />);
    await waitFor(() => expect(address()).toBe('/admin'));
  });

  it('never follows a next address outside the site', async () => {
    serve({ ...signIn, '/api/auth/me': { body: { user: USER } } });
    renderAt('/sign-in?next=%2F%2Fexample.com', <SignInPage />);
    await waitFor(() => expect(address()).toBe('/'));
  });
});
