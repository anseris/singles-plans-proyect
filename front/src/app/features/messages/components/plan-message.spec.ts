import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { expect, it } from 'vitest';
import { MessagesService } from '../data-access/messages.service';
import { PlanMessage } from './plan-message';
import { PlanPicker } from './plan-picker';

const plan = {
  kind: 'event' as const,
  id: '0123456789abcdef01234567',
  title: '<img src="https://example.org"> Paseo',
  startsAt: '2030-01-01T10:00:00Z',
  favorite: true,
};

it('presenta texto literal y solo enlaces internos de tipo e identificador válidos', () => {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(PlanMessage);
  const root = fixture.nativeElement as HTMLElement;
  for (const [kind, path] of [
    ['event', 'eventos/detalles'],
    ['trip', 'viajes/detalles'],
    ['spontaneous', 'eventos/rapidos'],
  ]) {
    fixture.componentRef.setInput('plan', { ...plan, kind, url: 'https://example.org' });
    fixture.detectChanges();
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).toContain(plan.title);
    expect(root.querySelector('a')?.getAttribute('href')).toBe('/' + path + '/' + plan.id);
  }
  for (const value of [
    null,
    { ...plan, kind: 'externo' },
    { ...plan, id: 'https://example.org' },
  ]) {
    fixture.componentRef.setInput('plan', value);
    fixture.detectChanges();
    expect(root.querySelector('a')).toBeNull();
    expect(root.textContent).toContain('ya no está disponible');
  }
});

it('el selector solo envía la referencia y descarta los favoritos al cambiar de hilo', async () => {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  const fixture = TestBed.createComponent(PlanPicker);
  const service = TestBed.inject(MessagesService);
  const http = TestBed.inject(HttpTestingController);
  fixture.componentRef.setInput('scope', 'ana:chat');
  fixture.componentRef.setInput('sending', false);
  fixture.detectChanges();
  fixture.componentInstance.share.subscribe((p) => service.sendPlan('chat', p).subscribe());
  fixture.componentInstance.toggle();
  http.expectOne((r) => r.url === '/api/messages/plans').flush([plan]);
  await Promise.resolve();
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  expect(root.textContent).toContain('★ Favorito');
  root.querySelector<HTMLButtonElement>('.plans button')!.click();
  const sent = http.expectOne('/api/messages/chat');
  expect(sent.request.body).toEqual({ kind: 'plan', planRef: 'event:' + plan.id });
  sent.flush({});
  fixture.componentRef.setInput('scope', 'bea:otro');
  fixture.detectChanges();
  expect(fixture.componentInstance.options()).toEqual([]);
  http.verify();
});
