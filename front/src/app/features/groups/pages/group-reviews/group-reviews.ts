import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';
import { UserInfo } from '../../../../shared/components/user-info/user-info';
import { UiButton } from '../../../../shared/design-system';
import { EventsService } from '../../../events/data-access/events.service';
import { GroupsService } from '../../data-access/groups.service';
import type { EventReviewItem, GroupReviewsResponse } from '../../models/group.model';

@Component({
  selector: 'app-group-reviews',
  imports: [RouterLink, UserAvatar, UserInfo, UiButton],
  templateUrl: './group-reviews.html',
  styleUrl: './group-reviews.scss'
})
export class GroupReviewsPage {
  private readonly route = inject(ActivatedRoute);
  private readonly groupsApi = inject(GroupsService);
  private readonly eventsApi = inject(EventsService);
  readonly vm = inject(SinglesPlansFacade);

  readonly groupId = signal('');
  readonly data = signal<GroupReviewsResponse | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly selectedUserId = signal('');
  readonly replyDrafts = signal<Record<string, string>>({});
  readonly replyingId = signal('');

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.error.set('No se encontró el grupo.');
      this.loading.set(false);
      return;
    }
    this.groupId.set(id);
    await this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const data = await firstValueFrom(this.groupsApi.groupReviews(this.groupId()));
      this.data.set(data);
    } catch {
      this.error.set('No se pudieron cargar las reseñas. Inténtalo de nuevo.');
    } finally {
      this.loading.set(false);
    }
  }

  stars(rating: number): string {
    const rounded = Math.round(rating);
    return '★★★★★'.slice(0, rounded) + '☆☆☆☆☆'.slice(0, 5 - rounded);
  }

  ratingLabel(): string {
    const avg = this.data()?.averageRating ?? 0;
    return avg.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }

  openUserInfo(id: string): void {
    this.selectedUserId.set(id);
  }

  setReplyDraft(reviewId: string, value: string): void {
    this.replyDrafts.update((drafts) => ({ ...drafts, [reviewId]: value }));
  }

  replyDraft(reviewId: string): string {
    return this.replyDrafts()[reviewId] ?? '';
  }

  canSubmitReply(review: EventReviewItem): boolean {
    return review.canReply && !review.organizerReply && this.replyDraft(review.id).trim().length > 0 && this.replyingId() !== review.id;
  }

  async submitReply(review: EventReviewItem): Promise<void> {
    const content = this.replyDraft(review.id).trim();
    const eventId = review.eventId ?? review.event;
    if (!content || !eventId) return;
    this.replyingId.set(review.id);
    try {
      const updated = await firstValueFrom(this.eventsApi.replyEventReview(eventId, review.id, content));
      this.data.update((current) => {
        if (!current) return current;
        return {
          ...current,
          reviews: current.reviews.map((item) => item.id === review.id
            ? { ...item, ...updated, eventId: item.eventId, eventTitle: item.eventTitle, eventStartsAt: item.eventStartsAt }
            : item),
        };
      });
      this.setReplyDraft(review.id, '');
    } catch {
      this.error.set('No se pudo enviar la respuesta. Inténtalo de nuevo.');
    } finally {
      this.replyingId.set('');
    }
  }

  formatDate(value: string | null | undefined): string {
    if (!value) return '';
    return new Date(value).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
  }
}
