import { Injectable, OnDestroy, isDevMode, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class Pwa implements OnDestroy {
  readonly updateReady = signal(false);
  private registration?: ServiceWorkerRegistration;
  private readonly listeners = new AbortController();
  private applying = false;

  constructor() {
    if (!isDevMode() && 'serviceWorker' in navigator) {
      void this.register().catch(() => console.warn('No se pudo activar el modo sin conexión.'));
    }
  }

  private async register() {
    const registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
    const options = { signal: this.listeners.signal };
    if (options.signal.aborted) return;
    this.registration = registration;
    const check = () => this.updateReady.set(!!registration.waiting && !!navigator.serviceWorker.controller);
    const observe = () => {
      registration.installing?.addEventListener('statechange', check, options);
      check();
    };
    registration.addEventListener('updatefound', observe, options);
    observe();
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (this.applying) location.reload();
      else check();
    }, options);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && navigator.onLine) void registration.update().catch(() => {});
    }, options);
  }

  apply() {
    const worker = this.registration?.waiting;
    if (!worker || this.applying) return;
    this.applying = true;
    worker.postMessage('activate');
  }

  ngOnDestroy() {
    this.listeners.abort();
  }
}
