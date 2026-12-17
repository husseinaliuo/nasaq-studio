import { t } from '@nasaq/i18n';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NewPage } from './pages/NewPage';
import { address, cleanPages, renderAt, serve, SIGNED_IN, type Answer } from './testing';

cleanPages();

const SCRIPT = 'گهوة شعبية ببغداد الصبح.\nأبو أحمد: صباح الخير يا ولد.\nأحمد: هلا عمي، اليوم دوري.';

const project = (more: object = {}) => ({
  id: 'p9',
  idea: SCRIPT,
  templateId: 'free',
  status: 'draft',
  characters: [],
  shots: [],
  createdAt: '2026-12-17T06:00:00.000Z',
  ...more,
});
const written: Answer = { body: { project: project() } };
const writeButton = () => screen.getByRole('button', { name: t('own.write') });

describe('NewPage', () => {
  it('starts from what was written on the home page, and opens the scenario once written', async () => {
    sessionStorage.setItem('utu.draft.text', SCRIPT);
    const calls = serve({ ...SIGNED_IN, 'POST /api/projects/text': written });
    renderAt('/new', <NewPage />);
    expect(screen.getByLabelText<HTMLTextAreaElement>(t('script.label')).value).toBe(SCRIPT);

    fireEvent.click(writeButton());

    await waitFor(() => expect(address()).toBe('/project/p9'));
    expect(calls.find((c) => c.path === '/api/projects/text')?.body).toEqual({ text: SCRIPT });
    // Written: the draft is not offered again on the home page.
    expect(sessionStorage.getItem('utu.draft.text')).toBeNull();
  });

  it('asks for something to write before sending anything', () => {
    const calls = serve(SIGNED_IN);
    renderAt('/new', <NewPage />);
    fireEvent.click(writeButton());
    expect(screen.getByText(t('script.problems.SCRIPT_EMPTY'))).toBeTruthy();
    expect(calls.some((c) => c.path === '/api/projects/text')).toBe(false);
  });

  it('offers a photo for each person named in the scenario', () => {
    sessionStorage.setItem('utu.draft.text', SCRIPT);
    serve(SIGNED_IN);
    renderAt('/new', <NewPage />);
    expect(
      screen.getByRole('button', { name: t('photos.add', { name: 'أبو أحمد' }) }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: t('photos.add', { name: 'أحمد' }) })).toBeTruthy();
  });

  it('asks for the consent first, then carries on by itself once it is given', async () => {
    sessionStorage.setItem('utu.draft.text', SCRIPT);
    let agreed = false;
    const calls = serve({
      ...SIGNED_IN,
      'POST /api/projects/text': () =>
        agreed ? written : { status: 403, body: { error: { code: 'CONSENT_REQUIRED' } } },
      '/api/consents': () => ({ body: { aiProcessing: { granted: agreed, version: 1 } } }),
    });
    const first = renderAt('/new', <NewPage />);
    fireEvent.click(writeButton());
    await waitFor(() => expect(address()).toBe('/consent?next=%2Fnew'));
    first.unmount();

    // They agreed on the consent page, which brings them back here.
    agreed = true;
    renderAt('/new', <NewPage />);

    await waitFor(() => expect(address()).toBe('/project/p9'));
    expect(calls.filter((c) => c.path === '/api/projects/text')).toHaveLength(2);
  });

  it('says why a scenario could not be written, and keeps the text to change it', async () => {
    sessionStorage.setItem('utu.draft.text', SCRIPT);
    serve({
      ...SIGNED_IN,
      'POST /api/projects/text': {
        status: 422,
        body: {
          error: {
            code: 'SCENARIO_REFUSED',
            project: project({ status: 'refused', refusalReason: 'real_person' }),
          },
        },
      },
    });
    renderAt('/new', <NewPage />);
    fireEvent.click(writeButton());

    expect(await screen.findByText(t('project.refusal.real_person'))).toBeTruthy();
    expect(screen.getByLabelText<HTMLTextAreaElement>(t('script.label')).value).toBe(SCRIPT);
    expect(address()).toBe('/new');
  });
});
