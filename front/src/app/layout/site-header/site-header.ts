import { Component, computed, effect, ElementRef, HostListener, inject, input, output, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { catchError, of, switchMap, timer } from 'rxjs';
import { UiButton } from '../../shared/design-system';
import { AuthService } from '../../core/auth/auth.service';
import { MessagesService } from '../../features/messages/data-access/messages.service';
import type { ChatConversationSummary } from '../../features/messages/models/message.model';
import type { AppUser } from '../../core/auth/auth.service';
import { UserAvatar } from '../../shared/components/user-avatar/user-avatar';

@Component({
  selector: 'app-site-header',
  imports: [UiButton, RouterLink, RouterLinkActive, UserAvatar],
  templateUrl: './site-header.html',
  styleUrl: './site-header.scss',
})
export class SiteHeader {
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly auth = inject(AuthService);
  private readonly messagesApi = inject(MessagesService);
  private readonly router = inject(Router);

  readonly user = input.required<AppUser | null>();
  readonly activeSection = input.required<'events' | 'trips'>();
  readonly adminView = input.required<boolean>();
  readonly organizerView = input.required<boolean>();
  readonly sectionSelected = output<'events' | 'trips'>();
  readonly adminViewToggled = output<void>();
  readonly organizerViewToggled = output<void>();
  readonly loginRequested = output<void>();
  readonly registerRequested = output<void>();
  readonly logoutRequested = output<void>();

  readonly menuOpen = signal(false);
  readonly messagesOpen = signal(false);
  readonly navigationOpen = signal(false);
  readonly inbox = signal<ChatConversationSummary[]>([]);
  readonly inboxError = signal('');
  readonly unreadCount = computed(() => this.inbox().reduce((total, item) => total + item.unreadCount, 0));

  constructor() {
    effect((onCleanup) => {
      if (!this.auth.user()) {
        this.inbox.set([]);
        this.inboxError.set('');
        this.messagesOpen.set(false);
        return;
      }

      const subscription = timer(0, 15_000)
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

  toggleMenu(): void {
    this.menuOpen.update((open) => !open);
    this.closeMessages();
  }

  closeMenu(): void {
    this.menuOpen.set(false);
  }

  toggleMessages(): void {
    this.messagesOpen.update((open) => !open);
    this.closeMenu();
  }

  closeMessages(): void {
    this.messagesOpen.set(false);
  }

  closeNavigationOnLink(event: MouseEvent): void {
    if (event.target instanceof Element && event.target.closest('a')) this.navigationOpen.set(false);
  }

  @HostListener('document:click', ['$event.target'])
  onDocumentClick(target: EventTarget | null): void {
    if (target instanceof Node && !this.host.nativeElement.contains(target)) {
      this.closeMenu();
      this.closeMessages();
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closeMenu();
    this.closeMessages();
  }
}
