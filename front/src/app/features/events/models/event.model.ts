import type { GroupItem } from '../../groups/models/group.model';

export type EventType = 'excursion' | 'trip' | 'event';
export type EventStatus = 'draft' | 'pending' | 'published' | 'rejected' | 'cancelled' | 'archived';
export type EventTimeOfDay = 'afternoon' | 'night' | 'all-day';

export interface EventMeetingPoint {
  name: string;
  address: string;
  placeId: string;
  latitude: number | null;
  longitude: number | null;
}

export interface EventItem {
  _id: string;
  title: string;
  description: string;
  type: EventType;
  location: string;
  meetingPoint?: EventMeetingPoint;
  interests?: string[];
  ageRange?: { min: number; max: number } | null;
  timeOfDay?: EventTimeOfDay;
  startsAt: string;
  endsAt: string;
  price: number;
  capacity: number;
  imageUrl: string;
  featured?: boolean;
  groupId?: string;
  group?: GroupItem | null;
  status: EventStatus;
  statusBeforeArchive?: Exclude<EventStatus, 'archived'> | null;
  enrolledCount?: number;
  isWaitlisted?: boolean;
  isEnrolled?: boolean;
  createdBy?: { _id?: string; id?: string; name: string; email?: string; avatarUrl?: string };
}

export interface EventDetails extends EventItem {
  isCreator: boolean;
  isEnrolled: boolean;
}

export interface EventAttendee {
  id: string;
  name: string;
  avatarUrl?: string;
  status: 'active' | 'cancelled' | 'waiting';
  isOrganizer?: boolean;
  isBlockedByMe?: boolean;
}

export interface EventCreateInput {
  simulatedCreationPayment?: boolean;
  status?: 'draft' | 'pending';
  title: string;
  description: string;
  type: EventType;
  location: string;
  meetingPoint: EventMeetingPoint;
  interests: string[];
  ageRange: { min: number; max: number } | null;
  timeOfDay: EventTimeOfDay;
  startsAt: string;
  endsAt: string;
  price: number;
  capacity: number;
  imageUrl: string;
  groupId: string;
}
