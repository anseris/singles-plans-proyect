import { DatePipe } from '@angular/common';
import { Component, HostListener, OnInit, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterOutlet } from '@angular/router';
import { firstValueFrom } from 'rxjs';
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
    FormsModule,
    DatePipe,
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
  private readonly eventsApi = inject(EventsService);
  private readonly router = inject(Router);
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

  async ngOnInit(): Promise<void> {
    await this.vm.initialize();
    await this.loadPendingReviews();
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
    if (this.vm.user()) await this.loadPendingReviews();
  }

  async requestPasswordReset(): Promise<void> {
    await this.vm.requestPasswordReset();
    if (this.vm.error() || !this.vm.dialogOpen()) this.captcha()?.reset();
  }

  private async loadPendingReviews(): Promise<void> {
    const user = this.vm.user();
    if (!user) return;
    this.attendance.load(user.id);
    try {
      const dismissed = this.readDismissed(user.id);
      const items = (await firstValueFrom(this.eventsApi.pendingReviews())).filter(
        (event) => !dismissed.has(event._id),
      );
      this.pendingReviewEvents.set(items);
      this.reviewListOpen.set(items.length > 0);
    } catch {
      // No bloqueamos la app si falla.
    }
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
