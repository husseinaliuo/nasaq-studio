import { AI_CONSENT_VERSION } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ConsentPage } from './pages/ConsentPage';
import { address, cleanPages, renderAt, serve, SIGNED_IN } from './testing';

cleanPages();

const consent = (granted: boolean) => ({ body: { aiProcessing: { granted, version: 1 } } });

describe('ConsentPage', () => {
  it('says what is sent and to whom, and goes back to the scenario once agreed', async () => {
    const calls = serve({
      ...SIGNED_IN,
      'GET /api/consents': consent(false),
      'POST /api/consents/ai': consent(true),
    });
    renderAt('/consent?next=%2Fnew', <ConsentPage />);
    expect(screen.getByText(t('consent.what.body'))).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: t('consent.agree') }));

    await waitFor(() => expect(address()).toBe('/new'));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ version: AI_CONSENT_VERSION });
  });

  it('goes back without agreeing when the user says not now', async () => {
    const calls = serve({ ...SIGNED_IN, 'GET /api/consents': consent(false) });
    renderAt('/consent?next=%2Fnew', <ConsentPage />);
    fireEvent.click(await screen.findByRole('button', { name: t('consent.notNow') }));
    expect(address()).toBe('/new');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('lets the user take the consent back', async () => {
    serve({
      ...SIGNED_IN,
      'GET /api/consents': consent(true),
      'DELETE /api/consents/ai': consent(false),
    });
    renderAt('/consent', <ConsentPage />);
    expect(await screen.findByText(t('consent.granted'))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('consent.withdraw') }));
    expect(await screen.findByRole('button', { name: t('consent.agree') })).toBeTruthy();
    expect(address()).toBe('/consent');
  });
});
