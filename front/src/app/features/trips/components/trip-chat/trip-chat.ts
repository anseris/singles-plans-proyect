import { NgTemplateOutlet } from '@angular/common';
import { Component, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { switchMap, timer } from 'rxjs';
import { UiButton } from '../../../../shared/design-system';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';
import { UserInfo } from '../../../../shared/components/user-info/user-info';
import { TripsService } from '../../data-access/trips.service';

@Component({
  selector: 'app-trip-chat',
  imports: [NgTemplateOutlet, UiButton, UserAvatar, UserInfo],
  templateUrl: './trip-chat.html',
  styleUrl: './trip-chat.scss',
})
export class TripChat {
  readonly tripId = input.required<string>();
  readonly enabled = input.required<boolean>();
  readonly profileId = signal('');
  private readonly api = inject(TripsService);
  private readonly router = inject(Router);
  readonly room = rxResource({
    params: () => this.enabled() ? this.tripId() : undefined,
    stream: ({ params }) => timer(0, 30000).pipe(switchMap(() => this.api.tripChat(params, false))),
  });

  openChat() {
    if (!this.enabled()) return;
    void this.router.navigate(['/mensajes'], {
      queryParams: { conversacion: 'trip-' + this.tripId(), origen: '/viajes/detalles/' + this.tripId() },
    });
  }
}
