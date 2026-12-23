import { FirstTime } from '../../../../shared/components/first-time/first-time';
import { Waitlist } from '../../../../shared/components/waitlist/waitlist';
import { WaitlistService } from '../../../../shared/components/waitlist/waitlist.service';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { UiButton, UiDialog, UiTag } from '../../../../shared/design-system';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { EventDetailView } from '../../../../shared/components/event-detail-view/event-detail-view';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';
import { UserInfo } from '../../../../shared/components/user-info/user-info';
import { EventsService } from '../../data-access/events.service';
import { AttendanceConfirmationService } from '../../data-access/attendance-confirmation.service';
import { WallPage } from '../../../wall/pages/wall/wall';
import type { EventDetails } from '../../models/event.model';
import type { EventReviewItem, EventReviewsResponse } from '../../../groups/models/group.model';

@Component({
  selector: 'app-event-detail',
  providers: [WaitlistService],
  imports: [FirstTime, Waitlist, FormsModule, RouterLink, UiButton, UiDialog, UiTag, EventDetailView, UserAvatar, UserInfo, WallPage],
  templateUrl: './event-detail.html',
  styleUrl: './event-detail.scss',
})
export class EventDetailPage {
  readonly vm = inject(SinglesPlansFacade);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly eventsApi = inject(EventsService);
  readonly event = signal<EventDetails | null>(null);
  readonly isCoorganizer = computed(() =>
    this.event()?.coorganizerProfiles?.some(person => person._id === this.vm.user()?.id),
  );
  readonly canManageEvent = computed(() => !!this.event()?.isCreator);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly attendanceDialogOpen = signal(false);
  readonly attendanceSubmitting = signal(false);
  readonly unenrolling = signal(false);
  readonly attendanceError = signal('');
  readonly attendanceNotice = signal('');
  readonly managementAction = signal<'cancel' | 'delete' | null>(null);
  readonly managementSubmitting = signal(false);
  readonly managementError = signal('');
  readonly selectedUserId = signal('');
  readonly organizerId = computed(() => {
    const creator = this.event()?.createdBy;
    return creator?._id ?? creator?.id ?? '';
  });
  readonly canContactOrganizer = computed(() => {
    const organizerId = this.organizerId();
    const user = this.vm.user();
    return !!organizerId && (!user || organizerId !== user.id);
  });

  readonly reviews = signal<EventReviewsResponse | null>(null);
  readonly reviewsLoading = signal(false);
  readonly reviewRating = signal(0);
  readonly reviewHover = signal(0);
  readonly reviewComment = signal('');
  readonly reviewSubmitting = signal(false);
  readonly reviewNotice = signal('');
  readonly reviewError = signal('');
  readonly replyDrafts = signal<Record<string, string>>({});
  readonly replyingId = signal('');
  readonly replyError = signal('');
  readonly myReview = computed(() => this.reviews()?.reviews.find((review) => review.isMine) ?? null);
  private readonly attendance = inject(AttendanceConfirmationService);
  private loadSequence = 0;
  readonly hasEnded = computed(() => {
    const endsAt = this.event()?.endsAt;
    return !!endsAt && new Date(endsAt).getTime() <= Date.now();
  });
  readonly canOpenWall = computed(() => {
    const item = this.event();
    return !!this.vm.user() && this.hasEnded() && item?.status === 'published' &&
      !!item.isEnrolled && !!item.checkedIn;
  });
  readonly reviewsOpen = signal(false);
  readonly wallOpen = signal(false);
  readonly directWall = this.route.snapshot.data['openWall'] === true;
  readonly attendanceConfirmed = computed(() => {
    const event = this.event();
    return !!event && (event.checkedIn === true || this.attendance.isConfirmed(event._id));
  });
  readonly showReviews = computed(() => {
    const event = this.event();
    return !!event && !(event.isEnrolled && this.hasEnded() && !this.attendanceConfirmed());
  });

  confirmAttended(): void {
    const event = this.event();
    if (event) this.attendance.confirm(event._id);
  }

  private openSection(section: 'event-reviews' | 'event-wall'): void {
    if (section === 'event-reviews') this.reviewsOpen.set(true);
    else this.wallOpen.set(true);
    setTimeout(() => document.getElementById(section)?.scrollIntoView?.({ block: 'start' }));
  }

  async ngOnInit(): Promise<void> {
    await this.vm.ensureSession();
    const user = this.vm.user();
    if (user) this.attendance.load(user.id);
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const id = params.get('id');
      if (!id) {
        this.loadSequence++;
        this.event.set(null);
        this.error.set('No se encontró el evento.');
        this.loading.set(false);
        return;
      }
      void this.showEvent(id);
    });
    this.route.fragment.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(fragment => {
      if (fragment === 'event-reviews' && !this.loading()) this.openSection('event-reviews');
    });
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(query => {
      if (this.directWall && query.has('aviso') && !this.loading()) this.openSection('event-wall');
    });
  }

  private async showEvent(id: string): Promise<void> {
    this.reviewsOpen.set(false);
    this.wallOpen.set(false);
    this.event.set(null);
    this.reviews.set(null);
    this.reviewNotice.set('');
    this.reviewError.set('');
    this.reviewRating.set(0);
    this.replyDrafts.set({});
    this.replyingId.set('');
    this.replyError.set('');
    await this.loadEvent(id);
    if (this.event()?._id !== id) return;
    if (this.directWall) this.openSection('event-wall');
    else if (this.route.snapshot.fragment === 'event-reviews') this.openSection('event-reviews');
  }

  async loadEvent(id: string): Promise<void> {
    const loadId = ++this.loadSequence;
    this.loading.set(true);
    this.error.set('');
    try {
      const event = await firstValueFrom(this.eventsApi.eventDetails(id));
      if (loadId !== this.loadSequence) return;
      this.event.set(event);
      await this.loadReviews(id, loadId);
    } catch {
      if (loadId !== this.loadSequence) return;
      this.error.set('No se pudo cargar el evento. Puede que ya no esté disponible.');
    } finally {
      if (loadId === this.loadSequence) this.loading.set(false);
    }
  }

  async loadReviews(eventId: string, loadId = this.loadSequence): Promise<void> {
    this.reviewsLoading.set(true);
    try {
      const reviews = await firstValueFrom(this.eventsApi.eventReviews(eventId));
      if (loadId !== this.loadSequence) return;
      this.reviews.set(reviews);
      const mine = reviews.reviews.find((review) => review.isMine);
      if (mine) {
        this.reviewRating.set(mine.rating);
      }
    } catch {
      if (loadId === this.loadSequence) this.reviews.set(null);
    } finally {
      if (loadId === this.loadSequence) this.reviewsLoading.set(false);
    }
  }

  setRating(value: number): void { this.reviewRating.set(value); }
  setReviewComment(value: string): void { this.reviewComment.set(value); }
  canSubmitReview(): boolean {
    return !!this.reviews()?.canReview && this.reviewRating() >= 1 && this.reviewRating() <= 5 && !this.reviewSubmitting();
  }

  async submitReview(): Promise<void> {
    const event = this.event();
    if (!event || !this.canSubmitReview()) return;
    this.reviewSubmitting.set(true);
    this.reviewError.set('');
    this.reviewNotice.set('');
    try {
      await firstValueFrom(this.eventsApi.submitEventReview(event._id, { rating: this.reviewRating(), comment: this.reviewComment().trim() }));
      this.reviewNotice.set(this.myReview() ? 'Tu reseña se ha actualizado.' : 'Gracias por valorar el evento.');
      this.reviewComment.set('');
      await this.loadReviews(event._id);
    } catch (error) {
      this.reviewError.set(
        error instanceof HttpErrorResponse && typeof error.error?.message === 'string'
          ? error.error.message
          : 'No se pudo guardar tu reseña. Inténtalo de nuevo.',
      );
    } finally {
      this.reviewSubmitting.set(false);
    }
  }

  setReplyDraft(reviewId: string, value: string): void {
    this.replyDrafts.update((drafts) => ({ ...drafts, [reviewId]: value }));
  }

  replyDraft(reviewId: string): string {
    return this.replyDrafts()[reviewId] ?? '';
  }

  canSubmitReply(review: EventReviewItem): boolean {
    return (
      review.canReply &&
      !review.organizerReply &&
      this.replyDraft(review.id).trim().length > 0 &&
      this.replyingId() !== review.id
    );
  }

  async submitReply(review: EventReviewItem): Promise<void> {
    const content = this.replyDraft(review.id).trim();
    const eventId = this.event()?._id;
    if (!content || !eventId) return;
    this.replyingId.set(review.id);
    this.replyError.set('');
    try {
      const updated = await firstValueFrom(
        this.eventsApi.replyEventReview(eventId, review.id, content),
      );
      this.reviews.update((current) => {
        if (!current) return current;
        return {
          ...current,
          reviews: current.reviews.map((item) =>
            item.id === review.id ? { ...item, ...updated } : item,
          ),
        };
      });
      this.setReplyDraft(review.id, '');
    } catch {
      this.replyError.set('No se pudo enviar la respuesta. Inténtalo de nuevo.');
    } finally {
      this.replyingId.set('');
    }
  }

  reviewStars(rating: number): string {
    const rounded = Math.round(rating);
    return '★★★★★'.slice(0, rounded) + '☆☆☆☆☆'.slice(0, 5 - rounded);
  }

  formatReviewDate(value: string | null | undefined): string {
    if (!value) return '';
    return new Date(value).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  openUserInfo(id: string): void {
    if (!this.vm.user()) {
      this.requestGuestAuthentication();
      return;
    }
    this.selectedUserId.set(id);
  }

  contactOrganizer(): void {
    const organizerId = this.organizerId();
    if (!organizerId) return;
    if (!this.vm.user()) {
      this.vm.openAuth('login');
      return;
    }
    void this.router.navigate(['/mensajes'], {
      queryParams: {
        usuario: organizerId,
        origen: `/eventos/detalles/${this.event()?._id ?? ''}`,
      },
    });
  }

  requestGuestAuthentication(): void {
    this.vm.openAuth('register');
  }

  private offerId?: string;
  readonly enrollmentAnswers = signal<Record<string, string | undefined>>({});

  registrationClosed(event: EventDetails | null): boolean {
    if (!event) return false;
    const now = Date.now();
    if (event.registrationOpensAt && now < Date.parse(event.registrationOpensAt)) return true;
    if (event.registrationClosesAt && now > Date.parse(event.registrationClosesAt)) return true;
    return false;
  }

  registrationMessage(event: EventDetails | null): string {
    if (!event) return '';
    const now = Date.now();
    if (event.registrationOpensAt && now < Date.parse(event.registrationOpensAt)) return 'La inscripción aún no está abierta.';
    if (event.registrationClosesAt && now > Date.parse(event.registrationClosesAt)) return 'La inscripción ya está cerrada.';
    return '';
  }

  setEnrollmentAnswer(questionId: string, value: string): void {
    this.enrollmentAnswers.update((current) => ({ ...current, [questionId]: value }));
  }

  requestAttendance(offerId?: string): void {
    this.offerId = offerId;
    if (!this.vm.user()) {
      this.vm.openAuth('login');
      return;
    }
    this.attendanceError.set('');
    this.attendanceNotice.set('');
    const event = this.event();
    if (!event) return;
    if (this.registrationClosed(event)) {
      this.attendanceError.set(this.registrationMessage(event));
      return;
    }
    const initial: Record<string, string> = {};
    for (const q of (event.enrollmentQuestions ?? [])) {
      const id = String((q as any)._id ?? (q as any).id ?? '');
      if (id) initial[id] = '';
    }
    this.enrollmentAnswers.set(initial);
    const groupId = event.group?._id ?? event.groupId;
    const isGroupMember =
      !!groupId && this.vm.interestGroups().some((group) => group._id === groupId);
    const hasQuestions = (event.enrollmentQuestions?.length ?? 0) > 0;
    if (isGroupMember && !hasQuestions) {
      void this.confirmAttendance(false);
      return;
    }
    this.attendanceDialogOpen.set(true);
  }

  async unenroll(): Promise<void> {
    const event = this.event();
    if (!event?.isEnrolled || this.unenrolling()) return;

    this.unenrolling.set(true);
    this.attendanceError.set('');
    this.attendanceNotice.set('');
    const success = await this.vm.unenroll(event);
    if (success) {
      this.event.set({
        ...event,
        isEnrolled: false,
        coorganizerProfiles: event.coorganizerProfiles?.filter(person => person._id !== this.vm.user()?.id),
        enrolledCount: Math.max(0, (event.enrolledCount ?? 0) - 1),
      });
      this.attendanceNotice.set(this.vm.notice());
    } else {
      this.attendanceError.set(this.vm.error() || 'No se pudo cancelar tu asistencia.');
    }
    this.unenrolling.set(false);
  }

  editEvent(event: EventDetails): void {
    this.vm.openEditEvent(event);
  }

  duplicateEvent(event: EventDetails): void {
    this.vm.openDuplicateEvent(event);
  }

  openManagementAction(action: 'cancel' | 'delete'): void {
    this.managementError.set('');
    this.managementAction.set(action);
  }

  async confirmManagementAction(): Promise<void> {
    const event = this.event();
    const action = this.managementAction();
    if (!event || !action || !this.canManageEvent()) return;

    this.managementSubmitting.set(true);
    this.managementError.set('');
    try {
      if (action === 'delete') {
        await firstValueFrom(this.eventsApi.remove(event._id, this.vm.isAdmin));
        this.managementAction.set(null);
        await this.vm.loadEvents();
        void this.router.navigate([this.vm.adminView() ? '/administracion' : this.vm.organizerView() ? '/organizador' : '/eventos']);
        return;
      }

      await firstValueFrom(this.eventsApi.cancel(event._id, this.vm.isAdmin));
      this.event.set({ ...event, status: 'cancelled' });
      this.managementAction.set(null);
      await this.vm.loadEvents();
      this.vm.notice.set('El evento se ha cancelado y seguirá apareciendo con el sello «Cancelado».');
    } catch (error) {
      this.managementError.set(
        error instanceof HttpErrorResponse && typeof error.error?.message === 'string'
          ? error.error.message
          : action === 'delete'
            ? 'No se pudo eliminar el evento. Inténtalo de nuevo.'
            : 'No se pudo cancelar el evento. Inténtalo de nuevo.',
      );
    } finally {
      this.managementSubmitting.set(false);
    }
  }

  async confirmAttendance(joinGroup: boolean): Promise<void> {
    const event = this.event();
    if (!event) return;
    const answers = Object.entries(this.enrollmentAnswers())
      .filter(([, answer]) => !!answer?.trim())
      .map(([questionId, answer]) => ({ questionId, answer: answer!.trim() }));
    const missing = (event.enrollmentQuestions ?? []).find((q) => {
      const id = String((q as any)._id ?? (q as any).id ?? '');
      return q.required && !answers.some((a) => a.questionId === id);
    });
    if (missing) {
      this.attendanceError.set('Responde a las preguntas obligatorias antes de inscribirte.');
      return;
    }
    this.attendanceSubmitting.set(true);
    this.attendanceError.set('');
    this.attendanceNotice.set('');
    const enrolled = await this.vm.enroll(event, joinGroup, this.offerId, answers);
    if (enrolled) {
      this.event.set({
        ...event,
        isEnrolled: true,
        enrolledCount: (event.enrolledCount ?? 0) + 1,
      });
      this.attendanceDialogOpen.set(false);
    } else {
      this.attendanceError.set(this.vm.error() || 'No se pudo confirmar tu asistencia.');
    }
    this.attendanceSubmitting.set(false);
  }
}
