import type { ChatPlan, PlanOption } from '../models/message.model';
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, map, merge, Observable, of, shareReplay, switchMap, timer } from 'rxjs';
import { UsersService } from '../../account/data-access/users.service';
import { whileVisible } from '../../../core/visible-polling';
import { threadStream } from './thread-stream';
import type { ChatAction, ChatConversationSummary, ChatMessage, ChatThread } from '../models/message.model';

@Injectable({ providedIn: 'root' })
export class MessagesService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = '/api/messages';
  private readonly users = inject(UsersService);
  private current?: { account: string; updates: ReturnType<MessagesService['createUpdates']> };

  private createUpdates() {
    return whileVisible(merge(timer(0, 15000), this.users.followChanges).pipe(
      switchMap(() => this.inbox().pipe(
        map(items => ({ items, error: null })),
        catchError((error: unknown) => of({ items: null, error })),
      )),
    )).pipe(shareReplay({ bufferSize: 1, refCount: true }));
  }

  watchInbox(account: string) {
    if (this.current?.account !== account) this.current = { account, updates: this.createUpdates() };
    return this.current.updates;
  }

  threadUpdates(id: string, token: () => string | null) {
    if (id.startsWith('trip-')) return timer(0, 5000);
    return threadStream(this.threadUrl(id), token);
  }

  openGroup(groupId: string) {
    return this.http.post<{ id: string }>(this.baseUrl + '/groups', { groupId });
  }

  manageGroup(id: string, action: ChatAction, target?: string) {
    return this.http.patch<void>(this.threadUrl(id), { action, target });
  }

  inbox(): Observable<ChatConversationSummary[]> {
    return this.http.get<ChatConversationSummary[]>(this.baseUrl);
  }

  startConversation(recipientId: string): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${this.baseUrl}/conversations`, { recipientId });
  }

  private threadUrl(id: string): string {
    if (id.startsWith('trip-')) return '/api/trips/' + encodeURIComponent(id.slice(5)) + '/chat/thread';
    if (id.startsWith('group-')) {
      return this.baseUrl + '/groups/' + encodeURIComponent(id.slice(6));
    }
    if (id.startsWith('event-')) {
      return this.baseUrl + '/events/' + encodeURIComponent(id.slice(6));
    }
    return this.baseUrl + '/' + encodeURIComponent(id);
  }

  conversation(id: string): Observable<ChatThread> {
    return this.http.get<ChatThread>(this.threadUrl(id));
  }

  react(id: string, messageId: string, emoji: string | null) {
    const url = this.threadUrl(id) + '/messages/' + encodeURIComponent(messageId);
    return this.http.patch<void>(url + '/reaction', { emoji });
  }

  deleteMessage(id: string, messageId: string) {
    return this.http.delete<void>(this.threadUrl(id) + '/messages/' + encodeURIComponent(messageId));
  }

  markRead(id: string): Observable<void> {
    if (id.startsWith('trip-')) return of(undefined);
    return this.http.post<void>(this.threadUrl(id) + '/read', {});
  }

  plans(q: string) {
    return this.http.get<PlanOption[]>(this.baseUrl + '/plans', { params: { q } });
  }

  sendPlan(id: string, plan: ChatPlan, replyTo?: string) {
    return this.http.post<ChatMessage>(this.threadUrl(id), {
      kind: 'plan', planRef: plan.kind + ':' + plan.id, ...(replyTo && { replyTo }),
    });
  }

  sendMessage(id: string, content: string, replyTo?: string): Observable<ChatMessage> {
    return this.http.post<ChatMessage>(this.threadUrl(id), { content, ...(replyTo && { replyTo }) });
  }
}
