import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Subject, tap } from 'rxjs';

export type Channel = 'requestsBell' | 'requestsEmail' | 'activityBell' | 'activityEmail'
  | 'eventReminderBell' | 'eventReminderEmail' | 'eventChangeBell' | 'eventChangeEmail'
  | 'wallBell' | 'reunionsBell' | 'remindersBell' | 'remindersEmail' | 'reviewsEmail';
export type NotificationSettings = Record<Channel, boolean> & {
  quiet: boolean;
  start: string;
  end: string;
  weekly: boolean;
  weekday: number;
  time: string;
};
interface Response { settings: NotificationSettings; zone: string }

@Injectable({ providedIn: 'root' })
export class NotificationChanges extends Subject<void> {}

@Injectable({ providedIn: 'root' })
export class NotificationSettingsService {
  private readonly http = inject(HttpClient);
  private readonly changes = inject(NotificationChanges);
  private readonly path = '/api/auth/me/notifications';

  load() {
    return this.http.get<Response>(this.path);
  }

  save(settings: NotificationSettings) {
    return this.http.patch<Response>(this.path, settings).pipe(tap(() => this.changes.next()));
  }
}
