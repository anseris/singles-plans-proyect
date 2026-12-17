import { Component, computed, inject, model, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';
import { EventsService } from '../../data-access/events.service';
import type { EventInvitation, EventTeam } from '../../models/event.model';

@Component({
  selector: 'app-event-invitations',
  imports: [UserAvatar],
  templateUrl: './event-invitations.html',
  styleUrl: './event-invitations.scss',
})
export class EventInvitations {
  private readonly events = inject(EventsService);
  readonly invitations = model.required<EventInvitation[]>();
  readonly results = signal<NonNullable<EventTeam['candidates']>>([]);
  readonly available = computed(() => this.results().filter(
    person => !this.invitations().some(entry => entry.id === person.id),
  ));
  readonly loading = signal(false);
  readonly error = signal('');
  readonly more = signal(false);
  readonly searched = signal(false);
  private page = 0;
  private query = '';

  async search(name: string, append = false) {
    if (this.loading() || !name.trim()) return;
    if (!append) {
      this.query = name.trim();
      this.page = 0;
      this.results.set([]);
      this.more.set(false);
    }
    this.loading.set(true);
    this.error.set('');
    try {
      const result = await firstValueFrom(this.events.creationCandidates(this.query, this.page + 1));
      this.results.update(items => [...items, ...(result.candidates ?? [])]);
      this.more.set(!!result.hasMore);
      this.page++;
      this.searched.set(true);
    } catch {
      this.error.set('No se pudo completar la búsqueda. Vuelve a intentarlo.');
    } finally {
      this.loading.set(false);
    }
  }

  add(person: { id: string; name: string }, attendees: boolean, announcements: boolean) {
    if ((!attendees && !announcements) || this.invitations().some(i => i.id === person.id)) return;
    this.invitations.update(items => [
      ...items, { id: person.id, name: person.name, attendees, announcements },
    ]);
  }

  remove(id: string) {
    this.invitations.update(items => items.filter(item => item.id !== id));
  }
}
