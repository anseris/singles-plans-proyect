export interface SpontaneousPlanCreator {
  _id: string;
  name: string;
  avatarUrl: string;
}

export interface SpontaneousPlan {
  _id: string;
  activity: string;
  zone: string;
  /** Solo presente para el creador y quienes tienen plaza activa. */
  meetingPoint?: string;
  startsAt: string;
  expiresAt: string;
  capacity: number;
  enrolledCount: number;
  availableSeats: number;
  status: 'active' | 'cancelled';
  createdBy: SpontaneousPlanCreator;
  isMine: boolean;
  isEnrolled: boolean;
  createdAt: string;
}

export interface SpontaneousPlansResponse {
  items: SpontaneousPlan[];
  now: string;
}

export interface CreateSpontaneousPlanPayload {
  activity: string;
  zone: string;
  meetingPoint: string;
  startsAt: string;
  capacity: number;
}
