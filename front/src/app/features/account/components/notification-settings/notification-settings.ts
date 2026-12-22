import { Component, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { UiButton } from '../../../../shared/design-system';
import { NotificationSettingsService, type Channel, type NotificationSettings } from '../../data-access/notification-settings.service';

@Component({
  selector: 'app-notification-settings',
  imports: [FormsModule, UiButton],
  templateUrl: './notification-settings.html',
  styleUrl: './notification-settings.scss',
})
export class NotificationSettingsPanel {
  private readonly api = inject(NotificationSettingsService);
  readonly config = rxResource({ stream: () => this.api.load() });
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly days = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  readonly rows: { label: string; bell?: Channel; email?: Channel }[] = [
    { label: 'Solicitudes de seguimiento', bell: 'requestsBell', email: 'requestsEmail' },
    { label: 'Inscripciones de personas que sigues', bell: 'activityBell', email: 'activityEmail' },
    { label: 'Publicaciones en el muro', bell: 'wallBell' },
    { label: 'Nuevas quedadas de tus muros', bell: 'reunionsBell' },
    { label: 'Eventos inscritos · 24 horas antes', bell: 'eventReminderBell', email: 'eventReminderEmail' },
    { label: 'Cambios de horario o lugar', bell: 'eventChangeBell', email: 'eventChangeEmail' },
    { label: 'Recordatorios para valorar', bell: 'remindersBell', email: 'remindersEmail' },
    { label: 'Valoraciones y respuestas', email: 'reviewsEmail' },
  ];

  async save(settings: NotificationSettings) {
    if (this.busy()) return;
    this.error.set('');
    this.notice.set('');
    if (!settings.start || !settings.end || settings.start === settings.end || !settings.time) {
      this.error.set('Completa las horas y elige horas distintas para el inicio y el fin del silencio.');
      return;
    }
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.save(settings));
      this.notice.set('Preferencias de notificaciones guardadas.');
    } catch {
      this.error.set('No se pudieron guardar los avisos. Revisa los horarios y vuelve a intentarlo.');
    } finally {
      this.busy.set(false);
    }
  }
}
