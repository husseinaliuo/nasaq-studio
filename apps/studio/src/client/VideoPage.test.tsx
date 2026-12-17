import { t } from '@nasaq/i18n';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { POLL_MS, VideoPage } from './pages/VideoPage';
import { address, cleanPages, renderAt, serve, SIGNED_IN } from './testing';

cleanPages();

const LINK = '/api/media/videos/g1.mp4?e=1&s=x';
const BASE = {
  id: 'g1',
  projectId: 'p1',
  tier: 'fast',
  aspectRatio: '9:16',
  seconds: 15,
  credits: 46,
  createdAt: '2026-12-17T06:00:00.000Z',
};
const DONE = { ...BASE, status: 'done', videoUrl: LINK, finishedAt: '2026-12-17T06:04:00.000Z' };
const showing = (generation: object) => ({
  ...SIGNED_IN,
  '/api/generations/g1': { body: { generation } },
});

describe('VideoPage', () => {
  it('shows each step while the video is made, then the video once it is done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let generation: object = { ...BASE, status: 'video' };
      const calls = serve({
        ...SIGNED_IN,
        '/api/generations/g1': () => ({ body: { generation } }),
      });
      renderAt('/video/g1', <VideoPage id="g1" />);
      expect(await screen.findByText(t('generation.steps.video'))).toBeTruthy();
      expect(screen.getByText(t('generation.held', { count: 46 }))).toBeTruthy();

      generation = DONE;
      await vi.advanceTimersByTimeAsync(POLL_MS);

      expect(await screen.findByRole('heading', { name: t('generation.done') })).toBeTruthy();
      // The held credits were charged: the balance in the header is asked for again.
      await waitFor(() =>
        expect(calls.filter((c) => c.path === '/api/credits').length).toBeGreaterThan(1),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets the user download the video, and report it', async () => {
    serve(showing(DONE));
    renderAt('/video/g1', <VideoPage id="g1" />);
    const download = await screen.findByRole('link', { name: t('web.download') });
    expect(download.getAttribute('href')).toBe(LINK);
    expect(download.getAttribute('download')).toBe('utu-g1.mp4');
    expect(screen.getByText(t('generation.aiMade'))).toBeTruthy();
    expect(screen.getByRole('link', { name: t('generation.report') }).getAttribute('href')).toBe(
      '/report/g1',
    );
  });

  it('plays a long video part by part, and offers each part to download', async () => {
    const second = '/api/media/videos/g1-2.mp4?e=1&s=y';
    serve(showing({ ...DONE, partUrls: [LINK, second] }));
    renderAt('/video/g1', <VideoPage id="g1" />);
    expect(await screen.findByText(t('player.part', { n: 1, total: 2 }))).toBeTruthy();
    expect(
      screen.getByRole('link', { name: t('web.downloadPart', { n: 2 }) }).getAttribute('href'),
    ).toBe(second);
  });

  it('hands the video file to the share sheet on a phone that can share files', async () => {
    const share = vi.fn<(data: ShareData) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    try {
      serve({ ...showing(DONE), [LINK]: { body: 'mp4' } });
      renderAt('/video/g1', <VideoPage id="g1" />);
      fireEvent.click(await screen.findByRole('button', { name: t('generation.share') }));

      await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
      const file = share.mock.calls[0]![0].files![0]!;
      expect(file.name).toBe('utu-g1.mp4');
      expect(file.type).toBe('video/mp4');
    } finally {
      Reflect.deleteProperty(navigator, 'canShare');
      Reflect.deleteProperty(navigator, 'share');
    }
  });

  it('says the credits came back when the video failed', async () => {
    serve(showing({ ...BASE, status: 'failed', failure: 'provider_failed' }));
    renderAt('/video/g1', <VideoPage id="g1" />);
    expect(await screen.findByText(t('generation.failed.provider_failed'))).toBeTruthy();
    expect(screen.getByText(t('generation.refunded', { count: 46 }))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('generation.backToScript') }));
    expect(address()).toBe('/project/p1');
  });

  it('explains a video taken down after a report', async () => {
    serve(showing({ ...BASE, status: 'done', removed: true }));
    renderAt('/video/g1', <VideoPage id="g1" />);
    expect(await screen.findByText(t('generation.removed'))).toBeTruthy();
    expect(screen.queryByRole('link', { name: t('web.download') })).toBeNull();
  });
});
