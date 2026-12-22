import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { NotificationSettingsService } from '../../data-access/notification-settings.service';
import { NotificationSettingsPanel } from './notification-settings';

it('permite elegir canales independientes y configurar el resumen y el silencio nocturno', async () => {
  const settings = {
    eventReminderBell: true, eventReminderEmail: true, eventChangeBell: true, eventChangeEmail: true,
    requestsBell: true, requestsEmail: true, activityBell: true, activityEmail: true,
    wallBell: true, reunionsBell: true, remindersBell: true, remindersEmail: true, reviewsEmail: true,
    quiet: false, start: '22:00', end: '08:00', weekly: false, weekday: 1, time: '09:00',
  };
  const data = { settings, zone: 'Atlantic/Canary' };
  const service = { load: () => of(data), save: vi.fn(() => of(data)) };
  TestBed.configureTestingModule({
    providers: [{ provide: NotificationSettingsService, useValue: service }],
  });
  const fixture = TestBed.createComponent(NotificationSettingsPanel);
  const root: HTMLElement = fixture.nativeElement;
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  expect(root.textContent).toContain('Atlantic/Canary');
  root.querySelector<HTMLInputElement>('input[aria-label="Eventos inscritos · 24 horas antes por correo"]')!.click();
  root.querySelector<HTMLInputElement>('input[aria-label="Cambios de horario o lugar en la campana"]')!.click();
  expect(root.querySelectorAll('input[type=time]')).toHaveLength(0);
  root.querySelector<HTMLInputElement>('input[aria-label="Solicitudes de seguimiento por correo"]')!.click();
  for (const box of root.querySelectorAll<HTMLInputElement>('label input[type=checkbox]')) box.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(root.querySelectorAll('input[type=time]')).toHaveLength(3);
  expect(settings.requestsBell).toBe(true);
  expect(settings.requestsEmail).toBe(false);
  await fixture.componentInstance.save({ ...settings, end: settings.start });
  expect(service.save).not.toHaveBeenCalled();
  root.querySelector('button')!.click();
  await fixture.whenStable();
  expect(service.save).toHaveBeenCalledWith(expect.objectContaining({
    eventReminderBell: true, eventReminderEmail: false, eventChangeBell: false, eventChangeEmail: true,
    quiet: true, weekly: true, weekday: 1, start: '22:00', end: '08:00',
  }));
});
