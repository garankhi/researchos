import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAuthControllerMeQueryKey } from '@/lib/api';
import { useLogin } from './use-login';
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

// The login transport is the only thing stubbed: the behaviour under test
// is what the hook does to the cache, not how the request travels.
const { loginMock } = vi.hoisted(() => ({
  loginMock: vi.fn(),
}));
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    useAuthControllerLogin: (options?: {
      mutation?: { onSuccess?: (payload: unknown) => void };
    }) => {
      loginMock.mockImplementation(async () => {
        options?.mutation?.onSuccess?.({
          id: 'user-2',
          email: 'other@example.test',
          fullName: 'Other User',
          userType: 'STAFF',
          departmentUnit: 'Testing',
          roles: [],
          onboardingCompleted: true,
          profileConfirmed: true,
        });
        return undefined;
      });
      return {
        mutate: loginMock,
        mutateAsync: loginMock,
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

async function signIn(client: QueryClient) {
  function Probe() {
    useLogin();
    return null;
  }
  effects.length = 0;
  renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(Probe)),
  );
  for (const effect of effects.splice(0)) effect();
  await loginMock();
}

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
  useSessionStore.setState({ user: null, isResolved: false });
  effects.length = 0;
  loginMock.mockClear();
});

describe('useLogin', () => {
  it('drops the previous account’s cached answers', async () => {
    const client = makeClient();

    // The profile of the account that was signed in before. The cache is
    // keyed by URL, so the new account would read this answer as its own.
    client.setQueryData(['/profiles/me'], { userId: 'user-1' });
    client.setQueryData(['/outputs'], { items: [{ id: 'output-1' }] });

    await signIn(client);

    expect(client.getQueryData(['/profiles/me'])).toBeUndefined();
    expect(client.getQueryData(['/outputs'])).toBeUndefined();
  });

  it('keeps the session the login just established', async () => {
    const client = makeClient();

    await signIn(client);

    expect(client.getQueryData(getAuthControllerMeQueryKey())).toMatchObject({
      id: 'user-2',
    });
    expect(useSessionStore.getState().user?.id).toBe('user-2');
  });
});
