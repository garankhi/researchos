import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAuthControllerMeQueryKey } from '@/lib/api';
import { useLogout } from './use-logout';
import { useSessionStore } from '../store/session-store';

const { effects } = vi.hoisted(() => ({ effects: [] as Array<() => unknown> }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    useEffect: (effect: () => unknown) => {
      effects.push(effect);
    },
  };
});

// The logout transport is the only thing stubbed: the behaviour under
// test is what the hook does to the cache, not how the request travels.
//
// The stub records the hook-level `onSettled` so the test can run it the
// way TanStack Query does once the request settles.
const { settled } = vi.hoisted(() => ({
  settled: { onSettled: undefined as (() => void) | undefined },
}));
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    useAuthControllerLogout: (options?: {
      mutation?: { onSettled?: () => void };
    }) => {
      settled.onSettled = options?.mutation?.onSettled;
      return {
        mutate: async () => undefined,
        mutateAsync: async () => undefined,
        isPending: false,
      };
    },
  };
});

const clients: QueryClient[] = [];

function makeClient() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  clients.push(client);
  return client;
}

/**
 * Runs the hook's `onSettled`, the way TanStack Query does once the
 * request settles.
 */
function settleLogout(client: QueryClient) {
  function Probe() {
    useLogout();
    return null;
  }
  effects.length = 0;
  renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(Probe)),
  );
  for (const effect of effects.splice(0)) effect();
  settled.onSettled?.();
}

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
  useSessionStore.setState({ user: null, isResolved: false });
  effects.length = 0;
  settled.onSettled = undefined;
});

describe('useLogout', () => {
  it('drops every cached answer, not just the session', () => {
    const client = makeClient();

    // The profile of the account that is signing out. The cache is keyed
    // by URL, so the next account would read this answer as its own.
    client.setQueryData(['/profiles/me'], { userId: 'user-1' });
    client.setQueryData(['/profiles/user-1'], { userId: 'user-1' });
    client.setQueryData(['/outputs'], { items: [{ id: 'output-1' }] });
    client.setQueryData(getAuthControllerMeQueryKey(), { id: 'user-1' });

    settleLogout(client);

    expect(client.getQueryData(['/profiles/me'])).toBeUndefined();
    expect(client.getQueryData(['/profiles/user-1'])).toBeUndefined();
    expect(client.getQueryData(['/outputs'])).toBeUndefined();
    expect(client.getQueryData(getAuthControllerMeQueryKey())).toBeUndefined();
  });

  it('clears the session store so the header stops showing the account', () => {
    const client = makeClient();
    useSessionStore.setState({
      user: {
        id: 'user-1',
        email: 'user@example.test',
        fullName: 'Test User',
        userType: 'STAFF',
        departmentUnit: 'Testing',
        academicRank: 'NONE',
        academicDegree: 'NONE',
        roles: [],
        avatarUrl: null,
        onboardingCompleted: true,
        profileConfirmed: true,
        mustChangePassword: false,
      },
      isResolved: true,
    });

    settleLogout(client);

    expect(useSessionStore.getState().user).toBeNull();
    expect(useSessionStore.getState().isResolved).toBe(true);
  });

  it('clears the cache even when the request failed', () => {
    const client = makeClient();
    client.setQueryData(['/profiles/me'], { userId: 'user-1' });

    // The session could not be revoked. The client state is cleared
    // anyway — a half-signed-out state is worse than a signed-out one.
    settleLogout(client);

    expect(client.getQueryData(['/profiles/me'])).toBeUndefined();
    expect(useSessionStore.getState().user).toBeNull();
  });
});
