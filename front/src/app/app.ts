import { HttpErrorResponse } from '@angular/common/http';
import { UsersService } from './features/account/data-access/users.service';
import { Welcome } from './features/account/components/welcome/welcome';
import { RichText } from './shared/components/rich-text/rich-text';
import { CurrencyPipe, DatePipe, NgTemplateOutlet } from '@angular/common';
import { NotificationChanges } from './features/account/data-access/notification-settings.service';
import { groupNotices } from './features/account/models/notice-group';
import { TripsService, type PaymentNotice } from './features/trips/data-access/trips.service';
import { Component, HostListener, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterOutlet } from '@angular/router';
import { firstValueFrom, merge } from 'rxjs';
import { UiButton, UiCheckbox, UiDialog, UiInputText, UiPassword } from './shared/design-system';
import { SiteHeader } from './layout/site-header/site-header';
import { SinglesPlansFacade } from './core/application/singles-plans.facade';
import { SiteFooter } from './shared/components/site-footer/site-footer';
import { TurnstileWidget } from './shared/components/turnstile-widget/turnstile-widget';
import { EventsService } from './features/events/data-access/events.service';
import { AttendanceConfirmationService } from './features/events/data-access/attendance-confirmation.service';
import type { EventItem } from './features/events/models/event.model';

@Component({
  selector: 'app-root',
  imports: [
    Welcome,
    FormsModule,
    RichText,
    DatePipe,
    CurrencyPipe,
    NgTemplateOutlet,
    RouterOutlet,
    SiteHeader,
    SiteFooter,
    TurnstileWidget,
    UiButton,
    UiCheckbox,
    UiDialog,
    UiInputText,
    UiPassword,
  ],
  templateUrl: './app.html',
  host: { '[class.with-sidebar]': '!!vm.user()' },
  styleUrl: './app.scss'
})
export class App implements OnInit {
  readonly vm = inject(SinglesPlansFacade);
  readonly dismissedWelcome = signal('');
  readonly welcomeCatalog = computed(() => this.vm.availableGroupInterests().map(item => item.name));
  readonly welcomeAccount = computed(() => {
    const user = this.vm.user();
    return user?.welcomePending && !user.deactivatedAt && user.id !== this.dismissedWelcome()
      && this.vm.initialized() && !this.vm.dialogOpen() && !this.vm.authSubmitting()
      && !this.reviewListOpen() && !this.reviewPromptOpen() && !this.selected() ? user.id : '';
  });
  private readonly eventsApi = inject(EventsService);
  private readonly router = inject(Router);
  private readonly trips = inject(TripsService);
  private readonly users = inject(UsersService);
  private readonly notificationChanges = inject(NotificationChanges);
  readonly deciding = signal(false);
  readonly notices = signal<PaymentNotice[]>([]);
  readonly noticeGroups = computed(() => groupNotices(this.notices()));
  readonly unread = computed(() => this.notices().filter(n => !n.read).length);
  readonly selected = signal<PaymentNotice | null>(null);
  readonly receiptView = signal<'summary' | 'details' | 'cancel' | 'cancelled'>('summary');
  readonly receiptError = signal('');
  readonly noticesFailed = signal(false);
  readonly cancelling = signal(false);

  openNotice(notice: PaymentNotice): void {
    this.reviewListOpen.set(false);
    this.selected.set(notice);
    this.receiptView.set('summary');
    this.receiptError.set('');
    if (notice.coorganizerInvite || notice.followRequest || notice.waitlist) return;
    this.notices.update(items => items.filter(item => item.id !== notice.id));
    if (notice.read) return;
    this.trips.receiptAction(notice.id, 'read').subscribe({
      error: () => this.receiptError.set('No se pudo marcar la notificación como leída.'),
    });
  }

  async decideInvitation(notice: PaymentNotice, accept: boolean): Promise<void> {
    if (this.deciding() || !notice.coorganizerInvite || !notice.eventId) return;
    this.deciding.set(true);
    this.receiptError.set('');
    try {
      await firstValueFrom(this.eventsApi.decideInvitation(notice.eventId, notice.id, accept));
      this.notices.update(items => items.filter(item => item.id !== notice.id));
      if (this.selected() === notice) {
        this.closeNotice();
        if (accept) await this.router.navigate(['/eventos/detalles', notice.eventId, 'asistentes']);
      }
    } catch (error) {
      if (this.selected() === notice) {
        this.receiptError.set(error instanceof HttpErrorResponse && error.status === 409
          ? error.error.message : 'No se pudo responder. Comprueba si la invitación sigue pendiente.');
      }
    } finally {
      this.deciding.set(false);
    }
  }

  async decideFollow(notice: PaymentNotice, action: 'accept' | 'deny'): Promise<void> {
    if (this.deciding() || !notice.followRequest) return;
    this.deciding.set(true);
    this.receiptError.set('');
    try {
      await firstValueFrom(this.users.decideFollow(notice.id, action));
      this.notices.update(items => items.filter(item => item.id !== notice.id));
      if (this.selected() === notice) this.closeNotice();
    } catch {
      if (this.selected() === notice) {
        this.receiptError.set('No se pudo resolver la solicitud. Comprueba si sigue pendiente.');
      }
    } finally {
      this.deciding.set(false);
    }
  }

  openReservation(id: string): void {
    this.closeNotice();
    void this.router.navigate(['/cuenta/reservas', id]);
  }

  openSupport(id: string): void {
    this.closeNotice();
    void this.router.navigate(['/ayuda'], { queryParams: { incidencia: id } });
  }

  openWall(notice: PaymentNotice): void {
    const id = notice.eventId ?? notice.tripId;
    if (!notice.wallPost || !id) return;
    this.closeNotice();
    const path = notice.eventId ? '/eventos/detalles' : '/viajes/detalles';
    void this.router.navigate([path, id, 'muro'], { queryParams: { aviso: notice.id } });
  }

  viewFollowedTrip(id: string): void {
    this.closeNotice();
    void this.router.navigate(['/viajes/detalles', id]);
  }

  closeNotice(): void {
    this.selected.set(null);
    this.receiptError.set('');
  }

  async cancelBooking(notice: PaymentNotice): Promise<void> {
    if (this.cancelling()) return;
    this.cancelling.set(true);
    this.receiptError.set('');
    try {
      await firstValueFrom(this.trips.receiptAction(notice.id, 'cancel'));
      this.notices.update(items => items.filter(item => item.id !== notice.id));
      if (this.selected() === notice) this.receiptView.set('cancelled');
    } catch {
      this.receiptError.set('No se pudo cancelar la reserva. Comprueba su estado.');
    } finally {
      this.cancelling.set(false);
    }
  }

  viewPaidEvent(id: string): void {
    this.closeNotice();
    void this.router.navigate(['/eventos/detalles', id]);
  }
  readonly showBackToTop = signal(false);
  private readonly captcha = viewChild(TurnstileWidget);

  readonly pendingReviewEvents = signal<EventItem[]>([]);
  readonly reviewPromptOpen = signal(false);
  readonly reviewPromptRating = signal(0);
  readonly reviewPromptHover = signal(0);
  readonly reviewPromptComment = signal('');
  readonly reviewPromptSubmitting = signal(false);
  readonly reviewPromptError = signal('');
  readonly reviewListOpen = signal(false);
  readonly attendance = inject(AttendanceConfirmationService);

  confirmAttended(id: string): void {
    this.attendance.confirm(id);
  }
  readonly currentReviewPromptEvent = signal<EventItem | null>(null);

  private readonly sessionUserId = computed(() => this.vm.user()?.id);

  constructor() {
    effect((onCleanup) => {
      this.notices.set([]);
      this.noticesFailed.set(false);
      this.selected.set(null);
      if (!this.sessionUserId()) return;
      const refresh = () => this.trips.receipts().subscribe({
        next: items => {
          this.notices.set(items.filter(item => !item.read));
          this.noticesFailed.set(false);
        },
        error: () => this.noticesFailed.set(true),
      });
      let request = refresh();
      const changes = merge(this.trips.changes, this.users.followChanges, this.notificationChanges).subscribe(() => {
        request.unsubscribe();
        request = refresh();
      });
      const timer = setInterval(() => {
        request.unsubscribe();
        request = refresh();
      }, 30000);
      onCleanup(() => {
        changes.unsubscribe();
        clearInterval(timer);
        request.unsubscribe();
      });
    });
    effect((onCleanup) => {
      const userId = this.sessionUserId();
      this.pendingReviewEvents.set([]);
      this.reviewListOpen.set(false);
      this.closeReviewPrompt();
      if (!userId) return;
      this.attendance.load(userId);
      const refresh = (initial = false) => this.eventsApi.pendingReviews().subscribe({
        next: (events) => {
          const dismissed = this.readDismissed(userId);
          const items = events.filter((event) => !dismissed.has(event._id));
          this.pendingReviewEvents.set(items);
          if (initial && items.length) this.reviewListOpen.set(true);
        },
        error: () => this.pendingReviewEvents.set([]),
      });
      let subscription = refresh(true);
      const update = () => {
        subscription.unsubscribe();
        subscription = refresh();
      };
      const changes = this.notificationChanges.subscribe(update);
      const timer = setInterval(update, 60000);
      onCleanup(() => {
        clearInterval(timer);
        changes.unsubscribe();
        subscription.unsubscribe();
      });
    });
  }

  async ngOnInit(): Promise<void> {
    await this.vm.initialize();
  }

  @HostListener('window:scroll')
  updateBackToTopVisibility(): void {
    this.showBackToTop.set(window.scrollY > 360);
  }

  scrollToTop(): void {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async submitAuth(): Promise<void> {
    await this.vm.submitAuth();
    if (this.vm.error() || !this.vm.dialogOpen()) this.captcha()?.reset();
  }

  async requestPasswordReset(): Promise<void> {
    await this.vm.requestPasswordReset();
    if (this.vm.error() || !this.vm.dialogOpen()) this.captcha()?.reset();
  }

  private dismissedKey(userId: string): string {
    return `review-prompt-dismissed:${userId}`;
  }

  private readDismissed(userId: string): Set<string> {
    try {
      return new Set<string>(JSON.parse(localStorage.getItem(this.dismissedKey(userId)) ?? '[]'));
    } catch {
      return new Set<string>();
    }
  }

  private saveDismissed(ids: string[]): void {
    const user = this.vm.user();
    if (!user || ids.length === 0) return;
    const dismissed = this.readDismissed(user.id);
    ids.forEach((id) => dismissed.add(id));
    try {
      localStorage.setItem(this.dismissedKey(user.id), JSON.stringify([...dismissed]));
    } catch {
      // Almacenamiento no disponible.
    }
  }

  private removePending(id: string): void {
    this.pendingReviewEvents.update((items) => items.filter((event) => event._id !== id));
    if (this.pendingReviewEvents().length === 0) this.reviewListOpen.set(false);
  }

  rateFromList(event: EventItem): void {
    this.currentReviewPromptEvent.set(event);
    this.reviewPromptRating.set(0);
    this.reviewPromptHover.set(0);
    this.reviewPromptComment.set('');
    this.reviewPromptError.set('');
    this.reviewListOpen.set(false);
    this.reviewPromptOpen.set(true);
  }

  dismissReviewEvent(event: EventItem): void {
    this.saveDismissed([event._id]);
    this.removePending(event._id);
  }

  dismissAllReviews(): void {
    this.saveDismissed(this.pendingReviewEvents().map((event) => event._id));
    this.pendingReviewEvents.set([]);
    this.reviewListOpen.set(false);
  }

  closeReviewPrompt(): void {
    this.reviewPromptOpen.set(false);
    this.currentReviewPromptEvent.set(null);
  }

  backToReviewList(): void {
    this.closeReviewPrompt();
    this.reviewListOpen.set(this.pendingReviewEvents().length > 0);
  }

  async submitReviewPrompt(): Promise<void> {
    const event = this.currentReviewPromptEvent();
    if (!event || this.reviewPromptRating() < 1 || this.reviewPromptSubmitting()) return;
    this.reviewPromptSubmitting.set(true);
    this.reviewPromptError.set('');
    try {
      await firstValueFrom(this.eventsApi.submitEventReview(event._id, {
        rating: this.reviewPromptRating(),
        comment: this.reviewPromptComment().trim(),
      }));
      this.removePending(event._id);
      this.backToReviewList();
    } catch (error: any) {
      this.reviewPromptError.set(error?.error?.message ?? 'No se pudo guardar la reseña. Inténtalo de nuevo.');
    } finally {
      this.reviewPromptSubmitting.set(false);
    }
  }
  goToReviewEvent(): void {
    const event = this.currentReviewPromptEvent();
    if (!event) return;
    this.closeReviewPrompt();
    void this.router.navigate(['/eventos/detalles', event._id]);
  }
}
