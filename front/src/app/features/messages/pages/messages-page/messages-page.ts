import { UserInfo } from '../../../../shared/components/user-info/user-info';
import { UsersService } from '../../../account/data-access/users.service';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, EMPTY, firstValueFrom, merge, of, Subject, Subscription, switchMap, timer } from 'rxjs';
import { AuthService } from '../../../../core/auth/auth.service';
import { SinglesPlansFacade } from '../../../../core/application/singles-plans.facade';
import { PlanMessage } from '../../components/plan-message';
import { PlanPicker } from '../../components/plan-picker';
import type { ChatPlan } from '../../models/message.model';
import { MessagesService } from '../../data-access/messages.service';
import type { ChatAction, ChatConversationSummary, ChatMessage, ChatThread } from '../../models/message.model';
import { UserAvatar } from '../../../../shared/components/user-avatar/user-avatar';

@Component({
  selector: 'app-messages-page',
  imports: [DatePipe, FormsModule, RouterLink, UserAvatar, UserInfo, PlanMessage, PlanPicker],
  templateUrl: './messages-page.html',
  styleUrl: './messages-page.scss',
  host: {
    '(document:click)': 'menuId.set("")',
    '(document:keydown.escape)': 'closeOptions()',
    '(window:resize)': 'menuId.set("")',
    '(window:scroll)': 'menuId.set("")',
  },
})
export class MessagesPage {
  readonly roleNames = {
    owner: 'Creador', member: 'Miembro', invited: 'Invitación pendiente',
  };
  private readonly reloadGroup = new Subject<void>();
  readonly managing = signal(false);
  readonly actionError = signal('');
  readonly profileId = signal('');
  private readonly users = inject(UsersService);
  private readonly auth = inject(AuthService);
  private readonly vm = inject(SinglesPlansFacade);
  private readonly messagesApi = inject(MessagesService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private threadSubscription?: Subscription;
  private openingRecipient = '';

  readonly currentUser = this.auth.user;
  private readonly accountId = computed(() => this.currentUser()?.id);
  readonly conversations = signal<ChatConversationSummary[]>([]);
  readonly invitations = computed(() => this.conversations().filter(c => c.invited));
  readonly chats = computed(() => this.conversations().filter(c => !c.invited));
  readonly eventOnly = signal(false);
  readonly selectedId = signal('');
  readonly activeThread = signal<ChatThread | null>(null);
  readonly draft = signal('');
  readonly menuId = signal('');
  readonly confirmingDelete = signal(false);
  readonly menuPosition = signal({ left: 0, top: 0 });
  readonly emojis = ['👍', '❤️', '😂', '😮', '😢', '👏'];
  private trigger?: HTMLButtonElement;

  toggleOptions(event: MouseEvent, id: string) {
    event.stopPropagation();
    if (this.menuId() === id) return this.closeOptions();
    this.trigger = event.currentTarget as HTMLButtonElement;
    const rect = this.trigger.getBoundingClientRect();
    const width = 248;
    const left = rect.right + width + 16 <= window.innerWidth
      ? rect.right + 6 : Math.max(8, rect.left - width - 6);
    this.menuPosition.set({ left, top: Math.max(8, Math.min(rect.top, window.innerHeight - 222)) });
    this.confirmingDelete.set(false);
    this.menuId.set(id);
  }

  closeOptions() {
    if (this.menuId()) this.trigger?.focus({ preventScroll: true });
    this.menuId.set('');
  }

  myReaction(message: ChatMessage) {
    return message.reactions?.find(reaction => reaction.mine)?.emoji;
  }

  async updateMessage(message: ChatMessage, emoji?: string) {
    const thread = this.activeThread();
    if (!thread || this.managing()) return;
    const account = this.accountId();
    this.closeOptions();
    this.actionError.set('');
    this.managing.set(true);
    try {
      if (emoji) {
        await firstValueFrom(this.messagesApi.react(
          thread.id, message.id, this.myReaction(message) === emoji ? null : emoji,
        ));
      } else {
        await firstValueFrom(this.messagesApi.deleteMessage(thread.id, message.id));
      }
      if (this.accountId() !== account || this.selectedId() !== thread.id) return;
      if (!emoji && this.replyId() === message.id) this.replyId.set('');
      this.reloadGroup.next();
      if (!emoji && !this.eventOnly()) await this.refreshInbox();
    } catch (error) {
      if (this.accountId() === account && this.selectedId() === thread.id) {
        this.actionError.set(this.errorMessage(error, 'No se pudo actualizar el mensaje.'));
      }
    } finally {
      this.managing.set(false);
    }
  }
  readonly replyId = signal('');
  readonly replying = computed(() => {
    const id = this.replyId();
    return id ? this.activeThread()?.messages.find(message => message.id === id) : undefined;
  });

  replyTo(id: string) {
    this.replyId.set(id);
    this.menuId.set('');
    document.getElementById('message-draft')?.focus();
  }
  readonly inboxLoading = signal(true);
  readonly inboxError = signal('');
  readonly threadLoading = signal(false);
  readonly threadError = signal('');
  readonly sending = signal(false);
  readonly unreadCount = computed(() =>
    this.conversations().reduce((total, conversation) => total + conversation.unreadCount, 0),
  );

  constructor() {
    effect(() => {
      const account = this.accountId();
      this.clearThread();
      this.conversations.set([]);
      this.inboxError.set('');
      if (!account) {
        this.inboxLoading.set(false);
        return;
      }

      const currentParams = this.route.snapshot.queryParamMap;
      const recipientId = currentParams.get('usuario');
      const conversationId = currentParams.get('conversacion');
      if (recipientId) untracked(() => void this.openForRecipient(recipientId));
      else if (conversationId) untracked(() => this.loadThread(conversationId));

    });

    effect((onCleanup) => {
      if (!this.accountId() || this.eventOnly()) {
        this.conversations.set([]);
        this.inboxLoading.set(false);
        return;
      }
      this.inboxLoading.set(true);
      const subscription = merge(timer(0, 15_000), this.users.followChanges)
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
      this.eventOnly.set(
        !recipientId && !!conversationId?.startsWith('event-') &&
        this.origin === '/eventos/detalles/' + conversationId.slice(6),
      );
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

  async manage(id: string, action: ChatAction, target?: string): Promise<void> {
    if (this.managing()) return;
    const account = this.accountId();
    this.managing.set(true);
    this.actionError.set('');
    try {
      await firstValueFrom(this.messagesApi.manageGroup(id, action, target));
      if (account !== this.accountId()) return;
      if (action === 'accept' || action === 'decline') {
        this.conversations.update(items => items.filter(item => item.id !== id));
        if (action === 'accept') this.selectConversation(id);
        await this.refreshInbox();
      } else if (this.selectedId() === id) {
        this.reloadGroup.next();
      }
    } catch (error) {
      if (account !== this.accountId()) return;
      this.actionError.set(this.errorMessage(error, 'No se pudo actualizar el chat.'));
    } finally {
      this.managing.set(false);
    }
  }

  async sendMessage(plan?: ChatPlan, picker?: PlanPicker): Promise<void> {
    const account = this.accountId();
    const thread = this.activeThread();
    const content = this.draft().trim();
    if (!thread?.canSend || (!plan && !content) || this.sending()) return;

    this.sending.set(true);
    this.threadError.set('');
    try {
      const message = await firstValueFrom(
        plan ? this.messagesApi.sendPlan(thread.id, plan, this.replying()?.id)
          : this.messagesApi.sendMessage(thread.id, content, this.replying()?.id),
      );
      if (this.accountId() !== account || this.activeThread()?.id !== thread.id) return;
      this.activeThread.update((current) =>
        current && !current.messages.some(item => item.id === message.id)
          ? { ...current, messages: [...current.messages, message] } : current,
      );
      if (plan) picker?.close();
      else this.draft.set('');
      this.replyId.set('');
      if (!this.eventOnly()) await this.refreshInbox();
    } catch (error) {
      if (this.accountId() !== account || this.selectedId() !== thread.id) return;
      this.handleAccessLoss(thread.id, error);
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

  private handleAccessLoss(id: string, error: unknown) {
    if ((!id.startsWith('event-') && !id.startsWith('group-')) || !(error instanceof HttpErrorResponse) ||
        ![401, 403, 404].includes(error.status)) return;
    this.activeThread.set(null);
    this.replyId.set('');
    this.menuId.set('');
    this.profileId.set('');
    this.draft.set('');
    this.conversations.update(items => items.filter(item => item.id !== id));
  }

  private loadThread(id: string): void {
    if (!this.currentUser() || (this.selectedId() === id && this.threadSubscription && !this.threadSubscription.closed)) return;
    this.replyId.set('');
    this.menuId.set('');
    this.draft.set('');
    this.profileId.set('');

    this.threadSubscription?.unsubscribe();
    this.selectedId.set(id);
    this.activeThread.set(null);
    this.threadLoading.set(true);
    this.threadError.set('');
    this.threadSubscription = merge(timer(0, 15_000), this.users.followChanges, this.reloadGroup)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        switchMap(() =>
          this.messagesApi.markRead(id).pipe(
            switchMap(() => this.messagesApi.conversation(id)),
            catchError((error: unknown) => {
              if (this.selectedId() === id) {
                this.handleAccessLoss(id, error);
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
    this.replyId.set('');
    this.menuId.set('');
    this.actionError.set('');
    this.threadSubscription?.unsubscribe();
    this.threadSubscription = undefined;
    this.draft.set('');
    this.profileId.set('');
    this.selectedId.set('');
    this.activeThread.set(null);
    this.threadLoading.set(false);
    this.threadError.set('');
  }

  private async refreshInbox(): Promise<void> {
    const account = this.accountId();
    try {
      const items = await firstValueFrom(this.messagesApi.inbox());
      if (account !== this.accountId() || this.eventOnly()) return;
      this.conversations.set(items);
      this.inboxError.set('');
    } catch (error) {
      if (account !== this.accountId()) return;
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
