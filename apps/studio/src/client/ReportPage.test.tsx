import { t } from '@nasaq/i18n';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReportPage } from './pages/ReportPage';
import { cleanPages, renderAt, serve, SIGNED_IN } from './testing';

cleanPages();

const send = () => screen.getByRole('button', { name: t('report.send') });

describe('ReportPage', () => {
  it('asks for a reason before sending, and takes the user to the reasons', () => {
    const calls = serve(SIGNED_IN);
    renderAt('/report/g1', <ReportPage id="g1" />);
    fireEvent.click(send());
    expect(screen.getByText(t('report.pickReason'))).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole('radio', { name: t('report.reasons.sexual') }),
    );
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('sends the reason and the note, and thanks the user', async () => {
    const calls = serve({
      ...SIGNED_IN,
      'POST /api/generations/g1/report': { body: { report: { id: 'r1', status: 'open' } } },
    });
    renderAt('/report/g1', <ReportPage id="g1" />);
    fireEvent.click(screen.getByRole('radio', { name: t('report.reasons.violence') }));
    fireEvent.change(screen.getByLabelText(t('report.noteLabel')), {
      target: { value: 'مشهد ضرب' },
    });
    fireEvent.click(send());

    expect(await screen.findByText(t('report.sent'))).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      reason: 'violence',
      note: 'مشهد ضرب',
    });
  });
});
