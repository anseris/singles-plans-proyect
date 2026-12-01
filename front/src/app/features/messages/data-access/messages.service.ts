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

  conversation(id: string): Observable<ChatThread> {
    return this.http.get<ChatThread>(`${this.baseUrl}/${encodeURIComponent(id)}`);
  }

  markRead(id: string): Observable<void> {
    return this.http.post<void>(`${this.baseUrl}/${encodeURIComponent(id)}/read`, {});
  }

  sendMessage(id: string, content: string): Observable<ChatMessage> {
    return this.http.post<ChatMessage>(`${this.baseUrl}/${encodeURIComponent(id)}`, { content });
  }
}
