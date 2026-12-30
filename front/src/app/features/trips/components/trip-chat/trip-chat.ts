import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { firstValueFrom, merge, Subject, switchMap, timer } from 'rxjs';
import { UiButton, UiDialog } from '../../../../shared/design-system';
import { TripsService } from '../../data-access/trips.service';

@Component({
  selector: 'app-trip-chat',
  imports: [DatePipe, NgTemplateOutlet, FormsModule, UiButton, UiDialog],
  templateUrl: './trip-chat.html',
  styleUrl: './trip-chat.scss',
})
export class TripChat {
  readonly tripId = input.required<string>();
  readonly enabled = input.required<boolean>();
  private readonly api = inject(TripsService);
  private readonly refresh = new Subject<void>();
  readonly open = signal(false);
  readonly sending = signal(false);
  readonly failed = signal(false);
  readonly draft = signal('');
  readonly room = rxResource({
    params: () => this.enabled() ? { id: this.tripId(), messages: this.open() } : undefined,
    stream: ({ params }) => merge(this.refresh, timer(0, params.messages ? 5000 : 30000)).pipe(
      switchMap(() => this.api.tripChat(params.id, params.messages)),
    ),
  });
  readonly messages = computed(() => {
    if (!this.room.hasValue()) return [];
    const { participants, messages } = this.room.value();
    const authors = new Map(participants.map(user => [user.id, user]));
    return messages.map(message => ({ ...message, author: authors.get(message.sender) }));
  });

  async send() {
    const text = this.draft().trim();
    if (!text || this.sending() || !this.room.hasValue()) return;
    this.sending.set(true);
    this.failed.set(false);
    try {
      await firstValueFrom(this.api.sendTripMessage(this.tripId(), text));
      this.draft.set('');
      this.refresh.next();
    } catch {
      this.failed.set(true);
      this.refresh.next();
    } finally {
      this.sending.set(false);
    }
  }
}
