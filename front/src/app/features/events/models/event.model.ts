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

export interface EventInvitation extends EventPermissions {
  id: string;
  name: string;
}

export interface AttendanceOptions {
  guestCount: number;
  chatOptIn: boolean;
}

export interface EnrollmentAnswer {
  questionId: string;
  answer: string;
}

export interface EnrollmentQuestion {
  _id?: string;
  id?: string;
  label: string;
  required: boolean;
  type: 'text';
}

export interface EventItem {
  reunionOf?: string;
  chatEnabled?: boolean;
  invitations?: EventInvitation[];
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
  registrationOpensAt?: string | null;
  registrationClosesAt?: string | null;
  enrollmentQuestions?: EnrollmentQuestion[];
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
  checkedIn?: boolean;
  attendance?: { total: number; present: number; absent: number };
  isEnrolled?: boolean;
  coorganizerProfiles?: { _id: string; name: string; avatarUrl?: string }[];
  createdBy?: { _id?: string; id?: string; name: string; email?: string; avatarUrl?: string };
}

export interface EventDetails extends EventItem {
  guestCount?: number;
  chatOptIn?: boolean;
  isCreator: boolean;
  isEnrolled: boolean;
}

export interface EventAttendee {
  isNewToGroup?: boolean;
  familiarFace?: boolean;
  guestCount?: number;
  id: string;
  name: string;
  avatarUrl?: string;
  status: 'active' | 'cancelled' | 'waiting' | 'unseated';
  isOrganizer?: boolean;
  isCoorganizer?: boolean;
  isBlockedByMe?: boolean;
}

export interface EventCreateInput {
  reunionOf?: string;
  chatEnabled?: boolean;
  invitations?: EventInvitation[];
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
  registrationOpensAt?: string | null;
  registrationClosesAt?: string | null;
  enrollmentQuestions?: EnrollmentQuestion[];
  price: number;
  capacity: number;
  imageUrl: string;
  groupId: string;
}

export interface EventPermissions {
  attendees: boolean;
  announcements: boolean;
}

export interface EventTeam extends EventPermissions {
  owner: boolean;
  absent?: string[];
  checkedIn?: string[];
  hasMore?: boolean;
  candidates?: { id: string; name: string; avatarUrl?: string }[];
  invitations?: (EventPermissions & { id: string; name: string; accepted: boolean })[];
}
