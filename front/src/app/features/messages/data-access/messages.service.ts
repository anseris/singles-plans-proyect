import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ChatConversationSummary, ChatMessage, ChatThread } from '../models/message.model';

@Injectable({ providedIn: 'root' })
export class MessagesService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = '/api/messages';

  inbox(): Observable<ChatConversationSummary[]> {
    return this.http.get<ChatConversationSummary[]>(this.baseUrl);
  }

  startConversation(recipientId: string): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${this.baseUrl}/conversations`, { recipientId });
  }

  private threadUrl(id: string): string {
    if (id.startsWith('event-')) {
      return this.baseUrl + '/events/' + encodeURIComponent(id.slice(6));
    }
    return this.baseUrl + '/' + encodeURIComponent(id);
  }

  conversation(id: string): Observable<ChatThread> {
    return this.http.get<ChatThread>(this.threadUrl(id));
  }

  markRead(id: string): Observable<void> {
    return this.http.post<void>(this.threadUrl(id) + '/read', {});
  }

  sendMessage(id: string, content: string): Observable<ChatMessage> {
    return this.http.post<ChatMessage>(this.threadUrl(id), { content });
  }
}
