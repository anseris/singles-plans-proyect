import {
  distinctUntilChanged,
  EMPTY,
  fromEvent,
  map,
  merge,
  Observable,
  shareReplay,
  startWith,
  switchMap,
  timer,
} from 'rxjs';

const foreground = merge(
  fromEvent(document, 'visibilitychange'),
  fromEvent(window, 'online'),
  fromEvent(window, 'offline'),
  fromEvent(window, 'pageshow'),
  fromEvent(window, 'pagehide'),
).pipe(
  startWith(null),
  map((event) => event?.type !== 'pagehide' && !document.hidden && navigator.onLine !== false),
  distinctUntilChanged(),
  shareReplay({ bufferSize: 1, refCount: true }),
);

// El cambio de visibilidad cancela la suscripción completa, incluida la petición en curso.
export function whileVisible<T>(source: Observable<T>): Observable<T> {
  return foreground.pipe(switchMap((visible) => (visible ? source : EMPTY)));
}

// Para pantallas con carga inicial propia, esperar al primer intervalo solo al entrar.
export function visibleTicks(period: number) {
  return foreground.pipe(
    switchMap((visible, index) => (visible ? timer(index === 0 ? period : 0, period) : EMPTY)),
  );
}
