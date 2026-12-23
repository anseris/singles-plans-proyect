import { afterEach, expect, it, vi } from 'vitest';
import { threadStream } from './thread-stream';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('reanuda con una lectura completa, usa respaldo durante la caída y cierra sin reconectar', async () => {
  vi.useFakeTimers();
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const fetcher = vi.fn(
    async (_url: string, _init: RequestInit) =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            stream = controller;
          },
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  const refresh = vi.fn();
  const sub = threadStream('/api/messages/abc', () => 'sesion').subscribe(refresh);
  const push = (value: string) => stream.enqueue(new TextEncoder().encode(value));
  push('data: rea');
  push('dy\n\ndata: changed\r\n\r\n');
  await vi.advanceTimersByTimeAsync(0);
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[0][0]).toBe('/api/messages/abc/stream');
  expect(fetcher.mock.calls[0][1].headers).toMatchObject({ Authorization: 'Bearer sesion' });
  stream.close();
  await vi.advanceTimersByTimeAsync(15000);
  expect(refresh).toHaveBeenCalledTimes(4);
  await vi.advanceTimersByTimeAsync(15000);
  expect(fetcher).toHaveBeenCalledTimes(2);
  const count = refresh.mock.calls.length;
  push('data: ready\n\n');
  await vi.advanceTimersByTimeAsync(0);
  expect(refresh).toHaveBeenCalledTimes(count + 1);
  sub.unsubscribe();
  expect(fetcher.mock.calls[1][1].signal?.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(120000);
  expect(refresh).toHaveBeenCalledTimes(count + 1);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('descarta el canal al recibir una revocación sin lanzar el sondeo de respaldo', async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn(
    async () =>
      new Response('data: ready\n\ndata: revoked\n\n', {
        headers: { 'Content-Type': 'text/event-stream' },
      }),
  );
  vi.stubGlobal('fetch', fetcher);
  const next = vi.fn(),
    error = vi.fn();
  const sub = threadStream('/api/messages/abc', () => 'sesion').subscribe({ next, error });
  await vi.advanceTimersByTimeAsync(120000);
  expect(sub.closed).toBe(true);
  expect(next).toHaveBeenCalledTimes(1);
  expect(error.mock.calls[0][0].status).toBe(403);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each([401, 403])('no sondea ni reintenta tras perder el permiso HTTP %s', async (status) => {
  vi.useFakeTimers();
  const fetcher = vi.fn(async () => new Response(null, { status }));
  vi.stubGlobal('fetch', fetcher);
  const next = vi.fn(),
    error = vi.fn();
  const sub = threadStream('/api/messages/abc', () => 'sesion').subscribe({ next, error });
  await vi.advanceTimersByTimeAsync(90000);
  expect(sub.closed).toBe(true);
  expect(error.mock.calls[0][0].status).toBe(status);
  expect(next).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
