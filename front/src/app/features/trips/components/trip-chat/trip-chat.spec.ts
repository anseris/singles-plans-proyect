import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { TripsService } from '../../data-access/trips.service';
import { TripChat } from './trip-chat';

it('solo carga participantes y permite enviar mensajes con consentimiento', async () => {
  const tripChat = vi.fn(() => of({
    participants: [{ id: '1', name: 'Ana', mine: true }, { id: '2', name: 'Sol', mine: false }],
    messages: [{ _id: 'm', sender: '2', content: 'Hola', createdAt: '2026-01-01' }],
  }));
  const sendTripMessage = vi.fn(() => of(''));
  TestBed.configureTestingModule({
    providers: [{ provide: TripsService, useValue: { tripChat, sendTripMessage } }],
  });
  const fixture = TestBed.createComponent(TripChat);
  const root: HTMLElement = fixture.nativeElement;
  fixture.componentRef.setInput('tripId', 'trip');
  fixture.componentRef.setInput('enabled', false);
  fixture.detectChanges();
  expect(root.querySelector('button')?.disabled).toBe(true);
  expect(tripChat).not.toHaveBeenCalled();
  fixture.componentRef.setInput('enabled', true);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(root.querySelector('summary')?.textContent).toContain('2 participantes');
  expect(root.querySelectorAll('li')).toHaveLength(2);
  root.querySelector('button')!.click();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(root.querySelector('article')?.textContent).toContain('Hola');
  fixture.componentInstance.draft.set('Buenas');
  await fixture.componentInstance.send();
  expect(sendTripMessage).toHaveBeenCalledWith('trip', 'Buenas');
  fixture.destroy();
});
