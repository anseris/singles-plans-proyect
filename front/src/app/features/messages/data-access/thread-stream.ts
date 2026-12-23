import { HttpErrorResponse } from '@angular/common/http';
import { Observable, timer } from 'rxjs';

// El servidor solo emite señales. Cada ready recupera el estado autorizado completo,
// incluso tras reinicios del servidor o cambios de permisos durante la desconexión.
export function threadStream(url: string, token: () => string | null): Observable<unknown> {
  if (!token() || typeof fetch !== 'function' || typeof ReadableStream === 'undefined') {
    return timer(0, 15000);
  }
  return new Observable<void>((subscriber) => {
    let controller: AbortController | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    let polling: ReturnType<typeof setInterval> | undefined;
    let delay = 30000;

    const deny = (status: number) =>
      subscriber.error(
        new HttpErrorResponse({
          status,
          error: { message: 'Ya no tienes acceso a esta conversación.' },
        }),
      );

    async function connect() {
      const current = token();
      if (!current) return deny(401);
      const request = new AbortController();
      controller = request;
      function arm(ms: number) {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => request.abort(), ms);
      }
      arm(8000);
      try {
        const response = await fetch(url + '/stream', {
          headers: { Authorization: 'Bearer ' + current, Accept: 'text/event-stream' },
          redirect: 'error',
          cache: 'no-store',
          signal: request.signal,
        });
        if (subscriber.closed) return;
        if ([401, 403].includes(response.status)) return deny(response.status);
        if (
          !response.ok ||
          !response.body ||
          !response.headers.get('content-type')?.startsWith('text/event-stream')
        ) {
          throw new Error('Canal no disponible');
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let pending = '';
        let ready = false;
        while (!subscriber.closed) {
          const chunk = await reader.read();
          if (chunk.done || subscriber.closed) break;
          arm(35000);
          pending += decoder.decode(chunk.value, { stream: true });
          const frames = pending.split(/\r?\n\r?\n/);
          pending = frames.pop()!;
          if (pending.length > 1024) throw new Error('Señal inválida');
          for (const frame of frames) {
            if (frame === 'data: revoked') return deny(403);
            if (frame === 'data: ready') {
              ready = true;
              delay = 30000;
              clearInterval(polling);
              // Reconciliar también cambios de otros procesos, caducidad de planes y avisos automáticos.
              polling = setInterval(() => subscriber.next(), 60000);
              subscriber.next();
            } else if (ready && frame === 'data: changed') subscriber.next();
          }
        }
      } catch {
        // Red interrumpida, proxy sin streaming o servidor antiguo.
      } finally {
        clearTimeout(watchdog);
        request.abort();
      }
      if (subscriber.closed) return;
      clearInterval(polling);
      polling = setInterval(() => subscriber.next(), 15000);
      subscriber.next();
      retry = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 300000);
    }

    void connect();
    return () => {
      controller?.abort();
      clearTimeout(retry);
      clearTimeout(watchdog);
      clearInterval(polling);
    };
  });
}
