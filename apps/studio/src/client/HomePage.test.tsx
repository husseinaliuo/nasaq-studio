import { messages } from '@nasaq/i18n';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HealthResponse } from '../shared/health';
import { HomePage } from './pages/HomePage';

const healthy: HealthResponse = {
  ok: true,
  env: 'staging',
  checks: { database: 'ok', storage: 'ok' },
  migrations: 1,
};

function mockFetchOnce(impl: () => Promise<Response>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementationOnce(impl);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('HomePage status card', () => {
  it('shows each service in Arabic', async () => {
    mockFetchOnce(async () => Response.json(healthy));
    render(<HomePage />);
    expect(await screen.findByText(messages.home.allGood)).toBeTruthy();
    expect(screen.getByText(messages.env.staging)).toBeTruthy();
    expect(screen.getAllByText(messages.home.statusOk)).toHaveLength(2);
  });

  it('names the broken service when the API answers 503', async () => {
    const report: HealthResponse = {
      ...healthy,
      ok: false,
      checks: { database: 'down', storage: 'ok' },
    };
    mockFetchOnce(async () => Response.json(report, { status: 503 }));
    render(<HomePage />);
    expect(await screen.findByText(messages.home.someDown)).toBeTruthy();
    expect(screen.getByText(messages.home.statusDown)).toBeTruthy();
  });

  it('explains a lost connection and lets the person try again', async () => {
    mockFetchOnce(async () => {
      throw new TypeError('Failed to fetch');
    });
    render(<HomePage />);
    expect((await screen.findByRole('alert')).textContent).toContain(messages.errors.network);

    mockFetchOnce(async () => Response.json(healthy));
    fireEvent.click(screen.getByRole('button', { name: messages.common.retry }));
    expect(await screen.findByText(messages.home.allGood)).toBeTruthy();
  });

  it('explains a server failure without blaming the person', async () => {
    mockFetchOnce(async () => new Response('oops', { status: 500 }));
    render(<HomePage />);
    expect((await screen.findByRole('alert')).textContent).toContain(messages.errors.server);
  });
});
