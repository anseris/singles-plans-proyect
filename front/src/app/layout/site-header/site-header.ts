import { UsersService } from '../../features/account/data-access/users.service';
import { afterRenderEffect, Component, computed, effect, ElementRef, HostListener, inject, input, output, signal } from '@angular/core';
import { AdminNotifications } from '../../features/admin/data-access/admin-notifications.service';
import { adminSections } from '../../features/admin/models/admin-navigation';
import { followViews } from '../../features/account/models/follow.model';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { catchError, merge, of, switchMap, timer } from 'rxjs';
import { UiButton } from '../../shared/design-system';
import { AuthService } from '../../core/auth/auth.service';
import { MessagesService } from '../../features/messages/data-access/messages.service';
import type { ChatConversationSummary } from '../../features/messages/models/message.model';
import type { AppUser } from '../../core/auth/auth.service';
import { UserAvatar } from '../../shared/components/user-avatar/user-avatar';

@Component({
  selector: 'app-site-header',
  imports: [NgTemplateOutlet, UiButton, RouterLink, RouterLinkActive, UserAvatar],
  templateUrl: './site-header.html',
  styleUrl: './site-header.scss',
})
export class SiteHeader {
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly auth = inject(AuthService);
  private readonly users = inject(UsersService);
  private readonly messagesApi = inject(MessagesService);
  private readonly router = inject(Router);

  readonly user = input.required<AppUser | null>();
  readonly activeSection = input.required<'events' | 'trips'>();
  readonly adminView = input.required<boolean>();
  readonly organizerView = input.required<boolean>();
  readonly sectionSelected = output<'events' | 'trips'>();
  readonly adminSections = adminSections;
  readonly followViews = followViews;
  readonly notificationsRequested = output<void>();
  readonly eventShortcuts = [
    { url: '/eventos', icon: 'calendar', label: 'Eventos' },
    { url: '/grupos/todos', icon: 'communities', label: 'Grupos' },
    { url: '/cuenta/agenda', icon: 'agenda', label: 'Mi agenda' },
  ];
  readonly tripShortcuts = [
    { url: '/viajes', icon: 'send', label: 'Viajes' },
    { url: '/cuenta/reservas', icon: 'ticket', label: 'Mis reservas' },
  ];
  readonly navigationOpen = signal(false);
  readonly loginRequested = output<void>();
  readonly registerRequested = output<void>();
  readonly logoutRequested = output<void>();

  readonly menuOpen = signal<'header' | 'rail' | null>(null);
  readonly messagesOpen = signal(false);
  readonly inbox = signal<ChatConversationSummary[]>([]);
  readonly inboxError = signal('');
  private readonly notifications = inject(AdminNotifications);
  readonly membershipCount = input(0);
  readonly pendingReviews = input(0);
  readonly notificationCount = computed(() =>
    this.isAdmin ? (this.notifications.total() ?? 0) : this.pendingReviews(),
  );
  readonly notificationLabel = computed(() => {
    const total = this.notificationCount();
    if (!total) return 'Notificaciones';
    return total === 1 ? 'Notificaciones, 1 pendiente' : 'Notificaciones, ' + total + ' pendientes';
  });
  readonly unreadCount = computed(() => this.inbox().reduce((total, item) => total + item.unreadCount, 0));

  constructor() {
    afterRenderEffect((onCleanup) => {
      if (typeof ResizeObserver === 'undefined') return;
      const root = document.documentElement;
      const observer = new ResizeObserver(() => {
        root.style.setProperty('--shell-height', this.host.nativeElement.offsetHeight + 'px');
      });
      observer.observe(this.host.nativeElement);
      onCleanup(() => {
        observer.disconnect();
        root.style.removeProperty('--shell-height');
      });
    });
    afterRenderEffect(() => {
      if (this.navigationOpen()) {
        this.host.nativeElement.querySelector<HTMLElement>('.close-nav')?.focus({ preventScroll: true });
      }
    });
    effect((onCleanup) => {
      if (this.user()?.role === 'admin') onCleanup(this.notifications.watch());
    });

    effect((onCleanup) => {
      if (!this.auth.user()) {
        this.inbox.set([]);
        this.inboxError.set('');
        this.messagesOpen.set(false);
        return;
      }

      const subscription = merge(timer(0, 15_000), this.users.followChanges)
        .pipe(
          switchMap(() =>
            this.messagesApi.inbox().pipe(
              catchError(() => {
                this.inboxError.set('No se pudieron cargar los mensajes.');
                return of(null);
              }),
            ),
          ),
        )
        .subscribe((conversations) => {
          if (conversations) {
            this.inbox.set(conversations);
            this.inboxError.set('');
          }
        });
      onCleanup(() => subscription.unsubscribe());
    });
  }

  get isAdmin(): boolean {
    return this.user()?.role === 'admin';
  }

  messageLink(conversationId?: string): { route: string; queryParams: Record<string, string> } {
    return {
      route: '/mensajes',
      queryParams: conversationId
        ? { conversacion: conversationId, origen: this.router.url }
        : { origen: this.router.url },
    };
  }

  toggleMenu(origin: 'header' | 'rail'): void {
    this.navigationOpen.set(false);
    this.menuOpen.update((open) => open === origin ? null : origin);
    this.closeMessages();
  }

  closeMenu(): void {
    this.menuOpen.set(null);
  }

  toggleMessages(): void {
    this.navigationOpen.set(false);
    this.messagesOpen.update((open) => !open);
    this.closeMenu();
  }

  closeMessages(): void {
    this.messagesOpen.set(false);
  }

  @HostListener('document:click', ['$event.target'])
  onDocumentClick(target: EventTarget | null): void {
    if (target instanceof Node && !this.host.nativeElement.contains(target)) {
      this.onEscape();
    }
  }

  @HostListener('document:keydown.escape')
  dismissPanel(): void {
    const trigger = this.host.nativeElement.querySelector<HTMLElement>(
      'button[aria-expanded="true"]',
    );
    this.onEscape();
    trigger?.focus({ preventScroll: true });
  }

  @HostListener('document:focusin', ['$event.target'])
  onFocusChange(target: EventTarget | null): void {
    if (!(target instanceof Element)) return;
    if (this.navigationOpen() && !target.closest('#member-nav, .nav-toggle')) {
      this.navigationOpen.set(false);
    }
    if (!target.closest('.messages-inbox')) this.closeMessages();
    if (!target.closest('.user-menu')) this.closeMenu();
  }

  onEscape(): void {
    this.navigationOpen.set(false);
    this.closeMenu();
    this.closeMessages();
  }
}
