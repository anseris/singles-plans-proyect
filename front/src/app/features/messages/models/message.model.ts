export interface ChatUser {
  id: string;
  name: string;
  avatarUrl: string;
}

export interface ChatPlan {
  kind: 'event' | 'trip' | 'spontaneous';
  id: string;
  title: string;
  startsAt: string;
}

export interface PlanOption extends ChatPlan {
  favorite: boolean;
}

export type ChatMessageKind =
  | 'plan'
  | 'user'
  | 'event-cancelled'
  | 'event-reactivated'
  | 'event-deleted'
  | 'block-notice'
  | 'event-review'
  | 'event-review-reply'
  | 'spontaneous-plan-joined'
  | 'spontaneous-plan-left'
  | 'spontaneous-plan-cancelled';

export interface ChatMessage {
  plan?: ChatPlan | null;
  reactions?: { emoji: string; count: number; mine: boolean }[];
  reply?: { id: string; senderName: string; content: string };
  pinned?: boolean;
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
  groupChat?: boolean;
  invited?: boolean;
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

export type GroupRole = 'owner' | 'member';
export type ChatAction = 'invite' | 'remove' | 'accept' | 'decline' | 'pin' | 'unpin';
export interface ChatMember {
  id: string;
  name: string;
  role: GroupRole | 'invited';
}

export interface ChatThread {
  tripId?: string;
  groupChat?: boolean;
  role?: GroupRole;
  members?: ChatMember[];
  candidates?: Pick<ChatMember, 'id' | 'name'>[];
  pins?: ChatMessage[];
  id: string;
  eventId?: string;
  otherUser: ChatUser;
  canSend: boolean;
  blockedReason: string;
  messages: ChatMessage[];
}
