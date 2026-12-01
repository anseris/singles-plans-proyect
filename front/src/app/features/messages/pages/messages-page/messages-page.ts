import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, EMPTY, firstValueFrom, of, Subscription, switchMap, timer } from 'rxjs';
import { AuthService } from '../../../../core/auth/auth.service';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { MessagesService } from '../../data-access/messages.service';
import type { ChatConversationSummary, ChatMessage, ChatThread } from '../../models/message.model';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';

@Component({
  selector: 'app-messages-page',
  imports: [DatePipe, FormsModule, RouterLink, UserAvatar],
  templateUrl: './messages-page.html',
  styleUrl: './messages-page.scss',
})
export class MessagesPage {
  private readonly auth = inject(AuthService);
  private readonly vm = inject(SinglesPlansFacade);
  private readonly messagesApi = inject(MessagesService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private threadSubscription?: Subscription;
  private openingRecipient = '';

  readonly currentUser = this.auth.user;
  readonly conversations = signal<ChatConversationSummary[]>([]);
  readonly selectedId = signal('');
  readonly activeThread = signal<ChatThread | null>(null);
  readonly draft = signal('');
  readonly inboxLoading = signal(true);
  readonly inboxError = signal('');
  readonly threadLoading = signal(false);
  readonly threadError = signal('');
  readonly sending = signal(false);
  readonly unreadCount = computed(() =>
    this.conversations().reduce((total, conversation) => total + conversation.unreadCount, 0),
  );

  constructor() {
    effect((onCleanup) => {
      if (!this.currentUser()) {
        this.conversations.set([]);
        this.activeThread.set(null);
        this.selectedId.set('');
        this.inboxLoading.set(false);
        this.threadSubscription?.unsubscribe();
        return;
      }

      this.inboxLoading.set(true);
      const currentParams = this.route.snapshot.queryParamMap;
      const recipientId = currentParams.get('usuario');
      const conversationId = currentParams.get('conversacion');
      if (recipientId) void this.openForRecipient(recipientId);
      else if (conversationId) this.loadThread(conversationId);

      const subscription = timer(0, 15_000)
        .pipe(
          takeUntilDestroyed(this.destroyRef),
          switchMap(() =>
            this.messagesApi.inbox().pipe(
              catchError((error: unknown) => {
                this.inboxError.set(this.errorMessage(error, 'No se pudieron cargar las conversaciones.'));
                this.inboxLoading.set(false);
                return of(null);
              }),
            ),
          ),
        )
        .subscribe((conversations) => {
          if (!conversations) return;
          this.conversations.set(conversations);
          this.inboxLoading.set(false);
          this.inboxError.set('');
        });
      onCleanup(() => subscription.unsubscribe());
    });

    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.origin = params.get('origen') || '/eventos';
      const recipientId = params.get('usuario');
      const conversationId = params.get('conversacion');
      if (recipientId) {
        void this.openForRecipient(recipientId);
      } else if (conversationId) {
        this.loadThread(conversationId);
      } else {
        this.clearThread();
      }
    });
  }

  openLogin(): void {
    this.vm.openAuth('login');
  }

  origin = '';

  closeChat(): void {
    void this.router.navigateByUrl(this.origin || '/eventos');
  }

  selectConversation(id: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { conversacion: id, usuario: null },
      queryParamsHandling: 'merge',
    });
  }

  async sendMessage(): Promise<void> {
    const thread = this.activeThread();
    const content = this.draft().trim();
    if (!thread?.canSend || !content || this.sending()) return;

    this.sending.set(true);
    this.threadError.set('');
    try {
      const message = await firstValueFrom(this.messagesApi.sendMessage(thread.id, content));
      this.activeThread.update((current) =>
        current ? { ...current, messages: [...current.messages, message] } : current,
      );
      this.draft.set('');
      await this.refreshInbox();
    } catch (error) {
      this.threadError.set(this.errorMessage(error, 'No se pudo enviar el mensaje.'));
    } finally {
      this.sending.set(false);
    }
  }

  isOwnMessage(message: ChatMessage): boolean {
    return message.senderId === this.currentUser()?.id;
  }

  private async openForRecipient(recipientId: string): Promise<void> {
    if (!this.currentUser()) {
      this.threadError.set('Inicia sesión para comenzar una conversación.');
      return;
    }
    if (this.openingRecipient === recipientId) return;

    this.openingRecipient = recipientId;
    this.threadError.set('');
    try {
      const { id } = await firstValueFrom(this.messagesApi.startConversation(recipientId));
      await this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { conversacion: id, usuario: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    } catch (error) {
      this.threadError.set(this.errorMessage(error, 'No se pudo abrir la conversación.'));
    } finally {
      this.openingRecipient = '';
    }
  }

  private loadThread(id: string): void {
    if (this.selectedId() === id && this.threadSubscription) return;

    this.threadSubscription?.unsubscribe();
    this.selectedId.set(id);
    this.activeThread.set(null);
    this.threadLoading.set(true);
    this.threadError.set('');
    this.threadSubscription = timer(0, 15_000)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        switchMap(() =>
          this.messagesApi.markRead(id).pipe(
            switchMap(() => this.messagesApi.conversation(id)),
            catchError((error: unknown) => {
              if (this.selectedId() === id) {
                this.threadError.set(this.errorMessage(error, 'No se pudo cargar esta conversación.'));
                this.threadLoading.set(false);
              }
              return EMPTY;
            }),
          ),
        ),
      )
      .subscribe((thread) => {
        if (this.selectedId() !== id) return;
        this.activeThread.set(thread);
        this.threadLoading.set(false);
        this.threadError.set('');
        this.conversations.update((current) =>
          current.map((conversation) =>
            conversation.id === id
              ? { ...conversation, unreadCount: 0 }
              : conversation,
          ),
        );
      });
  }

  private clearThread(): void {
    this.threadSubscription?.unsubscribe();
    this.threadSubscription = undefined;
    this.selectedId.set('');
    this.activeThread.set(null);
    this.threadLoading.set(false);
    this.threadError.set('');
  }

  private async refreshInbox(): Promise<void> {
    try {
      this.conversations.set(await firstValueFrom(this.messagesApi.inbox()));
      this.inboxError.set('');
    } catch (error) {
      this.inboxError.set(this.errorMessage(error, 'No se pudieron actualizar las conversaciones.'));
    }
  }

  private errorMessage(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse && typeof error.error?.message === 'string') {
      return error.error.message;
    }
    return fallback;
  }
}
