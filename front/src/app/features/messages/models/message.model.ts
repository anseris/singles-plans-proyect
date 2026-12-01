export interface ChatUser {
  id: string;
  name: string;
  avatarUrl: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  content: string;
  createdAt: string;
  readAt: string | null;
}

export interface ChatConversationSummary {
  id: string;
  otherUser: ChatUser;
  lastMessage: {
    content: string;
    senderId: string;
    createdAt: string;
  } | null;
  unreadCount: number;
  canSend: boolean;
  blockedReason: string;
}

export interface ChatThread {
  id: string;
  otherUser: ChatUser;
  canSend: boolean;
  blockedReason: string;
  messages: ChatMessage[];
}
