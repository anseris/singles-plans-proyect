import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { expect, it } from 'vitest';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { CirclesPage } from './circles';

it('separa el voto de la inscripción y limpia los planes al cambiar de cuenta', async () => {
  const user = signal({ id: 'ana' });
  TestBed.configureTestingModule({
    imports: [CirclesPage],
    providers: [
      provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
      { provide: SinglesPlansFacade, useValue: { user } },
    ],
  });
  const fixture = TestBed.createComponent(CirclesPage);
  const http = TestBed.inject(HttpTestingController);
  const root: HTMLElement = fixture.nativeElement;
  fixture.detectChanges();
  const proposal = { id: 'p', key: 'event:1', title: 'Paseo', yes: 0, no: 0, vote: null };
  http.expectOne('/api/circles').flush({
    options: [], invitations: [],
    circles: [{
      id: 'c', name: 'Amigos', mine: true, contacts: [], members: [],
      proposals: [proposal, { ...proposal, id: 'q', key: 'trip:2' }],
    }],
  });
  await Promise.resolve();
  fixture.detectChanges();
  expect(Array.from(root.querySelectorAll('.cta'), a => a.getAttribute('href'))).toEqual([
    '/eventos/detalles/1', '/viajes/detalles/2/inscripcion',
  ]);
  root.querySelector<HTMLButtonElement>('.proposal button')!.click();
  const vote = http.expectOne('/api/circles/c');
  expect(vote.request.body).toEqual({ action: 'vote', target: 'p', yes: true });
  vote.flush(null);
  await Promise.resolve();
  const pending = http.expectOne('/api/circles');
  user.set({ id: 'luis' });
  fixture.detectChanges();
  pending.flush({ circles: [{ name: 'Amigos' }] });
  http.expectOne('/api/circles').flush({ circles: [], invitations: [], options: [] });
  await Promise.resolve();
  fixture.detectChanges();
  expect(root.textContent).not.toContain('Amigos');
  http.verify();
});
