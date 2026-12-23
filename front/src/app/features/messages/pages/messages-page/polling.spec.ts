import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, Subject } from 'rxjs';
import { expect, it, vi } from 'vitest';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { AuthService } from '../../../../core/auth/auth.service';
import { SiteHeader } from '../../../../layout/site-header/site-header';
import { UsersService } from '../../../account/data-access/users.service';
import { MessagesPage } from './messages-page';

it.each([false, true])('mide un minuto con cabecera e hilo, SSE %s', async (sse) => {
  vi.useFakeTimers();
  const signals: AbortSignal[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      signals.push(init.signal!);
      return new Response(
        new ReadableStream({
          start(controller) {
            const encoder = new TextEncoder();
            controller.enqueue(encoder.encode('data: ready\n\n'));
            const timer = setInterval(
              () => controller.enqueue(encoder.encode(': ping\n\n')),
              15000,
            );
            init.signal!.addEventListener('abort', () => {
              clearInterval(timer);
              controller.close();
            });
          },
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      );
    }),
  );
  const id = '0123456789abcdef01234567';
  const user = signal<{ id: string; role: string } | null>({ id: 'uno', role: 'user' });
  const params = convertToParamMap({ conversacion: id });
  let hidden = false;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: { user, token: () => (sse ? 'prueba' : null) } },
      { provide: SinglesPlansFacade, useValue: {} },
      { provide: UsersService, useValue: { followChanges: new Subject<void>() } },
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { queryParamMap: params }, queryParamMap: of(params) },
      },
    ],
  });
  TestBed.overrideComponent(SiteHeader, { set: { template: '' } });
  TestBed.overrideComponent(MessagesPage, { set: { template: '' } });
  const http = TestBed.inject(HttpTestingController);
  const header = TestBed.createComponent(SiteHeader);
  const page = TestBed.createComponent(MessagesPage);
  const thread = {
    id,
    canSend: true,
    otherUser: { id: 'dos', name: 'Prueba' },
    messages: Array.from({ length: 100 }, (_, i) => ({
      id: String(i).padStart(24, '0'),
      content: 'x'.repeat(120),
      senderId: id,
      kind: 'user',
      createdAt: '2026-01-01T10:00:00Z',
      readAt: null,
    })),
  };
  const inbox = [
    { id, otherUser: thread.otherUser, unreadCount: 0, lastMessage: thread.messages[99] },
  ];
  function drain() {
    const totals = { inbox: 0, read: 0, thread: 0, bytes: 0 };
    for (;;) {
      const pending = http.match(() => true);
      if (!pending.length) return totals;
      for (const r of pending) {
        if (r.cancelled) continue;
        const key =
          r.request.url === '/api/messages'
            ? 'inbox'
            : r.request.url.endsWith('/read')
              ? 'read'
              : 'thread';
        totals[key]++;
        const body = key === 'read' ? null : key === 'inbox' ? inbox : thread;
        if (body) totals.bytes += new TextEncoder().encode(JSON.stringify(body)).length;
        r.flush(body);
      }
    }
  }
  async function minute() {
    const result = { inbox: 0, read: 0, thread: 0, bytes: 0 };
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(15000);
      const n = drain();
      for (const k of Object.keys(result) as (keyof typeof result)[]) result[k] += n[k];
    }
    return result;
  }
  try {
    header.componentRef.setInput('user', user());
    header.detectChanges();
    page.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    drain();
    const visible = await minute();
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    const background = await minute();
    console.info('Mensajería por minuto', { visible, background });
    expect(visible).toEqual(
      sse
        ? { inbox: 4, read: 1, thread: 1, bytes: 28398 }
        : { inbox: 4, read: 4, thread: 4, bytes: 109104 },
    );
    expect(background).toEqual({ inbox: 0, read: 0, thread: 0, bytes: 0 });
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(drain()).toEqual({ inbox: 1, read: 1, thread: 1, bytes: 27276 });
    user.set(null);
    header.detectChanges();
    page.detectChanges();
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    expect(await minute()).toEqual(background);
  } finally {
    header.destroy();
    page.destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
