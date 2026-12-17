export interface ChatUser {
  id: string;
  name: string;
  avatarUrl: string;
}

export type ChatMessageKind =
  | 'user'
  | 'event-cancelled'
  | 'event-reactivated'
  | 'event-deleted'
  | 'block-notice'
  | 'event-review'
  | 'event-review-reply';

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName?: string;
  content: string;
  kind?: ChatMessageKind;
  eventId?: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface ChatConversationSummary {
  id: string;
  eventId?: string;
  otherUser: ChatUser;
  lastMessage: {
    content: string;
    senderId: string;
    senderName?: string;
    createdAt: string;
  } | null;
  unreadCount: number;
  canSend: boolean;
  blockedReason: string;
}

export interface ChatThread {
  id: string;
  eventId?: string;
  otherUser: ChatUser;
  canSend: boolean;
  blockedReason: string;
  messages: ChatMessage[];
}
