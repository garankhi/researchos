import { once } from 'node:events';
import {
  createServer,
  request,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';

type GetHook = (response: ServerResponse) => Promise<void> | void;

export async function startArticleStorageProxy(endpoint: string) {
  const upstream = new URL(endpoint);
  let getHook: { key: string; run: GetHook } | undefined;
  const server = createServer(
    (incoming: IncomingMessage, outgoing: ServerResponse) => {
      void forward(incoming, outgoing).catch(() => outgoing.destroy());
    },
  );

  async function forward(incoming: IncomingMessage, outgoing: ServerResponse) {
    if (
      incoming.method === 'GET' &&
      getHook &&
      decodeURIComponent(incoming.url!.split('?')[0]!).endsWith(
        '/' + getHook.key,
      )
    ) {
      await getHook.run(outgoing);
    }
    if (outgoing.writableEnded || outgoing.destroyed) return;
    // SigV4 validates the original Host signed by the worker against the proxy URL.
    const forwarded = request(
      new URL(incoming.url!, upstream),
      {
        method: incoming.method,
        headers: incoming.headers,
      },
      (response) => {
        outgoing.writeHead(response.statusCode!, response.headers);
        response.pipe(outgoing);
      },
    );
    forwarded.on('error', () => outgoing.destroy());
    outgoing.on('close', () => forwarded.destroy());
    incoming.pipe(forwarded);
  }

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Expected a TCP proxy');
  return {
    endpoint: 'http://127.0.0.1:' + address.port,
    interceptGet(key: string, run: GetHook) {
      getHook = { key, run };
    },
    async stop() {
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
}

export function holdArticleGet() {
  const reached = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  return {
    async wait() {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          reached.promise,
          new Promise<never>((_, reject) => {
            timeout = setTimeout(
              () => reject(new Error('Worker never reached the held GET')),
              10_000,
            );
          }),
        ]);
      } finally {
        clearTimeout(timeout);
      }
    },
    release: () => release.resolve(),
    async run(this: void) {
      reached.resolve();
      await release.promise;
    },
  };
}
