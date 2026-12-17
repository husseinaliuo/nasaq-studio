import { t } from '@nasaq/i18n';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProjectPage } from './pages/ProjectPage';
import { address, cleanPages, renderAt, serve, SIGNED_IN } from './testing';

cleanPages();

const PROJECT = {
  id: 'p1',
  idea: 'گعدة چاي',
  templateId: 'free',
  status: 'draft',
  title: 'گعدة چاي الصبح',
  logline: 'أبو أحمد وأحمد يتعازمون على حساب الچاي.',
  characters: [
    { id: 'c1', name: 'أبو أحمد' },
    { id: 'c2', name: 'أحمد' },
  ],
  shots: [
    { n: 1, kind: 'silent', seconds: 3 },
    { n: 2, kind: 'talk', seconds: 6, speaker: 'c1', line: 'صباح الخير يا ولد.', maxWords: 12 },
    { n: 3, kind: 'talk', seconds: 6, speaker: 'c2', line: 'هلا عمي، اليوم دوري.', maxWords: 12 },
  ],
  estimate: {
    tiers: [
      { id: 'fast', credits: 46 },
      { id: 'best', credits: 92 },
    ],
    balance: 80,
  },
  createdAt: '2026-12-16T10:00:00.000Z',
};

const line = (name: string) => screen.getByLabelText(t('project.lineLabel', { name }));
const tier = (id: 'fast' | 'best', credits: number) =>
  screen.getByRole('radio', {
    name: t('common.pair', {
      first: t(`project.tiers.${id}`),
      second: t('credits.balanceValue', { count: credits }),
    }),
  });

describe('ProjectPage', () => {
  it('shows each line to change, and saves only the changed one', async () => {
    const calls = serve({
      ...SIGNED_IN,
      '/api/projects/p1': { body: { project: PROJECT } },
      'PATCH /api/projects/p1/lines': {
        body: {
          project: {
            ...PROJECT,
            shots: PROJECT.shots.map((s) =>
              s.n === 3 ? { ...s, line: 'هلا عمي، الچاي عليّه.' } : s,
            ),
          },
        },
      },
    });
    renderAt('/project/p1', <ProjectPage id="p1" />);
    expect(await screen.findByRole('heading', { level: 1, name: PROJECT.title })).toBeTruthy();
    expect((line('أبو أحمد') as HTMLTextAreaElement).value).toBe('صباح الخير يا ولد.');

    fireEvent.change(line('أحمد'), { target: { value: 'هلا عمي، الچاي عليّه.' } });
    fireEvent.click(screen.getByRole('button', { name: t('project.save') }));

    expect(await screen.findByText(t('project.saved'))).toBeTruthy();
    const saved = calls.find((c) => c.method === 'PATCH');
    expect(saved?.path).toBe('/api/projects/p1/lines');
    expect(saved?.body).toEqual({ lines: [{ n: 3, line: 'هلا عمي، الچاي عليّه.' }] });
  });

  it('says which line is too long for its shot', async () => {
    serve({ ...SIGNED_IN, '/api/projects/p1': { body: { project: PROJECT } } });
    renderAt('/project/p1', <ProjectPage id="p1" />);
    const long = 'كلمة '.repeat(14).trim();
    fireEvent.change(await screen.findByLabelText(t('project.lineLabel', { name: 'أحمد' })), {
      target: { value: long },
    });
    expect(screen.getByText(t('project.words', { count: 14, max: 12 }))).toBeTruthy();
    expect(line('أحمد').getAttribute('aria-invalid')).toBe('true');
  });

  it('shows the cost of each quality, and makes the video in the shape and with the music picked', async () => {
    const calls = serve({
      ...SIGNED_IN,
      '/api/projects/p1': { body: { project: PROJECT } },
      'POST /api/projects/p1/generate': {
        body: {
          generation: {
            id: 'g9',
            projectId: 'p1',
            tier: 'fast',
            aspectRatio: '1:1',
            seconds: 15,
            status: 'queued',
            credits: 46,
            createdAt: '2026-12-17T06:00:00.000Z',
          },
        },
      },
    });
    renderAt('/project/p1', <ProjectPage id="p1" />);
    await screen.findByRole('heading', { level: 1, name: PROJECT.title });

    // The balance (80) covers the fast quality only: it is picked, and the best says why not.
    expect((tier('fast', 46) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(t('project.notEnough'))).toBeTruthy();

    fireEvent.click(
      screen.getByRole('radio', {
        name: t('shapes.option', {
          name: t('shapes.square.name'),
          ratio: '1:1',
          use: t('shapes.square.use'),
        }),
      }),
    );
    fireEvent.click(screen.getByRole('radio', { name: t('project.music.on') }));
    fireEvent.click(screen.getByRole('button', { name: t('project.generateFor', { count: 46 }) }));

    await waitFor(() => expect(address()).toBe('/video/g9'));
    expect(calls.find((c) => c.path === '/api/projects/p1/generate')?.body).toEqual({
      tier: 'fast',
      music: true,
      aspectRatio: '1:1',
    });
  });

  it('does not offer a quality the balance does not cover', async () => {
    serve({
      ...SIGNED_IN,
      '/api/projects/p1': {
        body: { project: { ...PROJECT, estimate: { ...PROJECT.estimate, balance: 10 } } },
      },
    });
    renderAt('/project/p1', <ProjectPage id="p1" />);
    const make = await screen.findByRole('button', {
      name: t('project.generateFor', { count: 46 }),
    });
    expect((make as HTMLButtonElement).disabled).toBe(true);
  });

  it('explains a scenario that is still being written, with a way to look again', async () => {
    serve({
      ...SIGNED_IN,
      '/api/projects/p1': {
        body: { project: { ...PROJECT, status: 'writing', estimate: undefined } },
      },
    });
    renderAt('/project/p1', <ProjectPage id="p1" />);
    expect(await screen.findByText(t('project.stillWriting'))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('project.retry') })).toBeTruthy();
  });
});
