import { AI_CONSENT_VERSION } from '@nasaq/api';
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
  '/api/credits': { body: { balance: 80, history: [] } },
};

function typePhone() {
  fireEvent.change(screen.getByLabelText(t('auth.phoneLabel')), {
    target: { value: '07701234567' },
  });
}

describe('SignInPage', () => {
  it('sends no code until the consent is ticked', async () => {
    const calls = serve(signIn);
    renderAt('/sign-in?next=%2Fnew', <SignInPage />);
    typePhone();
    fireEvent.click(screen.getByRole('button', { name: t('auth.sendCode') }));

    expect(await screen.findByText(t('auth.agreeFirst'))).toBeTruthy();
    expect(calls.some((c) => c.path === '/api/auth/code')).toBe(false);
  });

  it('explains what the consent covers before it is ticked', () => {
    serve(signIn);
    renderAt('/sign-in', <SignInPage />);
    const details = screen.getByRole('button', { name: t('auth.agreeDetails') });
    expect(details.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(details);
    expect(screen.getByText(t('consent.who.body'))).toBeTruthy();
    expect(
      screen
        .getByRole('button', { name: t('auth.agreeDetailsHide') })
        .getAttribute('aria-expanded'),
    ).toBe('true');
  });

  it('signs in with the code, keeps the consent, and goes back to where the user was', async () => {
    const calls = serve(signIn);
    renderAt('/sign-in?next=%2Fnew', <SignInPage />);
    typePhone();
    fireEvent.click(screen.getByRole('checkbox', { name: t('auth.agreeLabel') }));
    fireEvent.click(screen.getByRole('button', { name: t('auth.sendCode') }));

    const code = await screen.findByLabelText(t('auth.codeFieldLabel'));
    expect(screen.getByText(t('auth.codeSent', { phone: '0770 123 4567' }))).toBeTruthy();
    // The code goes in by itself once the sixth digit is typed.
    fireEvent.change(code, { target: { value: '123456' } });

    await waitFor(() => expect(address()).toBe('/new'));
    const verify = calls.find((c) => c.path === '/api/auth/verify');
    expect(verify?.body).toMatchObject({ code: '123456', aiConsentVersion: AI_CONSENT_VERSION });
  });

  it('says so when the code is wrong, and lets the user type it again', async () => {
    serve({
      ...signIn,
      'POST /api/auth/verify': { status: 400, body: { error: { code: 'WRONG_CODE' } } },
    });
    renderAt('/sign-in', <SignInPage />);
    typePhone();
    fireEvent.click(screen.getByRole('checkbox', { name: t('auth.agreeLabel') }));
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
    renderAt('/sign-in?next=%2Faccount', <SignInPage />);
    await waitFor(() => expect(address()).toBe('/account'));
  });

  it('never follows a next address outside the site', async () => {
    serve({ ...signIn, '/api/auth/me': { body: { user: USER } } });
    renderAt('/sign-in?next=%2F%2Fexample.com', <SignInPage />);
    await waitFor(() => expect(address()).toBe('/'));
  });
});
